import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Resource } from '../../k8s/schema';
import { TEMPLATES } from '../../k8s/templates';
import { QUARTER_ANNOTATION, ZONE_ANNOTATION } from '../../k8s/urban';
import { resizeTo } from '../../test/setup';
import { Architecture } from './Architecture';

const WEB = TEMPLATES.find((entry) => entry.id === 'web-application')?.build() ?? [];
const webStack = () => WEB;
const onOpen = vi.fn<(id: string) => void>();
const change = vi.fn<(resource: Resource) => void>();

/** The view with the state the app would keep for it. */
function Harness({ initial }: { initial: Resource[] }) {
  const [resources, setResources] = useState(initial);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  return (
    <Architecture
      resources={resources}
      selected={resources.find((resource) => resource.id === selectedId) ?? null}
      onSelect={setSelectedId}
      onOpen={onOpen}
      onChange={(next) => {
        change(next);
        setResources((current) =>
          current.map((resource) => (resource.id === next.id ? next : resource)),
        );
      }}
    />
  );
}

const show = (mode?: 'Map') => {
  render(<Harness initial={webStack()} />);
  if (mode) fireEvent.click(screen.getByRole('radio', { name: mode }));
};
const scene = () => screen.getByRole('group', { name: '3D infrastructure scene' });
const block = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const placement = () => within(screen.getByRole('region', { name: 'Placement' }));
const zoneCount = (zone: string) =>
  within(screen.getByRole('list', { name: 'Zones' }))
    .getAllByRole('listitem')
    .find((entry) => entry.textContent.startsWith(zone))?.textContent;

const annotationsOf = () => change.mock.calls.at(-1)?.[0].annotations ?? [];

describe('architecture', () => {
  beforeEach(() => {
    onOpen.mockClear();
    change.mockClear();
  });

  it('asks for a resource when the project is empty', () => {
    render(<Harness initial={[]} />);
    expect(screen.getByText(/Add a resource to see it/)).toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('opens on the 3D scene with every resource and a count per zone', () => {
    show();
    expect(within(scene()).getAllByRole('button')).toHaveLength(webStack().length);
    expect(zoneCount('Exchange')).toBe('Exchange2');
    expect(zoneCount('Data')).toBe('Data0');
    expect(screen.queryByRole('region', { name: 'Placement' })).not.toBeInTheDocument();
  });

  it('selects a block with the mouse or the keyboard and shows its flows', () => {
    show('Map');
    const map = within(screen.getByRole('group', { name: 'Urbanisation map' }));
    expect(map.getAllByText('Empty').length).toBeGreaterThan(0);

    fireEvent.click(block('Deployment web'));
    expect(block('Deployment web')).toHaveAttribute('aria-pressed', 'true');
    expect(placement().getByRole('heading')).toHaveTextContent('Deployment web');
    expect(placement().getByRole('button', { name: 'Service web routes to this' })).toBeVisible();

    fireEvent.keyDown(block('Ingress web'), { key: 'Tab' });
    expect(block('Ingress web')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.keyDown(block('Ingress web'), { key: 'Enter' });
    expect(block('Ingress web')).toHaveAttribute('aria-pressed', 'true');

    // A flow leads to the resource at its other end.
    fireEvent.click(placement().getByRole('button', { name: 'routes to Service web' }));
    expect(placement().getByRole('heading')).toHaveTextContent('Service web');

    fireEvent.click(placement().getByRole('button', { name: 'Edit' }));
    expect(onOpen).toHaveBeenCalledWith(WEB.find((resource) => resource.kind === 'Service')?.id);
  });

  it('reclassifies a resource into another zone and quarter', () => {
    show('Map');
    fireEvent.click(block('Namespace web'));
    expect(placement().queryByRole('list', { name: 'Flows' })).not.toBeInTheDocument();
    fireEvent.click(block('Service web'));
    expect(placement().getByLabelText('Zone')).toHaveDisplayValue('Exchange (automatic)');

    fireEvent.change(placement().getByLabelText('Zone'), { target: { value: 'operations' } });
    expect(zoneCount('Exchange')).toBe('Exchange1');
    expect(zoneCount('Operations')).toBe('Operations2');

    fireEvent.change(placement().getByLabelText('Quarter'), { target: { value: 'front office' } });
    expect(screen.getByText('front office')).toBeInTheDocument();
    expect(annotationsOf()).toEqual([
      { key: ZONE_ANNOTATION, value: 'operations' },
      { key: QUARTER_ANNOTATION, value: 'front office' },
    ]);

    fireEvent.change(placement().getByLabelText('Zone'), { target: { value: 'exchange' } });
    fireEvent.change(placement().getByLabelText('Quarter'), { target: { value: '' } });
    expect(annotationsOf()).toEqual([]);
  });
});

describe('3D scene', () => {
  const drag = (from: [number, number], to: [number, number]) => {
    fireEvent.pointerDown(scene(), { clientX: from[0], clientY: from[1] });
    fireEvent.pointerMove(scene(), { clientX: to[0], clientY: to[1] });
  };

  it('turns, zooms and comes back to the starting view', () => {
    show();
    const home = scene().outerHTML;

    press('Turn left');
    const turned = scene().innerHTML;
    expect(scene().outerHTML).not.toBe(home);
    press('Turn right');
    expect(scene().outerHTML).toBe(home);

    const viewBox = () => scene().getAttribute('viewBox');
    press('Zoom in');
    expect(viewBox()).not.toBe(turned);
    const closer = viewBox();
    press('Zoom out');
    fireEvent.wheel(scene(), { deltaY: -100 });
    fireEvent.wheel(scene(), { deltaY: 100 });
    expect(viewBox()).not.toBe(closer);

    press('Turn left');
    press('Zoom in');
    press('Reset the view');
    expect(scene().outerHTML).toBe(home);
  });

  it('follows a drag, without taking it for a click', () => {
    show();
    const home = scene().innerHTML;

    // Moving without holding the button, or by a hair, does nothing.
    fireEvent.pointerMove(scene(), { clientX: 300, clientY: 300 });
    drag([100, 100], [102, 101]);
    fireEvent.pointerUp(scene());
    expect(scene().innerHTML).toBe(home);
    fireEvent.click(block('Deployment web'));
    expect(block('Deployment web')).toHaveAttribute('aria-pressed', 'true');

    drag([100, 100], [180, 60]);
    expect(scene().innerHTML).not.toBe(home);
    fireEvent.pointerUp(scene());
    fireEvent.click(block('Service web'));
    expect(block('Service web')).toHaveAttribute('aria-pressed', 'false');

    // Leaving the scene lets go of it.
    drag([100, 100], [180, 60]);
    fireEvent.pointerLeave(scene());
    const released = scene().innerHTML;
    fireEvent.pointerMove(scene(), { clientX: 400, clientY: 400 });
    expect(scene().innerHTML).toBe(released);
  });

  it('rotates by itself until told to stop', () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) =>
      frames.push(callback),
    );
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    show();
    const home = scene().innerHTML;

    press('Rotate automatically');
    act(() => {
      frames[0]?.(0);
    });
    expect(scene().innerHTML).toBe(home);
    act(() => {
      frames[1]?.(500);
    });
    expect(scene().innerHTML).not.toBe(home);

    press('Stop rotating');
    expect(cancel).toHaveBeenCalledWith(frames.length);
    expect(screen.getByRole('button', { name: 'Rotate automatically' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('keeps names readable whatever the size of the panel', () => {
    show();
    const size = () =>
      Number(
        within(scene())
          .getAllByText('web')
          .find((node) => node.getAttribute('font-size'))
          ?.getAttribute('font-size'),
      );
    act(() => {
      resizeTo(800, 600);
    });
    const wide = size();
    act(() => {
      resizeTo(400, 300);
    });
    expect(size()).toBeCloseTo(wide * 2);
  });
});
