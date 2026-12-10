import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CONTENT_SECURITY_POLICY,
  HEADER_ONLY_DIRECTIVES,
} from '../../config/content-security-policy';
import pkg from '../../package.json' with { type: 'json' };
import { AUDIT_RULES, PENALTY } from '../k8s/audit';
import { KIND_CATALOG } from '../k8s/kinds';
import { selfHostingStack } from '../k8s/templates';

/** Paths are relative to the repository root, where the test runner starts. */
const read = (path: string) => readFileSync(path, 'utf8');

/**
 * The pieces that have to agree for a deployment to work, but live in files
 * no compiler looks at.
 */
describe('deployment configuration', () => {
  const headers = read('docker/security-headers.conf');
  const nginx = read('docker/nginx.conf');
  const dockerfile = read('Dockerfile');

  it('serves the same content security policy as the page declares', () => {
    expect(headers).toContain(
      `add_header Content-Security-Policy "${CONTENT_SECURITY_POLICY}; ${HEADER_ONLY_DIRECTIVES}" always;`,
    );
  });

  it('allows nothing inline and nothing from another origin', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/unsafe-inline|unsafe-eval|https?:|\*/);
  });

  it('sends the security headers from every location that serves content', () => {
    const locations = nginx.split(/\n(?= {4}location )/).slice(1);
    const serving = locations.filter((block) => !block.includes('deny all'));
    expect(serving).toHaveLength(3);
    for (const block of serving) {
      expect(block).toContain('include /etc/nginx/snippets/security-headers.conf;');
    }
    for (const header of [
      'X-Content-Type-Options "nosniff"',
      'X-Frame-Options "DENY"',
      'Referrer-Policy "no-referrer"',
      'Cross-Origin-Opener-Policy "same-origin"',
      'Permissions-Policy',
    ]) {
      expect(headers).toContain(`add_header ${header}`);
    }
  });

  it('pins base images by digest and does not run as root', () => {
    const images = dockerfile.match(/^FROM .+$/gm) ?? [];
    expect(images).toHaveLength(2);
    for (const image of images) expect(image).toMatch(/@sha256:[0-9a-f]{64}( AS \w+)?$/);
    expect(dockerfile).toMatch(/^USER 101:101$/m);
    expect(dockerfile).toContain('npm ci --ignore-scripts');
  });

  it('deploys what the image actually serves', () => {
    const deployment = selfHostingStack(pkg.version).find(
      (resource) => resource.kind === 'Deployment',
    );
    if (deployment?.kind !== 'Deployment') throw new Error('No deployment in the stack');
    const { pod } = deployment;

    expect(pod.image).toBe(`ghcr.io/ghostland-dev/kubernetes-yaml-generator:${pkg.version}`);
    // The port, probe path and user of the manifests are those of the image.
    expect(nginx).toContain(`listen ${pod.ports[0]?.containerPort};`);
    expect(dockerfile).toContain(`EXPOSE ${pod.ports[0]?.containerPort}`);
    expect(nginx).toContain(`location = ${pod.readinessProbe.path} {`);
    expect(dockerfile).toContain(`USER ${pod.security.runAsUser}:`);
    // Read-only root filesystem: nginx needs its scratch directory.
    expect(pod.security.readOnlyRootFilesystem).toBe(true);
    expect(pod.volumes).toContainEqual(
      expect.objectContaining({ type: 'emptyDir', mountPath: '/tmp' }),
    );
  });
});

/** Documentation that states facts about the code is checked against it. */
describe('documentation', () => {
  const readme = read('README.md');
  const review = read('docs/security-review.md');

  it('lists every security rule, with its severity', () => {
    for (const severity of ['high', 'medium', 'low', 'info'] as const) {
      const heading = `### ${severity.charAt(0).toUpperCase()}${severity.slice(1)}`;
      const section = review.slice(review.indexOf(heading)).split('\n### ')[0] ?? '';
      const documented = [...section.matchAll(/^\| `([a-z-]+)`/gm)].map((match) => match[1]);
      const actual = AUDIT_RULES.filter((rule) => rule.severity === severity).map(
        (rule) => rule.id,
      );
      expect(documented).toEqual(actual);
      expect(review).toMatch(new RegExp(`\\| ${heading.slice(4)} +\\| ${PENALTY[severity]} +\\|`));
    }
    expect(readme).toContain(`${AUDIT_RULES.length} rules`);
  });

  it('names every resource kind', () => {
    expect(readme).toContain(`**${KIND_CATALOG.length} resource kinds**`);
    for (const { kind } of KIND_CATALOG) expect(readme).toContain(kind);
  });

  it('refers to the current version', () => {
    const image = `ghcr.io/ghostland-dev/kubernetes-yaml-generator:${pkg.version}`;
    expect(readme).toContain(image);
    expect(read('docs/deployment.md')).toContain(image);
    expect(readme).toContain(`deploy/kubernetes?ref=v${pkg.version}`);
    expect(read('CHANGELOG.md')).toContain(`## [${pkg.version}]`);
  });

  it('only links to files that exist', () => {
    for (const file of ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'docs/deployment.md']) {
      const directory = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
      const links = [...read(file).matchAll(/\]\((?!https?:|#)([^)#]+)/g)].map((match) => match[1]);
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        expect(existsSync(`${directory}${link}`), `${file} links to ${link}`).toBe(true);
      }
    }
  });
});
