import { kindInfo } from './kinds';
import { isWorkload, type Kind, type Resource } from './schema';
import { covers, podLabels, selects } from './util';

/**
 * The project seen as an information-system urbanisation plan: zones hold
 * quarters, quarters hold blocks, and flows connect the blocks.
 *
 * Every resource is placed automatically, the zone from its kind and the
 * quarter from its namespace. Either can be overridden with an annotation, so
 * a reclassification travels with the manifest, the share link and the undo
 * history like any other edit.
 */
export const ZONES = [
  { id: 'exchange', label: 'Exchange', summary: 'Entry points: how traffic reaches the system.' },
  { id: 'steering', label: 'Steering', summary: 'Scaling and availability rules.' },
  { id: 'operations', label: 'Operations', summary: 'Workloads that run the business logic.' },
  { id: 'reference', label: 'Reference', summary: 'Shared configuration and credentials.' },
  { id: 'data', label: 'Data', summary: 'Durable state.' },
  { id: 'foundation', label: 'Foundation', summary: 'Namespaces, identities and network rules.' },
] as const;
export type ZoneId = (typeof ZONES)[number]['id'];
export type Zone = (typeof ZONES)[number];

export const ZONE_INFO: Record<ZoneId, Zone> = {
  exchange: ZONES[0],
  steering: ZONES[1],
  operations: ZONES[2],
  reference: ZONES[3],
  data: ZONES[4],
  foundation: ZONES[5],
};

export const ZONE_ANNOTATION = 'urbanisation/zone';
export const QUARTER_ANNOTATION = 'urbanisation/quarter';

const DEFAULT_ZONE: Record<Kind, ZoneId> = {
  Ingress: 'exchange',
  Service: 'exchange',
  HorizontalPodAutoscaler: 'steering',
  PodDisruptionBudget: 'steering',
  Deployment: 'operations',
  DaemonSet: 'operations',
  Job: 'operations',
  CronJob: 'operations',
  ConfigMap: 'reference',
  Secret: 'reference',
  StatefulSet: 'data',
  PersistentVolumeClaim: 'data',
  Namespace: 'foundation',
  ServiceAccount: 'foundation',
  NetworkPolicy: 'foundation',
};

export function defaultZone(kind: Kind): ZoneId {
  return DEFAULT_ZONE[kind];
}

/** The namespace a resource lives in; a Namespace stands for itself. */
export function namespaceOf(resource: Resource): string {
  return kindInfo(resource.kind).namespaced ? resource.namespace || 'default' : resource.name;
}

function annotation(resource: Resource, key: string): string {
  return resource.annotations.find((pair) => pair.key === key)?.value ?? '';
}

function annotated<R extends Resource>(resource: R, key: string, value: string): R {
  const annotations = resource.annotations.filter((pair) => pair.key !== key);
  if (value !== '') annotations.push({ key, value });
  return { ...resource, annotations };
}

export function zoneOf(resource: Resource): ZoneId {
  const chosen = annotation(resource, ZONE_ANNOTATION).trim();
  return (ZONES.find((zone) => zone.id === chosen) ?? { id: defaultZone(resource.kind) }).id;
}

/** The quarter typed by hand, or an empty string when it follows the namespace. */
export function quarterOverride(resource: Resource): string {
  return annotation(resource, QUARTER_ANNOTATION);
}

export function quarterOf(resource: Resource): string {
  return quarterOverride(resource).trim() || namespaceOf(resource);
}

/** Moves a resource to a zone. Choosing the automatic one removes the annotation. */
export function setZone<R extends Resource>(resource: R, zone: ZoneId): R {
  return annotated(resource, ZONE_ANNOTATION, zone === defaultZone(resource.kind) ? '' : zone);
}

/** Moves a resource to a quarter. An empty name goes back to the namespace. */
export function setQuarter<R extends Resource>(resource: R, quarter: string): R {
  return annotated(resource, QUARTER_ANNOTATION, quarter);
}

export type FlowKind = 'routes' | 'uses' | 'scales' | 'protects';

export const FLOW_LABEL: Record<FlowKind, string> = {
  routes: 'routes to',
  uses: 'uses',
  scales: 'scales',
  protects: 'protects',
};

export interface Flow {
  from: string;
  to: string;
  kind: FlowKind;
}

const SOURCE_KIND = {
  secret: 'Secret',
  configMap: 'ConfigMap',
  persistentVolumeClaim: 'PersistentVolumeClaim',
} as const;

/** Every relation between two resources of the project, each pair listed once. */
export function flowsOf(resources: readonly Resource[]): Flow[] {
  const flows = new Map<string, Flow>();

  for (const from of resources) {
    const namespace = namespaceOf(from);
    const add = (to: Resource | undefined, kind: FlowKind) => {
      if (to) flows.set(`${from.id}>${to.id}`, { from: from.id, to: to.id, kind });
    };
    const refer = (kind: Kind, name: string, flow: FlowKind = 'uses') => {
      add(
        resources.find(
          (to) => to.kind === kind && to.name === name && namespaceOf(to) === namespace,
        ),
        flow,
      );
    };
    const workloads = resources
      .filter(isWorkload)
      .filter((workload) => namespaceOf(workload) === namespace);

    switch (from.kind) {
      case 'Ingress':
        for (const rule of from.rules) refer('Service', rule.serviceName, 'routes');
        if (from.tls.enabled) refer('Secret', from.tls.secretName);
        break;
      case 'Service':
        for (const workload of workloads) {
          if (selects(from.selector, podLabels(workload))) add(workload, 'routes');
        }
        break;
      case 'HorizontalPodAutoscaler':
        refer(from.targetKind, from.targetName, 'scales');
        break;
      case 'PodDisruptionBudget':
      case 'NetworkPolicy': {
        const selector = from.kind === 'NetworkPolicy' ? from.podSelector : from.selector;
        for (const workload of workloads) {
          if (covers(selector, workload)) add(workload, 'protects');
        }
        break;
      }
      default:
        if (isWorkload(from)) {
          const { pod } = from;
          for (const env of pod.env) {
            if (env.source !== 'value') refer(SOURCE_KIND[env.source], env.refName);
          }
          for (const source of pod.envFrom) refer(SOURCE_KIND[source.source], source.name);
          for (const volume of pod.volumes) {
            if (volume.type !== 'emptyDir') refer(SOURCE_KIND[volume.type], volume.source);
          }
          refer('ServiceAccount', pod.serviceAccountName);
          refer('Secret', pod.imagePullSecret);
        }
    }
  }
  return [...flows.values()];
}

export interface Block {
  id: string;
  zone: ZoneId;
  quarter: string;
  resource: Resource;
}

export interface UrbanModel {
  blocks: Block[];
  flows: Flow[];
}

export function urbanModel(resources: readonly Resource[]): UrbanModel {
  return {
    blocks: resources.map((resource) => ({
      id: resource.id,
      zone: zoneOf(resource),
      quarter: quarterOf(resource),
      resource,
    })),
    flows: flowsOf(resources),
  };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A block and its footprint on the plan. */
export interface Placed {
  block: Block;
  rect: Rect;
}

export interface PlanLayout {
  width: number;
  height: number;
  zones: { id: ZoneId; rect: Rect; count: number }[];
  quarters: { zone: ZoneId; name: string; rect: Rect }[];
  blocks: Placed[];
  flows: { flow: Flow; from: Placed; to: Placed }[];
}

export const BLOCK_WIDTH = 132;
export const BLOCK_HEIGHT = 40;
const GAP = 10;
const ZONE_GAP = 14;
const PAD = 10;
const QUARTER_HEAD = 20;
const ZONE_HEAD = 26;

/**
 * The classic reading order of an urbanisation plan: exchanges on top, the
 * operations flanked by what steers them and what they refer to, data and
 * foundations underneath. The number is how many blocks a quarter puts side
 * by side.
 */
const ROWS: readonly (readonly (readonly [ZoneId, number])[])[] = [
  [['exchange', 4]],
  [
    ['steering', 1],
    ['operations', 2],
    ['reference', 1],
  ],
  [
    ['data', 2],
    ['foundation', 2],
  ],
];

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Places zones, quarters and blocks on a flat plan. The 3D scene extrudes the same plan. */
export function layoutPlan({ blocks, flows }: UrbanModel): PlanLayout {
  const measured = ROWS.map((row) =>
    row.map(([zone, columns]) => {
      const names = [...new Set(blocks.filter((b) => b.zone === zone).map((b) => b.quarter))];
      const quarters = names.sort().map((name) => {
        const members = blocks.filter((b) => b.zone === zone && b.quarter === name);
        const cols = Math.min(columns, members.length);
        const rows = Math.ceil(members.length / cols);
        return {
          name,
          members,
          cols,
          w: cols * BLOCK_WIDTH + (cols - 1) * GAP + 2 * PAD,
          h: QUARTER_HEAD + rows * BLOCK_HEIGHT + (rows - 1) * GAP + PAD,
        };
      });
      const content = sum(quarters.map((q) => q.w)) + GAP * Math.max(quarters.length - 1, 0);
      return {
        zone,
        quarters,
        w: Math.max(BLOCK_WIDTH + 2 * PAD, content) + 2 * PAD,
        h:
          ZONE_HEAD +
          Math.max(QUARTER_HEAD + BLOCK_HEIGHT + PAD, ...quarters.map((q) => q.h)) +
          PAD,
      };
    }),
  );

  const widthOf = (row: (typeof measured)[number]) =>
    sum(row.map((zone) => zone.w)) + ZONE_GAP * (row.length - 1);
  const width = Math.max(...measured.map(widthOf));
  const layout: PlanLayout = { width, height: 0, zones: [], quarters: [], blocks: [], flows: [] };
  const placed = new Map<string, Placed>();

  let y = 0;
  for (const row of measured) {
    const h = Math.max(...row.map((zone) => zone.h));
    // Rows narrower than the plan share the slack, so every row spans its full width.
    const slack = (width - widthOf(row)) / row.length;
    let x = 0;
    for (const zone of row) {
      const w = zone.w + slack;
      layout.zones.push({
        id: zone.zone,
        rect: { x, y, w, h },
        count: sum(zone.quarters.map((q) => q.members.length)),
      });
      let left = x + PAD;
      for (const quarter of zone.quarters) {
        const rect = { x: left, y: y + ZONE_HEAD, w: quarter.w, h: h - ZONE_HEAD - PAD };
        layout.quarters.push({ zone: zone.zone, name: quarter.name, rect });
        quarter.members.forEach((block, index) => {
          const footprint = {
            x: rect.x + PAD + (index % quarter.cols) * (BLOCK_WIDTH + GAP),
            y: rect.y + QUARTER_HEAD + Math.floor(index / quarter.cols) * (BLOCK_HEIGHT + GAP),
            w: BLOCK_WIDTH,
            h: BLOCK_HEIGHT,
          };
          const entry = { block, rect: footprint };
          placed.set(block.id, entry);
          layout.blocks.push(entry);
        });
        left += quarter.w + GAP;
      }
      x += w + ZONE_GAP;
    }
    y += h + ZONE_GAP;
  }
  layout.height = y - ZONE_GAP;
  for (const flow of flows) {
    const from = placed.get(flow.from);
    const to = placed.get(flow.to);
    if (from && to) layout.flows.push({ flow, from, to });
  }
  return layout;
}
