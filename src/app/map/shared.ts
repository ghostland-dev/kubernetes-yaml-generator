import type { KeyboardEvent } from 'react';
import type { Kind } from '../../k8s/schema';
import type { Block, PlanLayout, ZoneId } from '../../k8s/urban';

/** What both renderings of the plan receive. */
export interface ViewProps {
  layout: PlanLayout;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** Spelled out in full so Tailwind finds every class. */
export const TONES: Record<ZoneId, { fill: string; soft: string; stroke: string; bg: string }> = {
  exchange: {
    fill: 'fill-zone-exchange',
    soft: 'fill-zone-exchange/10',
    stroke: 'stroke-zone-exchange',
    bg: 'bg-zone-exchange',
  },
  steering: {
    fill: 'fill-zone-steering',
    soft: 'fill-zone-steering/10',
    stroke: 'stroke-zone-steering',
    bg: 'bg-zone-steering',
  },
  operations: {
    fill: 'fill-zone-operations',
    soft: 'fill-zone-operations/10',
    stroke: 'stroke-zone-operations',
    bg: 'bg-zone-operations',
  },
  reference: {
    fill: 'fill-zone-reference',
    soft: 'fill-zone-reference/10',
    stroke: 'stroke-zone-reference',
    bg: 'bg-zone-reference',
  },
  data: {
    fill: 'fill-zone-data',
    soft: 'fill-zone-data/10',
    stroke: 'stroke-zone-data',
    bg: 'bg-zone-data',
  },
  foundation: {
    fill: 'fill-zone-foundation',
    soft: 'fill-zone-foundation/10',
    stroke: 'stroke-zone-foundation',
    bg: 'bg-zone-foundation',
  },
};

const SHORT: Partial<Record<Kind, string>> = {
  HorizontalPodAutoscaler: 'HPA',
  PodDisruptionBudget: 'PDB',
  PersistentVolumeClaim: 'PVC',
};

/** A kind name that fits on a block. */
export function kindLabel(kind: Kind): string {
  return SHORT[kind] ?? kind;
}

export function clip(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

/** Makes an SVG group behave like a toggle button for one block. */
export function blockButton(block: Block, selected: boolean, onSelect: () => void) {
  return {
    role: 'button',
    tabIndex: 0,
    'aria-pressed': selected,
    'aria-label': `${block.resource.kind} ${block.resource.name || 'unnamed'}`,
    onClick: onSelect,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      onSelect();
    },
  } as const;
}

/** Stroke and arrow head of a flow, highlighted when it touches the selection. */
export function flowStyle(id: string, active: boolean) {
  return {
    className: active ? 'stroke-accent' : 'stroke-subtle',
    strokeWidth: active ? 2 : 1,
    strokeOpacity: active ? 1 : 0.55,
    markerEnd: `url(#${id}-${active ? 1 : 0})`,
    fill: 'none',
  } as const;
}
