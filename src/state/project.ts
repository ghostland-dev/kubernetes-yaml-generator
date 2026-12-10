import { newId } from '../k8s/defaults';
import { inApplyOrder } from '../k8s/kinds';
import { isWorkload, type Resource } from '../k8s/schema';

export interface ProjectState {
  /** Always kept in apply order, which is also the order of the sidebar and of the output. */
  resources: Resource[];
  selectedId: string | null;
}

export type ProjectAction =
  | { type: 'add'; resources: Resource[] }
  | { type: 'update'; resource: Resource }
  | { type: 'remove'; id: string }
  | { type: 'duplicate'; id: string }
  | { type: 'select'; id: string }
  | { type: 'load'; resources: Resource[] }
  | { type: 'clear' }
  | { type: 'undo' }
  | { type: 'redo' };

export interface ProjectHistory {
  past: ProjectState[];
  present: ProjectState;
  future: ProjectState[];
  /** Resource whose edits are still being folded into the latest history entry. */
  editing: string | null;
}

const HISTORY_LIMIT = 100;

/** The resource a user most likely wants to look at first: the workload, if there is one. */
function focusOf(resources: readonly Resource[]): string | null {
  return (resources.find(isWorkload) ?? resources[0])?.id ?? null;
}

export function projectState(resources: readonly Resource[]): ProjectState {
  const ordered = inApplyOrder(resources);
  return { resources: ordered, selectedId: focusOf(ordered) };
}

export function initialHistory(resources: readonly Resource[] = []): ProjectHistory {
  return { past: [], present: projectState(resources), future: [], editing: null };
}

function apply(state: ProjectState, action: ProjectAction): ProjectState {
  switch (action.type) {
    case 'add':
      if (action.resources.length === 0) return state;
      return {
        resources: inApplyOrder([...state.resources, ...action.resources]),
        selectedId: focusOf(action.resources),
      };

    case 'update':
      return {
        ...state,
        resources: state.resources.map((resource) =>
          resource.id === action.resource.id ? action.resource : resource,
        ),
      };

    case 'remove': {
      const index = state.resources.findIndex((resource) => resource.id === action.id);
      if (index === -1) return state;
      const resources = state.resources.filter((resource) => resource.id !== action.id);
      const neighbour = resources[Math.min(index, resources.length - 1)];
      return {
        resources,
        selectedId: state.selectedId === action.id ? (neighbour?.id ?? null) : state.selectedId,
      };
    }

    case 'duplicate': {
      const index = state.resources.findIndex((resource) => resource.id === action.id);
      const original = state.resources[index];
      if (!original) return state;
      const copy = { ...structuredClone(original), id: newId(), name: `${original.name}-copy` };
      return { resources: state.resources.toSpliced(index + 1, 0, copy), selectedId: copy.id };
    }

    case 'select':
      return state.resources.some((resource) => resource.id === action.id)
        ? { ...state, selectedId: action.id }
        : state;

    case 'load':
      return projectState(action.resources);

    case 'clear':
      return { resources: [], selectedId: null };

    case 'undo':
    case 'redo':
      return state;
  }
}

/**
 * Wraps the project in an undo history. Consecutive edits to one resource
 * collapse into a single step, so undo reverts "what I did to this form"
 * rather than one keystroke.
 */
export function projectReducer(history: ProjectHistory, action: ProjectAction): ProjectHistory {
  const { past, present, future } = history;

  switch (action.type) {
    case 'undo': {
      const previous = past.at(-1);
      if (!previous) return history;
      return {
        past: past.slice(0, -1),
        present: previous,
        future: [present, ...future],
        editing: null,
      };
    }

    case 'redo': {
      const [next, ...rest] = future;
      if (!next) return history;
      return { past: [...past, present], present: next, future: rest, editing: null };
    }

    case 'select': {
      const next = apply(present, action);
      return next === present ? history : { ...history, present: next, editing: null };
    }

    default: {
      const next = apply(present, action);
      if (next === present) return history;
      const editing = action.type === 'update' ? action.resource.id : null;
      if (editing !== null && editing === history.editing) {
        return { ...history, present: next, future: [] };
      }
      return { past: [...past, present].slice(-HISTORY_LIMIT), present: next, future: [], editing };
    }
  }
}
