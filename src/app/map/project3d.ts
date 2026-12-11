import type { Rect } from '../../k8s/urban';

/**
 * A small orthographic camera orbiting the plan. `yaw` turns around the
 * vertical axis, `pitch` goes from looking across the ground (0) to straight
 * down (π/2). Being orthographic keeps the maths affine: no perspective
 * divide, and text can lie flat on the ground with a plain SVG matrix.
 */
export interface Camera {
  yaw: number;
  pitch: number;
}

export type Point = readonly [x: number, y: number];
export type Projector = (x: number, y: number, z: number) => Point;

export const MIN_PITCH = 0.35;
export const MAX_PITCH = Math.PI / 2;

export function rotate(camera: Camera, yaw: number, pitch: number): Camera {
  return {
    yaw: camera.yaw + yaw,
    pitch: Math.min(MAX_PITCH, Math.max(MIN_PITCH, camera.pitch + pitch)),
  };
}

/** Screen position of a point of the plan, `z` being its height, seen around `(cx, cy)`. */
export function projector({ yaw, pitch }: Camera, cx: number, cy: number): Projector {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return (x, y, z) => {
    const dx = x - cx;
    const dy = y - cy;
    return [dx * cos - dy * sin, (dx * sin + dy * cos) * Math.sin(pitch) - z * Math.cos(pitch)];
  };
}

export interface Prism {
  top: Point[];
  /** The walls that face the camera. */
  sides: { points: Point[]; shade: 'light' | 'dark' }[];
  /** Larger is closer to the camera: draw in ascending order. */
  depth: number;
}

/** A box standing on `rect`, from height `z0` up to `z1`. */
export function prism(
  rect: Rect,
  z0: number,
  z1: number,
  camera: Camera,
  project: Projector,
): Prism {
  const { x, y, w, h } = rect;
  const cos = Math.cos(camera.yaw);
  const sin = Math.sin(camera.yaw);
  const a = [x, y] as const;
  const b = [x + w, y] as const;
  const c = [x + w, y + h] as const;
  const d = [x, y + h] as const;
  // Each wall with how much its outward normal points at the camera.
  const walls = [
    [a, b, -cos, 'dark'],
    [b, c, sin, 'light'],
    [c, d, cos, 'dark'],
    [d, a, -sin, 'light'],
  ] as const;

  const sides: Prism['sides'] = [];
  for (const [from, to, facing, shade] of walls) {
    if (facing <= 1e-9) continue;
    sides.push({
      points: [project(...from, z1), project(...to, z1), project(...to, z0), project(...from, z0)],
      shade,
    });
  }

  return {
    top: [a, b, c, d].map((corner) => project(...corner, z1)),
    sides,
    depth: (x + w / 2) * sin + (y + h / 2) * cos,
  };
}

const round = (value: number) => Math.round(value * 10) / 10;

/** The `points` attribute of an SVG polygon. */
export function points(list: readonly Point[]): string {
  return list.map(([x, y]) => `${round(x)},${round(y)}`).join(' ');
}

/** An SVG transform that lays content flat on the ground, its origin at `origin`. */
export function floorMatrix({ yaw, pitch }: Camera, [x, y]: Point): string {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const tilt = Math.sin(pitch);
  return `matrix(${[cos, sin * tilt, -sin, cos * tilt].map((n) => n.toFixed(4)).join(' ')} ${round(x)} ${round(y)})`;
}
