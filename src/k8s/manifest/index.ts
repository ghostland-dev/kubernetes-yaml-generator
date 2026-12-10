import { NAME_LABEL } from '../defaults';
import { kindInfo } from '../kinds';
import type {
  JobSettings,
  Pair,
  PolicyDirection,
  PolicyRule,
  Resource,
  ResourceOf,
  Workload,
} from '../schema';
import { podLabels, toBase64, toRecord } from '../util';
import { defined, nonEmpty, podSpec } from './pod';

/** A Kubernetes API object, ready to be serialised. */
export type Manifest = Record<string, unknown>;

function record(pairs: readonly Pair[]): Record<string, string> | undefined {
  const result = toRecord(pairs);
  return Object.keys(result).length > 0 ? result : undefined;
}

function metadata(resource: Resource, labels = record(resource.labels)) {
  return {
    name: resource.name,
    namespace: kindInfo(resource.kind).namespaced ? resource.namespace : undefined,
    labels,
    annotations: record(resource.annotations),
  };
}

function selector(workload: Workload) {
  return { matchLabels: { [NAME_LABEL]: workload.name } };
}

function podTemplate(
  workload: Workload,
  options: { restartPolicy?: string; claims?: ResourceOf<'StatefulSet'>['volumeClaims'] } = {},
) {
  return {
    metadata: { labels: podLabels(workload) },
    spec: podSpec(workload.pod, { name: workload.name, ...options }),
  };
}

function jobSpec(workload: ResourceOf<'Job' | 'CronJob'>, settings: JobSettings) {
  return {
    completions: settings.completions,
    parallelism: settings.parallelism,
    backoffLimit: settings.backoffLimit,
    ttlSecondsAfterFinished: settings.ttlSecondsAfterFinished ?? undefined,
    template: podTemplate(workload, { restartPolicy: settings.restartPolicy }),
  };
}

function policyPeer(rule: PolicyRule) {
  switch (rule.peer) {
    case 'any':
      return undefined;
    case 'pods':
      return [{ podSelector: { matchLabels: toRecord(rule.selector) } }];
    case 'namespaces':
      return [{ namespaceSelector: { matchLabels: toRecord(rule.selector) } }];
    case 'ipBlock':
      return [{ ipBlock: { cidr: rule.cidr } }];
  }
}

function policyRules(direction: PolicyDirection, peerKey: 'from' | 'to') {
  return direction.rules.map((rule) => ({
    [peerKey]: policyPeer(rule),
    ports: rule.port === null ? undefined : [{ protocol: rule.protocol, port: rule.port }],
  }));
}

const DNS_EGRESS = {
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
};

/** A number where the input is numeric, so `targetPort: 8080` is not emitted as a port name. */
function intOrString(value: string): number | string {
  return /^\d+$/.test(value) ? Number(value) : value;
}

function spec(resource: Resource): Manifest {
  switch (resource.kind) {
    case 'Deployment':
      return {
        spec: {
          replicas: resource.replicas,
          strategy: resource.strategy === 'Recreate' ? { type: 'Recreate' } : undefined,
          selector: selector(resource),
          template: podTemplate(resource),
        },
      };

    case 'StatefulSet':
      return {
        spec: {
          serviceName: resource.serviceName,
          replicas: resource.replicas,
          selector: selector(resource),
          template: podTemplate(resource, { claims: resource.volumeClaims }),
          volumeClaimTemplates: nonEmpty(
            resource.volumeClaims.map((claim) => ({
              metadata: { name: claim.name },
              spec: {
                accessModes: ['ReadWriteOnce'],
                storageClassName: claim.storageClassName || undefined,
                resources: { requests: { storage: claim.size } },
              },
            })),
          ),
        },
      };

    case 'DaemonSet':
      return { spec: { selector: selector(resource), template: podTemplate(resource) } };

    case 'Job':
      return { spec: jobSpec(resource, resource.job) };

    case 'CronJob':
      return {
        spec: {
          schedule: resource.schedule,
          timeZone: resource.timeZone || undefined,
          concurrencyPolicy: resource.concurrencyPolicy,
          suspend: resource.suspend ? true : undefined,
          successfulJobsHistoryLimit: resource.successfulJobsHistoryLimit,
          failedJobsHistoryLimit: resource.failedJobsHistoryLimit,
          jobTemplate: { spec: jobSpec(resource, resource.job) },
        },
      };

    case 'Service': {
      const external = resource.type !== 'ClusterIP';
      return {
        spec: {
          type: resource.type,
          clusterIP: resource.headless && !external ? 'None' : undefined,
          selector: toRecord(resource.selector),
          ports: resource.ports.map((port) => ({
            name: port.name || undefined,
            port: port.port,
            targetPort: port.targetPort === '' ? undefined : intOrString(port.targetPort),
            protocol: port.protocol,
            nodePort: external ? (port.nodePort ?? undefined) : undefined,
          })),
        },
      };
    }

    case 'Ingress': {
      // The API wants one rule per host with all of its paths, whereas the
      // form holds one row per route.
      const byHost = new Map<string, unknown[]>();
      for (const rule of resource.rules) {
        const paths = byHost.get(rule.host) ?? [];
        paths.push({
          path: rule.path,
          pathType: rule.pathType,
          backend: { service: { name: rule.serviceName, port: { number: rule.servicePort } } },
        });
        byHost.set(rule.host, paths);
      }
      const hosts = [...byHost.keys()].filter((host) => host !== '');
      return {
        spec: {
          ingressClassName: resource.ingressClassName || undefined,
          tls: resource.tls.enabled
            ? [{ hosts: nonEmpty(hosts), secretName: resource.tls.secretName || undefined }]
            : undefined,
          rules: [...byHost].map(([host, paths]) => ({
            host: host || undefined,
            http: { paths },
          })),
        },
      };
    }

    case 'NetworkPolicy': {
      const { ingress, egress } = resource;
      const egressRules = [
        ...(resource.allowDnsEgress ? [DNS_EGRESS] : []),
        ...(egress.mode === 'rules' ? policyRules(egress, 'to') : []),
      ];
      return {
        spec: {
          podSelector: defined({ matchLabels: record(resource.podSelector) }) ?? {},
          // Listing a direction without rules for it is what denies it.
          policyTypes: [
            ...(ingress.mode === 'unrestricted' ? [] : ['Ingress']),
            ...(egress.mode === 'unrestricted' ? [] : ['Egress']),
          ],
          ingress: ingress.mode === 'rules' ? nonEmpty(policyRules(ingress, 'from')) : undefined,
          egress: egress.mode === 'unrestricted' ? undefined : nonEmpty(egressRules),
        },
      };
    }

    case 'ConfigMap':
      return {
        immutable: resource.immutable ? true : undefined,
        data: record(resource.data),
      };

    case 'Secret': {
      const values = toRecord(resource.data);
      const encoded = Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key, toBase64(value)]),
      );
      return {
        type: resource.type,
        immutable: resource.immutable ? true : undefined,
        ...(resource.encoding === 'base64' ? { data: encoded } : { stringData: values }),
      };
    }

    case 'PersistentVolumeClaim':
      return {
        spec: {
          accessModes: resource.accessModes,
          volumeMode: resource.volumeMode === 'Block' ? 'Block' : undefined,
          storageClassName: resource.storageClassName || undefined,
          resources: { requests: { storage: resource.storage } },
        },
      };

    case 'HorizontalPodAutoscaler': {
      const metric = (name: string, averageUtilization: number | null) =>
        averageUtilization === null
          ? []
          : [
              {
                type: 'Resource',
                resource: { name, target: { type: 'Utilization', averageUtilization } },
              },
            ];
      return {
        spec: {
          scaleTargetRef: {
            apiVersion: 'apps/v1',
            kind: resource.targetKind,
            name: resource.targetName,
          },
          minReplicas: resource.minReplicas,
          maxReplicas: resource.maxReplicas,
          metrics: [
            ...metric('cpu', resource.cpuUtilization),
            ...metric('memory', resource.memoryUtilization),
          ],
        },
      };
    }

    case 'PodDisruptionBudget':
      return {
        spec: {
          [resource.mode]: intOrString(resource.value),
          selector: { matchLabels: toRecord(resource.selector) },
        },
      };

    case 'ServiceAccount':
      return { automountServiceAccountToken: resource.automountServiceAccountToken };

    case 'Namespace':
      return {};
  }
}

function labels(resource: Resource): Record<string, string> | undefined {
  if ('pod' in resource) return podLabels(resource);
  if (resource.kind === 'Namespace' && resource.podSecurity !== '') {
    const level = resource.podSecurity;
    return {
      ...toRecord(resource.labels),
      'pod-security.kubernetes.io/enforce': level,
      'pod-security.kubernetes.io/audit': level,
      'pod-security.kubernetes.io/warn': level,
    };
  }
  return record(resource.labels);
}

/**
 * Drops keys whose value is `undefined`, at any depth. The builders above use
 * `undefined` for "leave this field out"; empty objects such as `emptyDir: {}`
 * carry meaning and are kept.
 */
function compact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compact);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .map(([key, entry]) => [key, compact(entry)]),
  );
}

/** The Kubernetes API object described by a resource model. */
export function toManifest(resource: Resource): Manifest {
  const { kind, apiVersion } = kindInfo(resource.kind);
  return compact({
    apiVersion,
    kind,
    metadata: metadata(resource, labels(resource)),
    ...spec(resource),
  }) as Manifest;
}
