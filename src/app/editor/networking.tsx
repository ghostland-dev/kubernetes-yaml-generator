import {
  PATH_TYPES,
  PROTOCOLS,
  SERVICE_TYPES,
  type IngressRule,
  type PolicyDirection,
  type PolicyRule,
  type ServicePort,
} from '../../k8s/schema';
import { useErrors } from '../../ui/errors';
import {
  Input,
  NumberInput,
  Segmented,
  Select,
  SelectField,
  TextField,
  Toggle,
} from '../../ui/fields';
import { optionsOf, type Option } from '../../ui/options';
import { Pairs, Rows } from '../../ui/Rows';
import { FieldGrid, Section, Subheading } from '../../ui/Section';
import type { FormProps } from './types';

export function ServiceForm({ value, onChange }: FormProps<'Service'>) {
  const external = value.type !== 'ClusterIP';
  return (
    <>
      <Section title="Exposure">
        <SelectField
          label="Type"
          value={value.type}
          options={[
            { value: SERVICE_TYPES[0], label: 'ClusterIP — inside the cluster only' },
            { value: SERVICE_TYPES[1], label: 'NodePort — a port on every node' },
            { value: SERVICE_TYPES[2], label: 'LoadBalancer — a cloud load balancer' },
          ]}
          onChange={(type) => {
            onChange({ ...value, type });
          }}
        />
        {!external && (
          <Toggle
            className="mt-4"
            label="Headless"
            description="No virtual IP: DNS returns the pod addresses directly. Used by StatefulSets."
            checked={value.headless}
            onChange={(headless) => {
              onChange({ ...value, headless });
            }}
          />
        )}
      </Section>

      <Section title="Ports" paths={['ports']}>
        <Rows
          path="ports"
          items={value.ports}
          onChange={(ports) => {
            onChange({ ...value, ports });
          }}
          create={(): ServicePort => ({
            name: '',
            port: 80,
            targetPort: '',
            protocol: 'TCP',
            nodePort: null,
          })}
          addLabel="Add port"
          itemLabel="port"
          columns={
            external
              ? '@md:grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)_5.5rem_6rem]'
              : '@md:grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)_5.5rem]'
          }
          headers={['Name', 'Port', 'Target port', 'Protocol', ...(external ? ['Node port'] : [])]}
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
                value={port.port}
                onChange={(number) => {
                  update({ port: number });
                }}
              />
              <Input
                label={`Port ${index + 1} target port`}
                value={port.targetPort}
                placeholder="Same as port"
                onChange={(targetPort) => {
                  update({ targetPort });
                }}
                mono
              />
              <Select
                label={`Port ${index + 1} protocol`}
                value={port.protocol}
                options={optionsOf(PROTOCOLS)}
                onChange={(protocol) => {
                  update({ protocol });
                }}
              />
              {external && (
                <NumberInput
                  label={`Port ${index + 1} node port`}
                  value={port.nodePort}
                  placeholder="Auto"
                  onChange={(nodePort) => {
                    update({ nodePort });
                  }}
                  nullable
                />
              )}
            </>
          )}
        </Rows>
      </Section>

      <Section
        title="Selector"
        paths={['selector']}
        description="Traffic goes to the pods that carry all of these labels."
      >
        <Pairs
          path="selector"
          items={value.selector}
          itemLabel="selector label"
          onChange={(selector) => {
            onChange({ ...value, selector });
          }}
        />
      </Section>
    </>
  );
}

export function IngressForm({ value, onChange }: FormProps<'Ingress'>) {
  const errors = useErrors();
  return (
    <>
      <Section
        title="Routes"
        paths={['rules']}
        description="Each route sends a host and path to a service. Leave the host empty to match any host."
      >
        <Rows
          path="rules"
          items={value.rules}
          onChange={(rules) => {
            onChange({ ...value, rules });
          }}
          create={(): IngressRule => ({
            host: '',
            path: '/',
            pathType: 'Prefix',
            serviceName: value.name,
            servicePort: 80,
          })}
          addLabel="Add route"
          itemLabel="route"
          columns="@md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]"
        >
          {(rule, update, index) => (
            <>
              <Input
                label={`Route ${index + 1} host`}
                value={rule.host}
                placeholder="app.example.com"
                onChange={(host) => {
                  update({ host });
                }}
                mono
              />
              <Input
                label={`Route ${index + 1} path`}
                value={rule.path}
                placeholder="/"
                onChange={(path) => {
                  update({ path });
                }}
                mono
              />
              <Select
                label={`Route ${index + 1} path type`}
                value={rule.pathType}
                options={[
                  { value: PATH_TYPES[0], label: 'Prefix' },
                  { value: PATH_TYPES[1], label: 'Exact' },
                  { value: PATH_TYPES[2], label: 'Controller-specific' },
                ]}
                onChange={(pathType) => {
                  update({ pathType });
                }}
              />
              <Input
                label={`Route ${index + 1} service`}
                className="@md:col-span-2"
                value={rule.serviceName}
                placeholder="Service name"
                onChange={(serviceName) => {
                  update({ serviceName });
                }}
                mono
              />
              <NumberInput
                label={`Route ${index + 1} service port`}
                value={rule.servicePort}
                onChange={(servicePort) => {
                  update({ servicePort });
                }}
              />
            </>
          )}
        </Rows>
      </Section>

      <Section title="TLS and controller" paths={['tls', 'ingressClassName']}>
        <Toggle
          label="Terminate TLS"
          description="Serve the hosts above over HTTPS with a certificate stored in a secret."
          checked={value.tls.enabled}
          onChange={(enabled) => {
            onChange({ ...value, tls: { ...value.tls, enabled } });
          }}
        />
        <FieldGrid className="mt-4">
          {value.tls.enabled && (
            <TextField
              label="Certificate secret"
              value={value.tls.secretName}
              error={errors.at('tls.secretName')}
              hint="Empty uses the controller's default certificate."
              onChange={(secretName) => {
                onChange({ ...value, tls: { ...value.tls, secretName } });
              }}
              mono
            />
          )}
          <TextField
            label="Ingress class"
            value={value.ingressClassName}
            error={errors.at('ingressClassName')}
            hint="Which controller serves this ingress."
            placeholder="Cluster default"
            onChange={(ingressClassName) => {
              onChange({ ...value, ingressClassName });
            }}
            mono
          />
        </FieldGrid>
      </Section>
    </>
  );
}

const MODE_OPTIONS: Option<PolicyDirection['mode']>[] = [
  { value: 'unrestricted', label: 'Unrestricted' },
  { value: 'deny', label: 'Deny all' },
  { value: 'rules', label: 'Allow listed' },
];

const PEER_OPTIONS: Option<PolicyRule['peer']>[] = [
  { value: 'pods', label: 'Pods' },
  { value: 'namespaces', label: 'Namespaces' },
  { value: 'ipBlock', label: 'IP range' },
  { value: 'any', label: 'Anywhere' },
];

interface DirectionProps {
  path: 'ingress' | 'egress';
  direction: PolicyDirection;
  onChange: (direction: PolicyDirection) => void;
}

function DirectionFields({ path, direction, onChange }: DirectionProps) {
  const errors = useErrors();
  const subject = path === 'ingress' ? 'Allow from' : 'Allow to';
  const modeError = errors.at(`${path}.mode`);

  return (
    <div>
      <Segmented
        label={`${path === 'ingress' ? 'Incoming' : 'Outgoing'} traffic`}
        value={direction.mode}
        options={MODE_OPTIONS}
        onChange={(mode) => {
          onChange({ ...direction, mode });
        }}
      />
      {modeError && <p className="mt-2 text-xs leading-relaxed text-bad">{modeError}</p>}

      {direction.mode === 'rules' && (
        <div className="mt-4">
          <Rows
            path={`${path}.rules`}
            items={direction.rules}
            onChange={(rules) => {
              onChange({ ...direction, rules });
            }}
            create={(): PolicyRule => ({
              peer: 'pods',
              selector: [],
              cidr: '',
              port: null,
              protocol: 'TCP',
            })}
            addLabel="Add rule"
            itemLabel="rule"
            columns="@md:grid-cols-[minmax(0,1fr)_6rem_5.5rem]"
            headers={[subject, 'Port', 'Protocol']}
          >
            {(rule, update, index) => (
              <>
                <Select
                  label={`Rule ${index + 1} peer`}
                  value={rule.peer}
                  options={PEER_OPTIONS}
                  onChange={(peer) => {
                    update({ peer });
                  }}
                />
                <NumberInput
                  label={`Rule ${index + 1} port`}
                  value={rule.port}
                  placeholder="Any"
                  onChange={(port) => {
                    update({ port });
                  }}
                  nullable
                />
                <Select
                  label={`Rule ${index + 1} protocol`}
                  value={rule.protocol}
                  options={optionsOf(PROTOCOLS)}
                  onChange={(protocol) => {
                    update({ protocol });
                  }}
                />
                {rule.peer === 'ipBlock' && (
                  <Input
                    label={`Rule ${index + 1} CIDR`}
                    className="@md:col-span-3"
                    value={rule.cidr}
                    placeholder="10.0.0.0/8"
                    onChange={(cidr) => {
                      update({ cidr });
                    }}
                    mono
                  />
                )}
                {(rule.peer === 'pods' || rule.peer === 'namespaces') && (
                  <div className="rounded-lg border border-dashed border-line px-3 py-2.5 @md:col-span-3">
                    <p className="mb-2 text-xs text-subtle">
                      {rule.peer === 'pods'
                        ? 'Pods in this namespace with these labels. No labels means every pod.'
                        : 'Namespaces with these labels. No labels means every namespace.'}
                    </p>
                    <Pairs
                      path={`${path}.rules.${index}.selector`}
                      items={rule.selector}
                      itemLabel={`rule ${index + 1} label`}
                      keyPlaceholder={
                        rule.peer === 'namespaces'
                          ? 'kubernetes.io/metadata.name'
                          : 'app.kubernetes.io/name'
                      }
                      onChange={(selector) => {
                        update({ selector });
                      }}
                    />
                  </div>
                )}
              </>
            )}
          </Rows>
        </div>
      )}
    </div>
  );
}

export function NetworkPolicyForm({ value, onChange }: FormProps<'NetworkPolicy'>) {
  return (
    <>
      <Section
        title="Applies to"
        paths={['podSelector']}
        description="Pods in this namespace with all of these labels. No labels applies the policy to every pod in the namespace."
      >
        <Pairs
          path="podSelector"
          items={value.podSelector}
          itemLabel="pod label"
          onChange={(podSelector) => {
            onChange({ ...value, podSelector });
          }}
        />
      </Section>

      <Section title="Incoming traffic" paths={['ingress']}>
        <DirectionFields
          path="ingress"
          direction={value.ingress}
          onChange={(ingress) => {
            onChange({ ...value, ingress });
          }}
        />
      </Section>

      <Section title="Outgoing traffic" paths={['egress']}>
        <DirectionFields
          path="egress"
          direction={value.egress}
          onChange={(egress) => {
            onChange({ ...value, egress });
          }}
        />
        {value.egress.mode !== 'unrestricted' && (
          <>
            <div className="mt-5">
              <Subheading>Built-in exceptions</Subheading>
            </div>
            <Toggle
              label="Allow DNS lookups"
              description="Keep cluster DNS reachable. Without it, the pods cannot resolve service names."
              checked={value.allowDnsEgress}
              onChange={(allowDnsEgress) => {
                onChange({ ...value, allowDnsEgress });
              }}
            />
          </>
        )}
      </Section>
    </>
  );
}
