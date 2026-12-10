import { describe, expect, it } from 'vitest';
import { createResource } from '../k8s/defaults';
import type { Resource } from '../k8s/schema';
import { initialHistory, projectReducer, projectState, type ProjectAction } from './project';

const run = (actions: ProjectAction[], start = initialHistory()) =>
  actions.reduce(projectReducer, start);

const names = (resources: readonly Resource[]) =>
  resources.map((resource) => `${resource.kind}/${resource.name}`);

describe('projectState', () => {
  it('sorts resources into apply order and focuses the workload', () => {
    const service = createResource('Service');
    const deployment = createResource('Deployment');
    const namespace = createResource('Namespace');
    const state = projectState([service, deployment, namespace]);

    expect(names(state.resources)).toEqual(['Namespace/app', 'Deployment/app', 'Service/app']);
    expect(state.selectedId).toBe(deployment.id);
  });

  it('focuses the first resource when there is no workload', () => {
    const config = createResource('ConfigMap');
    expect(projectState([createResource('Service'), config]).selectedId).toBe(config.id);
    expect(projectState([]).selectedId).toBeNull();
  });
});

describe('projectReducer', () => {
  const deployment = createResource('Deployment', { name: 'web' });
  const service = createResource('Service', { name: 'web' });
  const loaded = initialHistory([deployment, service]);

  it('adds resources in apply order and selects the new workload', () => {
    const job = createResource('Job', { name: 'migrate' });
    const config = createResource('ConfigMap', { name: 'settings' });
    const { present } = run([{ type: 'add', resources: [config, job] }], loaded);

    expect(names(present.resources)).toEqual([
      'ConfigMap/settings',
      'Deployment/web',
      'Job/migrate',
      'Service/web',
    ]);
    expect(present.selectedId).toBe(job.id);
  });

  it('ignores an empty addition', () => {
    expect(run([{ type: 'add', resources: [] }], loaded)).toBe(loaded);
  });

  it('updates a resource in place', () => {
    const { present } = run([{ type: 'update', resource: { ...deployment, replicas: 7 } }], loaded);
    expect(present.resources[0]).toMatchObject({ kind: 'Deployment', replicas: 7 });
    expect(present.selectedId).toBe(deployment.id);
  });

  it('selects the neighbour of a removed resource', () => {
    const afterFirst = run([{ type: 'remove', id: deployment.id }], loaded);
    expect(names(afterFirst.present.resources)).toEqual(['Service/web']);
    expect(afterFirst.present.selectedId).toBe(service.id);

    const afterLast = run([{ type: 'remove', id: service.id }], afterFirst);
    expect(afterLast.present).toEqual({ resources: [], selectedId: null });
  });

  it('keeps the selection when another resource is removed', () => {
    const { present } = run([{ type: 'remove', id: service.id }], loaded);
    expect(present.selectedId).toBe(deployment.id);
  });

  it('duplicates next to the original, under a new name and identifier', () => {
    const { present } = run([{ type: 'duplicate', id: deployment.id }], loaded);
    expect(names(present.resources)).toEqual([
      'Deployment/web',
      'Deployment/web-copy',
      'Service/web',
    ]);

    const copy = present.resources[1];
    expect(copy?.id).not.toBe(deployment.id);
    expect(present.selectedId).toBe(copy?.id);
    // A deep copy: editing one must never reach into the other.
    expect(copy).toMatchObject({ pod: deployment.pod });
    expect(copy?.kind === 'Deployment' && copy.pod).not.toBe(deployment.pod);
  });

  it('ignores actions on unknown resources', () => {
    expect(run([{ type: 'remove', id: 'nope' }], loaded)).toBe(loaded);
    expect(run([{ type: 'duplicate', id: 'nope' }], loaded)).toBe(loaded);
    expect(run([{ type: 'select', id: 'nope' }], loaded)).toBe(loaded);
  });

  it('replaces the project on load and empties it on clear', () => {
    const job = createResource('Job');
    const replaced = run([{ type: 'load', resources: [job] }], loaded);
    expect(replaced.present).toEqual({ resources: [job], selectedId: job.id });
    expect(run([{ type: 'clear' }], replaced).present).toEqual({ resources: [], selectedId: null });
  });
});

describe('history', () => {
  const deployment = createResource('Deployment', { name: 'web' });
  const service = createResource('Service', { name: 'web' });
  const loaded = initialHistory([deployment, service]);
  const edit = (replicas: number): ProjectAction => ({
    type: 'update',
    resource: { ...deployment, replicas },
  });
  const replicas = (history: typeof loaded) => {
    const first = history.present.resources[0];
    return first?.kind === 'Deployment' ? first.replicas : undefined;
  };

  it('undoes and redoes a change', () => {
    const removed = run([{ type: 'remove', id: service.id }], loaded);
    const undone = run([{ type: 'undo' }], removed);
    expect(undone.present).toEqual(loaded.present);

    const redone = run([{ type: 'redo' }], undone);
    expect(redone.present).toEqual(removed.present);
  });

  it('does nothing when there is nothing to undo or redo', () => {
    expect(run([{ type: 'undo' }], loaded)).toBe(loaded);
    expect(run([{ type: 'redo' }], loaded)).toBe(loaded);
  });

  it('collapses consecutive edits to one resource into a single step', () => {
    const edited = run([edit(3), edit(4), edit(5)], loaded);
    expect(edited.past).toHaveLength(1);
    expect(replicas(edited)).toBe(5);
    expect(replicas(run([{ type: 'undo' }], edited))).toBe(2);
  });

  it('starts a new step once the user moves to something else', () => {
    const edited = run(
      [
        edit(3),
        { type: 'select', id: service.id },
        { type: 'select', id: deployment.id },
        edit(4),
        { type: 'update', resource: { ...service, headless: true } },
      ],
      loaded,
    );
    expect(edited.past).toHaveLength(3);
    expect(replicas(run([{ type: 'undo' }, { type: 'undo' }], edited))).toBe(3);
  });

  it('does not record selection changes', () => {
    const selected = run([{ type: 'select', id: service.id }], loaded);
    expect(selected.present.selectedId).toBe(service.id);
    expect(selected.past).toHaveLength(0);
  });

  it('drops the redo branch after a new change', () => {
    const history = run([edit(3), { type: 'undo' }, { type: 'remove', id: service.id }], loaded);
    expect(history.future).toEqual([]);
    expect(run([{ type: 'redo' }], history)).toBe(history);
  });

  it('keeps a bounded number of steps', () => {
    const actions = Array.from({ length: 130 }, (_, index): ProjectAction[] => [
      edit(index + 1),
      { type: 'select', id: service.id },
    ]).flat();
    expect(run(actions, loaded).past).toHaveLength(100);
  });
});
