import { ArrowUpRight, CopyPlus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { NAME_LABEL } from '../../k8s/defaults';
import { kindInfo } from '../../k8s/kinds';
import { isWorkload, type Resource } from '../../k8s/schema';
import type { Issue } from '../../k8s/validate';
import { IconButton } from '../../ui/Button';
import { ErrorsContext, useErrors } from '../../ui/errors';
import { TextField } from '../../ui/fields';
import { KindIcon } from '../../ui/icons';
import { Pairs } from '../../ui/Rows';
import { FieldGrid, Section, Subheading } from '../../ui/Section';
import { ConfigMapForm, PersistentVolumeClaimForm, SecretForm } from './config';
import { IngressForm, NetworkPolicyForm, ServiceForm } from './networking';
import {
  HorizontalPodAutoscalerForm,
  NamespaceForm,
  PodDisruptionBudgetForm,
  ServiceAccountForm,
} from './policy';
import { WorkloadForm } from './workloads';

interface EditorProps {
  resource: Resource;
  onChange: (resource: Resource) => void;
}

function Metadata({ resource, onChange }: EditorProps) {
  const errors = useErrors();
  const { namespaced } = kindInfo(resource.kind);
  const extras = resource.labels.length + resource.annotations.length;
  // Decided once: removing the last label must not fold the list away mid-edit.
  const [startsOpen] = useState(extras > 0);

  return (
    <Section title="Metadata" paths={['name', 'namespace', 'labels', 'annotations']}>
      <FieldGrid>
        <TextField
          label="Name"
          className={namespaced ? undefined : '@md:col-span-2'}
          value={resource.name}
          error={errors.at('name')}
          onChange={(name) => {
            onChange({ ...resource, name });
          }}
          mono
        />
        {namespaced && (
          <TextField
            label="Namespace"
            value={resource.namespace}
            error={errors.at('namespace')}
            onChange={(namespace) => {
              onChange({ ...resource, namespace });
            }}
            mono
          />
        )}
      </FieldGrid>

      <details className="mt-4" open={startsOpen}>
        <summary className="inline-flex items-center gap-1 rounded text-xs font-medium text-accent hover:text-accent-strong">
          Labels and annotations
          {extras > 0 && <span className="text-subtle">({extras})</span>}
        </summary>
        <div className="mt-3 space-y-4">
          <div>
            <Subheading>Labels</Subheading>
            {isWorkload(resource) && (
              <p className="mb-2 text-xs leading-relaxed text-subtle">
                <code className="font-mono text-muted">{NAME_LABEL}</code> is set to the name
                automatically and used as the pod selector.
              </p>
            )}
            <Pairs
              path="labels"
              items={resource.labels}
              itemLabel="label"
              keyPlaceholder="app.kubernetes.io/part-of"
              onChange={(labels) => {
                onChange({ ...resource, labels });
              }}
            />
          </div>
          <div>
            <Subheading>Annotations</Subheading>
            <Pairs
              path="annotations"
              items={resource.annotations}
              itemLabel="annotation"
              keyPlaceholder="example.com/owner"
              onChange={(annotations) => {
                onChange({ ...resource, annotations });
              }}
            />
          </div>
        </div>
      </details>
    </Section>
  );
}

function KindForm({ resource, onChange }: EditorProps) {
  if (isWorkload(resource)) return <WorkloadForm value={resource} onChange={onChange} />;
  switch (resource.kind) {
    case 'Service':
      return <ServiceForm value={resource} onChange={onChange} />;
    case 'Ingress':
      return <IngressForm value={resource} onChange={onChange} />;
    case 'NetworkPolicy':
      return <NetworkPolicyForm value={resource} onChange={onChange} />;
    case 'ConfigMap':
      return <ConfigMapForm value={resource} onChange={onChange} />;
    case 'Secret':
      return <SecretForm value={resource} onChange={onChange} />;
    case 'PersistentVolumeClaim':
      return <PersistentVolumeClaimForm value={resource} onChange={onChange} />;
    case 'HorizontalPodAutoscaler':
      return <HorizontalPodAutoscalerForm value={resource} onChange={onChange} />;
    case 'PodDisruptionBudget':
      return <PodDisruptionBudgetForm value={resource} onChange={onChange} />;
    case 'ServiceAccount':
      return <ServiceAccountForm value={resource} onChange={onChange} />;
    case 'Namespace':
      return <NamespaceForm value={resource} onChange={onChange} />;
  }
}

interface ResourceEditorProps extends EditorProps {
  issues: readonly Issue[];
  onDuplicate: () => void;
  onRemove: () => void;
}

export function ResourceEditor({
  resource,
  issues,
  onChange,
  onDuplicate,
  onRemove,
}: ResourceEditorProps) {
  const info = kindInfo(resource.kind);

  return (
    <ErrorsContext value={issues}>
      <div className="mx-auto w-full max-w-3xl space-y-3 px-4 py-5 sm:px-6 sm:py-6">
        <header className="flex items-start gap-3 pb-2">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <KindIcon kind={resource.kind} className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <h2 className="text-lg font-semibold tracking-tight text-ink">{resource.kind}</h2>
              <code className="rounded bg-raised px-1.5 py-0.5 font-mono text-[11px] text-muted">
                {info.apiVersion}
              </code>
            </div>
            <p className="mt-0.5 text-[13px] text-muted">
              {info.summary}{' '}
              <a
                href={info.docs}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 whitespace-nowrap text-accent hover:text-accent-strong"
              >
                Docs
                <ArrowUpRight aria-hidden className="size-3" />
              </a>
            </p>
          </div>
          <div className="flex shrink-0">
            <IconButton label="Duplicate resource" onClick={onDuplicate}>
              <CopyPlus aria-hidden className="size-4" />
            </IconButton>
            <IconButton label="Delete resource" variant="danger" onClick={onRemove}>
              <Trash2 aria-hidden className="size-4" />
            </IconButton>
          </div>
        </header>

        <Metadata resource={resource} onChange={onChange} />
        <KindForm resource={resource} onChange={onChange} />
      </div>
    </ErrorsContext>
  );
}
