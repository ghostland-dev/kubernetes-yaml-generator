import { Info } from 'lucide-react';
import { ACCESS_MODES, SECRET_TYPES, VOLUME_MODES } from '../../k8s/schema';
import { cx } from '../../ui/cx';
import { useErrors } from '../../ui/errors';
import { SelectField, TextField, Toggle } from '../../ui/fields';
import { DataRows } from '../../ui/Rows';
import { FieldGrid, Section } from '../../ui/Section';
import type { FormProps } from './types';

export function ConfigMapForm({ value, onChange }: FormProps<'ConfigMap'>) {
  return (
    <Section
      title="Data"
      paths={['data']}
      description="Each entry becomes an environment variable or a file, depending on how a workload consumes it. Paste multi-line content to store a whole file."
    >
      <DataRows
        path="data"
        items={value.data}
        onChange={(data) => {
          onChange({ ...value, data });
        }}
      />
      <Toggle
        className="mt-5"
        label="Immutable"
        description="Reject later changes. Roll out a new ConfigMap under a new name instead."
        checked={value.immutable}
        onChange={(immutable) => {
          onChange({ ...value, immutable });
        }}
      />
    </Section>
  );
}

const SECRET_KEYS: Record<(typeof SECRET_TYPES)[number], string> = {
  Opaque: 'Any keys.',
  'kubernetes.io/tls': 'Requires tls.crt and tls.key, both PEM-encoded.',
  'kubernetes.io/dockerconfigjson':
    'Requires .dockerconfigjson, the content of a Docker config file.',
  'kubernetes.io/basic-auth': 'Requires username or password.',
};

export function SecretForm({ value, onChange }: FormProps<'Secret'>) {
  return (
    <>
      <div className="flex gap-3 rounded-xl border border-line bg-accent-soft px-4 py-3 text-xs leading-relaxed text-muted">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
        <p>
          Values stay in this tab. They are written to the YAML you copy or download, and are left
          out of shared links and of the copy kept in your browser. Avoid committing the resulting
          file: use Sealed Secrets, SOPS or the External Secrets Operator.
        </p>
      </div>

      <Section title="Type">
        <FieldGrid>
          <SelectField
            label="Secret type"
            value={value.type}
            hint={SECRET_KEYS[value.type]}
            options={[
              { value: SECRET_TYPES[0], label: 'Opaque (generic)' },
              { value: SECRET_TYPES[1], label: 'TLS certificate' },
              { value: SECRET_TYPES[2], label: 'Registry credentials' },
              { value: SECRET_TYPES[3], label: 'Basic authentication' },
            ]}
            onChange={(type) => {
              onChange({ ...value, type });
            }}
          />
          <SelectField
            label="Written as"
            value={value.encoding}
            hint="Both are equivalent once applied; base64 is not encryption."
            options={[
              { value: 'stringData', label: 'Plain text (stringData)' },
              { value: 'base64', label: 'Base64 (data)' },
            ]}
            onChange={(encoding) => {
              onChange({ ...value, encoding });
            }}
          />
        </FieldGrid>
      </Section>

      <Section title="Data" paths={['data']}>
        <DataRows
          path="data"
          items={value.data}
          onChange={(data) => {
            onChange({ ...value, data });
          }}
          secret
        />
        <Toggle
          className="mt-5"
          label="Immutable"
          description="Reject later changes, which also protects against accidental updates."
          checked={value.immutable}
          onChange={(immutable) => {
            onChange({ ...value, immutable });
          }}
        />
      </Section>
    </>
  );
}

const ACCESS_MODE_LABELS: Record<(typeof ACCESS_MODES)[number], string> = {
  ReadWriteOnce: 'Read-write by one node',
  ReadOnlyMany: 'Read-only by many nodes',
  ReadWriteMany: 'Read-write by many nodes',
  ReadWriteOncePod: 'Read-write by one pod',
};

export function PersistentVolumeClaimForm({ value, onChange }: FormProps<'PersistentVolumeClaim'>) {
  const errors = useErrors();
  const modesError = errors.at('accessModes');
  return (
    <Section title="Storage" paths={['storage', 'accessModes', 'storageClassName']}>
      <FieldGrid>
        <TextField
          label="Size"
          value={value.storage}
          error={errors.at('storage')}
          placeholder="10Gi"
          onChange={(storage) => {
            onChange({ ...value, storage });
          }}
          mono
        />
        <TextField
          label="Storage class"
          value={value.storageClassName}
          error={errors.at('storageClassName')}
          hint="Empty uses the cluster default."
          placeholder="Default"
          onChange={(storageClassName) => {
            onChange({ ...value, storageClassName });
          }}
          mono
        />
        <SelectField
          label="Volume mode"
          value={value.volumeMode}
          options={[
            { value: VOLUME_MODES[0], label: 'Filesystem' },
            { value: VOLUME_MODES[1], label: 'Raw block device' },
          ]}
          onChange={(volumeMode) => {
            onChange({ ...value, volumeMode });
          }}
        />
      </FieldGrid>

      <fieldset className="mt-5">
        <legend className="mb-2 text-xs font-medium text-muted">Access modes</legend>
        <div className="grid gap-2 @md:grid-cols-2">
          {ACCESS_MODES.map((mode) => {
            const checked = value.accessModes.includes(mode);
            return (
              <label
                key={mode}
                className={cx(
                  'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors',
                  checked ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong',
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(event) => {
                    // Keep the canonical order whatever the order of the clicks.
                    const next = ACCESS_MODES.filter((other) =>
                      other === mode ? event.target.checked : value.accessModes.includes(other),
                    );
                    onChange({ ...value, accessModes: next });
                  }}
                  className="mt-0.5 size-3.5 accent-(--accent)"
                />
                <span>
                  <span className="block font-mono text-xs text-ink">{mode}</span>
                  <span className="block text-xs text-subtle">{ACCESS_MODE_LABELS[mode]}</span>
                </span>
              </label>
            );
          })}
        </div>
        {modesError && <p className="mt-2 text-xs text-bad">{modesError}</p>}
      </fieldset>
    </Section>
  );
}
