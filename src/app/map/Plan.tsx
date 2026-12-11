import { useId } from 'react';
import { ZONE_INFO, type Rect } from '../../k8s/urban';
import { cx } from '../../ui/cx';
import { Arrows } from './Arrows';
import { blockButton, clip, flowStyle, kindLabel, TONES, type ViewProps } from './shared';

const centre = ({ x, y, w, h }: Rect) => [x + w / 2, y + h / 2] as const;

/** Where the segment from the centre of `rect` towards `[tx, ty]` leaves the rectangle. */
function exit(rect: Rect, [tx, ty]: readonly [number, number]) {
  const [cx0, cy0] = centre(rect);
  const dx = tx - cx0;
  const dy = ty - cy0;
  const scale = Math.min(rect.w / 2 / Math.abs(dx || 1e-9), rect.h / 2 / Math.abs(dy || 1e-9));
  return [cx0 + dx * scale, cy0 + dy * scale] as const;
}

/** The urbanisation plan, flat: zones, their quarters, the blocks and the flows between them. */
export function Plan({ layout, selectedId, onSelect }: ViewProps) {
  const arrows = useId();

  return (
    <svg
      role="group"
      aria-label="Urbanisation map"
      viewBox={`-2 -2 ${layout.width + 4} ${layout.height + 4}`}
      className="size-full"
    >
      <Arrows id={arrows} />

      {layout.zones.map(({ id, rect, count }) => {
        const zone = ZONE_INFO[id];
        return (
          <g key={id}>
            <title>{zone.summary}</title>
            <rect
              x={rect.x}
              y={rect.y}
              width={rect.w}
              height={rect.h}
              rx="10"
              className={cx(TONES[id].soft, TONES[id].stroke)}
            />
            <text
              x={rect.x + 12}
              y={rect.y + 17}
              className={cx(TONES[id].fill, 'text-[10px] font-semibold tracking-widest uppercase')}
            >
              {zone.label}
            </text>
            {count === 0 && (
              <text
                x={rect.x + rect.w / 2}
                y={rect.y + rect.h / 2 + 8}
                textAnchor="middle"
                className="fill-subtle text-[10px]"
              >
                Empty
              </text>
            )}
          </g>
        );
      })}

      {layout.quarters.map(({ zone, name, rect }) => (
        <g key={`${zone}/${name}`}>
          <rect
            x={rect.x}
            y={rect.y}
            width={rect.w}
            height={rect.h}
            rx="7"
            strokeDasharray="4 3"
            className="fill-surface/70 stroke-line-strong"
          />
          <text x={rect.x + 10} y={rect.y + 14} className="fill-muted font-mono text-[9px]">
            {clip(name, Math.floor(rect.w / 6))}
          </text>
        </g>
      ))}

      {layout.flows.map(({ flow, from, to }) => {
        const [x1, y1] = exit(from.rect, centre(to.rect));
        const [x2, y2] = exit(to.rect, centre(from.rect));
        return (
          <line
            key={`${flow.from}>${flow.to}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            {...flowStyle(arrows, flow.from === selectedId || flow.to === selectedId)}
          />
        );
      })}

      {layout.blocks.map(({ block, rect }) => {
        const selected = block.id === selectedId;
        return (
          <g
            key={block.id}
            {...blockButton(block, selected, () => {
              onSelect(block.id);
            })}
            className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-accent [&:hover>rect]:stroke-ink"
          >
            <rect
              x={rect.x}
              y={rect.y}
              width={rect.w}
              height={rect.h}
              rx="6"
              strokeWidth={selected ? 2 : 1}
              className={cx('fill-surface', selected ? 'stroke-accent' : 'stroke-line-strong')}
            />
            <path
              d={`M${rect.x + 4} ${rect.y + 7}v${rect.h - 14}`}
              strokeWidth="3"
              strokeLinecap="round"
              className={TONES[block.zone].stroke}
            />
            <text
              x={rect.x + 13}
              y={rect.y + 16}
              className={cx(TONES[block.zone].fill, 'text-[8.5px] font-semibold tracking-wide')}
            >
              {kindLabel(block.resource.kind)}
            </text>
            <text x={rect.x + 13} y={rect.y + 30} className="fill-ink font-mono text-[10.5px]">
              {clip(block.resource.name || 'unnamed', 18)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
