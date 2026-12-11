import { describe, expect, it } from 'vitest';
import { createResource, defaultPod } from './defaults';
import { KIND_CATALOG } from './kinds';
import type { Resource } from './schema';
import { TEMPLATES } from './templates';
import {
  defaultZone,
  flowsOf,
  layoutPlan,
  namespaceOf,
  QUARTER_ANNOTATION,
  quarterOf,
  quarterOverride,
  setQuarter,
  setZone,
  urbanModel,
  ZONE_ANNOTATION,
  zoneOf,
  ZONES,
  type Rect,
} from './urban';

const template = (id: string) => TEMPLATES.find((entry) => entry.id === id)?.build() ?? [];
const everything = () => TEMPLATES.flatMap((entry) => entry.build());

/** Flows written the way one would say them: `Service web routes Deployment web`. */
function sentences(resources: readonly Resource[]): string[] {
  const label = (id: string) => {
    const resource = resources.find((entry) => entry.id === id);
    return `${resource?.kind} ${resource?.name}`;
  };
  return flowsOf(resources).map((flow) => `${label(flow.from)} ${flow.kind} ${label(flow.to)}`);
}

describe('placement', () => {
  it('gives every kind a zone', () => {
    const ids = ZONES.map((zone) => zone.id);
    for (const { kind } of KIND_CATALOG) expect(ids).toContain(defaultZone(kind));
    expect(zoneOf(createResource('Ingress'))).toBe('exchange');
    expect(zoneOf(createResource('StatefulSet'))).toBe('data');
  });

  it('uses the namespace as the quarter, and the name for a namespace itself', () => {
    expect(quarterOf(createResource('Service', { namespace: 'shop' }))).toBe('shop');
    expect(quarterOf(createResource('Service', { namespace: '' }))).toBe('default');
    expect(namespaceOf(createResource('Namespace', { name: 'shop' }))).toBe('shop');
  });

  it('moves a resource to another zone with an annotation, and back without one', () => {
    const service = createResource('Service');
    const moved = setZone(service, 'operations');
    expect(moved.annotations).toEqual([{ key: ZONE_ANNOTATION, value: 'operations' }]);
    expect(zoneOf(moved)).toBe('operations');
    expect(setZone(moved, 'data').annotations).toEqual([{ key: ZONE_ANNOTATION, value: 'data' }]);
    expect(setZone(moved, 'exchange').annotations).toEqual([]);
  });

  it('ignores a zone it does not know', () => {
    const service = createResource('Service');
    const odd = { ...service, annotations: [{ key: ZONE_ANNOTATION, value: 'toString' }] };
    expect(zoneOf(odd)).toBe('exchange');
  });

  it('moves a resource to a named quarter, keeping what is typed', () => {
    const service = createResource('Service', { namespace: 'shop' });
    const moved = setQuarter(service, 'front office ');
    expect(moved.annotations).toEqual([{ key: QUARTER_ANNOTATION, value: 'front office ' }]);
    expect(quarterOverride(moved)).toBe('front office ');
    expect(quarterOf(moved)).toBe('front office');
    expect(quarterOf(setQuarter(moved, '  '))).toBe('shop');
    expect(setQuarter(moved, '').annotations).toEqual([]);
  });
});

describe('flows', () => {
  it('follows traffic from the ingress to the pods, and what guards them', () => {
    expect(sentences(template('web-application'))).toEqual(
      expect.arrayContaining([
        'Ingress web routes Service web',
        'Service web routes Deployment web',
        'HorizontalPodAutoscaler web scales Deployment web',
        'PodDisruptionBudget web protects Deployment web',
        'NetworkPolicy web protects Deployment web',
      ]),
    );
  });

  it('links workloads to the configuration, identity and storage they use', () => {
    expect(sentences([...template('api-service'), ...template('scheduled-backup')])).toEqual(
      expect.arrayContaining([
        'Deployment api uses ConfigMap api-config',
        'Deployment api uses Secret api-secrets',
        'Deployment api uses ServiceAccount api',
        'CronJob db-backup uses Secret db-backup-credentials',
        'CronJob db-backup uses PersistentVolumeClaim db-backup',
      ]),
    );
  });

  it('covers TLS certificates, mounted files and pull secrets', () => {
    const seed = { name: 'web', namespace: 'shop' };
    const pod = defaultPod({
      imagePullSecret: 'registry',
      envFrom: [{ source: 'secret', name: 'env' }],
      volumes: [
        { name: 'tmp', mountPath: '/tmp', type: 'emptyDir', source: '', readOnly: false },
        {
          name: 'files',
          mountPath: '/etc/app',
          type: 'configMap',
          source: 'files',
          readOnly: true,
        },
      ],
    });
    const resources: Resource[] = [
      { ...createResource('Deployment', seed), pod },
      { ...createResource('Ingress', seed), tls: { enabled: true, secretName: 'web-tls' } },
      createResource('Secret', { ...seed, name: 'web-tls' }),
      createResource('Secret', { ...seed, name: 'registry' }),
      createResource('Secret', { ...seed, name: 'env' }),
      createResource('ConfigMap', { ...seed, name: 'files' }),
    ];
    expect(sentences(resources).sort()).toEqual([
      'Deployment web uses ConfigMap files',
      'Deployment web uses Secret env',
      'Deployment web uses Secret registry',
      'Ingress web uses Secret web-tls',
    ]);
  });

  it('never crosses a namespace, nor points at something that is not there', () => {
    const resources: Resource[] = [
      { ...createResource('HorizontalPodAutoscaler', { namespace: 'a' }), targetName: 'app' },
      createResource('Deployment', { name: 'app', namespace: 'b' }),
      createResource('NetworkPolicy', { namespace: 'a' }),
    ];
    expect(flowsOf(resources)).toEqual([]);
  });
});

describe('plan', () => {
  const inside = (inner: Rect, outer: Rect) =>
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w + 1e-6 &&
    inner.y + inner.h <= outer.y + outer.h + 1e-6;
  const apart = (a: Rect, b: Rect) =>
    a.x + a.w <= b.x + 1e-6 ||
    b.x + b.w <= a.x + 1e-6 ||
    a.y + a.h <= b.y + 1e-6 ||
    b.y + b.h <= a.y + 1e-6;

  it('always draws the six zones, even with nothing in them', () => {
    const layout = layoutPlan(urbanModel([]));
    expect(layout.zones.map((zone) => zone.id).sort()).toEqual(ZONES.map((zone) => zone.id).sort());
    expect(layout.zones.every((zone) => zone.count === 0)).toBe(true);
    expect(layout.blocks).toEqual([]);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it('nests blocks in quarters and quarters in zones, without overlap', () => {
    const resources = everything();
    const layout = layoutPlan(urbanModel(resources));
    const whole = { x: 0, y: 0, w: layout.width, h: layout.height };

    expect(layout.blocks).toHaveLength(resources.length);
    expect(layout.zones.reduce((total, zone) => total + zone.count, 0)).toBe(resources.length);
    for (const zone of layout.zones) expect(inside(zone.rect, whole)).toBe(true);

    for (const { block, rect } of layout.blocks) {
      const quarter = layout.quarters.find(
        (entry) => entry.zone === block.zone && entry.name === block.quarter,
      );
      const zone = layout.zones.find((entry) => entry.id === block.zone);
      expect(quarter && inside(rect, quarter.rect)).toBe(true);
      expect(quarter && zone && inside(quarter.rect, zone.rect)).toBe(true);
    }

    const pairs = (rects: readonly Rect[]) =>
      rects.flatMap((a, index) => rects.slice(index + 1).map((b) => [a, b] as const));
    for (const rects of [
      layout.zones.map((zone) => zone.rect),
      layout.quarters.map((quarter) => quarter.rect),
      layout.blocks.map((placed) => placed.rect),
    ]) {
      for (const [a, b] of pairs(rects)) expect(apart(a, b)).toBe(true);
    }
  });

  it('makes every row span the full width', () => {
    const layout = layoutPlan(urbanModel(everything()));
    const rows = new Map<number, typeof layout.zones>();
    for (const zone of layout.zones) {
      const row = rows.get(zone.rect.y) ?? [];
      row.push(zone);
      rows.set(zone.rect.y, row);
    }
    expect(rows.size).toBe(3);
    for (const row of rows.values()) {
      const right = Math.max(...row.map((zone) => zone.rect.x + zone.rect.w));
      expect(right).toBeCloseTo(layout.width);
    }
  });

  it('follows a reclassification', () => {
    const [service] = [createResource('Service', { name: 'web', namespace: 'shop' })];
    const moved = setQuarter(setZone(service, 'operations'), 'front');
    const layout = layoutPlan(urbanModel([moved]));
    expect(layout.quarters).toEqual([
      expect.objectContaining({ zone: 'operations', name: 'front' }),
    ]);
  });

  it('carries each flow with both of its ends', () => {
    const resources = template('web-application');
    const layout = layoutPlan(urbanModel(resources));
    expect(layout.flows).toHaveLength(flowsOf(resources).length);
    expect(
      layout.flows.every(
        ({ flow, from, to }) => from.block.id === flow.from && to.block.id === flow.to,
      ),
    ).toBe(true);
  });
});
