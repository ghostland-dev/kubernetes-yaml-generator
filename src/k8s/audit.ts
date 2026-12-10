import type { Kind, Pair, Resource, ResourceOf, Workload } from './schema';
import { isWorkload } from './schema';
import { parseImage, podLabels, selects, toRecord } from './util';

/**
 * Security and reliability review of a project.
 *
 * Unlike `validate.ts`, nothing here makes a manifest invalid: every finding
 * is advice that a reviewer would give on a pull request, with the reason and
 * the remedy spelled out.
 */

export const SEVERITIES = ['high', 'medium', 'low', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** Points a finding takes off the score. `info` findings are context, not defects. */
export const PENALTY: Record<Severity, number> = { high: 15, medium: 7, low: 3, info: 0 };

export const GRADES = ['A', 'B', 'C', 'D', 'F'] as const;
export type Grade = (typeof GRADES)[number];

export interface Finding {
  rule: string;
  severity: Severity;
  title: string;
  /** What is wrong with this particular resource. */
  detail: string;
  /** What to change. */
  fix: string;
  /** Published baseline the rule comes from, when there is one. */
  standard?: string;
  resourceId: string;
  /** Human-readable owner, e.g. `Deployment/web`. */
  subject: string;
}

export interface AuditReport {
  /** 0–100; 100 means no finding carries a penalty. */
  score: number;
  grade: Grade;
  findings: Finding[];
  /** Number of rule evaluations that applied to the project. */
  checks: number;
  passed: number;
  counts: Record<Severity, number>;
}

/** `null` passes, a string fails with that explanation, `undefined` means the rule does not apply. */
type Outcome = string | null | undefined;

interface Rule {
  id: string;
  severity: Severity;
  title: string;
  fix: string;
  standard?: string;
  check: (resource: Resource, project: readonly Resource[]) => Outcome;
}

const PSS_RESTRICTED = 'Pod Security Standards · Restricted';
const LONG_RUNNING = new Set<Kind>(['Deployment', 'StatefulSet', 'DaemonSet']);
const SENSITIVE_NAME = /pass(word|wd)?|secret|token|api[-_]?key|private[-_]?key|credential/i;

function forKind<K extends Kind>(
  kinds: K | readonly K[],
  check: (resource: ResourceOf<K>, project: readonly Resource[]) => Outcome,
): Rule['check'] {
  const accepted = new Set<Kind>(typeof kinds === 'string' ? [kinds] : kinds);
  return (resource, project) =>
    accepted.has(resource.kind) ? check(resource as ResourceOf<K>, project) : undefined;
}

function forWorkload(
  check: (workload: Workload, project: readonly Resource[]) => Outcome,
  only?: ReadonlySet<Kind>,
): Rule['check'] {
  return (resource, project) =>
    isWorkload(resource) && (!only || only.has(resource.kind))
      ? check(resource, project)
      : undefined;
}

function inNamespace<K extends Kind>(
  project: readonly Resource[],
  kind: K,
  namespace: string,
): ResourceOf<K>[] {
  return project.filter(
    (resource): resource is ResourceOf<K> =>
      resource.kind === kind && resource.namespace === namespace,
  );
}

function workloadsIn(project: readonly Resource[], namespace: string): Workload[] {
  return project.filter(isWorkload).filter((workload) => workload.namespace === namespace);
}

/** An empty selector means "every pod in the namespace" for policies and budgets. */
function covers(selector: readonly Pair[], workload: Workload) {
  return Object.keys(toRecord(selector)).length === 0 || selects(selector, podLabels(workload));
}

function list(names: string[]): string {
  return names.map((name) => `"${name}"`).join(', ');
}

const RULES: readonly Rule[] = [
  {
    id: 'run-as-non-root',
    severity: 'high',
    title: 'Container may run as root',
    fix: 'Enable "Run as non-root" and use an image whose user is not root.',
    standard: PSS_RESTRICTED,
    check: forWorkload((workload) =>
      workload.pod.security.runAsNonRoot
        ? null
        : 'A process running as root inside the container is root on the node if it escapes.',
    ),
  },
  {
    id: 'privilege-escalation',
    severity: 'high',
    title: 'Privilege escalation is allowed',
    fix: 'Turn off "Allow privilege escalation".',
    standard: PSS_RESTRICTED,
    check: forWorkload((workload) =>
      workload.pod.security.allowPrivilegeEscalation
        ? 'Setuid binaries can grant the process more privileges than it started with.'
        : null,
    ),
  },
  {
    id: 'plaintext-secret',
    severity: 'high',
    title: 'Credential written in plain text',
    fix: 'Store the value in a Secret and reference it with the "Secret" source.',
    check: forWorkload((workload) => {
      const exposed = workload.pod.env
        .filter(
          ({ source, name, value }) =>
            source === 'value' && value !== '' && SENSITIVE_NAME.test(name),
        )
        .map((variable) => variable.name);
      return exposed.length > 0
        ? `${list(exposed)} ${exposed.length > 1 ? 'look like credentials and are' : 'looks like a credential and is'} readable by anyone who can view the workload.`
        : null;
    }),
  },
  {
    id: 'capabilities',
    severity: 'medium',
    title: 'Linux capabilities are not dropped',
    fix: 'Enable "Drop all capabilities".',
    standard: PSS_RESTRICTED,
    check: forWorkload((workload) =>
      workload.pod.security.dropAllCapabilities
        ? null
        : 'The container keeps the default capability set, including raw network access.',
    ),
  },
  {
    id: 'seccomp',
    severity: 'medium',
    title: 'No seccomp profile',
    fix: 'Enable the "RuntimeDefault" seccomp profile.',
    standard: PSS_RESTRICTED,
    check: forWorkload((workload) =>
      workload.pod.security.seccompRuntimeDefault
        ? null
        : 'Without a profile the container can make any system call the kernel offers.',
    ),
  },
  {
    id: 'read-only-root-filesystem',
    severity: 'medium',
    title: 'Root filesystem is writable',
    fix: 'Enable "Read-only root filesystem" and mount an emptyDir volume where the app needs to write.',
    check: forWorkload((workload) =>
      workload.pod.security.readOnlyRootFilesystem
        ? null
        : 'An attacker who gets code execution can modify binaries or drop tools into the container.',
    ),
  },
  {
    id: 'image-tag',
    severity: 'medium',
    title: 'Image version is not pinned',
    fix: 'Use a specific version tag, or a digest (image@sha256:…) for a fully reproducible rollout.',
    check: forWorkload((workload) => {
      const { image } = workload.pod;
      if (image === '') return undefined;
      const { tag, digest } = parseImage(image);
      if (digest !== null || (tag !== null && tag !== 'latest')) return null;
      return tag === null
        ? `"${image}" has no tag, so it resolves to "latest" and can change between two pods.`
        : `"${image}" uses the mutable "latest" tag and can change between two pods.`;
    }),
  },
  {
    id: 'resource-requests',
    severity: 'medium',
    title: 'Resource requests are missing',
    fix: 'Set a CPU and a memory request close to what the container normally uses.',
    check: forWorkload((workload) => {
      const { cpuRequest, memoryRequest } = workload.pod.resources;
      return cpuRequest !== '' && memoryRequest !== ''
        ? null
        : 'Without requests the scheduler cannot tell whether a node has room for the pod.';
    }),
  },
  {
    id: 'memory-limit',
    severity: 'medium',
    title: 'Memory limit is missing',
    fix: 'Set a memory limit.',
    check: forWorkload((workload) =>
      workload.pod.resources.memoryLimit !== ''
        ? null
        : 'A leak in this container can exhaust the node and take its neighbours down with it.',
    ),
  },
  {
    id: 'network-policy',
    severity: 'medium',
    title: 'No network policy applies',
    fix: 'Add a NetworkPolicy that selects these pods and only allows the traffic they need.',
    check: forWorkload(
      (workload, project) =>
        inNamespace(project, 'NetworkPolicy', workload.namespace).some((policy) =>
          covers(policy.podSelector, workload),
        )
          ? null
          : 'Any pod in the cluster can reach these pods, and they can reach anything.',
      LONG_RUNNING,
    ),
  },
  {
    id: 'readiness-probe',
    severity: 'low',
    title: 'No readiness probe',
    fix: 'Enable a readiness probe on an endpoint that reports whether the app can serve.',
    check: forWorkload(
      (workload) =>
        workload.pod.readinessProbe.enabled
          ? null
          : 'Traffic is sent to new pods before they are ready, which surfaces as errors during rollouts.',
      LONG_RUNNING,
    ),
  },
  {
    id: 'liveness-probe',
    severity: 'low',
    title: 'No liveness probe',
    fix: 'Enable a liveness probe so a hung container is restarted.',
    check: forWorkload(
      (workload) =>
        workload.pod.livenessProbe.enabled
          ? null
          : 'A container that deadlocks keeps running and is never restarted.',
      LONG_RUNNING,
    ),
  },
  {
    id: 'service-account-token',
    severity: 'low',
    title: 'API token is mounted',
    fix: 'Turn off "Mount service account token" unless the app calls the Kubernetes API.',
    check: forWorkload((workload) =>
      workload.pod.security.automountServiceAccountToken
        ? 'A compromised container can use the token to query the Kubernetes API.'
        : null,
    ),
  },
  {
    id: 'default-namespace',
    severity: 'low',
    title: 'Runs in the default namespace',
    fix: 'Deploy into a dedicated namespace.',
    check: forWorkload((workload) =>
      workload.namespace === 'default'
        ? 'The default namespace offers no isolation: policies, quotas and access rules cannot be scoped to this app.'
        : null,
    ),
  },
  {
    id: 'single-replica',
    severity: 'low',
    title: 'Single replica',
    fix: 'Run at least two replicas.',
    check: forKind('Deployment', (deployment) =>
      deployment.replicas >= 2
        ? null
        : 'The app is unavailable whenever its only pod restarts or its node is drained.',
    ),
  },
  {
    id: 'disruption-budget',
    severity: 'low',
    title: 'No pod disruption budget',
    fix: 'Add a PodDisruptionBudget that selects these pods.',
    check: forKind(['Deployment', 'StatefulSet'], (workload, project) => {
      if (workload.replicas < 2) return undefined;
      return inNamespace(project, 'PodDisruptionBudget', workload.namespace).some((budget) =>
        covers(budget.selector, workload),
      )
        ? null
        : 'A node drain may evict every replica at the same time.';
    }),
  },
  {
    id: 'unresolved-reference',
    severity: 'info',
    title: 'References resources outside this project',
    fix: 'Make sure they exist in the cluster before applying, or add them to the project.',
    check: forWorkload((workload, project) => {
      const { pod, namespace } = workload;
      const names = (kind: Kind) =>
        new Set(inNamespace(project, kind, namespace).map((resource) => resource.name));
      const wanted: [Kind, string][] = [
        ...pod.env
          .filter((variable) => variable.source !== 'value')
          .map(({ source, refName }): [Kind, string] => [
            source === 'secret' ? 'Secret' : 'ConfigMap',
            refName,
          ]),
        ...pod.envFrom.map(({ source, name }): [Kind, string] => [
          source === 'secret' ? 'Secret' : 'ConfigMap',
          name,
        ]),
        ...pod.volumes
          .filter((volume) => volume.type !== 'emptyDir')
          .map(({ type, source }): [Kind, string] => [
            type === 'secret'
              ? 'Secret'
              : type === 'configMap'
                ? 'ConfigMap'
                : 'PersistentVolumeClaim',
            source,
          ]),
        ...(pod.serviceAccountName
          ? [['ServiceAccount', pod.serviceAccountName] as [Kind, string]]
          : []),
        ...(pod.imagePullSecret ? [['Secret', pod.imagePullSecret] as [Kind, string]] : []),
      ];
      const missing = new Set(
        wanted
          .filter(([kind, name]) => name !== '' && !names(kind).has(name))
          .map(([kind, name]) => `${kind}/${name}`),
      );
      return missing.size > 0 ? `Not defined here: ${[...missing].join(', ')}.` : null;
    }),
  },
  {
    id: 'service-exposure',
    severity: 'low',
    title: 'Service is reachable from outside the cluster',
    fix: 'Prefer ClusterIP behind an Ingress, which gives you one place to terminate TLS and filter traffic.',
    check: forKind('Service', (service) =>
      service.type === 'ClusterIP'
        ? null
        : `A ${service.type} service opens a port on ${service.type === 'NodePort' ? 'every node' : 'a public load balancer'}.`,
    ),
  },
  {
    id: 'service-selector',
    severity: 'low',
    title: 'Service selects no workload',
    fix: 'Align the selector with the labels of the pods it should reach.',
    check: forKind('Service', (service, project) => {
      const workloads = workloadsIn(project, service.namespace);
      if (workloads.length === 0 || service.selector.length === 0) return undefined;
      return workloads.some((workload) => selects(service.selector, podLabels(workload)))
        ? null
        : 'No workload of this project in the same namespace carries these labels.';
    }),
  },
  {
    id: 'service-target-port',
    severity: 'low',
    title: 'Target port is not exposed by the pods',
    fix: 'Point the target port at a container port number or name declared by the workload.',
    check: forKind('Service', (service, project) => {
      const workloads = workloadsIn(project, service.namespace).filter((workload) =>
        selects(service.selector, podLabels(workload)),
      );
      if (workloads.length === 0) return undefined;
      const exposed = new Set(
        workloads.flatMap((workload) =>
          workload.pod.ports.flatMap((port) => [String(port.containerPort), port.name]),
        ),
      );
      const unknown = service.ports
        .map((port) => port.targetPort || String(port.port))
        .filter((target) => !exposed.has(target));
      return unknown.length > 0 ? `No selected pod declares ${list(unknown)}.` : null;
    }),
  },
  {
    id: 'ingress-tls',
    severity: 'medium',
    title: 'Ingress serves plain HTTP',
    fix: 'Enable TLS and reference a certificate secret.',
    check: forKind('Ingress', (ingress) =>
      ingress.tls.enabled ? null : 'Traffic, cookies and tokens travel unencrypted.',
    ),
  },
  {
    id: 'ingress-backend',
    severity: 'low',
    title: 'Ingress routes to an unknown service',
    fix: 'Route to a service and port defined in the same namespace.',
    check: forKind('Ingress', (ingress, project) => {
      const services = inNamespace(project, 'Service', ingress.namespace);
      if (services.length === 0) return undefined;
      const unknown = ingress.rules
        .filter(
          (rule) =>
            !services.some(
              (service) =>
                service.name === rule.serviceName &&
                service.ports.some((port) => port.port === rule.servicePort),
            ),
        )
        .map((rule) => `${rule.serviceName}:${rule.servicePort}`);
      return unknown.length > 0 ? `No service of this project matches ${list(unknown)}.` : null;
    }),
  },
  {
    id: 'policy-allows-all',
    severity: 'low',
    title: 'Network policy rule allows everything',
    fix: 'Restrict the rule to a peer, a port, or both.',
    check: forKind('NetworkPolicy', (policy) => {
      const open = (['ingress', 'egress'] as const).filter(
        (direction) =>
          policy[direction].mode === 'rules' &&
          policy[direction].rules.some((rule) => rule.peer === 'any' && rule.port === null),
      );
      return open.length > 0
        ? `A rule without peer and port allows all ${open.join(' and ')} traffic.`
        : null;
    }),
  },
  {
    id: 'secret-in-manifest',
    severity: 'info',
    title: 'Secret values are part of the manifest',
    fix: 'Do not commit this file. Use Sealed Secrets, SOPS or the External Secrets Operator to keep credentials out of Git.',
    check: forKind('Secret', (secret) =>
      secret.data.some((entry) => entry.value !== '')
        ? 'Base64 is an encoding, not encryption: anyone who can read the manifest can read the values.'
        : null,
    ),
  },
  {
    id: 'pod-security-level',
    severity: 'medium',
    title: 'Namespace does not enforce a pod security level',
    fix: 'Enforce "restricted", or "baseline" for workloads that cannot meet it yet.',
    check: forKind('Namespace', (namespace) =>
      namespace.podSecurity === 'restricted' || namespace.podSecurity === 'baseline'
        ? null
        : 'Privileged pods can be created in this namespace.',
    ),
  },
  {
    id: 'service-account-automount',
    severity: 'low',
    title: 'Service account mounts its token by default',
    fix: 'Turn off token mounting here and opt in from the pods that need the API.',
    check: forKind('ServiceAccount', (account) =>
      account.automountServiceAccountToken
        ? 'Every pod using this account receives API credentials, whether it needs them or not.'
        : null,
    ),
  },
  {
    id: 'autoscaler-target',
    severity: 'low',
    title: 'Autoscaler target is not in this project',
    fix: 'Point the autoscaler at a workload defined in the same namespace.',
    check: forKind('HorizontalPodAutoscaler', (autoscaler, project) => {
      if (workloadsIn(project, autoscaler.namespace).length === 0) return undefined;
      return inNamespace(project, autoscaler.targetKind, autoscaler.namespace).some(
        (workload) => workload.name === autoscaler.targetName,
      )
        ? null
        : `No ${autoscaler.targetKind} named "${autoscaler.targetName}" exists in this namespace.`;
    }),
  },
  {
    id: 'autoscaler-requests',
    severity: 'medium',
    title: 'Autoscaler target has no matching resource request',
    fix: 'Set the CPU or memory request the autoscaler measures utilisation against.',
    check: forKind('HorizontalPodAutoscaler', (autoscaler, project) => {
      const target = inNamespace(project, autoscaler.targetKind, autoscaler.namespace).find(
        (workload) => workload.name === autoscaler.targetName,
      );
      if (!target) return undefined;
      const { cpuRequest, memoryRequest } = target.pod.resources;
      const missing = [
        ...(autoscaler.cpuUtilization !== null && cpuRequest === '' ? ['CPU'] : []),
        ...(autoscaler.memoryUtilization !== null && memoryRequest === '' ? ['memory'] : []),
      ];
      return missing.length > 0
        ? `Utilisation is a percentage of the request, and ${target.kind}/${target.name} has no ${missing.join(' or ')} request, so the autoscaler will never scale.`
        : null;
    }),
  },
];

export function gradeFor(score: number): Grade {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function subjectOf(resource: Resource): string {
  return `${resource.kind}/${resource.name || 'unnamed'}`;
}

export function audit(resources: readonly Resource[]): AuditReport {
  const findings: Finding[] = [];
  let checks = 0;

  for (const resource of resources) {
    for (const rule of RULES) {
      const outcome = rule.check(resource, resources);
      if (outcome === undefined) continue;
      checks++;
      if (outcome === null) continue;
      findings.push({
        rule: rule.id,
        severity: rule.severity,
        title: rule.title,
        detail: outcome,
        fix: rule.fix,
        standard: rule.standard,
        resourceId: resource.id,
        subject: subjectOf(resource),
      });
    }
  }

  findings.sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));

  const counts: Record<Severity, number> = { high: 0, medium: 0, low: 0, info: 0 };
  for (const finding of findings) counts[finding.severity]++;

  const penalty = findings.reduce((total, finding) => total + PENALTY[finding.severity], 0);
  const score = Math.max(0, 100 - penalty);

  return {
    score,
    grade: gradeFor(score),
    findings,
    checks,
    passed: checks - findings.length,
    counts,
  };
}

/** Rule catalogue, exposed for the documentation and its tests. */
export const AUDIT_RULES: readonly Pick<Rule, 'id' | 'severity' | 'title' | 'fix' | 'standard'>[] =
  RULES;
