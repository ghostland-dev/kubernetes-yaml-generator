import { parseAllDocuments } from 'yaml';
import { describe, expect, it } from 'vitest';
import { createResource, defaultPod, NAME_LABEL } from './defaults';
import { KIND_CATALOG } from './kinds';
import { toManifest } from './manifest';
import type { PodModel, PolicyRule } from './schema';
import { bundleToYaml, toYaml } from './yaml';

/** Reads a nested value out of a manifest without fighting `unknown` at every step. */
function at(manifest: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => {
    if (value === null || typeof value !== 'object') return undefined;
    return (value as Record<string, unknown>)[key];
  }, manifest);
}

const pod = (overrides: Partial<PodModel> = {}) =>
  defaultPod({ image: 'ghcr.io/acme/app:1.0.0', ...overrides });

describe('toManifest', () => {
  it.each(KIND_CATALOG)('sets apiVersion, kind and name for $kind', ({ kind, apiVersion }) => {
    const manifest = toManifest(createResource(kind, { name: 'demo', namespace: 'team' }));
    expect(manifest.apiVersion).toBe(apiVersion);
    expect(manifest.kind).toBe(kind);
    expect(at(manifest, 'metadata.name')).toBe('demo');
  });

  it('omits the namespace of cluster-scoped kinds', () => {
    const manifest = toManifest(
      createResource('Namespace', { name: 'team', namespace: 'ignored' }),
    );
    expect(at(manifest, 'metadata')).not.toHaveProperty('namespace');
  });

  it('includes user labels and annotations, skipping unfinished rows', () => {
    const manifest = toManifest({
      ...createResource('ConfigMap'),
      labels: [
        { key: 'team', value: 'platform' },
        { key: '', value: '' },
      ],
      annotations: [{ key: 'example.com/owner', value: 'ops' }],
    });
    expect(at(manifest, 'metadata.labels')).toEqual({ team: 'platform' });
    expect(at(manifest, 'metadata.annotations')).toEqual({ 'example.com/owner': 'ops' });
  });

  describe('workloads', () => {
    it('ties the selector, the pod labels and the metadata labels together', () => {
      const manifest = toManifest({
        ...createResource('Deployment', { name: 'web' }),
        // A user label that collides with the selector must not break it.
        labels: [
          { key: NAME_LABEL, value: 'something-else' },
          { key: 'tier', value: 'frontend' },
        ],
        pod: pod(),
      });
      const expected = { tier: 'frontend', [NAME_LABEL]: 'web' };
      expect(at(manifest, 'spec.selector.matchLabels')).toEqual({ [NAME_LABEL]: 'web' });
      expect(at(manifest, 'spec.template.metadata.labels')).toEqual(expected);
      expect(at(manifest, 'metadata.labels')).toEqual(expected);
    });

    it('writes the hardened security context by default', () => {
      const manifest = toManifest({ ...createResource('Deployment'), pod: pod() });
      expect(at(manifest, 'spec.template.spec.securityContext')).toEqual({
        runAsNonRoot: true,
        seccompProfile: { type: 'RuntimeDefault' },
      });
      expect(at(manifest, 'spec.template.spec.containers.0.securityContext')).toEqual({
        allowPrivilegeEscalation: false,
        readOnlyRootFilesystem: true,
        capabilities: { drop: ['ALL'] },
      });
      expect(at(manifest, 'spec.template.spec.automountServiceAccountToken')).toBe(false);
    });

    it('leaves security contexts out entirely when every safeguard is off', () => {
      const manifest = toManifest({
        ...createResource('Deployment'),
        pod: pod({
          security: {
            runAsNonRoot: false,
            runAsUser: null,
            fsGroup: null,
            readOnlyRootFilesystem: false,
            allowPrivilegeEscalation: true,
            dropAllCapabilities: false,
            seccompRuntimeDefault: false,
            automountServiceAccountToken: true,
          },
        }),
      });
      const spec = at(manifest, 'spec.template.spec');
      expect(spec).not.toHaveProperty('securityContext');
      expect(spec).not.toHaveProperty('automountServiceAccountToken');
      expect(at(spec, 'containers.0')).not.toHaveProperty('securityContext');
    });

    it('builds the container from the pod model', () => {
      const manifest = toManifest({
        ...createResource('Deployment', { name: 'api' }),
        pod: pod({
          imagePullPolicy: 'Always',
          imagePullSecret: 'registry',
          serviceAccountName: 'api',
          command: 'sh -c "exec server"',
          args: '--port 8080',
          env: [
            { name: 'MODE', source: 'value', value: 'production', refName: '', refKey: '' },
            { name: 'TOKEN', source: 'secret', value: '', refName: 'api', refKey: 'token' },
            { name: 'REGION', source: 'configMap', value: '', refName: 'cfg', refKey: 'region' },
          ],
          envFrom: [
            { source: 'configMap', name: 'cfg' },
            { source: 'secret', name: 'api' },
          ],
          resources: { cpuRequest: '100m', memoryRequest: '', cpuLimit: '', memoryLimit: '256Mi' },
          livenessProbe: {
            enabled: true,
            type: 'http',
            path: '/healthz',
            port: 8080,
            initialDelaySeconds: 3,
            periodSeconds: 5,
          },
          readinessProbe: {
            enabled: true,
            type: 'tcp',
            path: '/ignored',
            port: 8080,
            initialDelaySeconds: 0,
            periodSeconds: 5,
          },
          volumes: [
            { name: 'tmp', mountPath: '/tmp', type: 'emptyDir', source: '', readOnly: false },
            {
              name: 'cfg',
              mountPath: '/etc/app',
              type: 'configMap',
              source: 'cfg',
              readOnly: true,
            },
            { name: 'tls', mountPath: '/tls', type: 'secret', source: 'api-tls', readOnly: true },
            {
              name: 'data',
              mountPath: '/data',
              type: 'persistentVolumeClaim',
              source: 'api-data',
              readOnly: false,
            },
          ],
        }),
      });

      const spec = at(manifest, 'spec.template.spec');
      expect(at(spec, 'serviceAccountName')).toBe('api');
      expect(at(spec, 'imagePullSecrets')).toEqual([{ name: 'registry' }]);
      expect(at(spec, 'volumes')).toEqual([
        { name: 'tmp', emptyDir: {} },
        { name: 'cfg', configMap: { name: 'cfg' } },
        { name: 'tls', secret: { secretName: 'api-tls' } },
        { name: 'data', persistentVolumeClaim: { claimName: 'api-data' } },
      ]);

      const container = at(spec, 'containers.0');
      expect(container).toMatchObject({
        name: 'api',
        image: 'ghcr.io/acme/app:1.0.0',
        imagePullPolicy: 'Always',
        command: ['sh', '-c', 'exec server'],
        args: ['--port', '8080'],
        ports: [{ name: 'http', containerPort: 8080, protocol: 'TCP' }],
        env: [
          { name: 'MODE', value: 'production' },
          { name: 'TOKEN', valueFrom: { secretKeyRef: { name: 'api', key: 'token' } } },
          { name: 'REGION', valueFrom: { configMapKeyRef: { name: 'cfg', key: 'region' } } },
        ],
        envFrom: [{ configMapRef: { name: 'cfg' } }, { secretRef: { name: 'api' } }],
        resources: { requests: { cpu: '100m' }, limits: { memory: '256Mi' } },
        livenessProbe: {
          httpGet: { path: '/healthz', port: 8080 },
          initialDelaySeconds: 3,
          periodSeconds: 5,
        },
        readinessProbe: { tcpSocket: { port: 8080 }, initialDelaySeconds: 0, periodSeconds: 5 },
        volumeMounts: [
          { name: 'tmp', mountPath: '/tmp' },
          { name: 'cfg', mountPath: '/etc/app', readOnly: true },
          { name: 'tls', mountPath: '/tls', readOnly: true },
          { name: 'data', mountPath: '/data' },
        ],
      });
    });

    it('omits empty optional container fields', () => {
      const manifest = toManifest({
        ...createResource('Deployment'),
        pod: pod({
          ports: [],
          resources: { cpuRequest: '', memoryRequest: '', cpuLimit: '', memoryLimit: '' },
        }),
      });
      const container = at(manifest, 'spec.template.spec.containers.0');
      for (const key of [
        'command',
        'args',
        'ports',
        'env',
        'envFrom',
        'resources',
        'volumeMounts',
      ]) {
        expect(container).not.toHaveProperty(key);
      }
    });

    it('only states the strategy when it differs from the default', () => {
      const base = { ...createResource('Deployment'), pod: pod() };
      expect(at(toManifest(base), 'spec')).not.toHaveProperty('strategy');
      expect(at(toManifest({ ...base, strategy: 'Recreate' }), 'spec.strategy')).toEqual({
        type: 'Recreate',
      });
    });

    it('mounts StatefulSet claim templates into the container', () => {
      const manifest = toManifest({
        ...createResource('StatefulSet', { name: 'db' }),
        volumeClaims: [
          { name: 'data', mountPath: '/var/lib/db', size: '5Gi', storageClassName: 'fast' },
        ],
        pod: pod(),
      });
      expect(at(manifest, 'spec.serviceName')).toBe('db');
      expect(at(manifest, 'spec.volumeClaimTemplates')).toEqual([
        {
          metadata: { name: 'data' },
          spec: {
            accessModes: ['ReadWriteOnce'],
            storageClassName: 'fast',
            resources: { requests: { storage: '5Gi' } },
          },
        },
      ]);
      expect(at(manifest, 'spec.template.spec.containers.0.volumeMounts')).toEqual([
        { name: 'data', mountPath: '/var/lib/db' },
      ]);
    });

    it('gives a DaemonSet a selector and no replica count', () => {
      const manifest = toManifest({
        ...createResource('DaemonSet', { name: 'agent' }),
        pod: pod(),
      });
      expect(at(manifest, 'spec.selector.matchLabels')).toEqual({ [NAME_LABEL]: 'agent' });
      expect(at(manifest, 'spec')).not.toHaveProperty('replicas');
    });

    it('sets the restart policy and completion settings of a Job', () => {
      const job = createResource('Job');
      const manifest = toManifest({
        ...job,
        job: { ...job.job, restartPolicy: 'OnFailure', ttlSecondsAfterFinished: null },
        pod: pod(),
      });
      expect(at(manifest, 'spec.template.spec.restartPolicy')).toBe('OnFailure');
      expect(at(manifest, 'spec')).toMatchObject({
        completions: 1,
        parallelism: 1,
        backoffLimit: 3,
      });
      expect(at(manifest, 'spec')).not.toHaveProperty('ttlSecondsAfterFinished');
      expect(at(manifest, 'spec')).not.toHaveProperty('selector');
    });

    it('nests the job inside a CronJob', () => {
      const manifest = toManifest({
        ...createResource('CronJob'),
        schedule: '*/5 * * * *',
        timeZone: 'Europe/Paris',
        suspend: true,
        pod: pod(),
      });
      expect(at(manifest, 'spec')).toMatchObject({
        schedule: '*/5 * * * *',
        timeZone: 'Europe/Paris',
        concurrencyPolicy: 'Forbid',
        suspend: true,
      });
      expect(at(manifest, 'spec.jobTemplate.spec.template.spec.restartPolicy')).toBe('Never');
      expect(at(manifest, 'spec.jobTemplate.spec.template.spec.containers.0.image')).toBe(
        'ghcr.io/acme/app:1.0.0',
      );
    });
  });

  describe('Service', () => {
    it('emits numeric target ports as numbers and named ones as strings', () => {
      const service = createResource('Service', { name: 'web' });
      const manifest = toManifest({
        ...service,
        ports: [
          { name: 'http', port: 80, targetPort: '8080', protocol: 'TCP', nodePort: null },
          { name: 'metrics', port: 9090, targetPort: 'metrics', protocol: 'TCP', nodePort: null },
          { name: 'same', port: 443, targetPort: '', protocol: 'TCP', nodePort: null },
        ],
      });
      expect(at(manifest, 'spec.selector')).toEqual({ [NAME_LABEL]: 'web' });
      expect(at(manifest, 'spec.ports')).toEqual([
        { name: 'http', port: 80, targetPort: 8080, protocol: 'TCP' },
        { name: 'metrics', port: 9090, targetPort: 'metrics', protocol: 'TCP' },
        { name: 'same', port: 443, protocol: 'TCP' },
      ]);
    });

    it('makes a ClusterIP service headless on request', () => {
      const manifest = toManifest({ ...createResource('Service'), headless: true });
      expect(at(manifest, 'spec.clusterIP')).toBe('None');
    });

    it('only keeps node ports and ignores headless for externally reachable types', () => {
      const service = createResource('Service');
      const ports = [
        { name: 'http', port: 80, targetPort: '8080', protocol: 'TCP', nodePort: 30080 },
      ] as const;
      const clusterIp = toManifest({ ...service, ports: [...ports] });
      const nodePort = toManifest({
        ...service,
        type: 'NodePort',
        headless: true,
        ports: [...ports],
      });
      expect(at(clusterIp, 'spec.ports.0')).not.toHaveProperty('nodePort');
      expect(at(nodePort, 'spec.ports.0.nodePort')).toBe(30080);
      expect(at(nodePort, 'spec')).not.toHaveProperty('clusterIP');
    });
  });

  describe('Ingress', () => {
    it('groups routes by host and lists the hosts under TLS', () => {
      const route = { pathType: 'Prefix', serviceName: 'web', servicePort: 80 } as const;
      const manifest = toManifest({
        ...createResource('Ingress', { name: 'web' }),
        rules: [
          { ...route, host: 'a.example.com', path: '/' },
          { ...route, host: 'b.example.com', path: '/' },
          { ...route, host: 'a.example.com', path: '/api', serviceName: 'api', servicePort: 8080 },
        ],
      });
      const backend = (name: string, number: number) => ({ service: { name, port: { number } } });
      expect(at(manifest, 'spec.rules')).toEqual([
        {
          host: 'a.example.com',
          http: {
            paths: [
              { path: '/', pathType: 'Prefix', backend: backend('web', 80) },
              { path: '/api', pathType: 'Prefix', backend: backend('api', 8080) },
            ],
          },
        },
        {
          host: 'b.example.com',
          http: { paths: [{ path: '/', pathType: 'Prefix', backend: backend('web', 80) }] },
        },
      ]);
      expect(at(manifest, 'spec.tls')).toEqual([
        { hosts: ['a.example.com', 'b.example.com'], secretName: 'web-tls' },
      ]);
      expect(at(manifest, 'spec.ingressClassName')).toBe('nginx');
    });

    it('supports a catch-all route without TLS', () => {
      const ingress = createResource('Ingress');
      const manifest = toManifest({
        ...ingress,
        ingressClassName: '',
        tls: { enabled: false, secretName: 'unused' },
        rules: ingress.rules.map((rule) => ({ ...rule, host: '' })),
      });
      expect(at(manifest, 'spec')).not.toHaveProperty('tls');
      expect(at(manifest, 'spec')).not.toHaveProperty('ingressClassName');
      expect(at(manifest, 'spec.rules.0')).not.toHaveProperty('host');
    });
  });

  describe('NetworkPolicy', () => {
    const policy = createResource('NetworkPolicy', { name: 'web' });

    it('denies a direction by listing it without rules', () => {
      const manifest = toManifest({
        ...policy,
        podSelector: [],
        ingress: { mode: 'deny', rules: [] },
        egress: { mode: 'deny', rules: [] },
        allowDnsEgress: false,
      });
      expect(at(manifest, 'spec')).toEqual({ podSelector: {}, policyTypes: ['Ingress', 'Egress'] });
    });

    it('leaves an unrestricted direction out of the policy types', () => {
      const manifest = toManifest(policy);
      expect(at(manifest, 'spec.policyTypes')).toEqual(['Ingress']);
      expect(at(manifest, 'spec')).not.toHaveProperty('egress');
    });

    it('keeps DNS reachable when egress is restricted', () => {
      const manifest = toManifest({ ...policy, egress: { mode: 'deny', rules: [] } });
      expect(at(manifest, 'spec.egress')).toEqual([
        {
          to: [
            {
              namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'kube-system' } },
              podSelector: { matchLabels: { 'k8s-app': 'kube-dns' } },
            },
          ],
          ports: [
            { protocol: 'UDP', port: 53 },
            { protocol: 'TCP', port: 53 },
          ],
        },
      ]);
    });

    it('translates every kind of peer', () => {
      const rule = {
        selector: [{ key: 'role', value: 'client' }],
        cidr: '10.0.0.0/8',
        protocol: 'TCP',
      } satisfies Partial<PolicyRule>;
      const manifest = toManifest({
        ...policy,
        allowDnsEgress: false,
        ingress: {
          mode: 'rules',
          rules: [
            { ...rule, peer: 'pods', port: 8080 },
            { ...rule, peer: 'namespaces', port: null },
            { ...rule, peer: 'any', port: 443 },
          ],
        },
        egress: { mode: 'rules', rules: [{ ...rule, peer: 'ipBlock', port: 5432 }] },
      });
      expect(at(manifest, 'spec.ingress')).toEqual([
        {
          from: [{ podSelector: { matchLabels: { role: 'client' } } }],
          ports: [{ protocol: 'TCP', port: 8080 }],
        },
        { from: [{ namespaceSelector: { matchLabels: { role: 'client' } } }] },
        { ports: [{ protocol: 'TCP', port: 443 }] },
      ]);
      expect(at(manifest, 'spec.egress')).toEqual([
        { to: [{ ipBlock: { cidr: '10.0.0.0/8' } }], ports: [{ protocol: 'TCP', port: 5432 }] },
      ]);
    });
  });

  describe('configuration and storage', () => {
    it('writes ConfigMap data and the immutable flag', () => {
      const manifest = toManifest({
        ...createResource('ConfigMap'),
        immutable: true,
        data: [{ key: 'app.properties', value: 'a=1\nb=2\n' }],
      });
      expect(manifest.data).toEqual({ 'app.properties': 'a=1\nb=2\n' });
      expect(manifest.immutable).toBe(true);
    });

    it('writes Secret values as stringData or base64 data', () => {
      const secret = {
        ...createResource('Secret'),
        data: [{ key: 'password', value: 'pässword' }],
      };
      const plain = toManifest(secret);
      expect(plain.stringData).toEqual({ password: 'pässword' });
      expect(plain).not.toHaveProperty('data');

      const encoded = toManifest({
        ...secret,
        encoding: 'base64',
        type: 'kubernetes.io/basic-auth',
      });
      expect(encoded.data).toEqual({ password: 'cMOkc3N3b3Jk' });
      expect(encoded).not.toHaveProperty('stringData');
      expect(encoded.type).toBe('kubernetes.io/basic-auth');
    });

    it('describes a PersistentVolumeClaim', () => {
      const manifest = toManifest({
        ...createResource('PersistentVolumeClaim'),
        accessModes: ['ReadWriteMany'],
        storage: '100Gi',
        storageClassName: 'nfs',
        volumeMode: 'Block',
      });
      expect(manifest.spec).toEqual({
        accessModes: ['ReadWriteMany'],
        volumeMode: 'Block',
        storageClassName: 'nfs',
        resources: { requests: { storage: '100Gi' } },
      });
    });
  });

  describe('scaling and policy', () => {
    it('targets a workload with the metrics that are set', () => {
      const manifest = toManifest({
        ...createResource('HorizontalPodAutoscaler', { name: 'web' }),
        cpuUtilization: 60,
        memoryUtilization: 80,
      });
      const metric = (name: string, averageUtilization: number) => ({
        type: 'Resource',
        resource: { name, target: { type: 'Utilization', averageUtilization } },
      });
      expect(manifest.spec).toEqual({
        scaleTargetRef: { apiVersion: 'apps/v1', kind: 'Deployment', name: 'web' },
        minReplicas: 2,
        maxReplicas: 6,
        metrics: [metric('cpu', 60), metric('memory', 80)],
      });
    });

    it('accepts an absolute or a relative disruption budget', () => {
      const budget = createResource('PodDisruptionBudget', { name: 'web' });
      expect(toManifest(budget).spec).toEqual({
        maxUnavailable: 1,
        selector: { matchLabels: { [NAME_LABEL]: 'web' } },
      });
      expect(
        at(toManifest({ ...budget, mode: 'minAvailable', value: '50%' }), 'spec.minAvailable'),
      ).toBe('50%');
    });

    it('states the token mounting choice of a ServiceAccount', () => {
      expect(toManifest(createResource('ServiceAccount')).automountServiceAccountToken).toBe(false);
    });

    it('labels a Namespace with its pod security level', () => {
      const namespace = createResource('Namespace', { name: 'team' });
      expect(at(toManifest(namespace), 'metadata.labels')).toEqual({
        'pod-security.kubernetes.io/enforce': 'restricted',
        'pod-security.kubernetes.io/audit': 'restricted',
        'pod-security.kubernetes.io/warn': 'restricted',
      });
      expect(at(toManifest({ ...namespace, podSecurity: '' }), 'metadata')).not.toHaveProperty(
        'labels',
      );
    });
  });
});

describe('YAML output', () => {
  it('quotes strings that YAML 1.1 parsers would read as another type', () => {
    const yaml = toYaml({
      ...createResource('ConfigMap'),
      data: [
        { key: 'enabled', value: 'yes' },
        { key: 'mode', value: 'on' },
        { key: 'port', value: '8080' },
        { key: 'umask', value: '0755' },
        { key: 'plain', value: 'hello' },
      ],
    });
    expect(yaml).toContain('enabled: "yes"');
    expect(yaml).toContain('mode: "on"');
    expect(yaml).toContain('port: "8080"');
    expect(yaml).toContain('umask: "0755"');
    expect(yaml).toContain('plain: hello');
  });

  it('keeps multi-line values readable as block scalars', () => {
    const yaml = toYaml({
      ...createResource('ConfigMap'),
      data: [{ key: 'nginx.conf', value: 'server {\n  listen 8080;\n}\n' }],
    });
    expect(yaml).toContain('nginx.conf: |\n    server {\n      listen 8080;\n    }\n');
  });

  it('writes a bundle as one document per resource, in apply order', () => {
    const yaml = bundleToYaml([
      { ...createResource('Deployment', { name: 'web', namespace: 'web' }), pod: pod() },
      createResource('NetworkPolicy', { name: 'web', namespace: 'web' }),
      createResource('Namespace', { name: 'web' }),
      createResource('Service', { name: 'web', namespace: 'web' }),
    ]);
    const kinds = parseAllDocuments(yaml).map(
      (document) => (document.toJS() as { kind: string }).kind,
    );
    expect(kinds).toEqual(['Namespace', 'Deployment', 'Service', 'NetworkPolicy']);
  });

  it('returns an empty string for an empty project', () => {
    expect(bundleToYaml([])).toBe('');
  });
});
