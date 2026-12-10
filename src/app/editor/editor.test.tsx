import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createResource } from '../../k8s/defaults';
import { KIND_CATALOG } from '../../k8s/kinds';
import { toManifest } from '../../k8s/manifest';
import type { Kind, Resource, ResourceOf, Workload } from '../../k8s/schema';
import { validateResource } from '../../k8s/validate';
import { ResourceEditor } from './ResourceEditor';

/**
 * Renders the editor around real state and validation, the way the app does,
 * and gives access to the resulting model.
 */
function edit<K extends Kind>(initial: ResourceOf<K>) {
  let latest: Resource = initial;
  const onDuplicate = vi.fn();
  const onRemove = vi.fn();

  function Harness() {
    const [resource, setResource] = useState<Resource>(initial);
    latest = resource;
    return (
      <ResourceEditor
        resource={resource}
        issues={validateResource(resource)}
        onChange={setResource}
        onDuplicate={onDuplicate}
        onRemove={onRemove}
      />
    );
  }

  render(<Harness />);
  return {
    get model() {
      return latest as ResourceOf<K>;
    },
    get manifest() {
      return toManifest(latest);
    },
    onDuplicate,
    onRemove,
  };
}

const field = (label: string) => screen.getByLabelText(label);
const fill = (label: string, value: string) => {
  fireEvent.change(field(label), { target: { value } });
};
const press = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const toggle = (name: string) => {
  fireEvent.click(screen.getByRole('switch', { name }));
};
const section = (title: string) => {
  const group = screen.getByRole('heading', { level: 3, name: title }).closest('details');
  if (!group) throw new Error(`No section "${title}"`);
  return within(group);
};

type WorkloadKind = Workload['kind'];

/** A workload that only lacks what the test is about. */
function ready<K extends WorkloadKind>(kind: K): ResourceOf<K> {
  const resource: Workload = createResource(kind, { name: 'web', namespace: 'shop' });
  return {
    ...resource,
    pod: { ...resource.pod, image: 'ghcr.io/acme/web:1.0.0' },
  } as ResourceOf<K>;
}

/** Reads a nested value out of a manifest, e.g. `spec.template.spec.containers.0`. */
const dig = (value: unknown, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], value);

function nth<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`No item at index ${index}`);
  return item;
}

describe('header and metadata', () => {
  it.each(KIND_CATALOG)('describes a $kind and links to its documentation', (info) => {
    edit(createResource(info.kind));
    expect(screen.getByRole('heading', { level: 2, name: info.kind })).toBeInTheDocument();
    expect(screen.getByText(info.apiVersion)).toBeInTheDocument();
    expect(screen.getByText(info.summary, { exact: false })).toBeInTheDocument();

    const docs = screen.getByRole('link', { name: 'Docs' });
    expect(docs).toHaveAttribute('href', info.docs);
    expect(docs).toHaveAttribute('rel', 'noreferrer');
    expect(docs).toHaveAttribute('target', '_blank');
  });

  it('renames and moves a resource', () => {
    const editor = edit(ready('Deployment'));
    fill('Name', 'api');
    fill('Namespace', 'backend');
    expect(editor.manifest).toMatchObject({ metadata: { name: 'api', namespace: 'backend' } });
  });

  it('has no namespace for cluster-scoped kinds', () => {
    edit(createResource('Namespace'));
    expect(screen.queryByLabelText('Namespace')).not.toBeInTheDocument();
  });

  it('edits labels and annotations', () => {
    const editor = edit(ready('Deployment'));
    press('Add label');
    fill('label 1 key', 'team');
    fill('label 1 value', 'payments');
    press('Add annotation');
    fill('annotation 1 key', 'example.com/owner');
    fill('annotation 1 value', 'ismail');

    expect(editor.manifest).toMatchObject({
      metadata: {
        labels: { team: 'payments', 'app.kubernetes.io/name': 'web' },
        annotations: { 'example.com/owner': 'ismail' },
      },
    });

    press('Remove label 1');
    press('Remove annotation 1');
    expect(editor.model.labels).toEqual([]);
    expect(editor.model.annotations).toEqual([]);
  });

  it('explains invalid input next to the field and on its section', () => {
    edit(ready('Deployment'));
    fill('Name', 'Not Valid');

    expect(field('Name')).toHaveAttribute('aria-invalid', 'true');
    expect(field('Name')).toHaveAccessibleDescription(/lowercase letters, digits or hyphens/);
    expect(section('Metadata').getByText('1 problem')).toBeInTheDocument();

    fill('Name', 'valid');
    expect(field('Name')).not.toHaveAttribute('aria-invalid');
    expect(section('Metadata').queryByText(/problem/)).not.toBeInTheDocument();
  });

  it('duplicates and deletes through the callbacks', () => {
    const editor = edit(createResource('ConfigMap'));
    press('Duplicate resource');
    press('Delete resource');
    expect(editor.onDuplicate).toHaveBeenCalledOnce();
    expect(editor.onRemove).toHaveBeenCalledOnce();
  });
});

describe('workloads', () => {
  it('configures a deployment rollout', () => {
    const editor = edit(ready('Deployment'));
    fill('Replicas', '4');
    fireEvent.change(field('Update strategy'), { target: { value: 'Recreate' } });
    expect(editor.manifest).toMatchObject({
      spec: { replicas: 4, strategy: { type: 'Recreate' } },
    });
  });

  it('keeps the last valid number while a numeric field is being retyped', () => {
    const editor = edit(ready('Deployment'));
    fill('Replicas', '');
    expect(editor.model.replicas).toBe(2);
    fill('Replicas', 'abc');
    expect(editor.model.replicas).toBe(2);
    fill('Replicas', '12');
    expect(editor.model.replicas).toBe(12);

    // Leaving a half-typed value restores what the model holds.
    fill('Replicas', '');
    fireEvent.blur(field('Replicas'));
    expect(field('Replicas')).toHaveValue('12');
  });

  it('configures the container', () => {
    const editor = edit(ready('Deployment'));
    fill('Image', 'registry.local:5000/shop@sha256:abc');
    fireEvent.change(field('Pull policy'), { target: { value: 'Always' } });
    fill('Image pull secret', 'registry-credentials');
    fill('Command', 'sh -c "exec server"');
    fill('Arguments', '--port 8080 --verbose');

    expect(editor.manifest).toMatchObject({
      spec: {
        template: {
          spec: {
            imagePullSecrets: [{ name: 'registry-credentials' }],
            containers: [
              {
                image: 'registry.local:5000/shop@sha256:abc',
                imagePullPolicy: 'Always',
                command: ['sh', '-c', 'exec server'],
                args: ['--port', '8080', '--verbose'],
              },
            ],
          },
        },
      },
    });
  });

  it('manages container ports', () => {
    const editor = edit(ready('Deployment'));
    press('Add port');
    fill('Port 2 name', 'metrics');
    fill('Port 2 number', '9090');
    fireEvent.change(field('Port 2 protocol'), { target: { value: 'UDP' } });
    expect(editor.model.pod.ports).toEqual([
      { name: 'http', containerPort: 8080, protocol: 'TCP' },
      { name: 'metrics', containerPort: 9090, protocol: 'UDP' },
    ]);

    press('Remove port 1');
    expect(editor.model.pod.ports).toEqual([
      { name: 'metrics', containerPort: 9090, protocol: 'UDP' },
    ]);
  });

  it('reports a row-level problem under the row', () => {
    edit(ready('Deployment'));
    press('Add port');
    fill('Port 2 number', '8080');
    expect(section('Container').getByText(/problem/)).toBeInTheDocument();
    expect(section('Container').getAllByText(/8080|unique|already/i).length).toBeGreaterThan(0);
  });

  it('sets environment variables from values, secrets and config maps', () => {
    const editor = edit(ready('Deployment'));
    // Collapsed while empty, but its controls are still reachable.
    const environment = section('Environment');
    fireEvent.click(environment.getByRole('button', { name: 'Add variable' }));
    fill('Variable 1 name', 'LOG_LEVEL');
    fill('Variable 1 value', 'debug');

    fireEvent.click(environment.getByRole('button', { name: 'Add variable' }));
    fill('Variable 2 name', 'DATABASE_URL');
    fireEvent.change(field('Variable 2 source'), { target: { value: 'secret' } });
    fill('Variable 2 Secret name', 'db');
    fill('Variable 2 key', 'url');

    fireEvent.click(environment.getByRole('button', { name: 'Add variable' }));
    fill('Variable 3 name', 'REGION');
    fireEvent.change(field('Variable 3 source'), { target: { value: 'configMap' } });
    fill('Variable 3 ConfigMap name', 'settings');
    fill('Variable 3 key', 'region');

    fireEvent.click(environment.getByRole('button', { name: 'Add source' }));
    fill('Source 1 name', 'shared-settings');
    fireEvent.click(environment.getByRole('button', { name: 'Add source' }));
    fireEvent.change(field('Source 2 kind'), { target: { value: 'secret' } });
    fill('Source 2 name', 'shared-credentials');

    expect(editor.manifest).toMatchObject({
      spec: {
        template: {
          spec: {
            containers: [
              {
                env: [
                  { name: 'LOG_LEVEL', value: 'debug' },
                  { name: 'DATABASE_URL', valueFrom: { secretKeyRef: { name: 'db', key: 'url' } } },
                  {
                    name: 'REGION',
                    valueFrom: { configMapKeyRef: { name: 'settings', key: 'region' } },
                  },
                ],
                envFrom: [
                  { configMapRef: { name: 'shared-settings' } },
                  { secretRef: { name: 'shared-credentials' } },
                ],
              },
            ],
          },
        },
      },
    });
    expect(environment.getByText('5 entries')).toBeInTheDocument();
  });

  it('sets requests and limits', () => {
    const editor = edit(ready('Deployment'));
    fill('CPU request', '500m');
    fill('CPU limit', '1');
    fill('Memory request', '1Gi');
    fill('Memory limit', '2Gi');
    expect(editor.model.pod.resources).toEqual({
      cpuRequest: '500m',
      cpuLimit: '1',
      memoryRequest: '1Gi',
      memoryLimit: '2Gi',
    });

    fill('Memory limit', 'lots');
    expect(field('Memory limit')).toHaveAttribute('aria-invalid', 'true');
    expect(section('Resources').getByText('1 problem')).toBeInTheDocument();
  });

  it('configures health checks', () => {
    const editor = edit(ready('Deployment'));
    const checks = section('Health checks');
    // Off until the app's endpoints are known: a wrong probe takes a workload down.
    expect(checks.queryByLabelText('Path')).not.toBeInTheDocument();
    toggle('Readiness probe');
    toggle('Liveness probe');
    const [readinessPath, livenessPath] = checks.getAllByLabelText('Path');
    const [readinessPort] = checks.getAllByLabelText('Port');
    const [readinessDelay] = checks.getAllByLabelText('Initial delay (s)');
    const [readinessPeriod] = checks.getAllByLabelText('Period (s)');
    if (!readinessPath || !livenessPath || !readinessPort || !readinessDelay || !readinessPeriod) {
      throw new Error('Missing probe fields');
    }

    fireEvent.change(readinessPath, { target: { value: '/ready' } });
    fireEvent.change(readinessPort, { target: { value: '9000' } });
    fireEvent.change(readinessDelay, { target: { value: '2' } });
    fireEvent.change(readinessPeriod, { target: { value: '15' } });
    expect(editor.model.pod.readinessProbe).toMatchObject({
      path: '/ready',
      port: 9000,
      initialDelaySeconds: 2,
      periodSeconds: 15,
    });

    // A TCP check has no path.
    const [readinessCheck] = checks.getAllByLabelText('Check');
    if (!readinessCheck) throw new Error('Missing probe type');
    fireEvent.change(readinessCheck, { target: { value: 'tcp' } });
    expect(checks.getAllByLabelText('Path')).toHaveLength(1);
    fireEvent.change(livenessPath, { target: { value: '/alive' } });
    expect(editor.model.pod.livenessProbe.path).toBe('/alive');

    toggle('Liveness probe');
    toggle('Readiness probe');
    expect(checks.queryByLabelText('Port')).not.toBeInTheDocument();
    const container = dig(editor.manifest, 'spec.template.spec.containers.0');
    expect(container).not.toHaveProperty('livenessProbe');
    expect(container).not.toHaveProperty('readinessProbe');
  });

  it('mounts volumes', () => {
    const editor = edit(ready('Deployment'));
    const volumes = section('Volumes');
    fireEvent.click(volumes.getByRole('button', { name: 'Add volume' }));
    expect(volumes.getByText('Deleted with the pod')).toBeInTheDocument();
    expect(volumes.getByText('1 volume')).toBeInTheDocument();

    fireEvent.click(volumes.getByRole('button', { name: 'Add volume' }));
    fill('Volume 2 name', 'config');
    fireEvent.change(field('Volume 2 type'), { target: { value: 'configMap' } });
    fill('Volume 2 source', 'app-config');
    fill('Volume 2 mount path', '/etc/app');
    fireEvent.click(nth(volumes.getAllByRole('checkbox', { name: 'Read-only' }), 1));

    expect(editor.model.pod.volumes).toEqual([
      { name: 'tmp', mountPath: '/tmp', type: 'emptyDir', source: '', readOnly: false },
      {
        name: 'config',
        mountPath: '/etc/app',
        type: 'configMap',
        source: 'app-config',
        readOnly: true,
      },
    ]);
    expect(volumes.getByText('2 volumes')).toBeInTheDocument();
  });

  it('relaxes and restores the security settings', () => {
    const editor = edit(ready('Deployment'));
    const security = section('Security');
    expect(security.getByText('Hardened')).toBeInTheDocument();
    expect(security.queryByRole('button', { name: /Restore/ })).not.toBeInTheDocument();

    toggle('Run as non-root');
    toggle('Read-only root filesystem');
    toggle('Drop all capabilities');
    toggle('RuntimeDefault seccomp profile');
    toggle('Allow privilege escalation');
    toggle('Mount service account token');
    fill('Run as user', '1000');
    fill('Volume group (fsGroup)', '2000');
    fill('Service account', 'web');

    expect(security.getByText('Relaxed')).toBeInTheDocument();
    expect(editor.model.pod.security).toEqual({
      runAsNonRoot: false,
      readOnlyRootFilesystem: false,
      dropAllCapabilities: false,
      seccompRuntimeDefault: false,
      allowPrivilegeEscalation: true,
      automountServiceAccountToken: true,
      runAsUser: 1000,
      fsGroup: 2000,
    });
    expect(editor.model.pod.serviceAccountName).toBe('web');

    press('Restore hardened defaults');
    expect(security.getByText('Hardened')).toBeInTheDocument();
    // The identity the image needs is not a hardening setting, so it stays.
    expect(editor.model.pod.security).toMatchObject({
      runAsNonRoot: true,
      allowPrivilegeEscalation: false,
      runAsUser: 1000,
      fsGroup: 2000,
    });

    fill('Run as user', '');
    expect(editor.model.pod.security.runAsUser).toBeNull();
  });

  it('configures a stateful set', () => {
    const editor = edit(ready('StatefulSet'));
    fill('Replicas', '3');
    fill('Governing service', 'web-headless');
    fill('Claim 1 name', 'storage');
    fill('Claim 1 mount path', '/var/lib/data');
    fill('Claim 1 size', '50Gi');
    fill('Claim 1 storage class', 'fast');
    press('Add volume claim');

    expect(editor.model).toMatchObject({
      replicas: 3,
      serviceName: 'web-headless',
      volumeClaims: [
        { name: 'storage', mountPath: '/var/lib/data', size: '50Gi', storageClassName: 'fast' },
        { name: 'data', mountPath: '/data', size: '10Gi', storageClassName: '' },
      ],
    });
    press('Remove volume claim 2');
    expect(editor.model.volumeClaims).toHaveLength(1);
  });

  it('shows only pod settings for a daemon set', () => {
    edit(ready('DaemonSet'));
    expect(screen.queryByLabelText('Replicas')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Health checks' })).toBeInTheDocument();
  });

  it('configures a job, which has no health checks', () => {
    const editor = edit(ready('Job'));
    expect(screen.queryByRole('heading', { name: 'Health checks' })).not.toBeInTheDocument();

    fill('Completions', '5');
    fill('Parallelism', '2');
    fill('Retries', '0');
    fireEvent.change(field('On failure'), { target: { value: 'OnFailure' } });
    fill('Delete after (s)', '');

    expect(editor.model.job).toEqual({
      completions: 5,
      parallelism: 2,
      backoffLimit: 0,
      restartPolicy: 'OnFailure',
      ttlSecondsAfterFinished: null,
    });
  });

  it('configures a cron job', () => {
    const editor = edit(ready('CronJob'));
    fill('Cron expression', '*/15 * * * *');
    fill('Time zone', 'Europe/Paris');
    fireEvent.change(field('If the previous run is still going'), { target: { value: 'Replace' } });
    fill('Successful runs to keep', '1');
    fill('Failed runs to keep', '5');
    toggle('Suspend');
    fill('Retries', '1');

    expect(editor.manifest).toMatchObject({
      spec: {
        schedule: '*/15 * * * *',
        timeZone: 'Europe/Paris',
        concurrencyPolicy: 'Replace',
        successfulJobsHistoryLimit: 1,
        failedJobsHistoryLimit: 5,
        suspend: true,
        jobTemplate: { spec: { backoffLimit: 1 } },
      },
    });

    fill('Cron expression', 'every day');
    expect(field('Cron expression')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('networking', () => {
  it('configures a service', () => {
    const editor = edit(createResource('Service', { name: 'web' }));
    expect(screen.queryByLabelText('Port 1 node port')).not.toBeInTheDocument();

    toggle('Headless');
    expect(editor.manifest).toMatchObject({ spec: { clusterIP: 'None' } });

    fireEvent.change(field('Type'), { target: { value: 'NodePort' } });
    expect(screen.queryByRole('switch', { name: 'Headless' })).not.toBeInTheDocument();
    fill('Port 1 name', 'web');
    fill('Port 1 number', '443');
    fill('Port 1 target port', '8443');
    fireEvent.change(field('Port 1 protocol'), { target: { value: 'TCP' } });
    fill('Port 1 node port', '30443');
    press('Add port');
    press('Remove port 2');
    fill('selector label 1 value', 'frontend');

    expect(editor.manifest).toMatchObject({
      spec: {
        type: 'NodePort',
        selector: { 'app.kubernetes.io/name': 'frontend' },
        ports: [{ name: 'web', port: 443, targetPort: 8443, nodePort: 30443 }],
      },
    });
    expect(dig(editor.manifest, 'spec')).not.toHaveProperty('clusterIP');
  });

  it('configures an ingress', () => {
    const editor = edit(createResource('Ingress', { name: 'web' }));
    fill('Route 1 host', 'shop.example.com');
    fill('Route 1 path', '/api');
    fireEvent.change(field('Route 1 path type'), { target: { value: 'Exact' } });
    fill('Route 1 service', 'api');
    fill('Route 1 service port', '8080');
    press('Add route');
    expect(screen.getByLabelText('Route 2 host')).toBeInTheDocument();
    press('Remove route 2');
    fill('Certificate secret', 'shop-tls');
    fill('Ingress class', 'traefik');

    expect(editor.manifest).toMatchObject({
      spec: {
        ingressClassName: 'traefik',
        tls: [{ secretName: 'shop-tls' }],
        rules: [
          {
            host: 'shop.example.com',
            http: {
              paths: [
                {
                  path: '/api',
                  pathType: 'Exact',
                  backend: { service: { name: 'api', port: { number: 8080 } } },
                },
              ],
            },
          },
        ],
      },
    });

    toggle('Terminate TLS');
    expect(screen.queryByLabelText('Certificate secret')).not.toBeInTheDocument();
    expect(dig(editor.manifest, 'spec')).not.toHaveProperty('tls');
  });

  it('configures a network policy', () => {
    const editor = edit(createResource('NetworkPolicy', { name: 'web' }));
    const incoming = within(screen.getByRole('radiogroup', { name: 'Incoming traffic' }));
    const outgoing = within(screen.getByRole('radiogroup', { name: 'Outgoing traffic' }));
    expect(incoming.getByRole('radio', { name: 'Deny all' })).toBeChecked();
    // DNS is only a question once egress is restricted.
    expect(screen.queryByRole('switch', { name: 'Allow DNS lookups' })).not.toBeInTheDocument();

    fireEvent.click(incoming.getByRole('radio', { name: 'Allow listed' }));
    const rules = section('Incoming traffic');
    fireEvent.click(rules.getByRole('button', { name: 'Add rule' }));
    fill('Rule 1 port', '8080');
    fireEvent.click(rules.getByRole('button', { name: 'Add rule 1 label' }));
    fill('rule 1 label 1 key', 'role');
    fill('rule 1 label 1 value', 'gateway');

    fireEvent.click(rules.getByRole('button', { name: 'Add rule' }));
    fireEvent.change(field('Rule 2 peer'), { target: { value: 'ipBlock' } });
    fill('Rule 2 CIDR', '10.0.0.0/8');
    fireEvent.change(field('Rule 2 protocol'), { target: { value: 'UDP' } });

    fireEvent.click(rules.getByRole('button', { name: 'Add rule' }));
    fireEvent.change(field('Rule 3 peer'), { target: { value: 'any' } });
    expect(rules.getAllByText(/No labels means/)).toHaveLength(1);

    fireEvent.click(rules.getByRole('button', { name: 'Add rule' }));
    fireEvent.change(field('Rule 4 peer'), { target: { value: 'namespaces' } });
    expect(rules.getByText(/Namespaces with these labels/)).toBeInTheDocument();
    fireEvent.click(rules.getByRole('button', { name: 'Remove rule 4' }));

    fireEvent.click(outgoing.getByRole('radio', { name: 'Deny all' }));
    expect(screen.getByRole('switch', { name: 'Allow DNS lookups' })).toBeChecked();

    expect(editor.model).toMatchObject({
      ingress: {
        mode: 'rules',
        rules: [
          {
            peer: 'pods',
            selector: [{ key: 'role', value: 'gateway' }],
            port: 8080,
            protocol: 'TCP',
          },
          { peer: 'ipBlock', cidr: '10.0.0.0/8', port: null, protocol: 'UDP' },
          { peer: 'any' },
        ],
      },
      egress: { mode: 'deny' },
      allowDnsEgress: true,
    });
    expect(editor.manifest).toMatchObject({ spec: { policyTypes: ['Ingress', 'Egress'] } });

    toggle('Allow DNS lookups');
    expect(editor.model.allowDnsEgress).toBe(false);

    // The pods the policy applies to.
    const applies = section('Applies to');
    fireEvent.click(applies.getByRole('button', { name: 'Remove pod label 1' }));
    expect(editor.manifest).toMatchObject({ spec: { podSelector: {} } });
  });
});

describe('configuration and storage', () => {
  it('edits config map data', () => {
    const editor = edit(createResource('ConfigMap', { name: 'settings' }));
    fill('Entry 1 key', 'app.properties');
    fill('Entry 1 value', 'mode=production\nregion=eu');
    press('Add entry');
    fill('Entry 2 key', 'LOG_LEVEL');
    fill('Entry 2 value', 'warn');
    toggle('Immutable');

    expect(editor.manifest).toMatchObject({
      immutable: true,
      data: { 'app.properties': 'mode=production\nregion=eu', LOG_LEVEL: 'warn' },
    });
    press('Remove entry 1');
    expect(editor.model.data).toEqual([{ key: 'LOG_LEVEL', value: 'warn' }]);
  });

  it('hides secret values and encodes them on request', () => {
    const editor = edit(createResource('Secret', { name: 'credentials' }));
    expect(screen.getByText(/Values stay in this tab/)).toBeInTheDocument();
    expect(field('Entry 1 value')).toHaveAttribute('type', 'password');

    fill('Entry 1 value', 'p@ss word');
    expect(editor.manifest).toMatchObject({
      type: 'Opaque',
      stringData: { password: 'p@ss word' },
    });

    fireEvent.change(field('Written as'), { target: { value: 'base64' } });
    expect(editor.manifest).toMatchObject({ data: { password: 'cEBzcyB3b3Jk' } });
    expect(editor.manifest).not.toHaveProperty('stringData');

    fireEvent.change(field('Secret type'), { target: { value: 'kubernetes.io/tls' } });
    expect(field('Secret type')).toHaveAccessibleDescription(/tls\.crt and tls\.key/);
    expect(section('Data').getAllByText(/tls\.(crt|key)/).length).toBeGreaterThan(0);
    toggle('Immutable');
    expect(editor.model).toMatchObject({ type: 'kubernetes.io/tls', immutable: true });
  });

  it('keeps the line breaks of a pasted certificate', () => {
    const editor = edit(createResource('Secret', { name: 'tls' }));
    const pem = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
    fireEvent.paste(field('Entry 1 value'), { clipboardData: { getData: () => pem } });

    expect(editor.model.data[0]?.value).toBe(pem);
    // Multi-line values need a text area; a single-line paste is left to the browser.
    expect(field('Entry 1 value').tagName).toBe('TEXTAREA');

    press('Add entry');
    fireEvent.paste(field('Entry 2 value'), { clipboardData: { getData: () => 'one line' } });
    expect(editor.model.data[1]?.value).toBe('');
  });

  it('configures a volume claim', () => {
    const editor = edit(createResource('PersistentVolumeClaim', { name: 'data' }));
    fill('Size', '100Gi');
    fill('Storage class', 'fast-ssd');
    fireEvent.change(field('Volume mode'), { target: { value: 'Block' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /ReadWriteMany/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /ReadOnlyMany/ }));

    // Kept in canonical order whatever the order of the clicks.
    expect(editor.model.accessModes).toEqual(['ReadWriteOnce', 'ReadOnlyMany', 'ReadWriteMany']);
    expect(editor.manifest).toMatchObject({
      spec: {
        storageClassName: 'fast-ssd',
        volumeMode: 'Block',
        resources: { requests: { storage: '100Gi' } },
      },
    });

    for (const mode of [/^ReadWriteOnce(?!Pod)/, /^ReadOnlyMany/, /^ReadWriteMany/]) {
      fireEvent.click(screen.getByRole('checkbox', { name: mode }));
    }
    expect(editor.model.accessModes).toEqual([]);
    expect(screen.getByText(/at least one access mode/i)).toBeInTheDocument();
  });
});

describe('scaling, resilience and cluster', () => {
  it('configures an autoscaler', () => {
    const editor = edit(createResource('HorizontalPodAutoscaler', { name: 'web' }));
    fireEvent.change(field('Workload kind'), { target: { value: 'StatefulSet' } });
    fill('Workload name', 'db');
    fill('Minimum replicas', '3');
    fill('Maximum replicas', '9');
    fill('CPU target (%)', '');
    fill('Memory target (%)', '80');

    expect(editor.model).toMatchObject({
      targetKind: 'StatefulSet',
      targetName: 'db',
      minReplicas: 3,
      maxReplicas: 9,
      cpuUtilization: null,
      memoryUtilization: 80,
    });

    fill('Maximum replicas', '1');
    expect(field('Maximum replicas')).toHaveAttribute('aria-invalid', 'true');
  });

  it('configures a disruption budget', () => {
    const editor = edit(createResource('PodDisruptionBudget', { name: 'web' }));
    fireEvent.change(field('Rule'), { target: { value: 'minAvailable' } });
    fill('Pods', '50%');
    fill('selector label 1 value', 'api');

    expect(editor.manifest).toMatchObject({
      spec: {
        minAvailable: '50%',
        selector: { matchLabels: { 'app.kubernetes.io/name': 'api' } },
      },
    });
    expect(dig(editor.manifest, 'spec')).not.toHaveProperty('maxUnavailable');
  });

  it('configures a service account', () => {
    const editor = edit(createResource('ServiceAccount', { name: 'web' }));
    expect(editor.manifest).toMatchObject({ automountServiceAccountToken: false });
    toggle('Mount token into pods by default');
    expect(editor.manifest).toMatchObject({ automountServiceAccountToken: true });
  });

  it('sets the pod security level of a namespace', () => {
    const editor = edit(createResource('Namespace', { name: 'shop' }));
    expect(editor.manifest).toMatchObject({
      metadata: { labels: { 'pod-security.kubernetes.io/enforce': 'restricted' } },
    });

    fireEvent.change(field('Enforced level'), { target: { value: 'baseline' } });
    expect(field('Enforced level')).toHaveAccessibleDescription(/compatible with most images/);
    expect(editor.manifest).toMatchObject({
      metadata: { labels: { 'pod-security.kubernetes.io/enforce': 'baseline' } },
    });

    fireEvent.change(field('Enforced level'), { target: { value: '' } });
    expect(dig(editor.manifest, 'metadata')).not.toHaveProperty('labels');
  });
});
