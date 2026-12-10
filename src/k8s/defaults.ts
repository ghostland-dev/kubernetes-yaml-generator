import type { Kind, PodModel, Probe, Resource, ResourceOf, SecuritySettings } from './schema';

/** Label every workload sets on its pods and selects them by. */
export const NAME_LABEL = 'app.kubernetes.io/name';

/**
 * The settings required by the "restricted" Pod Security Standard, plus a
 * read-only root filesystem and no API token. New workloads start from here so
 * that weakening the posture is a decision rather than an oversight.
 */
export const HARDENED_SECURITY: SecuritySettings = {
  runAsNonRoot: true,
  runAsUser: null,
  fsGroup: null,
  readOnlyRootFilesystem: true,
  allowPrivilegeEscalation: false,
  dropAllCapabilities: true,
  seccompRuntimeDefault: true,
  automountServiceAccountToken: false,
};

export function newId(): string {
  // randomUUID needs a secure context, which a self-hosted plain-HTTP install is not.
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function probe(path: string): Probe {
  return {
    enabled: false,
    type: 'http',
    path,
    port: 8080,
    initialDelaySeconds: 5,
    periodSeconds: 10,
  };
}

export function defaultPod(overrides: Partial<PodModel> = {}): PodModel {
  return {
    image: '',
    imagePullPolicy: '',
    imagePullSecret: '',
    command: '',
    args: '',
    ports: [{ name: 'http', containerPort: 8080, protocol: 'TCP' }],
    env: [],
    envFrom: [],
    resources: { cpuRequest: '100m', memoryRequest: '128Mi', cpuLimit: '', memoryLimit: '256Mi' },
    livenessProbe: probe('/healthz'),
    readinessProbe: probe('/readyz'),
    volumes: [],
    serviceAccountName: '',
    security: { ...HARDENED_SECURITY },
    ...overrides,
  };
}

export interface Seed {
  name?: string;
  namespace?: string;
}

/** A new resource of the given kind with safe, minimal defaults. */
export function createResource<K extends Kind>(kind: K, seed?: Seed): ResourceOf<K>;
export function createResource(kind: Kind, seed: Seed = {}): Resource {
  const name = seed.name ?? 'app';
  const meta = {
    id: newId(),
    name,
    namespace: seed.namespace ?? 'default',
    labels: [],
    annotations: [],
  };
  const selector = [{ key: NAME_LABEL, value: name }];
  const jobSettings = {
    completions: 1,
    parallelism: 1,
    backoffLimit: 3,
    ttlSecondsAfterFinished: 86_400,
    restartPolicy: 'Never' as const,
  };

  switch (kind) {
    case 'Deployment':
      return { kind, ...meta, replicas: 2, strategy: 'RollingUpdate', pod: defaultPod() };
    case 'StatefulSet':
      return {
        kind,
        ...meta,
        replicas: 1,
        serviceName: name,
        volumeClaims: [{ name: 'data', mountPath: '/data', size: '10Gi', storageClassName: '' }],
        pod: defaultPod(),
      };
    case 'DaemonSet':
      return { kind, ...meta, pod: defaultPod() };
    case 'Job':
      return { kind, ...meta, job: jobSettings, pod: defaultPod({ ports: [] }) };
    case 'CronJob':
      return {
        kind,
        ...meta,
        schedule: '0 3 * * *',
        timeZone: '',
        concurrencyPolicy: 'Forbid',
        suspend: false,
        successfulJobsHistoryLimit: 3,
        failedJobsHistoryLimit: 1,
        job: jobSettings,
        pod: defaultPod({ ports: [] }),
      };
    case 'Service':
      return {
        kind,
        ...meta,
        type: 'ClusterIP',
        headless: false,
        selector,
        ports: [{ name: 'http', port: 80, targetPort: 'http', protocol: 'TCP', nodePort: null }],
      };
    case 'Ingress':
      return {
        kind,
        ...meta,
        ingressClassName: 'nginx',
        rules: [
          {
            host: 'app.example.com',
            path: '/',
            pathType: 'Prefix',
            serviceName: name,
            servicePort: 80,
          },
        ],
        tls: { enabled: true, secretName: `${name}-tls` },
      };
    case 'NetworkPolicy':
      return {
        kind,
        ...meta,
        podSelector: selector,
        ingress: { mode: 'deny', rules: [] },
        egress: { mode: 'unrestricted', rules: [] },
        allowDnsEgress: true,
      };
    case 'ConfigMap':
      return { kind, ...meta, data: [{ key: 'LOG_LEVEL', value: 'info' }], immutable: false };
    case 'Secret':
      return {
        kind,
        ...meta,
        type: 'Opaque',
        encoding: 'stringData',
        data: [{ key: 'password', value: '' }],
        immutable: false,
      };
    case 'PersistentVolumeClaim':
      return {
        kind,
        ...meta,
        accessModes: ['ReadWriteOnce'],
        storage: '10Gi',
        storageClassName: '',
        volumeMode: 'Filesystem',
      };
    case 'HorizontalPodAutoscaler':
      return {
        kind,
        ...meta,
        targetKind: 'Deployment',
        targetName: name,
        minReplicas: 2,
        maxReplicas: 6,
        cpuUtilization: 70,
        memoryUtilization: null,
      };
    case 'PodDisruptionBudget':
      return { kind, ...meta, selector, mode: 'maxUnavailable', value: '1' };
    case 'ServiceAccount':
      return { kind, ...meta, automountServiceAccountToken: false };
    case 'Namespace':
      return { kind, ...meta, podSecurity: 'restricted' };
  }
}
