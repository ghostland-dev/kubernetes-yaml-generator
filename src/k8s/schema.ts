import { z } from 'zod';

/**
 * Editable models for every supported resource.
 *
 * These are deliberately flatter than the Kubernetes API objects they produce:
 * they describe what a form can hold, including half-typed input. Turning a
 * model into an API object is the job of `manifest/`, and judging whether the
 * input is acceptable is the job of `validate.ts`.
 *
 * The schemas double as the trust boundary for anything that does not come
 * from the form itself (shared links, localStorage), hence the size limits.
 */

const text = z.string().max(1024);
const longText = z.string().max(200_000);
const int = z.number().int();
const optionalInt = int.nullable();
const list = <T extends z.ZodType>(item: T) => z.array(item).max(200);

const pair = z.object({ key: text, value: text });
const dataEntry = z.object({ key: text, value: longText });

export const PROTOCOLS = ['TCP', 'UDP', 'SCTP'] as const;
const protocol = z.enum(PROTOCOLS);

const containerPort = z.object({ name: text, containerPort: int, protocol });

export const ENV_SOURCES = ['value', 'secret', 'configMap'] as const;
const envVar = z.object({
  name: text,
  source: z.enum(ENV_SOURCES),
  /** Literal value, used when `source` is `value`. */
  value: longText,
  /** Secret or ConfigMap name and key, used otherwise. */
  refName: text,
  refKey: text,
});

export const ENV_FROM_SOURCES = ['configMap', 'secret'] as const;
const envFrom = z.object({ source: z.enum(ENV_FROM_SOURCES), name: text });

export const PROBE_TYPES = ['http', 'tcp'] as const;
const probe = z.object({
  enabled: z.boolean(),
  type: z.enum(PROBE_TYPES),
  path: text,
  port: int,
  initialDelaySeconds: int,
  periodSeconds: int,
});

export const VOLUME_TYPES = ['emptyDir', 'configMap', 'secret', 'persistentVolumeClaim'] as const;
const volume = z.object({
  name: text,
  mountPath: text,
  type: z.enum(VOLUME_TYPES),
  /** Name of the ConfigMap, Secret or claim; unused for `emptyDir`. */
  source: text,
  readOnly: z.boolean(),
});

const resources = z.object({
  cpuRequest: text,
  memoryRequest: text,
  cpuLimit: text,
  memoryLimit: text,
});

const security = z.object({
  runAsNonRoot: z.boolean(),
  runAsUser: optionalInt,
  fsGroup: optionalInt,
  readOnlyRootFilesystem: z.boolean(),
  allowPrivilegeEscalation: z.boolean(),
  dropAllCapabilities: z.boolean(),
  seccompRuntimeDefault: z.boolean(),
  automountServiceAccountToken: z.boolean(),
});

export const IMAGE_PULL_POLICIES = ['', 'Always', 'IfNotPresent', 'Never'] as const;

/** A pod running a single container, which covers the vast majority of workloads. */
const pod = z.object({
  image: text,
  imagePullPolicy: z.enum(IMAGE_PULL_POLICIES),
  imagePullSecret: text,
  /** Shell-style strings, split into argv by `splitArgs`. */
  command: text,
  args: text,
  ports: list(containerPort),
  env: list(envVar),
  envFrom: list(envFrom),
  resources,
  livenessProbe: probe,
  readinessProbe: probe,
  volumes: list(volume),
  serviceAccountName: text,
  security,
});

const meta = {
  id: text,
  name: text,
  namespace: text,
  labels: list(pair),
  annotations: list(pair),
};

export const DEPLOYMENT_STRATEGIES = ['RollingUpdate', 'Recreate'] as const;
const deployment = z.object({
  kind: z.literal('Deployment'),
  ...meta,
  replicas: int,
  strategy: z.enum(DEPLOYMENT_STRATEGIES),
  pod,
});

const volumeClaim = z.object({
  name: text,
  mountPath: text,
  size: text,
  storageClassName: text,
});
const statefulSet = z.object({
  kind: z.literal('StatefulSet'),
  ...meta,
  replicas: int,
  serviceName: text,
  volumeClaims: list(volumeClaim),
  pod,
});

const daemonSet = z.object({ kind: z.literal('DaemonSet'), ...meta, pod });

export const RESTART_POLICIES = ['Never', 'OnFailure'] as const;
const jobSpec = z.object({
  completions: int,
  parallelism: int,
  backoffLimit: int,
  ttlSecondsAfterFinished: optionalInt,
  restartPolicy: z.enum(RESTART_POLICIES),
});
const job = z.object({ kind: z.literal('Job'), ...meta, job: jobSpec, pod });

export const CONCURRENCY_POLICIES = ['Allow', 'Forbid', 'Replace'] as const;
const cronJob = z.object({
  kind: z.literal('CronJob'),
  ...meta,
  schedule: text,
  timeZone: text,
  concurrencyPolicy: z.enum(CONCURRENCY_POLICIES),
  suspend: z.boolean(),
  successfulJobsHistoryLimit: int,
  failedJobsHistoryLimit: int,
  job: jobSpec,
  pod,
});

export const SERVICE_TYPES = ['ClusterIP', 'NodePort', 'LoadBalancer'] as const;
const servicePort = z.object({
  name: text,
  port: int,
  /** A port number or the name of a container port. */
  targetPort: text,
  protocol,
  nodePort: optionalInt,
});
const service = z.object({
  kind: z.literal('Service'),
  ...meta,
  type: z.enum(SERVICE_TYPES),
  headless: z.boolean(),
  selector: list(pair),
  ports: list(servicePort),
});

export const PATH_TYPES = ['Prefix', 'Exact', 'ImplementationSpecific'] as const;
const ingressRule = z.object({
  host: text,
  path: text,
  pathType: z.enum(PATH_TYPES),
  serviceName: text,
  servicePort: int,
});
const ingress = z.object({
  kind: z.literal('Ingress'),
  ...meta,
  ingressClassName: text,
  rules: list(ingressRule),
  tls: z.object({ enabled: z.boolean(), secretName: text }),
});

export const POLICY_MODES = ['unrestricted', 'deny', 'rules'] as const;
export const POLICY_PEERS = ['any', 'pods', 'namespaces', 'ipBlock'] as const;
const policyRule = z.object({
  peer: z.enum(POLICY_PEERS),
  /** Label selector for `pods` and `namespaces` peers. */
  selector: list(pair),
  /** CIDR for `ipBlock` peers. */
  cidr: text,
  port: optionalInt,
  protocol,
});
const policyDirection = z.object({ mode: z.enum(POLICY_MODES), rules: list(policyRule) });
const networkPolicy = z.object({
  kind: z.literal('NetworkPolicy'),
  ...meta,
  podSelector: list(pair),
  ingress: policyDirection,
  egress: policyDirection,
  /** Keeps cluster DNS reachable when egress is restricted. */
  allowDnsEgress: z.boolean(),
});

const configMap = z.object({
  kind: z.literal('ConfigMap'),
  ...meta,
  data: list(dataEntry),
  immutable: z.boolean(),
});

export const SECRET_TYPES = [
  'Opaque',
  'kubernetes.io/tls',
  'kubernetes.io/dockerconfigjson',
  'kubernetes.io/basic-auth',
] as const;
export const SECRET_ENCODINGS = ['stringData', 'base64'] as const;
const secret = z.object({
  kind: z.literal('Secret'),
  ...meta,
  type: z.enum(SECRET_TYPES),
  encoding: z.enum(SECRET_ENCODINGS),
  data: list(dataEntry),
  immutable: z.boolean(),
});

export const ACCESS_MODES = [
  'ReadWriteOnce',
  'ReadOnlyMany',
  'ReadWriteMany',
  'ReadWriteOncePod',
] as const;
export const VOLUME_MODES = ['Filesystem', 'Block'] as const;
const persistentVolumeClaim = z.object({
  kind: z.literal('PersistentVolumeClaim'),
  ...meta,
  accessModes: z.array(z.enum(ACCESS_MODES)).max(ACCESS_MODES.length),
  storage: text,
  storageClassName: text,
  volumeMode: z.enum(VOLUME_MODES),
});

export const SCALE_TARGET_KINDS = ['Deployment', 'StatefulSet'] as const;
const horizontalPodAutoscaler = z.object({
  kind: z.literal('HorizontalPodAutoscaler'),
  ...meta,
  targetKind: z.enum(SCALE_TARGET_KINDS),
  targetName: text,
  minReplicas: int,
  maxReplicas: int,
  cpuUtilization: optionalInt,
  memoryUtilization: optionalInt,
});

export const BUDGET_MODES = ['minAvailable', 'maxUnavailable'] as const;
const podDisruptionBudget = z.object({
  kind: z.literal('PodDisruptionBudget'),
  ...meta,
  selector: list(pair),
  mode: z.enum(BUDGET_MODES),
  /** An absolute number of pods or a percentage such as `50%`. */
  value: text,
});

const serviceAccount = z.object({
  kind: z.literal('ServiceAccount'),
  ...meta,
  automountServiceAccountToken: z.boolean(),
});

export const POD_SECURITY_LEVELS = ['', 'privileged', 'baseline', 'restricted'] as const;
const namespace = z.object({
  kind: z.literal('Namespace'),
  ...meta,
  /** Pod Security Admission level; empty leaves the namespace unlabelled. */
  podSecurity: z.enum(POD_SECURITY_LEVELS),
});

export const resourceSchema = z.discriminatedUnion('kind', [
  deployment,
  statefulSet,
  daemonSet,
  job,
  cronJob,
  service,
  ingress,
  networkPolicy,
  configMap,
  secret,
  persistentVolumeClaim,
  horizontalPodAutoscaler,
  podDisruptionBudget,
  serviceAccount,
  namespace,
]);

export const resourcesSchema = z.array(resourceSchema).max(100);

export type Resource = z.infer<typeof resourceSchema>;
export type Kind = Resource['kind'];
export type ResourceOf<K extends Kind> = Extract<Resource, { kind: K }>;

export type Pair = z.infer<typeof pair>;
export type DataEntry = z.infer<typeof dataEntry>;
export type Protocol = z.infer<typeof protocol>;
export type ContainerPort = z.infer<typeof containerPort>;
export type EnvVar = z.infer<typeof envVar>;
export type EnvFrom = z.infer<typeof envFrom>;
export type Probe = z.infer<typeof probe>;
export type Volume = z.infer<typeof volume>;
export type VolumeClaim = z.infer<typeof volumeClaim>;
export type ResourceRequirements = z.infer<typeof resources>;
export type SecuritySettings = z.infer<typeof security>;
export type PodModel = z.infer<typeof pod>;
export type JobSettings = z.infer<typeof jobSpec>;
export type ServicePort = z.infer<typeof servicePort>;
export type IngressRule = z.infer<typeof ingressRule>;
export type PolicyRule = z.infer<typeof policyRule>;
export type PolicyDirection = z.infer<typeof policyDirection>;

export type Workload = ResourceOf<'Deployment' | 'StatefulSet' | 'DaemonSet' | 'Job' | 'CronJob'>;

export function isWorkload(resource: Resource): resource is Workload {
  return 'pod' in resource;
}
