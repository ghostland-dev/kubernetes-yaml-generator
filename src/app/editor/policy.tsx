import type { POD_SECURITY_LEVELS } from '../../k8s/schema';
import { BUDGET_MODES, SCALE_TARGET_KINDS } from '../../k8s/schema';
import { useErrors } from '../../ui/errors';
import { NumberField, SelectField, TextField, Toggle } from '../../ui/fields';
import { optionsOf } from '../../ui/options';
import { Pairs } from '../../ui/Rows';
import { FieldGrid, Section } from '../../ui/Section';
import type { FormProps } from './types';

export function HorizontalPodAutoscalerForm({
  value,
  onChange,
}: FormProps<'HorizontalPodAutoscaler'>) {
  const errors = useErrors();
  return (
    <>
      <Section title="Target" paths={['targetName']}>
        <FieldGrid>
          <SelectField
            label="Workload kind"
            value={value.targetKind}
            options={optionsOf(SCALE_TARGET_KINDS)}
            onChange={(targetKind) => {
              onChange({ ...value, targetKind });
            }}
          />
          <TextField
            label="Workload name"
            value={value.targetName}
            error={errors.at('targetName')}
            onChange={(targetName) => {
              onChange({ ...value, targetName });
            }}
            mono
          />
        </FieldGrid>
      </Section>

      <Section
        title="Scaling"
        paths={['minReplicas', 'maxReplicas', 'cpuUtilization', 'memoryUtilization']}
        description="Utilisation is measured against the resource requests of the target, so the workload must set them."
      >
        <FieldGrid>
          <NumberField
            label="Minimum replicas"
            value={value.minReplicas}
            error={errors.at('minReplicas')}
            onChange={(minReplicas) => {
              onChange({ ...value, minReplicas });
            }}
          />
          <NumberField
            label="Maximum replicas"
            value={value.maxReplicas}
            error={errors.at('maxReplicas')}
            onChange={(maxReplicas) => {
              onChange({ ...value, maxReplicas });
            }}
          />
          <NumberField
            label="CPU target (%)"
            value={value.cpuUtilization}
            error={errors.at('cpuUtilization')}
            placeholder="Not used"
            onChange={(cpuUtilization) => {
              onChange({ ...value, cpuUtilization });
            }}
            nullable
          />
          <NumberField
            label="Memory target (%)"
            value={value.memoryUtilization}
            error={errors.at('memoryUtilization')}
            placeholder="Not used"
            onChange={(memoryUtilization) => {
              onChange({ ...value, memoryUtilization });
            }}
            nullable
          />
        </FieldGrid>
      </Section>
    </>
  );
}

export function PodDisruptionBudgetForm({ value, onChange }: FormProps<'PodDisruptionBudget'>) {
  const errors = useErrors();
  return (
    <>
      <Section
        title="Budget"
        paths={['value']}
        description="Limits how many pods a voluntary disruption, such as a node drain, may take down at once."
      >
        <FieldGrid>
          <SelectField
            label="Rule"
            value={value.mode}
            options={[
              { value: BUDGET_MODES[1], label: 'At most this many unavailable' },
              { value: BUDGET_MODES[0], label: 'At least this many available' },
            ]}
            onChange={(mode) => {
              onChange({ ...value, mode });
            }}
          />
          <TextField
            label="Pods"
            value={value.value}
            error={errors.at('value')}
            hint="A number, or a percentage such as 50%."
            onChange={(next) => {
              onChange({ ...value, value: next });
            }}
            mono
          />
        </FieldGrid>
      </Section>

      <Section
        title="Selector"
        paths={['selector']}
        description="The budget protects the pods that carry all of these labels."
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

export function ServiceAccountForm({ value, onChange }: FormProps<'ServiceAccount'>) {
  return (
    <Section
      title="Credentials"
      description="To bind the account to a cloud identity, add the provider's annotation under Metadata."
    >
      <Toggle
        label="Mount token into pods by default"
        description="Leave off, and opt in from the workloads that call the Kubernetes API."
        checked={value.automountServiceAccountToken}
        onChange={(automountServiceAccountToken) => {
          onChange({ ...value, automountServiceAccountToken });
        }}
      />
    </Section>
  );
}

const LEVEL_HINTS: Record<(typeof POD_SECURITY_LEVELS)[number], string> = {
  '': 'No label is written: the cluster-wide default applies.',
  privileged: 'No restrictions. Only for system components that manage the node.',
  baseline: 'Blocks known privilege escalations while staying compatible with most images.',
  restricted: 'Current hardening best practice. Every template in this app complies.',
};

export function NamespaceForm({ value, onChange }: FormProps<'Namespace'>) {
  return (
    <Section
      title="Pod security"
      description="Pod Security Admission rejects pods that do not meet the level enforced on their namespace."
    >
      <SelectField
        label="Enforced level"
        value={value.podSecurity}
        hint={LEVEL_HINTS[value.podSecurity]}
        options={[
          { value: 'restricted', label: 'Restricted' },
          { value: 'baseline', label: 'Baseline' },
          { value: 'privileged', label: 'Privileged' },
          { value: '', label: 'Not set' },
        ]}
        onChange={(podSecurity) => {
          onChange({ ...value, podSecurity });
        }}
      />
    </Section>
  );
}
