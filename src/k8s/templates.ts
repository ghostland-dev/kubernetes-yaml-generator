import { createResource, defaultPod, NAME_LABEL, type Seed } from './defaults';
import type { Kind, Pair, PodModel, Probe, Resource, ResourceOf } from './schema';

/**
 * Ready-made stacks. Each one is a complete, coherent set of resources that
 * passes validation and the security review, so it works as a starting point
 * and as a worked example of how the kinds fit together.
 */

export interface Template {
  id: string;
  name: string;
  summary: string;
  build: () => Resource[];
}

function make<K extends Kind>(
  kind: K,
  seed: Seed,
  patch: Partial<Omit<ResourceOf<K>, 'kind' | 'id'>> = {},
): ResourceOf<K> {
  return { ...createResource(kind, seed), ...patch };
}

const partOf = (stack: string): Pair[] => [{ key: 'app.kubernetes.io/part-of', value: stack }];
const named = (name: string): Pair[] => [{ key: NAME_LABEL, value: name }];
const namespaceIs = (name: string): Pair[] => [{ key: 'kubernetes.io/metadata.name', value: name }];

function httpProbe(path: string, port: number): Probe {
  return { enabled: true, type: 'http', path, port, initialDelaySeconds: 5, periodSeconds: 10 };
}

function tcpProbe(port: number): Probe {
  return {
    enabled: true,
    type: 'tcp',
    path: '/',
    port,
    initialDelaySeconds: 10,
    periodSeconds: 10,
  };
}

function pod(overrides: Partial<PodModel>, security: Partial<PodModel['security']> = {}): PodModel {
  const base = defaultPod(overrides);
  return { ...base, security: { ...base.security, ...security } };
}

const scratch = (name: string, mountPath: string) => ({
  name,
  mountPath,
  type: 'emptyDir' as const,
  source: '',
  readOnly: false,
});

export interface WebStackOptions {
  name: string;
  namespace: string;
  image: string;
  host: string;
  /** Numeric user the image runs as; needed because `runAsNonRoot` cannot verify a named user. */
  runAsUser: number;
  probePath: string;
  /** Namespace of the ingress controller, the only source allowed to reach the pods. */
  ingressNamespace: string;
}

/**
 * A stateless HTTP service exposed through an ingress: the shape of most web
 * front ends. Also used to generate this project's own deployment manifests.
 */
export function webStack(options: WebStackOptions): Resource[] {
  const { name, namespace } = options;
  const seed = { name, namespace };
  const labels = partOf(name);

  return [
    make('Namespace', { name: namespace }, { labels }),
    make('Deployment', seed, {
      labels,
      replicas: 2,
      pod: pod(
        {
          image: options.image,
          livenessProbe: httpProbe(options.probePath, 8080),
          readinessProbe: httpProbe(options.probePath, 8080),
          resources: {
            cpuRequest: '50m',
            memoryRequest: '64Mi',
            cpuLimit: '',
            memoryLimit: '128Mi',
          },
          // nginx keeps its pid file and temporary uploads here.
          volumes: [scratch('tmp', '/tmp')],
        },
        { runAsUser: options.runAsUser },
      ),
    }),
    make('Service', seed, { labels }),
    make('Ingress', seed, {
      labels,
      rules: [
        { host: options.host, path: '/', pathType: 'Prefix', serviceName: name, servicePort: 80 },
      ],
      tls: { enabled: true, secretName: `${name}-tls` },
    }),
    make('HorizontalPodAutoscaler', seed, { labels, minReplicas: 2, maxReplicas: 6 }),
    make('PodDisruptionBudget', seed, { labels }),
    make('NetworkPolicy', seed, {
      labels,
      ingress: {
        mode: 'rules',
        rules: [
          {
            peer: 'namespaces',
            selector: namespaceIs(options.ingressNamespace),
            cidr: '',
            port: 8080,
            protocol: 'TCP',
          },
        ],
      },
      // A static site calls nothing; even DNS stays closed.
      egress: { mode: 'deny', rules: [] },
      allowDnsEgress: false,
    }),
  ];
}

function apiStack(): Resource[] {
  const seed = { name: 'api', namespace: 'api' };
  const labels = partOf('api');

  return [
    make('Namespace', { name: 'api' }, { labels }),
    make('ServiceAccount', seed, { labels }),
    make(
      'ConfigMap',
      { ...seed, name: 'api-config' },
      {
        labels,
        data: [
          { key: 'LOG_LEVEL', value: 'info' },
          { key: 'HTTP_PORT', value: '8080' },
        ],
      },
    ),
    make(
      'Secret',
      { ...seed, name: 'api-secrets' },
      {
        labels,
        data: [
          { key: 'DATABASE_URL', value: 'postgres://app:change-me@postgres.database.svc:5432/app' },
        ],
      },
    ),
    make('Deployment', seed, {
      labels,
      replicas: 3,
      pod: pod(
        {
          image: 'ghcr.io/example/api:1.4.2',
          serviceAccountName: 'api',
          envFrom: [{ source: 'configMap', name: 'api-config' }],
          env: [
            {
              name: 'DATABASE_URL',
              source: 'secret',
              value: '',
              refName: 'api-secrets',
              refKey: 'DATABASE_URL',
            },
          ],
          livenessProbe: httpProbe('/healthz', 8080),
          readinessProbe: httpProbe('/readyz', 8080),
          resources: {
            cpuRequest: '250m',
            memoryRequest: '256Mi',
            cpuLimit: '',
            memoryLimit: '512Mi',
          },
          volumes: [scratch('tmp', '/tmp')],
        },
        { runAsUser: 10001 },
      ),
    }),
    make('Service', seed, { labels }),
    make('HorizontalPodAutoscaler', seed, { labels, minReplicas: 3, maxReplicas: 10 }),
    make('PodDisruptionBudget', seed, { labels }),
    make('NetworkPolicy', seed, {
      labels,
      ingress: {
        mode: 'rules',
        // An empty pod selector is "every pod in this namespace".
        rules: [{ peer: 'pods', selector: [], cidr: '', port: 8080, protocol: 'TCP' }],
      },
      egress: {
        mode: 'rules',
        rules: [
          {
            peer: 'namespaces',
            selector: namespaceIs('database'),
            cidr: '',
            port: 5432,
            protocol: 'TCP',
          },
        ],
      },
      allowDnsEgress: true,
    }),
  ];
}

function postgresStack(): Resource[] {
  const seed = { name: 'postgres', namespace: 'database' };
  const labels = partOf('postgres');

  return [
    make('Namespace', { name: 'database' }, { labels }),
    make(
      'Secret',
      { ...seed, name: 'postgres-credentials' },
      {
        labels,
        data: [{ key: 'POSTGRES_PASSWORD', value: 'change-me' }],
      },
    ),
    make('StatefulSet', seed, {
      labels,
      replicas: 1,
      serviceName: 'postgres',
      volumeClaims: [
        { name: 'data', mountPath: '/var/lib/postgresql/data', size: '20Gi', storageClassName: '' },
      ],
      pod: pod(
        {
          image: 'postgres:17.2-alpine',
          ports: [{ name: 'postgres', containerPort: 5432, protocol: 'TCP' }],
          env: [
            { name: 'POSTGRES_DB', source: 'value', value: 'app', refName: '', refKey: '' },
            { name: 'POSTGRES_USER', source: 'value', value: 'app', refName: '', refKey: '' },
            {
              name: 'POSTGRES_PASSWORD',
              source: 'secret',
              value: '',
              refName: 'postgres-credentials',
              refKey: 'POSTGRES_PASSWORD',
            },
            // A sub-directory, because the volume root holds lost+found on most storage classes.
            {
              name: 'PGDATA',
              source: 'value',
              value: '/var/lib/postgresql/data/pgdata',
              refName: '',
              refKey: '',
            },
          ],
          livenessProbe: tcpProbe(5432),
          readinessProbe: tcpProbe(5432),
          resources: {
            cpuRequest: '250m',
            memoryRequest: '512Mi',
            cpuLimit: '',
            memoryLimit: '1Gi',
          },
          volumes: [scratch('run', '/var/run/postgresql'), scratch('tmp', '/tmp')],
        },
        // The postgres user of the alpine image.
        { runAsUser: 70, fsGroup: 70 },
      ),
    }),
    make('Service', seed, {
      labels,
      headless: true,
      ports: [
        { name: 'postgres', port: 5432, targetPort: 'postgres', protocol: 'TCP', nodePort: null },
      ],
    }),
    make('NetworkPolicy', seed, {
      labels,
      ingress: {
        mode: 'rules',
        rules: [
          {
            peer: 'namespaces',
            selector: namespaceIs('api'),
            cidr: '',
            port: 5432,
            protocol: 'TCP',
          },
        ],
      },
      egress: { mode: 'deny', rules: [] },
      allowDnsEgress: false,
    }),
  ];
}

function backupStack(): Resource[] {
  const seed = { name: 'db-backup', namespace: 'database' };
  const labels = partOf('db-backup');

  return [
    make(
      'Secret',
      { ...seed, name: 'db-backup-credentials' },
      {
        labels,
        data: [
          { key: 'DATABASE_URL', value: 'postgres://app:change-me@postgres.database.svc:5432/app' },
        ],
      },
    ),
    make('PersistentVolumeClaim', seed, { labels, storage: '50Gi' }),
    make('CronJob', seed, {
      labels,
      schedule: '0 2 * * *',
      timeZone: 'Etc/UTC',
      pod: pod(
        {
          image: 'postgres:17.2-alpine',
          command: `sh -c 'pg_dump "$DATABASE_URL" | gzip > "/backup/$(date +%F).sql.gz"'`,
          ports: [],
          env: [
            {
              name: 'DATABASE_URL',
              source: 'secret',
              value: '',
              refName: 'db-backup-credentials',
              refKey: 'DATABASE_URL',
            },
          ],
          resources: {
            cpuRequest: '100m',
            memoryRequest: '128Mi',
            cpuLimit: '',
            memoryLimit: '512Mi',
          },
          volumes: [
            {
              name: 'backup',
              mountPath: '/backup',
              type: 'persistentVolumeClaim',
              source: 'db-backup',
              readOnly: false,
            },
            scratch('tmp', '/tmp'),
          ],
        },
        { runAsUser: 70, fsGroup: 70 },
      ),
    }),
  ];
}

function migrationJob(): Resource[] {
  return [
    make(
      'Job',
      { name: 'db-migrate', namespace: 'api' },
      {
        labels: partOf('api'),
        job: {
          completions: 1,
          parallelism: 1,
          // A failed migration needs a human, not a retry loop.
          backoffLimit: 0,
          ttlSecondsAfterFinished: 3600,
          restartPolicy: 'Never',
        },
        pod: pod(
          {
            image: 'ghcr.io/example/api:1.4.2',
            args: 'migrate up',
            ports: [],
            env: [
              {
                name: 'DATABASE_URL',
                source: 'secret',
                value: '',
                refName: 'api-secrets',
                refKey: 'DATABASE_URL',
              },
            ],
          },
          { runAsUser: 10001 },
        ),
      },
    ),
  ];
}

function nodeAgent(): Resource[] {
  const seed = { name: 'node-exporter', namespace: 'monitoring' };
  const labels = partOf('monitoring');

  return [
    make('Namespace', { name: 'monitoring' }, { labels }),
    make('DaemonSet', seed, {
      labels,
      pod: pod(
        {
          image: 'quay.io/prometheus/node-exporter:v1.8.2',
          ports: [{ name: 'metrics', containerPort: 9100, protocol: 'TCP' }],
          livenessProbe: httpProbe('/', 9100),
          readinessProbe: httpProbe('/', 9100),
          resources: {
            cpuRequest: '50m',
            memoryRequest: '32Mi',
            cpuLimit: '',
            memoryLimit: '64Mi',
          },
        },
        { runAsUser: 65534 },
      ),
    }),
    make('NetworkPolicy', seed, {
      labels,
      ingress: {
        mode: 'rules',
        rules: [
          { peer: 'pods', selector: named('prometheus'), cidr: '', port: 9100, protocol: 'TCP' },
        ],
      },
      egress: { mode: 'deny', rules: [] },
      allowDnsEgress: false,
    }),
  ];
}

function namespaceBaseline(): Resource[] {
  return [
    make('Namespace', { name: 'team-a' }),
    make(
      'NetworkPolicy',
      { name: 'default-deny', namespace: 'team-a' },
      {
        podSelector: [],
        ingress: { mode: 'deny', rules: [] },
        egress: { mode: 'deny', rules: [] },
        allowDnsEgress: true,
      },
    ),
  ];
}

export const TEMPLATES: readonly Template[] = [
  {
    id: 'web-application',
    name: 'Web application',
    summary: 'Stateless HTTP service behind a TLS ingress, autoscaled and locked down.',
    build: () =>
      webStack({
        name: 'web',
        namespace: 'web',
        image: 'nginxinc/nginx-unprivileged:1.30-alpine',
        host: 'web.example.com',
        runAsUser: 101,
        probePath: '/',
        ingressNamespace: 'ingress-nginx',
      }),
  },
  {
    id: 'api-service',
    name: 'API with configuration',
    summary: 'Deployment wired to a ConfigMap, a Secret and its own service account.',
    build: apiStack,
  },
  {
    id: 'postgresql',
    name: 'PostgreSQL',
    summary: 'Single-node database with persistent storage, reachable only from the API.',
    build: postgresStack,
  },
  {
    id: 'scheduled-backup',
    name: 'Scheduled backup',
    summary: 'Nightly CronJob that dumps a database to a persistent volume.',
    build: backupStack,
  },
  {
    id: 'migration-job',
    name: 'Migration job',
    summary: 'One-off Job that runs to completion and cleans up after itself.',
    build: migrationJob,
  },
  {
    id: 'node-agent',
    name: 'Node agent',
    summary: 'DaemonSet running a metrics exporter on every node, without host access.',
    build: nodeAgent,
  },
  {
    id: 'hardened-namespace',
    name: 'Hardened namespace',
    summary: 'Restricted pod security and a default-deny network policy.',
    build: namespaceBaseline,
  },
];

/** The stack this project is deployed with; kept in sync with `deploy/kubernetes` by a test. */
export function selfHostingStack(version: string): Resource[] {
  return webStack({
    name: 'k8s-yaml-generator',
    namespace: 'k8s-yaml-generator',
    image: `ghcr.io/ghostland-dev/kubernetes-yaml-generator:${version}`,
    host: 'k8s-yaml-generator.example.com',
    runAsUser: 101,
    probePath: '/healthz',
    ingressNamespace: 'ingress-nginx',
  });
}
