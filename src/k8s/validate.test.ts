import { describe, expect, it } from 'vitest';
import { createResource, defaultPod } from './defaults';
import { KIND_CATALOG } from './kinds';
import type { PodModel, PolicyRule, Resource, ResourceOf } from './schema';
import { isWorkload } from './schema';
import { isCidr, isCronSchedule, validateAll, validateResource } from './validate';

const IMAGE = 'ghcr.io/acme/app:1.0.0';

/** A valid resource of the given kind: the defaults plus the one thing they cannot guess. */
function valid<K extends Resource['kind']>(kind: K): ResourceOf<K> {
  const resource = createResource(kind, { name: 'demo', namespace: 'team' });
  if (isWorkload(resource)) return { ...resource, pod: { ...resource.pod, image: IMAGE } };
  if (resource.kind === 'Secret') {
    return { ...resource, data: [{ key: 'password', value: 'hunter2' }] };
  }
  return resource;
}

function deployment(pod: Partial<PodModel> = {}): ResourceOf<'Deployment'> {
  return { ...valid('Deployment'), pod: defaultPod({ image: IMAGE, ...pod }) };
}

function paths(resource: Resource, siblings?: Resource[]): string[] {
  return validateResource(resource, siblings).map((issue) => issue.path);
}

function messages(resource: Resource): string {
  return validateResource(resource)
    .map((issue) => issue.message)
    .join('\n');
}

describe('validateResource', () => {
  it.each(KIND_CATALOG.map((info) => info.kind))('accepts a default %s', (kind) => {
    expect(validateResource(valid(kind))).toEqual([]);
  });

  describe('names', () => {
    it.each(['', 'Upper', '-leading', 'trailing-', 'under_score', 'a'.repeat(64)])(
      'rejects %j as a workload name',
      (name) => {
        expect(paths({ ...valid('Deployment'), name })).toContain('name');
      },
    );

    it('allows dots and long names where the API does', () => {
      expect(paths({ ...valid('ConfigMap'), name: `app.v2.${'a'.repeat(80)}` })).toEqual([]);
      expect(paths({ ...valid('Service'), name: 'app.v2' })).toContain('name');
    });

    it('limits CronJob names to 52 characters', () => {
      expect(paths({ ...valid('CronJob'), name: 'a'.repeat(52) })).toEqual([]);
      expect(paths({ ...valid('CronJob'), name: 'a'.repeat(53) })).toContain('name');
    });

    it('requires a namespace only for namespaced kinds', () => {
      expect(paths({ ...valid('Deployment'), namespace: '' })).toContain('namespace');
      expect(paths({ ...valid('Namespace'), namespace: '' })).toEqual([]);
    });

    it('detects two resources that would overwrite each other', () => {
      const first = valid('ConfigMap');
      const twin = { ...valid('ConfigMap') };
      const elsewhere = { ...valid('ConfigMap'), namespace: 'other' };
      const otherKind = valid('Secret');

      expect(paths(first, [first, twin])).toContain('name');
      expect(paths(first, [first, elsewhere, otherKind])).toEqual([]);
      expect([...validateAll([first, twin, elsewhere]).keys()]).toEqual([first.id, twin.id]);
    });
  });

  describe('labels and annotations', () => {
    it('validates keys and label values', () => {
      const resource = {
        ...valid('ConfigMap'),
        labels: [
          { key: 'app.kubernetes.io/name', value: 'ok' },
          { key: 'bad key', value: 'x' },
          { key: 'team', value: 'not valid!' },
          { key: '', value: 'orphan' },
          { key: '', value: '' },
        ],
      };
      expect(paths(resource)).toEqual(['labels.1', 'labels.2', 'labels.3']);
    });

    it('lets annotation values hold anything', () => {
      const resource = {
        ...valid('ConfigMap'),
        annotations: [{ key: 'example.com/notes', value: 'Any text, with spaces & symbols!' }],
      };
      expect(paths(resource)).toEqual([]);
    });

    it('flags duplicate keys', () => {
      const resource = {
        ...valid('ConfigMap'),
        labels: [
          { key: 'team', value: 'a' },
          { key: 'team', value: 'b' },
        ],
      };
      expect(paths(resource)).toEqual(['labels.1']);
    });
  });

  describe('pod', () => {
    it('requires a well-formed image', () => {
      expect(paths(deployment({ image: '' }))).toContain('pod.image');
      expect(paths(deployment({ image: 'has space:1' }))).toContain('pod.image');
      expect(paths(deployment({ image: 'registry.local:5000/a/b@sha256:abc' }))).toEqual([]);
    });

    it('rejects commands with an unclosed quote', () => {
      expect(paths(deployment({ command: 'sh -c "oops', args: "it's" }))).toEqual([
        'pod.command',
        'pod.args',
      ]);
    });

    it('checks container ports', () => {
      const resource = deployment({
        ports: [
          { name: 'http', containerPort: 8080, protocol: 'TCP' },
          { name: 'http', containerPort: 0, protocol: 'TCP' },
          { name: 'Not_Valid', containerPort: 9090, protocol: 'TCP' },
          { name: '', containerPort: 8080, protocol: 'TCP' },
          { name: '', containerPort: 8080, protocol: 'UDP' },
        ],
      });
      expect(paths(resource)).toEqual(['pod.ports.1', 'pod.ports.2', 'pod.ports.1', 'pod.ports.3']);
    });

    it('checks environment variables', () => {
      const variable = { source: 'value', value: 'x', refName: '', refKey: '' } as const;
      const resource = deployment({
        env: [
          { ...variable, name: 'OK' },
          { ...variable, name: '' },
          { ...variable, name: '1BAD' },
          { ...variable, name: 'OK' },
          { ...variable, name: 'FROM_SECRET', source: 'secret', refName: 'creds', refKey: '' },
          { ...variable, name: 'FROM_MAP', source: 'configMap', refName: 'Bad_Name', refKey: 'k' },
          { ...variable, name: 'GOOD_REF', source: 'secret', refName: 'creds', refKey: 'token' },
        ],
        envFrom: [
          { source: 'configMap', name: 'settings' },
          { source: 'secret', name: '' },
        ],
      });
      expect(paths(resource)).toEqual([
        'pod.env.1',
        'pod.env.2',
        'pod.env.4',
        'pod.env.5',
        'pod.env.3',
        'pod.envFrom.1',
      ]);
    });

    it('checks resource quantities', () => {
      const resource = deployment({
        resources: { cpuRequest: 'lots', memoryRequest: '128m', cpuLimit: '0', memoryLimit: '1Gi' },
      });
      expect(paths(resource)).toEqual([
        'pod.resources.cpuRequest',
        'pod.resources.cpuLimit',
        'pod.resources.memoryRequest',
      ]);
      expect(messages(resource)).toContain('Did you mean 128Mi?');
    });

    it('rejects requests above limits', () => {
      const resource = deployment({
        resources: {
          cpuRequest: '2',
          memoryRequest: '1Gi',
          cpuLimit: '500m',
          memoryLimit: '512Mi',
        },
      });
      expect(paths(resource)).toEqual(['pod.resources.cpuRequest', 'pod.resources.memoryRequest']);
    });

    it('checks enabled probes only', () => {
      const probe = {
        type: 'http',
        path: 'healthz',
        port: 0,
        initialDelaySeconds: -1,
        periodSeconds: 0,
      } as const;
      const resource = deployment({
        livenessProbe: { ...probe, enabled: true },
        readinessProbe: { ...probe, enabled: false },
      });
      expect(paths(resource)).toEqual([
        'pod.livenessProbe.port',
        'pod.livenessProbe.path',
        'pod.livenessProbe.initialDelaySeconds',
        'pod.livenessProbe.periodSeconds',
      ]);
    });

    it('checks volumes', () => {
      const volume = { type: 'emptyDir', source: '', readOnly: false } as const;
      const resource = deployment({
        volumes: [
          { ...volume, name: 'tmp', mountPath: '/tmp' },
          { ...volume, name: 'Bad', mountPath: 'relative' },
          { ...volume, name: 'tmp', mountPath: '/tmp' },
          { ...volume, name: 'cfg', mountPath: '/etc/app', type: 'configMap' },
        ],
      });
      expect(paths(resource)).toEqual([
        'pod.volumes.1',
        'pod.volumes.1',
        'pod.volumes.3',
        'pod.volumes.2',
        'pod.volumes.2',
      ]);
    });

    it('checks volumes against StatefulSet claims', () => {
      const statefulSet = valid('StatefulSet');
      const resource = {
        ...statefulSet,
        pod: {
          ...statefulSet.pod,
          volumes: [
            { name: 'data', mountPath: '/other', type: 'emptyDir', source: '', readOnly: false },
            { name: 'cache', mountPath: '/data', type: 'emptyDir', source: '', readOnly: false },
          ] satisfies PodModel['volumes'],
        },
      };
      expect(paths(resource)).toEqual(['pod.volumes.0', 'pod.volumes.1']);
    });

    it('rejects root as the user of a non-root container', () => {
      const pod = defaultPod({ image: IMAGE });
      const resource = {
        ...valid('Deployment'),
        pod: { ...pod, security: { ...pod.security, runAsUser: 0 } },
      };
      expect(paths(resource)).toEqual(['pod.security.runAsUser']);
      expect(
        paths({
          ...resource,
          pod: { ...pod, security: { ...pod.security, runAsUser: 0, runAsNonRoot: false } },
        }),
      ).toEqual([]);
    });

    it('checks referenced names', () => {
      expect(paths(deployment({ serviceAccountName: 'Bad Name', imagePullSecret: '-x' }))).toEqual([
        'pod.imagePullSecret',
        'pod.serviceAccountName',
      ]);
    });
  });

  describe('workload settings', () => {
    it('rejects negative replicas', () => {
      expect(paths({ ...valid('Deployment'), replicas: -1 })).toEqual(['replicas']);
      expect(paths({ ...valid('StatefulSet'), replicas: 1.5 })).toEqual(['replicas']);
    });

    it('checks StatefulSet claims and the governing service', () => {
      const resource = {
        ...valid('StatefulSet'),
        serviceName: '',
        volumeClaims: [
          { name: 'data', mountPath: '/data', size: '10Gi', storageClassName: '' },
          { name: 'data', mountPath: 'relative', size: 'big', storageClassName: 'Fast!' },
        ],
      };
      expect(paths(resource)).toEqual([
        'serviceName',
        'volumeClaims.1',
        'volumeClaims.1',
        'volumeClaims.1',
        'volumeClaims.1',
      ]);
    });

    it('checks Job settings', () => {
      const job = valid('Job');
      const resource = {
        ...job,
        job: {
          ...job.job,
          completions: 0,
          parallelism: -1,
          backoffLimit: -1,
          ttlSecondsAfterFinished: -5,
        },
      };
      expect(paths(resource)).toEqual([
        'job.completions',
        'job.parallelism',
        'job.backoffLimit',
        'job.ttlSecondsAfterFinished',
      ]);
    });

    it('checks CronJob settings', () => {
      const resource = {
        ...valid('CronJob'),
        schedule: 'every day',
        timeZone: 'Paris time',
        successfulJobsHistoryLimit: -1,
        failedJobsHistoryLimit: -1,
      };
      expect(paths(resource)).toEqual([
        'schedule',
        'timeZone',
        'successfulJobsHistoryLimit',
        'failedJobsHistoryLimit',
      ]);
    });
  });

  describe('Service', () => {
    const port = {
      name: 'http',
      port: 80,
      targetPort: 'http',
      protocol: 'TCP',
      nodePort: null,
    } as const;

    it('needs at least one port', () => {
      expect(paths({ ...valid('Service'), ports: [] })).toEqual(['ports']);
    });

    it('checks ports', () => {
      const resource = {
        ...valid('Service'),
        type: 'NodePort' as const,
        ports: [
          { ...port },
          { ...port, name: '', port: 0 },
          { ...port, name: 'web', port: 81, targetPort: '70000' },
          { ...port, name: 'tls', port: 443, targetPort: 'Not Valid' },
          { ...port, name: 'node', port: 8080, nodePort: 80 },
          { ...port, name: 'http', port: 80 },
        ],
      };
      expect(paths(resource)).toEqual([
        'ports.1',
        'ports.1',
        'ports.2',
        'ports.3',
        'ports.4',
        'ports.5',
        'ports.5',
      ]);
    });

    it('ignores node ports on a ClusterIP service', () => {
      expect(paths({ ...valid('Service'), ports: [{ ...port, nodePort: 80 }] })).toEqual([]);
    });
  });

  describe('Ingress', () => {
    const rule = {
      host: 'app.example.com',
      path: '/',
      pathType: 'Prefix',
      serviceName: 'web',
      servicePort: 80,
    } as const;

    it('needs at least one route', () => {
      expect(paths({ ...valid('Ingress'), rules: [] })).toEqual(['rules']);
    });

    it('checks routes', () => {
      const resource = {
        ...valid('Ingress'),
        ingressClassName: 'Not Valid',
        tls: { enabled: true, secretName: 'Bad_Secret' },
        rules: [
          { ...rule },
          { ...rule, host: '*.example.com' },
          { ...rule, host: 'bad host', path: 'no-slash', serviceName: '', servicePort: 0 },
          { ...rule },
        ],
      };
      expect(paths(resource)).toEqual([
        'rules.2',
        'rules.2',
        'rules.2',
        'rules.2',
        'rules.3',
        'ingressClassName',
        'tls.secretName',
      ]);
    });

    it('does not check the TLS secret when TLS is off', () => {
      const resource = { ...valid('Ingress'), tls: { enabled: false, secretName: 'Bad_Secret' } };
      expect(paths(resource)).toEqual([]);
    });
  });

  describe('NetworkPolicy', () => {
    it('must restrict at least one direction', () => {
      const resource = {
        ...valid('NetworkPolicy'),
        ingress: { mode: 'unrestricted' as const, rules: [] },
      };
      expect(paths(resource)).toEqual(['ingress.mode']);
    });

    it('checks rules of restricted directions', () => {
      const rule = {
        selector: [{ key: 'bad key', value: '' }],
        cidr: '10.0.0.0/33',
        port: 70000,
        protocol: 'TCP',
      } satisfies Partial<PolicyRule>;
      const resource = {
        ...valid('NetworkPolicy'),
        ingress: { mode: 'rules' as const, rules: [{ ...rule, peer: 'ipBlock' as const }] },
        // Not in "rules" mode, so stale rows are ignored.
        egress: { mode: 'deny' as const, rules: [{ ...rule, peer: 'pods' as const }] },
      };
      expect(paths(resource)).toEqual(['ingress.rules.0', 'ingress.rules.0']);

      const pods = {
        ...resource,
        ingress: {
          mode: 'rules' as const,
          rules: [{ ...rule, peer: 'pods' as const, port: null }],
        },
      };
      expect(paths(pods)).toEqual(['ingress.rules.0.selector.0']);
    });
  });

  describe('ConfigMap and Secret', () => {
    it('checks data keys', () => {
      const resource = {
        ...valid('ConfigMap'),
        data: [
          { key: 'app.properties', value: 'a=1' },
          { key: 'bad key', value: '' },
          { key: '', value: 'orphan' },
          { key: 'app.properties', value: 'again' },
        ],
      };
      expect(paths(resource)).toEqual(['data.1', 'data.2', 'data.3']);
    });

    it('enforces the 1 MiB limit', () => {
      const big = 'x'.repeat(150_000);
      const resource = {
        ...valid('ConfigMap'),
        data: Array.from({ length: 8 }, (_, index) => ({ key: `file-${index}`, value: big })),
      };
      expect(paths(resource)).toEqual(['data']);
    });

    it.each([
      ['kubernetes.io/tls', [{ key: 'tls.crt', value: 'cert' }], 'tls.key'],
      ['kubernetes.io/dockerconfigjson', [], '.dockerconfigjson'],
      ['kubernetes.io/basic-auth', [{ key: 'other', value: 'x' }], 'username'],
    ] as const)('requires the keys of a %s secret', (type, data, missing) => {
      const resource = { ...valid('Secret'), type, data: [...data] };
      expect(paths(resource)).toEqual(['data']);
      expect(messages(resource)).toContain(`"${missing}"`);
    });

    it('accepts typed secrets with their keys', () => {
      const resource = {
        ...valid('Secret'),
        type: 'kubernetes.io/tls' as const,
        data: [
          { key: 'tls.crt', value: 'cert' },
          { key: 'tls.key', value: 'key' },
        ],
      };
      expect(paths(resource)).toEqual([]);
    });
  });

  describe('storage, scaling and budgets', () => {
    it('checks a PersistentVolumeClaim', () => {
      const resource = {
        ...valid('PersistentVolumeClaim'),
        storage: '',
        accessModes: [],
        storageClassName: 'Not Valid',
      };
      expect(paths(resource)).toEqual(['storage', 'accessModes', 'storageClassName']);
    });

    it('checks a HorizontalPodAutoscaler', () => {
      const resource = {
        ...valid('HorizontalPodAutoscaler'),
        targetName: '',
        minReplicas: 0,
        maxReplicas: -1,
        cpuUtilization: null,
        memoryUtilization: 0,
      };
      expect(paths(resource)).toEqual([
        'targetName',
        'minReplicas',
        'maxReplicas',
        'maxReplicas',
        'memoryUtilization',
      ]);
      expect(
        paths({
          ...valid('HorizontalPodAutoscaler'),
          cpuUtilization: null,
          memoryUtilization: null,
        }),
      ).toEqual(['cpuUtilization']);
    });

    it.each(['1', '0', '50%', '100%'])('accepts %s as a disruption budget', (value) => {
      expect(paths({ ...valid('PodDisruptionBudget'), value })).toEqual([]);
    });

    it.each(['', 'half', '150%', '-1', '1.5'])('rejects %j as a disruption budget', (value) => {
      expect(paths({ ...valid('PodDisruptionBudget'), value })).toEqual(['value']);
    });
  });
});

describe('isCronSchedule', () => {
  it.each([
    '0 3 * * *',
    '*/5 * * * *',
    '0 9-17 * * MON-FRI',
    '0,30 * 1,15 * ?',
    '@daily',
    '@every 1h30m',
  ])('accepts %j', (schedule) => {
    expect(isCronSchedule(schedule)).toBe(true);
  });

  it.each(['', '* * * *', '* * * * * *', 'every day', '@sometimes', '*/x * * * *'])(
    'rejects %j',
    (schedule) => {
      expect(isCronSchedule(schedule)).toBe(false);
    },
  );
});

describe('isCidr', () => {
  it.each(['10.0.0.0/8', '0.0.0.0/0', '192.168.1.10/32', '::/0', 'fd00::/8', '2001:db8::1/128'])(
    'accepts %s',
    (cidr) => {
      expect(isCidr(cidr)).toBe(true);
    },
  );

  it.each(['', '10.0.0.0', '10.0.0.0/33', '256.0.0.0/8', 'example.com/24', 'fd00::/129'])(
    'rejects %j',
    (cidr) => {
      expect(isCidr(cidr)).toBe(false);
    },
  );
});
