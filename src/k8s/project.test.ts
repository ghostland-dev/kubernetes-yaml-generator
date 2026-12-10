import { unzipSync, strFromU8 } from 'fflate';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { audit } from './audit';
import { createResource, newId } from './defaults';
import { buildArchive, fileNameFor, kustomization, manifestFiles } from './export';
import { inApplyOrder, KIND_CATALOG, kindInfo, kindOrder } from './kinds';
import { resourcesSchema } from './schema';
import {
  decodeShareFragment,
  encodeShareFragment,
  hasSecretValues,
  isShareFragment,
  parseResources,
  redactSecrets,
} from './share';
import { TEMPLATES } from './templates';
import { validateAll } from './validate';

describe('kind catalogue', () => {
  it('describes every kind once', () => {
    const kinds = KIND_CATALOG.map((info) => info.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(kindInfo('Deployment').apiVersion).toBe('apps/v1');
  });

  it('puts namespaces first and policies last', () => {
    expect(kindOrder('Namespace')).toBe(0);
    expect(kindOrder('ConfigMap')).toBeLessThan(kindOrder('Deployment'));
    expect(kindOrder('Deployment')).toBeLessThan(kindOrder('Service'));
    expect(kindOrder('NetworkPolicy')).toBe(KIND_CATALOG.length - 1);
  });

  it('sorts into apply order without reordering equal kinds', () => {
    const sorted = inApplyOrder([
      { kind: 'Service', name: 'b' },
      { kind: 'Deployment', name: 'z' },
      { kind: 'Namespace', name: 'n' },
      { kind: 'Deployment', name: 'a' },
    ] as const);
    expect(sorted.map((item) => item.name)).toEqual(['n', 'z', 'a', 'b']);
  });
});

describe('newId', () => {
  it('is unique and URL-safe', () => {
    const ids = new Set(Array.from({ length: 200 }, newId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('templates', () => {
  it('have unique identifiers', () => {
    const ids = TEMPLATES.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  describe.each(TEMPLATES)('$name', (template) => {
    const resources = template.build();

    it('passes validation', () => {
      expect([...validateAll(resources).values()].flat()).toEqual([]);
    });

    it('passes the security review with nothing worse than context notes', () => {
      const report = audit(resources);
      expect(report.findings.filter((finding) => finding.severity !== 'info')).toEqual([]);
      expect(report.score).toBe(100);
    });

    it('conforms to the project schema', () => {
      expect(resourcesSchema.safeParse(resources).success).toBe(true);
    });

    it('builds independent copies', () => {
      const again = template.build();
      expect(again).not.toBe(resources);
      expect(again.map((resource) => resource.id)).not.toEqual(
        resources.map((resource) => resource.id),
      );
    });
  });
});

describe('export', () => {
  const resources = [
    createResource('Service', { name: 'web', namespace: 'web' }),
    createResource('ConfigMap', { name: 'web', namespace: 'web' }),
    createResource('ConfigMap', { name: 'web', namespace: 'other' }),
    createResource('Namespace', { name: 'web' }),
    createResource('ConfigMap', { name: '', namespace: 'web' }),
  ];

  it('names one file per resource, in apply order, without collisions', () => {
    expect(manifestFiles(resources).map((file) => file.name)).toEqual([
      'web.namespace.yaml',
      'web.configmap.yaml',
      'web.configmap-2.yaml',
      'unnamed.configmap.yaml',
      'web.service.yaml',
    ]);
  });

  it('sanitises file names', () => {
    expect(fileNameFor({ ...createResource('Secret'), name: '../Etc/Passwd' })).toBe(
      'etc-passwd.secret.yaml',
    );
  });

  it('lists every file in the kustomization', () => {
    const files = manifestFiles(resources);
    expect(parse(kustomization(files))).toEqual({
      apiVersion: 'kustomize.config.k8s.io/v1beta1',
      kind: 'Kustomization',
      resources: files.map((file) => file.name),
    });
  });

  it('builds a zip archive with the manifests and the kustomization', () => {
    const files = manifestFiles(resources);
    const archive = unzipSync(buildArchive(resources));
    expect(Object.keys(archive).sort()).toEqual(
      ['kustomization.yaml', ...files.map((file) => file.name)].sort(),
    );
    for (const file of files) {
      expect(strFromU8(archive[file.name] ?? new Uint8Array())).toBe(file.content);
    }
  });
});

describe('share links', () => {
  const resources = TEMPLATES.flatMap((template) => template.build());

  it('round-trips a project through a URL fragment', () => {
    const fragment = encodeShareFragment(resources);
    expect(fragment).toMatch(/^project=v1\.[A-Za-z0-9_-]+$/);
    expect(isShareFragment(`#${fragment}`)).toBe(true);

    const decoded = decodeShareFragment(`#${fragment}`);
    const withoutIds = (list: typeof resources | null) =>
      list?.map((resource) => ({ ...resource, id: '' }));
    expect(withoutIds(decoded)).toEqual(withoutIds(redactSecrets(resources)));
  });

  it('never carries secret values', () => {
    const secret = {
      ...createResource('Secret'),
      data: [{ key: 'password', value: 'correct horse battery staple' }],
    };
    const project = [createResource('Deployment'), secret];
    expect(hasSecretValues(project)).toBe(true);

    const decoded = decodeShareFragment(encodeShareFragment(project)) ?? [];
    expect(JSON.stringify(decoded)).not.toContain('correct horse');
    expect(hasSecretValues(decoded)).toBe(false);
    // Keys are kept: the recipient sees which values to fill in.
    expect(decoded.find((resource) => resource.kind === 'Secret')).toMatchObject({
      data: [{ key: 'password', value: '' }],
    });
    // The original is left untouched.
    expect(secret.data[0]?.value).toBe('correct horse battery staple');
  });

  it('leaves non-secret configuration intact', () => {
    const config = { ...createResource('ConfigMap'), data: [{ key: 'MODE', value: 'production' }] };
    expect(redactSecrets([config])).toEqual([config]);
    expect(hasSecretValues([config])).toBe(false);
  });

  it('assigns new identifiers to imported resources', () => {
    const decoded = decodeShareFragment(encodeShareFragment(resources)) ?? [];
    const original = new Set(resources.map((resource) => resource.id));
    expect(decoded.some((resource) => original.has(resource.id))).toBe(false);
  });

  it('stays compact enough to paste', () => {
    expect(encodeShareFragment(resources).length).toBeLessThan(8_000);
  });

  it.each([
    ['an unrelated fragment', '#section'],
    ['an empty fragment', ''],
    ['garbage', '#project=v1.not-base64!'],
    ['a truncated payload', `#${encodeShareFragment(resources).slice(0, 60)}`],
    ['an unknown version', '#project=v9.AAAA'],
    ['an oversized payload', `#project=v1.${'A'.repeat(70_000)}`],
  ])('rejects %s', (_, fragment) => {
    expect(decodeShareFragment(fragment)).toBeNull();
  });

  it('rejects well-formed JSON that is not a project', () => {
    expect(parseResources('{"kind":"Deployment"}')).toBeNull();
    expect(parseResources('[{"kind":"Pod","name":"x"}]')).toBeNull();
    expect(parseResources('not json')).toBeNull();
    expect(
      parseResources(JSON.stringify([{ ...createResource('Deployment'), replicas: 'many' }])),
    ).toBeNull();
    expect(parseResources(`[${' '.repeat(2_000_001)}]`)).toBeNull();
  });

  it('accepts an empty project', () => {
    expect(parseResources('[]')).toEqual([]);
  });
});
