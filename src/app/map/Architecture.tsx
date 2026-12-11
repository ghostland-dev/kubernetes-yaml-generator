import { SquarePen } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Resource } from '../../k8s/schema';
import {
  defaultZone,
  FLOW_LABEL,
  layoutPlan,
  namespaceOf,
  quarterOverride,
  setQuarter,
  setZone,
  urbanModel,
  ZONE_INFO,
  ZONES,
  zoneOf,
  type PlanLayout,
} from '../../k8s/urban';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Segmented, SelectField, TextField } from '../../ui/fields';
import { Plan } from './Plan';
import { Scene } from './Scene';
import { TONES } from './shared';

type Mode = '3d' | 'map';

interface ArchitectureProps {
  resources: readonly Resource[];
  selected: Resource | null;
  onSelect: (id: string) => void;
  /** Opens the form of a resource. */
  onOpen: (id: string) => void;
  onChange: (resource: Resource) => void;
}

/**
 * The project as an urbanisation plan of the information system, flat or in
 * 3D, with the placement of the selected resource underneath.
 */
export function Architecture({
  resources,
  selected,
  onSelect,
  onOpen,
  onChange,
}: ArchitectureProps) {
  const [mode, setMode] = useState<Mode>('3d');
  const layout = useMemo(() => layoutPlan(urbanModel(resources)), [resources]);

  if (resources.length === 0) {
    return (
      <p className="p-6 text-[13px] text-subtle">
        Add a resource to see it on the urbanisation map and in the 3D scene.
      </p>
    );
  }

  const View = mode === '3d' ? Scene : Plan;

  return (
    <div className="flex h-full flex-col bg-canvas">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-3 py-2 sm:px-4">
        <Segmented
          label="View"
          value={mode}
          onChange={setMode}
          options={[
            { value: '3d', label: '3D' },
            { value: 'map', label: 'Map' },
          ]}
        />
        <ul aria-label="Zones" className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
          {layout.zones.map(({ id, count }) => (
            <li key={id} title={ZONE_INFO[id].summary} className="inline-flex items-center gap-1.5">
              <span aria-hidden className={cx('size-2 rounded-full', TONES[id].bg)} />
              {ZONE_INFO[id].label}
              <span className="font-mono text-subtle tabular-nums">{count}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="min-h-0 flex-1 p-3">
        <View layout={layout} selectedId={selected?.id ?? null} onSelect={onSelect} />
      </div>

      {selected && (
        <Placement
          resource={selected}
          layout={layout}
          onSelect={onSelect}
          onOpen={onOpen}
          onChange={onChange}
        />
      )}
    </div>
  );
}

interface PlacementProps extends Omit<ArchitectureProps, 'resources' | 'selected'> {
  resource: Resource;
  layout: PlanLayout;
}

/** Where the selected resource sits on the plan, what it is connected to, and how to move it. */
function Placement({ resource, layout, onSelect, onOpen, onChange }: PlacementProps) {
  const zone = zoneOf(resource);
  const flows = layout.flows.filter(
    ({ flow }) => flow.from === resource.id || flow.to === resource.id,
  );

  return (
    <section
      aria-label="Placement"
      className="max-h-[45%] shrink-0 overflow-y-auto border-t border-line bg-surface px-3 py-3 sm:px-4"
    >
      <div className="flex items-center gap-2">
        <span aria-hidden className={cx('size-2.5 shrink-0 rounded-sm', TONES[zone].bg)} />
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">
          {resource.kind}{' '}
          <span className="font-mono font-normal text-muted">{resource.name || 'unnamed'}</span>
        </h3>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            onOpen(resource.id);
          }}
        >
          <SquarePen aria-hidden className="size-3.5" />
          Edit
        </Button>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-3">
        <SelectField
          label="Zone"
          value={zone}
          onChange={(next) => {
            onChange(setZone(resource, next));
          }}
          options={ZONES.map(({ id, label }) => ({
            value: id,
            label: id === defaultZone(resource.kind) ? `${label} (automatic)` : label,
          }))}
        />
        <TextField
          label="Quarter"
          value={quarterOverride(resource)}
          onChange={(next) => {
            onChange(setQuarter(resource, next));
          }}
          placeholder={namespaceOf(resource)}
        />
      </div>

      {flows.length > 0 && (
        <ul aria-label="Flows" className="mt-3 flex flex-wrap gap-1.5">
          {flows.map(({ flow, from, to }) => {
            const outgoing = flow.from === resource.id;
            const other = (outgoing ? to : from).block.resource;
            return (
              <li key={`${flow.from}>${flow.to}`}>
                <button
                  type="button"
                  onClick={() => {
                    onSelect(other.id);
                  }}
                  className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink"
                >
                  {outgoing ? `${FLOW_LABEL[flow.kind]} ` : ''}
                  <span className="font-mono text-ink">
                    {other.kind} {other.name}
                  </span>
                  {outgoing ? '' : ` ${FLOW_LABEL[flow.kind]} this`}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
