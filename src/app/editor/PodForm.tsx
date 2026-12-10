import { ShieldCheck } from 'lucide-react';
import { HARDENED_SECURITY } from '../../k8s/defaults';
import type { ENV_FROM_SOURCES } from '../../k8s/schema';
import {
  IMAGE_PULL_POLICIES,
  PROTOCOLS,
  type EnvVar,
  type PodModel,
  type Probe,
  type SecuritySettings,
  type Volume,
} from '../../k8s/schema';
import { Button } from '../../ui/Button';
import { useErrors } from '../../ui/errors';
import {
  Input,
  NumberField,
  NumberInput,
  Select,
  SelectField,
  TextField,
  Toggle,
} from '../../ui/fields';
import { optionsOf, type Option } from '../../ui/options';
import { Rows } from '../../ui/Rows';
import { FieldGrid, Section, Subheading } from '../../ui/Section';

const ENV_SOURCE_OPTIONS: Option<EnvVar['source']>[] = [
  { value: 'value', label: 'Value' },
  { value: 'secret', label: 'Secret' },
  { value: 'configMap', label: 'ConfigMap' },
];

const ENV_FROM_OPTIONS: Option<(typeof ENV_FROM_SOURCES)[number]>[] = [
  { value: 'configMap', label: 'ConfigMap' },
  { value: 'secret', label: 'Secret' },
];

const VOLUME_OPTIONS: Option<Volume['type']>[] = [
  { value: 'emptyDir', label: 'Scratch space' },
  { value: 'configMap', label: 'ConfigMap' },
  { value: 'secret', label: 'Secret' },
  { value: 'persistentVolumeClaim', label: 'Volume claim' },
];

const PROBE_OPTIONS: Option<Probe['type']>[] = [
  { value: 'http', label: 'HTTP GET' },
  { value: 'tcp', label: 'TCP connect' },
];

function count(
  items: readonly unknown[],
  singular: string,
  plural = `${singular}s`,
): string | undefined {
  if (items.length === 0) return undefined;
  return `${items.length} ${items.length === 1 ? singular : plural}`;
}

interface ProbeFieldsProps {
  label: string;
  description: string;
  path: string;
  probe: Probe;
  onChange: (probe: Probe) => void;
}

function ProbeFields({ label, description, path, probe, onChange }: ProbeFieldsProps) {
  const errors = useErrors();
  return (
    <div>
      <Toggle
        label={label}
        description={description}
        checked={probe.enabled}
        onChange={(enabled) => {
          onChange({ ...probe, enabled });
        }}
      />
      {probe.enabled && (
        <FieldGrid className="mt-3 @md:grid-cols-4">
          <SelectField
            label="Check"
            className="@md:col-span-2"
            value={probe.type}
            options={PROBE_OPTIONS}
            onChange={(type) => {
              onChange({ ...probe, type });
            }}
          />
          {probe.type === 'http' && (
            <TextField
              label="Path"
              className="@md:col-span-2"
              value={probe.path}
              error={errors.at(`${path}.path`)}
              onChange={(value) => {
                onChange({ ...probe, path: value });
              }}
              mono
            />
          )}
          <NumberField
            label="Port"
            value={probe.port}
            error={errors.at(`${path}.port`)}
            onChange={(port) => {
              onChange({ ...probe, port });
            }}
          />
          <NumberField
            label="Initial delay (s)"
            value={probe.initialDelaySeconds}
            error={errors.at(`${path}.initialDelaySeconds`)}
            onChange={(initialDelaySeconds) => {
              onChange({ ...probe, initialDelaySeconds });
            }}
          />
          <NumberField
            label="Period (s)"
            value={probe.periodSeconds}
            error={errors.at(`${path}.periodSeconds`)}
            onChange={(periodSeconds) => {
              onChange({ ...probe, periodSeconds });
            }}
          />
        </FieldGrid>
      )}
    </div>
  );
}

function isHardened(security: SecuritySettings): boolean {
  return (
    security.runAsNonRoot &&
    security.readOnlyRootFilesystem &&
    !security.allowPrivilegeEscalation &&
    security.dropAllCapabilities &&
    security.seccompRuntimeDefault &&
    !security.automountServiceAccountToken
  );
}

interface PodFormProps {
  pod: PodModel;
  onChange: (pod: PodModel) => void;
  /** Long-running workloads get health checks; jobs do not. */
  longRunning: boolean;
}

/** The container and pod settings shared by every workload kind. */
export function PodForm({ pod, onChange, longRunning }: PodFormProps) {
  const errors = useErrors();
  const set = <K extends keyof PodModel>(key: K, value: PodModel[K]) => {
    onChange({ ...pod, [key]: value });
  };
  const setSecurity = (patch: Partial<SecuritySettings>) => {
    set('security', { ...pod.security, ...patch });
  };
  const { security, resources } = pod;

  return (
    <>
      <Section
        title="Container"
        paths={['pod.image', 'pod.command', 'pod.args', 'pod.ports', 'pod.imagePullSecret']}
      >
        <FieldGrid>
          <TextField
            label="Image"
            className="@md:col-span-2"
            value={pod.image}
            error={errors.at('pod.image')}
            hint="Pin a version or a digest so every pod runs the same code."
            placeholder="registry.example.com/team/app:1.4.2"
            onChange={(image) => {
              set('image', image);
            }}
            mono
          />
          <SelectField
            label="Pull policy"
            value={pod.imagePullPolicy}
            options={optionsOf(IMAGE_PULL_POLICIES)}
            onChange={(policy) => {
              set('imagePullPolicy', policy);
            }}
          />
          <TextField
            label="Image pull secret"
            value={pod.imagePullSecret}
            error={errors.at('pod.imagePullSecret')}
            placeholder="For private registries"
            onChange={(secret) => {
              set('imagePullSecret', secret);
            }}
            mono
          />
          <TextField
            label="Command"
            value={pod.command}
            error={errors.at('pod.command')}
            hint="Replaces the image entrypoint."
            placeholder='sh -c "exec server"'
            onChange={(command) => {
              set('command', command);
            }}
            mono
          />
          <TextField
            label="Arguments"
            value={pod.args}
            error={errors.at('pod.args')}
            hint="Quote values that contain spaces."
            placeholder="--port 8080"
            onChange={(args) => {
              set('args', args);
            }}
            mono
          />
        </FieldGrid>

        <div className="mt-5">
          <Subheading>Ports</Subheading>
          <Rows
            path="pod.ports"
            items={pod.ports}
            onChange={(ports) => {
              set('ports', ports);
            }}
            create={() => ({ name: '', containerPort: 8080, protocol: 'TCP' as const })}
            addLabel="Add port"
            itemLabel="port"
            columns="@md:grid-cols-[minmax(0,1fr)_7rem_6rem]"
            headers={['Name', 'Port', 'Protocol']}
          >
            {(port, update, index) => (
              <>
                <Input
                  label={`Port ${index + 1} name`}
                  value={port.name}
                  placeholder="http"
                  onChange={(name) => {
                    update({ name });
                  }}
                  mono
                />
                <NumberInput
                  label={`Port ${index + 1} number`}
                  value={port.containerPort}
                  onChange={(containerPort) => {
                    update({ containerPort });
                  }}
                />
                <Select
                  label={`Port ${index + 1} protocol`}
                  value={port.protocol}
                  options={optionsOf(PROTOCOLS)}
                  onChange={(protocol) => {
                    update({ protocol });
                  }}
                />
              </>
            )}
          </Rows>
        </div>
      </Section>

      <Section
        title="Environment"
        summary={count([...pod.env, ...pod.envFrom], 'entry', 'entries')}
        paths={['pod.env', 'pod.envFrom']}
        defaultOpen={pod.env.length + pod.envFrom.length > 0}
        description="Reference a Secret for anything sensitive: literal values are readable by everyone who can view the workload."
      >
        <Subheading>Variables</Subheading>
        <Rows
          path="pod.env"
          items={pod.env}
          onChange={(env) => {
            set('env', env);
          }}
          create={(): EnvVar => ({ name: '', source: 'value', value: '', refName: '', refKey: '' })}
          addLabel="Add variable"
          itemLabel="variable"
          columns="@md:grid-cols-[minmax(0,1fr)_7.5rem_minmax(0,1.5fr)]"
          headers={['Name', 'Source', 'Value or reference']}
        >
          {(variable, update, index) => (
            <>
              <Input
                label={`Variable ${index + 1} name`}
                value={variable.name}
                placeholder="LOG_LEVEL"
                onChange={(name) => {
                  update({ name });
                }}
                mono
              />
              <Select
                label={`Variable ${index + 1} source`}
                value={variable.source}
                options={ENV_SOURCE_OPTIONS}
                onChange={(source) => {
                  update({ source });
                }}
              />
              {variable.source === 'value' ? (
                <Input
                  label={`Variable ${index + 1} value`}
                  value={variable.value}
                  placeholder="value"
                  onChange={(value) => {
                    update({ value });
                  }}
                  mono
                />
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    label={`Variable ${index + 1} ${variable.source === 'secret' ? 'Secret' : 'ConfigMap'} name`}
                    value={variable.refName}
                    placeholder="name"
                    onChange={(refName) => {
                      update({ refName });
                    }}
                    mono
                  />
                  <Input
                    label={`Variable ${index + 1} key`}
                    value={variable.refKey}
                    placeholder="key"
                    onChange={(refKey) => {
                      update({ refKey });
                    }}
                    mono
                  />
                </div>
              )}
            </>
          )}
        </Rows>

        <div className="mt-5">
          <Subheading>Import every key from</Subheading>
          <Rows
            path="pod.envFrom"
            items={pod.envFrom}
            onChange={(envFrom) => {
              set('envFrom', envFrom);
            }}
            create={() => ({ source: 'configMap' as const, name: '' })}
            addLabel="Add source"
            itemLabel="source"
            columns="@md:grid-cols-[8.5rem_minmax(0,1fr)]"
          >
            {(source, update, index) => (
              <>
                <Select
                  label={`Source ${index + 1} kind`}
                  value={source.source}
                  options={ENV_FROM_OPTIONS}
                  onChange={(kind) => {
                    update({ source: kind });
                  }}
                />
                <Input
                  label={`Source ${index + 1} name`}
                  value={source.name}
                  placeholder="name"
                  onChange={(name) => {
                    update({ name });
                  }}
                  mono
                />
              </>
            )}
          </Rows>
        </div>
      </Section>

      <Section
        title="Resources"
        paths={['pod.resources']}
        description="Requests reserve capacity for scheduling; limits cap what the container may use. A memory limit is essential, a CPU limit is optional and often left out to avoid throttling."
      >
        <FieldGrid>
          <TextField
            label="CPU request"
            value={resources.cpuRequest}
            error={errors.at('pod.resources.cpuRequest')}
            placeholder="100m"
            onChange={(cpuRequest) => {
              set('resources', { ...resources, cpuRequest });
            }}
            mono
          />
          <TextField
            label="CPU limit"
            value={resources.cpuLimit}
            error={errors.at('pod.resources.cpuLimit')}
            placeholder="None"
            onChange={(cpuLimit) => {
              set('resources', { ...resources, cpuLimit });
            }}
            mono
          />
          <TextField
            label="Memory request"
            value={resources.memoryRequest}
            error={errors.at('pod.resources.memoryRequest')}
            placeholder="128Mi"
            onChange={(memoryRequest) => {
              set('resources', { ...resources, memoryRequest });
            }}
            mono
          />
          <TextField
            label="Memory limit"
            value={resources.memoryLimit}
            error={errors.at('pod.resources.memoryLimit')}
            placeholder="256Mi"
            onChange={(memoryLimit) => {
              set('resources', { ...resources, memoryLimit });
            }}
            mono
          />
        </FieldGrid>
      </Section>

      {longRunning && (
        <Section title="Health checks" paths={['pod.livenessProbe', 'pod.readinessProbe']}>
          <div className="space-y-5">
            <ProbeFields
              label="Readiness probe"
              description="Traffic is only sent to the pod while this check passes."
              path="pod.readinessProbe"
              probe={pod.readinessProbe}
              onChange={(probe) => {
                set('readinessProbe', probe);
              }}
            />
            <ProbeFields
              label="Liveness probe"
              description="The container is restarted when this check keeps failing."
              path="pod.livenessProbe"
              probe={pod.livenessProbe}
              onChange={(probe) => {
                set('livenessProbe', probe);
              }}
            />
          </div>
        </Section>
      )}

      <Section
        title="Volumes"
        summary={count(pod.volumes, 'volume')}
        paths={['pod.volumes']}
        defaultOpen={pod.volumes.length > 0}
        description="With a read-only root filesystem, mount scratch space wherever the app writes, typically /tmp."
      >
        <Rows
          path="pod.volumes"
          items={pod.volumes}
          onChange={(volumes) => {
            set('volumes', volumes);
          }}
          create={(): Volume => ({
            name: 'tmp',
            mountPath: '/tmp',
            type: 'emptyDir',
            source: '',
            readOnly: false,
          })}
          addLabel="Add volume"
          itemLabel="volume"
          columns="@md:grid-cols-[minmax(0,1fr)_10.5rem_minmax(0,1fr)]"
        >
          {(volume, update, index) => (
            <>
              <Input
                label={`Volume ${index + 1} name`}
                value={volume.name}
                placeholder="name"
                onChange={(name) => {
                  update({ name });
                }}
                mono
              />
              <Select
                label={`Volume ${index + 1} type`}
                value={volume.type}
                options={VOLUME_OPTIONS}
                onChange={(type) => {
                  update({ type });
                }}
              />
              {volume.type === 'emptyDir' ? (
                <span className="hidden items-center px-1 text-xs text-subtle @md:flex">
                  Deleted with the pod
                </span>
              ) : (
                <Input
                  label={`Volume ${index + 1} source`}
                  value={volume.source}
                  placeholder={`${VOLUME_OPTIONS.find((option) => option.value === volume.type)?.label ?? 'Source'} name`}
                  onChange={(source) => {
                    update({ source });
                  }}
                  mono
                />
              )}
              <Input
                label={`Volume ${index + 1} mount path`}
                className="@md:col-span-2"
                value={volume.mountPath}
                placeholder="/path/in/container"
                onChange={(mountPath) => {
                  update({ mountPath });
                }}
                mono
              />
              <label className="flex items-center gap-2 px-1 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={volume.readOnly}
                  onChange={(event) => {
                    update({ readOnly: event.target.checked });
                  }}
                  className="size-3.5 accent-(--accent)"
                />
                Read-only
              </label>
            </>
          )}
        </Rows>
      </Section>

      <Section
        title="Security"
        summary={isHardened(security) ? 'Hardened' : 'Relaxed'}
        paths={['pod.security', 'pod.serviceAccountName']}
        description="New workloads start with the restricted Pod Security Standard, a read-only filesystem and no API token. Relax a setting only when the app cannot run without it."
      >
        <div className="space-y-4">
          <Toggle
            label="Run as non-root"
            description="Refuse to start if the image would run as root."
            checked={security.runAsNonRoot}
            onChange={(runAsNonRoot) => {
              setSecurity({ runAsNonRoot });
            }}
          />
          <Toggle
            label="Read-only root filesystem"
            description="The container cannot modify its own files, only mounted volumes."
            checked={security.readOnlyRootFilesystem}
            onChange={(readOnlyRootFilesystem) => {
              setSecurity({ readOnlyRootFilesystem });
            }}
          />
          <Toggle
            label="Drop all capabilities"
            description="Remove every Linux capability from the container."
            checked={security.dropAllCapabilities}
            onChange={(dropAllCapabilities) => {
              setSecurity({ dropAllCapabilities });
            }}
          />
          <Toggle
            label="RuntimeDefault seccomp profile"
            description="Filter system calls with the container runtime's default profile."
            checked={security.seccompRuntimeDefault}
            onChange={(seccompRuntimeDefault) => {
              setSecurity({ seccompRuntimeDefault });
            }}
          />
          <Toggle
            label="Allow privilege escalation"
            description="Let processes gain more privileges than their parent. Keep this off."
            checked={security.allowPrivilegeEscalation}
            onChange={(allowPrivilegeEscalation) => {
              setSecurity({ allowPrivilegeEscalation });
            }}
          />
          <Toggle
            label="Mount service account token"
            description="Give the container credentials for the Kubernetes API. Only for apps that call it."
            checked={security.automountServiceAccountToken}
            onChange={(automountServiceAccountToken) => {
              setSecurity({ automountServiceAccountToken });
            }}
          />
        </div>

        <FieldGrid className="mt-5 @md:grid-cols-3">
          <NumberField
            label="Run as user"
            value={security.runAsUser}
            error={errors.at('pod.security.runAsUser')}
            placeholder="Image default"
            onChange={(runAsUser) => {
              setSecurity({ runAsUser });
            }}
            nullable
          />
          <NumberField
            label="Volume group (fsGroup)"
            value={security.fsGroup}
            error={errors.at('pod.security.fsGroup')}
            placeholder="None"
            onChange={(fsGroup) => {
              setSecurity({ fsGroup });
            }}
            nullable
          />
          <TextField
            label="Service account"
            value={pod.serviceAccountName}
            error={errors.at('pod.serviceAccountName')}
            placeholder="default"
            onChange={(name) => {
              set('serviceAccountName', name);
            }}
            mono
          />
        </FieldGrid>

        {!isHardened(security) && (
          <Button
            className="mt-5"
            size="sm"
            onClick={() => {
              const { runAsUser, fsGroup } = security;
              set('security', { ...HARDENED_SECURITY, runAsUser, fsGroup });
            }}
          >
            <ShieldCheck aria-hidden className="size-3.5" />
            Restore hardened defaults
          </Button>
        )}
      </Section>
    </>
  );
}
