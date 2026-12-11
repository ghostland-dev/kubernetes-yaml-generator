import { describe, expect, it } from 'vitest';
import {
  floorMatrix,
  MAX_PITCH,
  MIN_PITCH,
  points,
  prism,
  projector,
  rotate,
  type Camera,
} from './project3d';

const RECT = { x: 0, y: 0, w: 20, h: 10 };
const shape = (camera: Camera) => prism(RECT, 0, 5, camera, projector(camera, 0, 0));

describe('camera', () => {
  it('shows the plan as drawn when looking straight down', () => {
    const project = projector({ yaw: 0, pitch: MAX_PITCH }, 100, 50);
    const [x, y] = project(130, 70, 40);
    expect(x).toBeCloseTo(30);
    expect(y).toBeCloseTo(20);
  });

  it('raises what is tall and flattens the ground as it tilts', () => {
    const project = projector({ yaw: 0, pitch: Math.PI / 6 }, 0, 0);
    expect(project(0, 10, 0)[1]).toBeCloseTo(5);
    expect(project(0, 0, 10)[1]).toBeCloseTo(-10 * Math.cos(Math.PI / 6));
  });

  it('turns freely but never tilts under the ground or past the vertical', () => {
    expect(rotate({ yaw: 1, pitch: 1 }, 7, 0).yaw).toBe(8);
    expect(rotate({ yaw: 0, pitch: 1 }, 0, -5).pitch).toBe(MIN_PITCH);
    expect(rotate({ yaw: 0, pitch: 1 }, 0, 5).pitch).toBe(MAX_PITCH);
  });
});

describe('prism', () => {
  it('shows the two walls that face the camera', () => {
    expect(shape({ yaw: 0.5, pitch: 1 }).sides.map((side) => side.shade)).toEqual([
      'light',
      'dark',
    ]);
    expect(shape({ yaw: 0.5 + Math.PI, pitch: 1 }).sides).toHaveLength(2);
    // Square on, only the front wall is left.
    expect(shape({ yaw: 0, pitch: 1 }).sides).toHaveLength(1);
  });

  it('orders boxes from the back to the front', () => {
    const camera = { yaw: 0, pitch: 1 };
    const project = projector(camera, 0, 0);
    const far = prism({ ...RECT, y: -50 }, 0, 5, camera, project);
    const near = prism({ ...RECT, y: 50 }, 0, 5, camera, project);
    expect(far.depth).toBeLessThan(near.depth);
  });

  it('has a four-cornered roof above its footprint', () => {
    const { top } = shape({ yaw: 0, pitch: MAX_PITCH });
    expect(points(top)).toBe('0,0 20,0 20,10 0,10');
  });
});

describe('floor matrix', () => {
  it('is the identity from above, and squashes with the tilt', () => {
    expect(floorMatrix({ yaw: 0, pitch: MAX_PITCH }, [3, 4])).toBe(
      'matrix(1.0000 0.0000 0.0000 1.0000 3 4)',
    );
    expect(floorMatrix({ yaw: 0, pitch: Math.PI / 6 }, [0, 0])).toContain('0.5000 0 0)');
  });
});
