import type { Kind } from './schema';

export const KIND_GROUPS = [
  'Workloads',
  'Networking',
  'Configuration & storage',
  'Scaling & resilience',
  'Cluster',
] as const;
export type KindGroup = (typeof KIND_GROUPS)[number];

export interface KindInfo {
  kind: Kind;
  apiVersion: string;
  group: KindGroup;
  summary: string;
  docs: string;
  /** Cluster-scoped kinds ignore the namespace field. */
  namespaced: boolean;
}

const DOCS = 'https://kubernetes.io/docs/concepts';

/**
 * Listed in the order `kubectl apply` should receive them: a namespace before
 * what lives in it, configuration before the workloads that mount it, and
 * policies last. The same order drives the sidebar, the combined YAML and the
 * generated kustomization.
 */
export const KIND_CATALOG: readonly KindInfo[] = [
  {
    kind: 'Namespace',
    apiVersion: 'v1',
    group: 'Cluster',
    summary: 'Isolated scope with a Pod Security Admission level.',
    docs: `${DOCS}/overview/working-with-objects/namespaces/`,
    namespaced: false,
  },
  {
    kind: 'ServiceAccount',
    apiVersion: 'v1',
    group: 'Cluster',
    summary: 'Identity for pods that call the Kubernetes API or a cloud provider.',
    docs: `${DOCS}/security/service-accounts/`,
    namespaced: true,
  },
  {
    kind: 'ConfigMap',
    apiVersion: 'v1',
    group: 'Configuration & storage',
    summary: 'Non-sensitive configuration as key-value pairs or files.',
    docs: `${DOCS}/configuration/configmap/`,
    namespaced: true,
  },
  {
    kind: 'Secret',
    apiVersion: 'v1',
    group: 'Configuration & storage',
    summary: 'Credentials, tokens and certificates.',
    docs: `${DOCS}/configuration/secret/`,
    namespaced: true,
  },
  {
    kind: 'PersistentVolumeClaim',
    apiVersion: 'v1',
    group: 'Configuration & storage',
    summary: 'Request for durable storage.',
    docs: `${DOCS}/storage/persistent-volumes/`,
    namespaced: true,
  },
  {
    kind: 'Deployment',
    apiVersion: 'apps/v1',
    group: 'Workloads',
    summary: 'Stateless application with rolling updates.',
    docs: `${DOCS}/workloads/controllers/deployment/`,
    namespaced: true,
  },
  {
    kind: 'StatefulSet',
    apiVersion: 'apps/v1',
    group: 'Workloads',
    summary: 'Stateful application with stable identity and storage.',
    docs: `${DOCS}/workloads/controllers/statefulset/`,
    namespaced: true,
  },
  {
    kind: 'DaemonSet',
    apiVersion: 'apps/v1',
    group: 'Workloads',
    summary: 'One pod on every node, for agents and collectors.',
    docs: `${DOCS}/workloads/controllers/daemonset/`,
    namespaced: true,
  },
  {
    kind: 'Job',
    apiVersion: 'batch/v1',
    group: 'Workloads',
    summary: 'Task that runs to completion.',
    docs: `${DOCS}/workloads/controllers/job/`,
    namespaced: true,
  },
  {
    kind: 'CronJob',
    apiVersion: 'batch/v1',
    group: 'Workloads',
    summary: 'Job that runs on a schedule.',
    docs: `${DOCS}/workloads/controllers/cron-jobs/`,
    namespaced: true,
  },
  {
    kind: 'Service',
    apiVersion: 'v1',
    group: 'Networking',
    summary: 'Stable address and load balancing for a set of pods.',
    docs: `${DOCS}/services-networking/service/`,
    namespaced: true,
  },
  {
    kind: 'Ingress',
    apiVersion: 'networking.k8s.io/v1',
    group: 'Networking',
    summary: 'HTTP(S) routing from outside the cluster to services.',
    docs: `${DOCS}/services-networking/ingress/`,
    namespaced: true,
  },
  {
    kind: 'HorizontalPodAutoscaler',
    apiVersion: 'autoscaling/v2',
    group: 'Scaling & resilience',
    summary: 'Scales replicas on CPU or memory utilisation.',
    docs: 'https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/',
    namespaced: true,
  },
  {
    kind: 'PodDisruptionBudget',
    apiVersion: 'policy/v1',
    group: 'Scaling & resilience',
    summary: 'Keeps enough pods running during node maintenance.',
    docs: 'https://kubernetes.io/docs/tasks/run-application/configure-pdb/',
    namespaced: true,
  },
  {
    kind: 'NetworkPolicy',
    apiVersion: 'networking.k8s.io/v1',
    group: 'Networking',
    summary: 'Firewall rules for traffic to and from pods.',
    docs: `${DOCS}/services-networking/network-policies/`,
    namespaced: true,
  },
];

const BY_KIND = new Map(KIND_CATALOG.map((info, index) => [info.kind, { info, index }]));

export function kindInfo(kind: Kind): KindInfo {
  const entry = BY_KIND.get(kind);
  if (!entry) throw new Error(`Unknown kind: ${kind}`);
  return entry.info;
}

/** Position of a kind in apply order. */
export function kindOrder(kind: Kind): number {
  return BY_KIND.get(kind)?.index ?? KIND_CATALOG.length;
}

/** Stable sort into apply order; resources of the same kind keep their relative order. */
export function inApplyOrder<T extends { kind: Kind }>(resources: readonly T[]): T[] {
  return [...resources].sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind));
}
