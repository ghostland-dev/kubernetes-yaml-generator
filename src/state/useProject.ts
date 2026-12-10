import { useEffect, useReducer, useState, type Dispatch } from 'react';
import type { Resource } from '../k8s/schema';
import { decodeShareFragment, isShareFragment, parseResources, redactSecrets } from '../k8s/share';
import {
  initialHistory,
  projectReducer,
  type ProjectAction,
  type ProjectHistory,
  type ProjectState,
} from './project';

export const STORAGE_KEY = 'k8s-yaml-generator:project:v2';

export type Notice = { tone: 'info' | 'error'; text: string } | null;

function readStorage(): Resource[] {
  try {
    return parseResources(localStorage.getItem(STORAGE_KEY) ?? '[]') ?? [];
  } catch {
    // Storage can be disabled outright (private mode, enterprise policy).
    return [];
  }
}

function writeStorage(resources: readonly Resource[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(redactSecrets(resources)));
  } catch {
    // The project still works for this session; it just will not be restored.
  }
}

function clearFragment(): void {
  history.replaceState(null, '', location.pathname + location.search);
}

interface Boot {
  history: ProjectHistory;
  notice: Notice;
}

/** Restores the saved project, unless the URL carries a shared one. */
function boot(): Boot {
  const saved = initialHistory(readStorage());
  if (!isShareFragment(location.hash)) return { history: saved, notice: null };

  const shared = decodeShareFragment(location.hash);
  clearFragment();
  if (!shared) {
    return {
      history: saved,
      notice: { tone: 'error', text: 'This link is incomplete or damaged, so it was not opened.' },
    };
  }
  // The saved project becomes the previous history entry rather than being
  // overwritten: opening someone's link must not cost you your own work.
  const hadWork = saved.present.resources.length > 0;
  return {
    history: projectReducer(saved, { type: 'load', resources: shared }),
    notice: {
      tone: 'info',
      text: hadWork
        ? 'Opened a shared project. Undo brings back what you had before.'
        : 'Opened a shared project.',
    },
  };
}

export interface Project extends ProjectState {
  dispatch: Dispatch<ProjectAction>;
  canUndo: boolean;
  canRedo: boolean;
  notice: Notice;
  dismissNotice: () => void;
}

export function useProject(): Project {
  const [start] = useState(boot);
  const [state, dispatch] = useReducer(projectReducer, start.history);
  const [notice, setNotice] = useState<Notice>(start.notice);
  const { resources } = state.present;

  useEffect(() => {
    writeStorage(resources);
  }, [resources]);

  useEffect(() => {
    // Pasting a shared link into a tab that already has the app open.
    const onHashChange = () => {
      if (!isShareFragment(location.hash)) return;
      const shared = decodeShareFragment(location.hash);
      clearFragment();
      if (shared) {
        dispatch({ type: 'load', resources: shared });
        setNotice({
          tone: 'info',
          text: 'Opened a shared project. Undo brings back what you had before.',
        });
      } else {
        setNotice({
          tone: 'error',
          text: 'This link is incomplete or damaged, so it was not opened.',
        });
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  return {
    ...state.present,
    dispatch,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    notice,
    dismissNotice: () => {
      setNotice(null);
    },
  };
}
