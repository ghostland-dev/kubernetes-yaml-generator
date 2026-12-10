import { describe, expect, it } from 'vitest';
import { createResource } from '../k8s/defaults';
import { KIND_CATALOG } from '../k8s/kinds';
import { validateAll } from '../k8s/validate';
import { createSeeded } from './seed';

describe('createSeeded', () => {
  it('falls back to plain defaults in an empty project', () => {
    expect(createSeeded('Deployment', [], null)).toMatchObject({
      kind: 'Deployment',
      name: 'app',
      namespace: 'default',
    });
    expect(createSeeded('Namespace', [], null)).toMatchObject({ name: 'production' });
  });

  it('wires a service to the ports of the selected workload', () => {
    const base = createResource('Deployment', { name: 'shop', namespace: 'store' });
    const workload = {
      ...base,
      pod: {
        ...base.pod,
        ports: [
          { name: 'web', containerPort: 3000, protocol: 'TCP' as const },
          { name: '', containerPort: 9090, protocol: 'TCP' as const },
          { name: 'dns', containerPort: 5353, protocol: 'UDP' as const },
        ],
      },
    };

    expect(createSeeded('Service', [workload], workload)).toMatchObject({
      name: 'shop',
      namespace: 'store',
      selector: [{ key: 'app.kubernetes.io/name', value: 'shop' }],
      ports: [
        { name: 'web', port: 80, targetPort: 'web', protocol: 'TCP' },
        { name: '', port: 9090, targetPort: '9090', protocol: 'TCP' },
        { name: 'dns', port: 5353, targetPort: 'dns', protocol: 'UDP' },
      ],
    });
  });

  it('keeps the default port for a workload that exposes none', () => {
    const job = createResource('Job', { name: 'batch' });
    expect(createSeeded('Service', [job], job)).toMatchObject({
      ports: [{ name: 'http', port: 80, targetPort: 'http' }],
    });
  });

  it('targets the kind of workload being scaled', () => {
    const database = createResource('StatefulSet', { name: 'db' });
    const web = createResource('Deployment', { name: 'web' });
    const agent = createResource('DaemonSet', { name: 'agent' });

    expect(createSeeded('HorizontalPodAutoscaler', [database], database)).toMatchObject({
      targetKind: 'StatefulSet',
      targetName: 'db',
    });
    expect(createSeeded('HorizontalPodAutoscaler', [web], web)).toMatchObject({
      targetKind: 'Deployment',
      targetName: 'web',
    });
    // Not scalable: left for validation to point out rather than guessed at.
    expect(createSeeded('HorizontalPodAutoscaler', [agent], agent)).toMatchObject({
      targetKind: 'Deployment',
      targetName: 'agent',
    });
  });

  it('routes an ingress to the port of the matching service', () => {
    const web = createResource('Deployment', { name: 'web' });
    const service = {
      ...createResource('Service', { name: 'web' }),
      ports: [
        { name: 'http', port: 8443, targetPort: 'http', protocol: 'TCP' as const, nodePort: null },
      ],
    };
    const elsewhere = { ...service, id: 'other', namespace: 'elsewhere', ports: [] };

    expect(createSeeded('Ingress', [web, elsewhere, service], web)).toMatchObject({
      rules: [{ serviceName: 'web', servicePort: 8443 }],
    });
    expect(createSeeded('Ingress', [web], web)).toMatchObject({
      rules: [{ serviceName: 'web', servicePort: 80 }],
    });
  });

  it('finds the workload from a related resource', () => {
    const web = createResource('Deployment', { name: 'web', namespace: 'shop' });
    const worker = createResource('Deployment', { name: 'worker', namespace: 'shop' });
    const service = createResource('Service', { name: 'worker', namespace: 'shop' });

    expect(createSeeded('PodDisruptionBudget', [web, worker, service], service)).toMatchObject({
      name: 'worker',
      selector: [{ key: 'app.kubernetes.io/name', value: 'worker' }],
    });
  });

  it('uses the only workload when the selection is unrelated', () => {
    const web = createResource('Deployment', { name: 'web', namespace: 'shop' });
    const config = createResource('ConfigMap', { name: 'settings', namespace: 'shop' });
    expect(createSeeded('NetworkPolicy', [web, config], config)).toMatchObject({
      name: 'web',
      namespace: 'shop',
    });
  });

  it('does not guess between several workloads', () => {
    const web = createResource('Deployment', { name: 'web', namespace: 'shop' });
    const worker = createResource('Deployment', { name: 'worker', namespace: 'shop' });
    const config = createResource('ConfigMap', { name: 'settings', namespace: 'shop' });
    expect(createSeeded('Service', [web, worker, config], config)).toMatchObject({
      name: 'app',
      namespace: 'shop',
    });
  });

  it('places new resources in the selected namespace', () => {
    const namespace = createResource('Namespace', { name: 'payments' });
    expect(createSeeded('ConfigMap', [namespace], namespace)).toMatchObject({
      namespace: 'payments',
    });
    // A namespace for what is being worked on, unless it already exists.
    const config = createResource('ConfigMap', { namespace: 'billing' });
    expect(createSeeded('Namespace', [config], config)).toMatchObject({ name: 'billing' });
    expect(createSeeded('Namespace', [namespace], namespace)).toMatchObject({ name: 'payments-2' });
  });

  it('avoids name collisions while keeping references intact', () => {
    const web = createResource('Deployment', { name: 'web' });
    const first = createSeeded('Service', [web], web);
    const second = createSeeded('Service', [web, first], web);
    const third = createSeeded('Service', [web, first, second], web);

    expect([first.name, second.name, third.name]).toEqual(['web', 'web-2', 'web-3']);
    expect(third).toMatchObject({ selector: [{ value: 'web' }] });
    // The same name in another namespace is not a collision.
    const moved = { ...web, namespace: 'other' };
    expect(createSeeded('Service', [moved, first], moved).name).toBe('web');
  });

  it.each(KIND_CATALOG.map((info) => info.kind))(
    'adds a %s to an existing stack without breaking it',
    (kind) => {
      const workload = createResource('Deployment', { name: 'web' });
      const ready = { ...workload, pod: { ...workload.pod, image: 'ghcr.io/acme/web:1.0.0' } };
      const added = createSeeded(kind, [ready], ready);
      const issues = validateAll([ready, added]);

      expect(added.kind).toBe(kind);
      // Only fields a person has to supply may be flagged: the image and secret values.
      const paths = [...issues.values()].flat().map((issue) => issue.path);
      expect(paths.filter((path) => path !== 'pod.image' && !path.startsWith('data'))).toEqual([]);
    },
  );
});
