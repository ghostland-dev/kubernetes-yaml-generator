import { kindInfo } from './kinds';
import type {
  DataEntry,
  JobSettings,
  Pair,
  PodModel,
  Probe,
  Resource,
  VolumeClaim,
} from './schema';
import { isWorkload } from './schema';
import { parseQuantity, splitArgs } from './util';

/**
 * Checks that mirror what the Kubernetes API server enforces, so a manifest
 * that passes here is not rejected on `kubectl apply`. Best-practice advice
 * lives in `audit/` instead: this module only reports what is wrong.
 */

export interface Issue {
  /** Dot-separated path of the offending field in the resource model, e.g. `pod.ports.0.name`. */
  path: string;
  message: string;
}

type Report = (path: string, message: string) => void;

const DNS_LABEL = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const DNS_SUBDOMAIN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;
const QUALIFIED_NAME = /^([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9]$/;
const LABEL_VALUE = /^(([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9])?$/;
const ENV_NAME = /^[-._a-zA-Z][-._a-zA-Z0-9]*$/;
const DATA_KEY = /^[-._a-zA-Z0-9]+$/;
const PORT_NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const IMAGE = /^[A-Za-z0-9][A-Za-z0-9._\-/:@]*$/;
const TIME_ZONE = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/;
const CRON_FIELD = /^(\*|\?|[0-9A-Za-z]+(-[0-9A-Za-z]+)?)(\/\d+)?$/;
const CRON_MACRO = /^@(yearly|annually|monthly|weekly|daily|midnight|hourly)$/;
const CRON_EVERY = /^@every (\d+(ns|us|µs|ms|s|m|h))+$/;
const IPV4_CIDR = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/;
const IPV6_CIDR = /^[0-9a-fA-F:]*:[0-9a-fA-F:]*\/(\d{1,3})$/;

const isDnsLabel = (value: string) => value.length <= 63 && DNS_LABEL.test(value);
const isDnsSubdomain = (value: string) => value.length <= 253 && DNS_SUBDOMAIN.test(value);
const isPort = (value: number) => Number.isInteger(value) && value >= 1 && value <= 65535;
const isPortName = (value: string) =>
  value.length <= 15 && PORT_NAME.test(value) && /[a-z]/.test(value) && !value.includes('--');

function isLabelKey(key: string): boolean {
  const slash = key.indexOf('/');
  const prefix = slash === -1 ? null : key.slice(0, slash);
  const name = slash === -1 ? key : key.slice(slash + 1);
  if (prefix !== null && !isDnsSubdomain(prefix)) return false;
  return name.length <= 63 && QUALIFIED_NAME.test(name);
}

export function isCronSchedule(schedule: string): boolean {
  if (CRON_MACRO.test(schedule) || CRON_EVERY.test(schedule)) return true;
  const fields = schedule.trim().split(/\s+/);
  return (
    fields.length === 5 &&
    fields.every((field) => field.split(',').every((f) => CRON_FIELD.test(f)))
  );
}

export function isCidr(cidr: string): boolean {
  const v4 = IPV4_CIDR.exec(cidr);
  if (v4) return v4.slice(1, 5).every((octet) => Number(octet) <= 255) && Number(v4[5]) <= 32;
  const v6 = IPV6_CIDR.exec(cidr);
  return v6 !== null && Number(v6[1]) <= 128;
}

function checkName(report: Report, path: string, value: string, what: string, max = 63) {
  if (value === '') {
    report(path, `${what} is required.`);
  } else if (max <= 63 ? !isDnsLabel(value) || value.length > max : !isDnsSubdomain(value)) {
    const dots = max > 63 ? ', dots' : '';
    report(
      path,
      `${what} must be at most ${max} lowercase letters, digits${dots} or hyphens, and start and end with a letter or digit.`,
    );
  }
}

function checkOptionalName(report: Report, path: string, value: string, what: string) {
  if (value !== '') checkName(report, path, value, what, 253);
}

function checkDuplicates(report: Report, path: string, values: string[], what: string) {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    if (value === '') return;
    if (seen.has(value)) report(`${path}.${index}`, `Duplicate ${what} "${value}".`);
    seen.add(value);
  });
}

function checkPairs(
  report: Report,
  path: string,
  pairs: readonly Pair[],
  kind: 'label' | 'annotation',
) {
  pairs.forEach(({ key, value }, index) => {
    const at = `${path}.${index}`;
    if (key === '') {
      if (value !== '') report(at, 'Key is required.');
      return;
    }
    if (!isLabelKey(key)) {
      report(
        at,
        `"${key}" is not a valid key. Use an optional DNS prefix and a name, e.g. example.com/team.`,
      );
    }
    if (kind === 'label' && !(value.length <= 63 && LABEL_VALUE.test(value))) {
      report(
        at,
        `"${value}" is not a valid label value. Use at most 63 letters, digits, "-", "_" or ".", starting and ending with a letter or digit.`,
      );
    }
  });
  checkDuplicates(
    report,
    path,
    pairs.map((pair) => pair.key),
    'key',
  );
}

function checkData(report: Report, path: string, entries: readonly DataEntry[]) {
  entries.forEach(({ key, value }, index) => {
    const at = `${path}.${index}`;
    if (key === '') {
      if (value !== '') report(at, 'Key is required.');
    } else if (key.length > 253 || !DATA_KEY.test(key)) {
      report(at, `"${key}" is not a valid key. Use letters, digits, "-", "_" or ".".`);
    }
  });
  checkDuplicates(
    report,
    path,
    entries.map((entry) => entry.key),
    'key',
  );
  const bytes = entries.reduce((total, { key, value }) => total + key.length + value.length, 0);
  if (bytes > 1_048_576)
    report(path, 'The total size exceeds the 1 MiB limit of the Kubernetes API.');
}

function checkQuantity(
  report: Report,
  path: string,
  value: string,
  what: string,
  required = false,
) {
  if (value === '') {
    if (required) report(path, `${what} is required.`);
    return null;
  }
  const parsed = parseQuantity(value);
  if (parsed === null || parsed <= 0) {
    report(path, `${what} "${value}" is not a valid quantity. Examples: 250m, 0.5, 128Mi, 1Gi.`);
    return null;
  }
  return parsed;
}

function checkBytes(report: Report, path: string, value: string, what: string, required = false) {
  // Accepted by the API, but "128m" means 0.128 bytes and the pod never starts.
  if (/^\d+(\.\d+)?m$/.test(value)) {
    report(path, `${what} "${value}" is in milli-bytes. Did you mean ${value.slice(0, -1)}Mi?`);
    return null;
  }
  return checkQuantity(report, path, value, what, required);
}

function checkMinimum(
  report: Report,
  path: string,
  value: number | null,
  what: string,
  min: number,
) {
  if (value !== null && (!Number.isInteger(value) || value < min)) {
    report(path, `${what} must be a whole number of at least ${min}.`);
  }
}

function checkPortNumber(report: Report, path: string, value: number, what = 'Port') {
  if (!isPort(value)) report(path, `${what} must be between 1 and 65535.`);
}

function checkProbe(report: Report, path: string, probe: Probe, what: string) {
  if (!probe.enabled) return;
  checkPortNumber(report, `${path}.port`, probe.port, `${what} port`);
  if (probe.type === 'http' && !probe.path.startsWith('/')) {
    report(`${path}.path`, `${what} path must start with "/".`);
  }
  checkMinimum(
    report,
    `${path}.initialDelaySeconds`,
    probe.initialDelaySeconds,
    'Initial delay',
    0,
  );
  checkMinimum(report, `${path}.periodSeconds`, probe.periodSeconds, 'Period', 1);
}

function checkPod(report: Report, pod: PodModel, claims: readonly VolumeClaim[] = []) {
  if (pod.image === '') {
    report('pod.image', 'Image is required.');
  } else if (!IMAGE.test(pod.image)) {
    report('pod.image', 'Image must be a reference such as registry.example.com/team/app:1.4.2.');
  }
  if (splitArgs(pod.command) === null) report('pod.command', 'Command has an unclosed quote.');
  if (splitArgs(pod.args) === null) report('pod.args', 'Arguments have an unclosed quote.');
  checkOptionalName(report, 'pod.imagePullSecret', pod.imagePullSecret, 'Image pull secret');
  checkOptionalName(report, 'pod.serviceAccountName', pod.serviceAccountName, 'Service account');

  pod.ports.forEach((port, index) => {
    const at = `pod.ports.${index}`;
    checkPortNumber(report, at, port.containerPort, 'Container port');
    if (port.name !== '' && !isPortName(port.name)) {
      report(
        at,
        `Port name "${port.name}" must be at most 15 lowercase letters, digits or hyphens, with at least one letter.`,
      );
    }
  });
  checkDuplicates(
    report,
    'pod.ports',
    pod.ports.map((port) => port.name),
    'port name',
  );
  checkDuplicates(
    report,
    'pod.ports',
    pod.ports.map((port) => `${port.containerPort}/${port.protocol}`),
    'port',
  );

  pod.env.forEach((variable, index) => {
    const at = `pod.env.${index}`;
    if (variable.name === '') {
      report(at, 'Variable name is required.');
    } else if (!ENV_NAME.test(variable.name)) {
      report(at, `"${variable.name}" is not a valid variable name.`);
    }
    if (variable.source !== 'value') {
      const what = variable.source === 'secret' ? 'Secret' : 'ConfigMap';
      if (variable.refName === '' || variable.refKey === '') {
        report(at, `${variable.name || 'Variable'} needs both a ${what} name and a key.`);
      } else if (!isDnsSubdomain(variable.refName)) {
        report(at, `"${variable.refName}" is not a valid ${what} name.`);
      }
    }
  });
  checkDuplicates(
    report,
    'pod.env',
    pod.env.map((variable) => variable.name),
    'variable',
  );

  pod.envFrom.forEach((source, index) => {
    checkName(report, `pod.envFrom.${index}`, source.name, 'Source name', 253);
  });

  const { cpuRequest, cpuLimit, memoryRequest, memoryLimit } = pod.resources;
  const cpu = {
    request: checkQuantity(report, 'pod.resources.cpuRequest', cpuRequest, 'CPU request'),
    limit: checkQuantity(report, 'pod.resources.cpuLimit', cpuLimit, 'CPU limit'),
  };
  const memory = {
    request: checkBytes(report, 'pod.resources.memoryRequest', memoryRequest, 'Memory request'),
    limit: checkBytes(report, 'pod.resources.memoryLimit', memoryLimit, 'Memory limit'),
  };
  if (cpu.request !== null && cpu.limit !== null && cpu.request > cpu.limit) {
    report('pod.resources.cpuRequest', 'CPU request cannot exceed the CPU limit.');
  }
  if (memory.request !== null && memory.limit !== null && memory.request > memory.limit) {
    report('pod.resources.memoryRequest', 'Memory request cannot exceed the memory limit.');
  }

  checkProbe(report, 'pod.livenessProbe', pod.livenessProbe, 'Liveness probe');
  checkProbe(report, 'pod.readinessProbe', pod.readinessProbe, 'Readiness probe');

  pod.volumes.forEach((volume, index) => {
    const at = `pod.volumes.${index}`;
    checkName(report, at, volume.name, 'Volume name');
    if (!volume.mountPath.startsWith('/')) report(at, 'Mount path must be absolute.');
    if (volume.type !== 'emptyDir') checkName(report, at, volume.source, 'Volume source', 253);
  });
  checkDuplicates(
    report,
    'pod.volumes',
    pod.volumes.map((volume) => volume.name),
    'volume name',
  );
  // StatefulSet claims are mounted into the same container, so they share both namespaces.
  const mountPaths = new Set(claims.map((claim) => claim.mountPath));
  pod.volumes.forEach((volume, index) => {
    const at = `pod.volumes.${index}`;
    if (claims.some((claim) => claim.name === volume.name)) {
      report(at, `Volume name "${volume.name}" is already used by a volume claim.`);
    }
    if (volume.mountPath !== '' && mountPaths.has(volume.mountPath)) {
      report(at, `Mount path "${volume.mountPath}" is used more than once.`);
    }
    mountPaths.add(volume.mountPath);
  });

  const { security } = pod;
  checkMinimum(report, 'pod.security.runAsUser', security.runAsUser, 'User ID', 0);
  checkMinimum(report, 'pod.security.fsGroup', security.fsGroup, 'Group ID', 0);
  if (security.runAsNonRoot && security.runAsUser === 0) {
    report('pod.security.runAsUser', 'User ID 0 is root, which "Run as non-root" forbids.');
  }
}

function checkJob(report: Report, job: JobSettings) {
  checkMinimum(report, 'job.completions', job.completions, 'Completions', 1);
  checkMinimum(report, 'job.parallelism', job.parallelism, 'Parallelism', 0);
  checkMinimum(report, 'job.backoffLimit', job.backoffLimit, 'Retries', 0);
  checkMinimum(
    report,
    'job.ttlSecondsAfterFinished',
    job.ttlSecondsAfterFinished,
    'Time to live',
    0,
  );
}

function checkSpec(report: Report, resource: Resource) {
  switch (resource.kind) {
    case 'Deployment':
      checkMinimum(report, 'replicas', resource.replicas, 'Replicas', 0);
      break;

    case 'StatefulSet':
      checkMinimum(report, 'replicas', resource.replicas, 'Replicas', 0);
      checkName(report, 'serviceName', resource.serviceName, 'Governing service');
      resource.volumeClaims.forEach((claim, index) => {
        const at = `volumeClaims.${index}`;
        checkName(report, at, claim.name, 'Claim name');
        if (!claim.mountPath.startsWith('/')) report(at, 'Mount path must be absolute.');
        checkBytes(report, at, claim.size, 'Size', true);
        checkOptionalName(report, at, claim.storageClassName, 'Storage class');
      });
      checkDuplicates(
        report,
        'volumeClaims',
        resource.volumeClaims.map((claim) => claim.name),
        'claim name',
      );
      checkDuplicates(
        report,
        'volumeClaims',
        resource.volumeClaims.map((claim) => claim.mountPath),
        'mount path',
      );
      break;

    case 'DaemonSet':
      break;

    case 'CronJob':
      if (!isCronSchedule(resource.schedule)) {
        report(
          'schedule',
          'Schedule must be a five-field cron expression such as "0 3 * * *", or a macro like @daily.',
        );
      }
      if (resource.timeZone !== '' && !TIME_ZONE.test(resource.timeZone)) {
        report('timeZone', 'Time zone must be an IANA name such as Europe/Paris.');
      }
      checkMinimum(
        report,
        'successfulJobsHistoryLimit',
        resource.successfulJobsHistoryLimit,
        'History limit',
        0,
      );
      checkMinimum(
        report,
        'failedJobsHistoryLimit',
        resource.failedJobsHistoryLimit,
        'History limit',
        0,
      );
      checkJob(report, resource.job);
      break;

    case 'Job':
      checkJob(report, resource.job);
      break;

    case 'Service': {
      if (resource.ports.length === 0) report('ports', 'A service needs at least one port.');
      resource.ports.forEach((port, index) => {
        const at = `ports.${index}`;
        checkPortNumber(report, at, port.port);
        const target = port.targetPort;
        if (/^\d+$/.test(target) ? !isPort(Number(target)) : target !== '' && !isPortName(target)) {
          report(
            at,
            `Target port "${target}" must be a port number or the name of a container port.`,
          );
        }
        if (port.name !== '' && !isPortName(port.name)) {
          report(
            at,
            `Port name "${port.name}" must be at most 15 lowercase letters, digits or hyphens, with at least one letter.`,
          );
        }
        if (port.name === '' && resource.ports.length > 1) {
          report(at, 'Ports must be named when a service exposes more than one.');
        }
        if (port.nodePort !== null && resource.type !== 'ClusterIP') {
          if (port.nodePort < 30000 || port.nodePort > 32767) {
            report(at, 'Node port must be between 30000 and 32767.');
          }
        }
      });
      checkDuplicates(
        report,
        'ports',
        resource.ports.map((port) => port.name),
        'port name',
      );
      checkDuplicates(
        report,
        'ports',
        resource.ports.map((port) => `${port.port}/${port.protocol}`),
        'port',
      );
      checkPairs(report, 'selector', resource.selector, 'label');
      break;
    }

    case 'Ingress':
      if (resource.rules.length === 0) report('rules', 'An ingress needs at least one route.');
      resource.rules.forEach((rule, index) => {
        const at = `rules.${index}`;
        const host = rule.host.startsWith('*.') ? rule.host.slice(2) : rule.host;
        if (rule.host !== '' && !isDnsSubdomain(host)) {
          report(at, `"${rule.host}" is not a valid host name.`);
        }
        if (!rule.path.startsWith('/')) report(at, 'Path must start with "/".');
        checkName(report, at, rule.serviceName, 'Service name');
        checkPortNumber(report, at, rule.servicePort, 'Service port');
      });
      checkDuplicates(
        report,
        'rules',
        resource.rules.map((rule) => `${rule.host}${rule.path}`),
        'route',
      );
      checkOptionalName(report, 'ingressClassName', resource.ingressClassName, 'Ingress class');
      if (resource.tls.enabled) {
        checkOptionalName(report, 'tls.secretName', resource.tls.secretName, 'TLS secret');
      }
      break;

    case 'NetworkPolicy':
      checkPairs(report, 'podSelector', resource.podSelector, 'label');
      if (resource.ingress.mode === 'unrestricted' && resource.egress.mode === 'unrestricted') {
        report(
          'ingress.mode',
          'Restrict at least one direction: a policy that restricts neither is read by Kubernetes as "deny all ingress".',
        );
      }
      for (const direction of ['ingress', 'egress'] as const) {
        if (resource[direction].mode !== 'rules') continue;
        resource[direction].rules.forEach((rule, index) => {
          const at = `${direction}.rules.${index}`;
          if (rule.peer === 'ipBlock' && !isCidr(rule.cidr)) {
            report(at, `"${rule.cidr}" is not a valid CIDR. Example: 10.0.0.0/8.`);
          }
          if (rule.peer === 'pods' || rule.peer === 'namespaces') {
            checkPairs(report, `${at}.selector`, rule.selector, 'label');
          }
          if (rule.port !== null) checkPortNumber(report, at, rule.port);
        });
      }
      break;

    case 'ConfigMap':
      checkData(report, 'data', resource.data);
      break;

    case 'Secret': {
      checkData(report, 'data', resource.data);
      const keys = new Set(resource.data.map((entry) => entry.key));
      const required: Partial<Record<typeof resource.type, string[]>> = {
        'kubernetes.io/tls': ['tls.crt', 'tls.key'],
        'kubernetes.io/dockerconfigjson': ['.dockerconfigjson'],
      };
      for (const key of required[resource.type] ?? []) {
        if (!keys.has(key)) report('data', `A ${resource.type} secret requires the key "${key}".`);
      }
      if (
        resource.type === 'kubernetes.io/basic-auth' &&
        !keys.has('username') &&
        !keys.has('password')
      ) {
        report('data', 'A basic-auth secret requires the key "username" or "password".');
      }
      break;
    }

    case 'PersistentVolumeClaim':
      checkBytes(report, 'storage', resource.storage, 'Size', true);
      if (resource.accessModes.length === 0)
        report('accessModes', 'Select at least one access mode.');
      checkOptionalName(report, 'storageClassName', resource.storageClassName, 'Storage class');
      break;

    case 'HorizontalPodAutoscaler':
      checkName(report, 'targetName', resource.targetName, 'Target name', 253);
      checkMinimum(report, 'minReplicas', resource.minReplicas, 'Minimum replicas', 1);
      checkMinimum(report, 'maxReplicas', resource.maxReplicas, 'Maximum replicas', 1);
      if (resource.maxReplicas < resource.minReplicas) {
        report('maxReplicas', 'Maximum replicas cannot be lower than the minimum.');
      }
      checkMinimum(report, 'cpuUtilization', resource.cpuUtilization, 'CPU target', 1);
      checkMinimum(report, 'memoryUtilization', resource.memoryUtilization, 'Memory target', 1);
      if (resource.cpuUtilization === null && resource.memoryUtilization === null) {
        report('cpuUtilization', 'Set a CPU or memory target for the autoscaler to act on.');
      }
      break;

    case 'PodDisruptionBudget': {
      const percent = /^(\d+)%$/.exec(resource.value);
      if (percent ? Number(percent[1]) > 100 : !/^\d+$/.test(resource.value)) {
        report('value', 'Enter a number of pods or a percentage such as 50%.');
      }
      checkPairs(report, 'selector', resource.selector, 'label');
      break;
    }

    case 'ServiceAccount':
    case 'Namespace':
      break;
  }
}

/** Kinds whose name ends up in a label value or a DNS record, and so is limited to 63 characters. */
const SHORT_NAMES = new Set<Resource['kind']>([
  'Deployment',
  'StatefulSet',
  'DaemonSet',
  'Job',
  'Service',
  'Namespace',
]);

function nameLimit(kind: Resource['kind']): number {
  // The controller appends an 11-character suffix to the jobs it creates.
  if (kind === 'CronJob') return 52;
  return SHORT_NAMES.has(kind) ? 63 : 253;
}

/**
 * Everything that would make the API server reject the resource.
 * Pass the whole project as `siblings` to also catch name collisions.
 */
export function validateResource(resource: Resource, siblings: readonly Resource[] = []): Issue[] {
  const issues: Issue[] = [];
  const report: Report = (path, message) => issues.push({ path, message });
  const { namespaced } = kindInfo(resource.kind);

  checkName(report, 'name', resource.name, 'Name', nameLimit(resource.kind));
  if (namespaced) checkName(report, 'namespace', resource.namespace, 'Namespace');

  const clash = siblings.some(
    (other) =>
      other.id !== resource.id &&
      other.kind === resource.kind &&
      other.name === resource.name &&
      (!namespaced || other.namespace === resource.namespace),
  );
  if (clash && resource.name !== '') {
    report(
      'name',
      `Another ${resource.kind} is already named "${resource.name}"${namespaced ? ' in this namespace' : ''}.`,
    );
  }

  checkPairs(report, 'labels', resource.labels, 'label');
  checkPairs(report, 'annotations', resource.annotations, 'annotation');

  if (isWorkload(resource)) {
    checkPod(report, resource.pod, resource.kind === 'StatefulSet' ? resource.volumeClaims : []);
  }
  checkSpec(report, resource);

  return issues;
}

/** Issues for every resource, keyed by resource id. Resources without issues are absent. */
export function validateAll(resources: readonly Resource[]): Map<string, Issue[]> {
  const result = new Map<string, Issue[]>();
  for (const resource of resources) {
    const issues = validateResource(resource, resources);
    if (issues.length > 0) result.set(resource.id, issues);
  }
  return result;
}
