import { describe, expect, it } from 'vitest';
import { audit, AUDIT_RULES, gradeFor, PENALTY, type Finding } from './audit';
import { createResource, defaultPod, NAME_LABEL } from './defaults';
import type { PodModel, PolicyRule, Resource, ResourceOf } from './schema';

const IMAGE = 'ghcr.io/acme/app:1.4.2';
const PROBE = {
  enabled: true,
  type: 'http',
  path: '/healthz',
  port: 8080,
  initialDelaySeconds: 5,
  periodSeconds: 10,
} as const;

function goodPod(overrides: Partial<PodModel> = {}): PodModel {
  return defaultPod({ image: IMAGE, livenessProbe: PROBE, readinessProbe: PROBE, ...overrides });
}

function deployment(
  pod: Partial<PodModel> = {},
  security: Partial<PodModel['security']> = {},
): ResourceOf<'Deployment'> {
  const base = goodPod(pod);
  return {
    ...createResource('Deployment', { name: 'web', namespace: 'web' }),
    pod: { ...base, security: { ...base.security, ...security } },
  };
}

/** A deployment with the companions that make it pass every rule. */
function goodProject(workload: Resource = deployment()): Resource[] {
  const seed = { name: 'web', namespace: 'web' };
  return [
    workload,
    { ...createResource('NetworkPolicy', seed) },
    { ...createResource('PodDisruptionBudget', seed) },
  ];
}

function rules(findings: Finding[]): string[] {
  return findings.map((finding) => finding.rule);
}

function rulesFor(...resources: Resource[]): string[] {
  return rules(audit(resources).findings);
}

describe('audit', () => {
  it('gives a hardened project a clean report', () => {
    const report = audit(goodProject());
    expect(report.findings).toEqual([]);
    expect(report).toMatchObject({ score: 100, grade: 'A' });
    expect(report.passed).toBe(report.checks);
    expect(report.checks).toBeGreaterThan(10);
  });

  it('reports nothing for an empty project', () => {
    expect(audit([])).toMatchObject({ score: 100, grade: 'A', checks: 0, passed: 0, findings: [] });
  });

  it('flags a fresh deployment for what the defaults cannot know', () => {
    const fresh = createResource('Deployment');
    expect(rulesFor(fresh)).toEqual([
      'network-policy',
      'readiness-probe',
      'liveness-probe',
      'default-namespace',
      'disruption-budget',
    ]);
  });

  it('describes each finding and points at its resource', () => {
    const workload = deployment({}, { runAsNonRoot: false });
    const [finding] = audit(goodProject(workload)).findings;
    expect(finding).toMatchObject({
      rule: 'run-as-non-root',
      severity: 'high',
      title: 'Container may run as root',
      standard: 'Pod Security Standards · Restricted',
      resourceId: workload.id,
      subject: 'Deployment/web',
    });
    expect(finding?.detail).not.toBe('');
    expect(finding?.fix).not.toBe('');
  });

  it('orders findings by severity and scores them', () => {
    const report = audit(
      goodProject(
        deployment(
          { image: 'nginx', readinessProbe: { ...PROBE, enabled: false } },
          { allowPrivilegeEscalation: true },
        ),
      ),
    );
    expect(rules(report.findings)).toEqual([
      'privilege-escalation',
      'image-tag',
      'readiness-probe',
    ]);
    expect(report.counts).toEqual({ high: 1, medium: 1, low: 1, info: 0 });
    expect(report.score).toBe(100 - PENALTY.high - PENALTY.medium - PENALTY.low);
    expect(report.grade).toBe('B');
    expect(report.passed).toBe(report.checks - 3);
  });

  it('never scores below zero', () => {
    const weak = deployment(
      {
        image: 'nginx:latest',
        resources: { cpuRequest: '', memoryRequest: '', cpuLimit: '', memoryLimit: '' },
      },
      {
        runAsNonRoot: false,
        allowPrivilegeEscalation: true,
        dropAllCapabilities: false,
        seccompRuntimeDefault: false,
        readOnlyRootFilesystem: false,
        automountServiceAccountToken: true,
      },
    );
    const report = audit([weak, { ...weak, id: 'second', name: 'web-2' }]);
    expect(report.score).toBe(0);
    expect(report.grade).toBe('F');
  });

  describe('workload rules', () => {
    it.each([
      ['run-as-non-root', { runAsNonRoot: false }],
      ['privilege-escalation', { allowPrivilegeEscalation: true }],
      ['capabilities', { dropAllCapabilities: false }],
      ['seccomp', { seccompRuntimeDefault: false }],
      ['read-only-root-filesystem', { readOnlyRootFilesystem: false }],
      ['service-account-token', { automountServiceAccountToken: true }],
    ] as const)('%s', (rule, security) => {
      expect(rulesFor(...goodProject(deployment({}, security)))).toEqual([rule]);
    });

    it.each([
      ['nginx', true],
      ['nginx:latest', true],
      ['registry.local:5000/nginx', true],
      ['nginx:1.27', false],
      ['nginx@sha256:abc', false],
      ['nginx:latest@sha256:abc', false],
    ])('image-tag for %s', (image, flagged) => {
      expect(rulesFor(...goodProject(deployment({ image })))).toEqual(flagged ? ['image-tag'] : []);
    });

    it('does not judge an image that has not been entered yet', () => {
      expect(rulesFor(...goodProject(deployment({ image: '' })))).toEqual([]);
    });

    it('resource-requests and memory-limit', () => {
      const resources = { cpuRequest: '100m', memoryRequest: '', cpuLimit: '1', memoryLimit: '' };
      expect(rulesFor(...goodProject(deployment({ resources })))).toEqual([
        'resource-requests',
        'memory-limit',
      ]);
    });

    it('plaintext-secret looks at literal values with credential-like names', () => {
      const variable = { source: 'value', value: 'hunter2', refName: '', refKey: '' } as const;
      const workload = deployment({
        env: [
          { ...variable, name: 'DB_PASSWORD' },
          { ...variable, name: 'API_KEY' },
          { ...variable, name: 'LOG_LEVEL' },
          { ...variable, name: 'EMPTY_TOKEN', value: '' },
          {
            ...variable,
            name: 'JWT_SECRET',
            source: 'secret',
            value: '',
            refName: 'web',
            refKey: 'jwt',
          },
        ],
      });
      const [finding, reference] = audit(goodProject(workload)).findings;
      expect(finding?.rule).toBe('plaintext-secret');
      expect(finding?.detail).toContain('"DB_PASSWORD", "API_KEY" look like credentials');
      expect(reference?.rule).toBe('unresolved-reference');
    });

    it('default-namespace', () => {
      const seed = { name: 'web', namespace: 'default' };
      const project = goodProject({ ...deployment(), namespace: 'default' }).map((resource) => ({
        ...resource,
        ...seed,
      }));
      expect(rulesFor(...project)).toEqual(['default-namespace']);
    });

    it('single-replica, which also makes a disruption budget pointless', () => {
      expect(
        rulesFor(
          { ...deployment(), replicas: 1 },
          createResource('NetworkPolicy', { name: 'web', namespace: 'web' }),
        ),
      ).toEqual(['single-replica']);
    });

    it('network-policy requires a policy that selects the pods', () => {
      const [workload, policy, budget] = goodProject() as [
        Resource,
        ResourceOf<'NetworkPolicy'>,
        Resource,
      ];
      const unrelated = { ...policy, podSelector: [{ key: NAME_LABEL, value: 'other' }] };
      const elsewhere = { ...policy, namespace: 'other' };
      const namespaceWide = { ...policy, podSelector: [] };

      expect(rulesFor(workload, unrelated, budget)).toEqual(['network-policy']);
      expect(rulesFor(workload, elsewhere, budget)).toEqual(['network-policy']);
      expect(rulesFor(workload, namespaceWide, budget)).toEqual([]);
    });

    it('disruption-budget requires a budget that selects the pods', () => {
      const [workload, policy, budget] = goodProject() as [
        Resource,
        Resource,
        ResourceOf<'PodDisruptionBudget'>,
      ];
      const unrelated = { ...budget, selector: [{ key: NAME_LABEL, value: 'other' }] };
      expect(rulesFor(workload, policy, unrelated)).toEqual(['disruption-budget']);
    });

    it('does not expect probes, policies or budgets for jobs', () => {
      const job = {
        ...createResource('Job', { name: 'task', namespace: 'batch' }),
        pod: defaultPod({ image: IMAGE }),
      };
      const cronJob = {
        ...createResource('CronJob', { name: 'nightly', namespace: 'batch' }),
        pod: defaultPod({ image: IMAGE }),
      };
      expect(rulesFor(job, cronJob)).toEqual([]);
    });

    it('unresolved-reference lists what the project does not define', () => {
      const workload = deployment({
        serviceAccountName: 'web',
        imagePullSecret: 'registry',
        envFrom: [{ source: 'configMap', name: 'web-config' }],
        env: [
          { name: 'TOKEN', source: 'secret', value: '', refName: 'web-secrets', refKey: 'token' },
        ],
        volumes: [
          { name: 'tmp', mountPath: '/tmp', type: 'emptyDir', source: '', readOnly: false },
          {
            name: 'data',
            mountPath: '/data',
            type: 'persistentVolumeClaim',
            source: 'web-data',
            readOnly: false,
          },
          {
            name: 'cfg',
            mountPath: '/cfg',
            type: 'configMap',
            source: 'web-config',
            readOnly: true,
          },
          { name: 'tls', mountPath: '/tls', type: 'secret', source: 'web-tls', readOnly: true },
        ],
      });
      const seed = { namespace: 'web' };
      const defined = [
        createResource('ConfigMap', { ...seed, name: 'web-config' }),
        createResource('ServiceAccount', { ...seed, name: 'web' }),
        // Same name, wrong namespace: does not count.
        createResource('Secret', { name: 'web-secrets', namespace: 'other' }),
      ];
      const { findings } = audit([...goodProject(workload), ...defined]);
      const reference = findings.find((finding) => finding.rule === 'unresolved-reference');
      expect(reference?.severity).toBe('info');
      expect(reference?.detail).toBe(
        'Not defined here: Secret/web-secrets, PersistentVolumeClaim/web-data, Secret/web-tls, Secret/registry.',
      );
    });
  });

  describe('Service rules', () => {
    const service = createResource('Service', { name: 'web', namespace: 'web' });

    it('service-exposure', () => {
      expect(rulesFor(service)).toEqual([]);
      expect(rulesFor({ ...service, type: 'NodePort' })).toEqual(['service-exposure']);
      expect(rulesFor({ ...service, type: 'LoadBalancer' })).toEqual(['service-exposure']);
    });

    it('service-selector, once the project has workloads to compare with', () => {
      const stray = { ...service, selector: [{ key: NAME_LABEL, value: 'other' }] };
      expect(rulesFor(stray)).toEqual([]);
      expect(rulesFor(...goodProject(), stray)).toEqual(['service-selector']);
      expect(rulesFor(...goodProject(), service)).toEqual([]);
    });

    it('service-target-port', () => {
      const port = { name: 'http', port: 80, protocol: 'TCP', nodePort: null } as const;
      const withTarget = (targetPort: string) => ({ ...service, ports: [{ ...port, targetPort }] });
      expect(rulesFor(...goodProject(), withTarget('http'))).toEqual([]);
      expect(rulesFor(...goodProject(), withTarget('8080'))).toEqual([]);
      expect(rulesFor(...goodProject(), withTarget('9000'))).toEqual(['service-target-port']);
      // Without a target port, Kubernetes uses the service port itself.
      expect(rulesFor(...goodProject(), withTarget(''))).toEqual(['service-target-port']);
    });
  });

  describe('Ingress rules', () => {
    const ingress = createResource('Ingress', { name: 'web', namespace: 'web' });
    const service = createResource('Service', { name: 'web', namespace: 'web' });

    it('ingress-tls', () => {
      expect(rulesFor(ingress)).toEqual([]);
      expect(rulesFor({ ...ingress, tls: { enabled: false, secretName: '' } })).toEqual([
        'ingress-tls',
      ]);
    });

    it('ingress-backend, once the project has services to compare with', () => {
      const wrongPort = {
        ...ingress,
        rules: ingress.rules.map((rule) => ({ ...rule, servicePort: 8080 })),
      };
      expect(rulesFor(ingress, service)).toEqual([]);
      expect(rulesFor(wrongPort)).toEqual([]);
      expect(rulesFor(wrongPort, service)).toEqual(['ingress-backend']);
    });
  });

  describe('other rules', () => {
    it('policy-allows-all', () => {
      const policy = createResource('NetworkPolicy');
      const rule: PolicyRule = { peer: 'any', selector: [], cidr: '', port: null, protocol: 'TCP' };
      expect(rulesFor({ ...policy, ingress: { mode: 'rules', rules: [rule] } })).toEqual([
        'policy-allows-all',
      ]);
      expect(
        rulesFor({ ...policy, ingress: { mode: 'rules', rules: [{ ...rule, port: 443 }] } }),
      ).toEqual([]);
      // Rules of a direction that is not in "rules" mode are not emitted.
      expect(rulesFor({ ...policy, ingress: { mode: 'deny', rules: [rule] } })).toEqual([]);
    });

    it('secret-in-manifest', () => {
      const secret = createResource('Secret');
      expect(rulesFor(secret)).toEqual([]);
      const filled = audit([{ ...secret, data: [{ key: 'password', value: 'hunter2' }] }]);
      expect(rules(filled.findings)).toEqual(['secret-in-manifest']);
      expect(filled.score).toBe(100);
    });

    it('pod-security-level', () => {
      const namespace = createResource('Namespace', { name: 'team' });
      expect(rulesFor(namespace)).toEqual([]);
      expect(rulesFor({ ...namespace, podSecurity: 'baseline' })).toEqual([]);
      expect(rulesFor({ ...namespace, podSecurity: 'privileged' })).toEqual(['pod-security-level']);
      expect(rulesFor({ ...namespace, podSecurity: '' })).toEqual(['pod-security-level']);
    });

    it('service-account-automount', () => {
      const account = createResource('ServiceAccount');
      expect(rulesFor(account)).toEqual([]);
      expect(rulesFor({ ...account, automountServiceAccountToken: true })).toEqual([
        'service-account-automount',
      ]);
    });

    it('autoscaler-target and autoscaler-requests', () => {
      const autoscaler = createResource('HorizontalPodAutoscaler', {
        name: 'web',
        namespace: 'web',
      });
      expect(rulesFor(autoscaler)).toEqual([]);
      expect(rulesFor(...goodProject(), autoscaler)).toEqual([]);
      expect(rulesFor(...goodProject(), { ...autoscaler, targetName: 'other' })).toEqual([
        'autoscaler-target',
      ]);
      expect(rulesFor(...goodProject(), { ...autoscaler, targetKind: 'StatefulSet' })).toEqual([
        'autoscaler-target',
      ]);

      const noRequests = deployment({
        resources: { cpuRequest: '', memoryRequest: '128Mi', cpuLimit: '', memoryLimit: '256Mi' },
      });
      const report = audit([...goodProject(noRequests), { ...autoscaler, memoryUtilization: 80 }]);
      expect(rules(report.findings)).toEqual(['resource-requests', 'autoscaler-requests']);
      expect(report.findings[1]?.detail).toContain('no CPU request');
    });
  });
});

describe('gradeFor', () => {
  it.each([
    [100, 'A'],
    [90, 'A'],
    [89, 'B'],
    [75, 'B'],
    [74, 'C'],
    [60, 'C'],
    [59, 'D'],
    [40, 'D'],
    [39, 'F'],
    [0, 'F'],
  ] as const)('%i is %s', (score, grade) => {
    expect(gradeFor(score)).toBe(grade);
  });
});

describe('rule catalogue', () => {
  it('has unique identifiers and complete descriptions', () => {
    const ids = AUDIT_RULES.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const rule of AUDIT_RULES) {
      expect(rule.title).not.toBe('');
      expect(rule.fix).not.toBe('');
    }
  });
});
