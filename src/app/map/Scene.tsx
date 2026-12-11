import { Minus, Pause, Play, Plus, RotateCcw, RotateCw, ScanEye } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { isWorkload, type Resource } from '../../k8s/schema';
import { ZONE_INFO, type Placed } from '../../k8s/urban';
import { IconButton } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Arrows } from './Arrows';
import {
  floorMatrix,
  points,
  prism,
  projector,
  rotate,
  type Camera,
  type Prism,
} from './project3d';
import { blockButton, clip, flowStyle, TONES, type ViewProps } from './shared';

const HOME: Camera = { yaw: -0.5, pitch: 0.85 };
const HOME_ZOOM = 1.2;
const STEP = Math.PI / 8;
const SLAB = 8;
const TALLEST = 94;

/** How high a block rises: workloads tower over what serves them, and grow with their replicas. */
function elevation(resource: Resource): number {
  if (!isWorkload(resource)) return ['Service', 'Ingress'].includes(resource.kind) ? 22 : 14;
  const replicas = 'replicas' in resource ? resource.replicas : 1;
  return 34 + 10 * Math.min(Math.max(replicas, 1), 6);
}

function Solid({ shape, fill, top }: { shape: Prism; fill: string; top: string }) {
  return (
    <>
      {shape.sides.map((side) => (
        <g key={side.shade}>
          <polygon points={points(side.points)} className={fill} />
          <polygon
            points={points(side.points)}
            className={side.shade === 'light' ? 'fill-black/15' : 'fill-black/35'}
          />
        </g>
      ))}
      <polygon points={points(shape.top)} strokeLinejoin="round" className={top} />
    </>
  );
}

const byDepth = (a: { shape: Prism }, b: { shape: Prism }) => a.shape.depth - b.shape.depth;

/** The same plan extruded into a scene that can be turned, tilted and zoomed. */
export function Scene({ layout, selectedId, onSelect }: ViewProps) {
  const [camera, setCamera] = useState(HOME);
  const [zoom, setZoom] = useState(HOME_ZOOM);
  const [size, setSize] = useState({ width: 640, height: 480 });
  const svg = useRef<SVGSVGElement>(null);
  const [spinning, setSpinning] = useState(false);
  const grab = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const arrows = useId();

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize(entry.contentRect);
    });
    if (svg.current) observer.observe(svg.current);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!spinning) return;
    let previous: number | undefined;
    let frame = requestAnimationFrame(function tick(time: number) {
      const elapsed = time - (previous ?? time);
      previous = time;
      setCamera((current) => rotate(current, elapsed * 0.0004, 0));
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [spinning]);

  const turn = (yaw: number) => {
    setCamera((current) => rotate(current, yaw, 0));
  };
  const scale = (factor: number) => {
    setZoom((current) => Math.min(4, Math.max(0.5, current * factor)));
  };

  const project = projector(camera, layout.width / 2, layout.height / 2);
  const radius = Math.hypot(layout.width, layout.height) / 2 + 24;
  const reach = radius * Math.sin(camera.pitch);
  const above = reach + TALLEST * Math.cos(camera.pitch) + 20;
  const box = [-radius, -above, 2 * radius, above + reach + SLAB + 8].map((value) => value / zoom);
  // Names keep the same size on screen however far the scene is zoomed out.
  const unit = Math.max(
    (2 * radius) / zoom / size.width,
    (above + reach + SLAB + 8) / zoom / size.height,
  );

  const zones = layout.zones
    .map((zone) => ({ ...zone, shape: prism(zone.rect, -SLAB, 0, camera, project) }))
    .sort(byDepth);
  /** The middle of a block's top face. */
  const roof = ({ block, rect }: Placed) =>
    project(rect.x + rect.w / 2, rect.y + rect.h / 2, elevation(block.resource));
  const blocks = layout.blocks
    .map((placed) => ({
      ...placed,
      shape: prism(placed.rect, 0, elevation(placed.block.resource), camera, project),
    }))
    .sort(byDepth);

  return (
    <div className="relative size-full">
      <svg
        role="group"
        aria-label="3D infrastructure scene"
        ref={svg}
        viewBox={box.map((value) => value.toFixed(1)).join(' ')}
        className="size-full cursor-grab touch-none select-none active:cursor-grabbing"
        onPointerDown={(event) => {
          grab.current = { x: event.clientX, y: event.clientY };
          dragged.current = false;
        }}
        onPointerMove={(event) => {
          const from = grab.current;
          if (!from) return;
          const dx = event.clientX - from.x;
          const dy = event.clientY - from.y;
          // A few pixels of tolerance, so that a click on a block is not taken for a drag.
          if (!dragged.current && Math.hypot(dx, dy) < 4) return;
          dragged.current = true;
          grab.current = { x: event.clientX, y: event.clientY };
          setCamera((current) => rotate(current, -dx * 0.008, dy * 0.006));
        }}
        onPointerUp={() => {
          grab.current = null;
        }}
        onPointerLeave={() => {
          grab.current = null;
        }}
        onWheel={(event) => {
          scale(event.deltaY < 0 ? 1.1 : 1 / 1.1);
        }}
      >
        <Arrows id={arrows} />

        {zones.map(({ id, rect, shape }) => (
          <g key={id}>
            <Solid shape={shape} fill={TONES[id].fill} top={cx(TONES[id].soft, TONES[id].stroke)} />
            <text
              transform={floorMatrix(camera, project(rect.x + 12, rect.y + 17, 0))}
              className={cx(TONES[id].fill, 'text-xs font-semibold tracking-widest uppercase')}
            >
              {ZONE_INFO[id].label}
            </text>
          </g>
        ))}

        {layout.quarters.map(({ zone, name, rect }) => (
          <g key={`${zone}/${name}`}>
            <polygon
              points={points(prism(rect, 0, 0, camera, project).top)}
              strokeDasharray="4 3"
              className="fill-surface/70 stroke-line-strong"
            />
            <text
              transform={floorMatrix(camera, project(rect.x + 10, rect.y + 14, 0))}
              className="fill-muted font-mono text-[9px]"
            >
              {clip(name, Math.floor(rect.w / 6))}
            </text>
          </g>
        ))}

        {blocks.map(({ block, shape }) => {
          const selected = block.id === selectedId;
          return (
            <g
              key={block.id}
              {...blockButton(block, selected, () => {
                if (!dragged.current) onSelect(block.id);
              })}
              className="cursor-pointer outline-none hover:brightness-110 focus-visible:brightness-125"
            >
              <Solid
                shape={shape}
                fill={TONES[block.zone].fill}
                top={cx(
                  TONES[block.zone].fill,
                  selected ? 'stroke-ink stroke-2' : 'stroke-surface/60',
                )}
              />
            </g>
          );
        })}

        {layout.flows.map((placed) => {
          const { flow } = placed;
          const from = roof(placed.from);
          const to = roof(placed.to);
          // Lifting the middle of the curve on screen reads as an arc over the blocks.
          const lift = 26 + Math.hypot(to[0] - from[0], to[1] - from[1]) * 0.15;
          const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 - lift] as const;
          return (
            <path
              key={`${flow.from}>${flow.to}`}
              d={`M${points([from])} Q${points([middle])} ${points([to])}`}
              {...flowStyle(arrows, flow.from === selectedId || flow.to === selectedId)}
            />
          );
        })}

        {blocks.map(({ block, rect }) => (
          <text
            key={block.id}
            transform={`translate(${points([roof({ block, rect })])})`}
            y={-5 * unit}
            fontSize={11 * unit}
            textAnchor="middle"
            strokeWidth={3 * unit}
            paintOrder="stroke"
            className={cx(
              'pointer-events-none stroke-surface font-mono',
              block.id === selectedId ? 'fill-accent font-semibold' : 'fill-ink',
            )}
          >
            {clip(block.resource.name || 'unnamed', 18)}
          </text>
        ))}
      </svg>

      <div className="absolute top-2 right-2 flex rounded-md border border-line bg-surface/90 shadow-sm">
        <IconButton
          label="Turn left"
          onClick={() => {
            turn(-STEP);
          }}
        >
          <RotateCcw aria-hidden className="size-4" />
        </IconButton>
        <IconButton
          label="Turn right"
          onClick={() => {
            turn(STEP);
          }}
        >
          <RotateCw aria-hidden className="size-4" />
        </IconButton>
        <IconButton
          label="Zoom out"
          onClick={() => {
            scale(1 / 1.25);
          }}
        >
          <Minus aria-hidden className="size-4" />
        </IconButton>
        <IconButton
          label="Zoom in"
          onClick={() => {
            scale(1.25);
          }}
        >
          <Plus aria-hidden className="size-4" />
        </IconButton>
        <IconButton
          label="Reset the view"
          onClick={() => {
            setCamera(HOME);
            setZoom(HOME_ZOOM);
            setSpinning(false);
          }}
        >
          <ScanEye aria-hidden className="size-4" />
        </IconButton>
        <IconButton
          label={spinning ? 'Stop rotating' : 'Rotate automatically'}
          aria-pressed={spinning}
          onClick={() => {
            setSpinning(!spinning);
          }}
        >
          {spinning ? (
            <Pause aria-hidden className="size-4" />
          ) : (
            <Play aria-hidden className="size-4" />
          )}
        </IconButton>
      </div>
    </div>
  );
}
