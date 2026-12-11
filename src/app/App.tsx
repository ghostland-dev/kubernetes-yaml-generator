import { Code2, Info, Layers, SlidersHorizontal, TriangleAlert, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { audit } from '../k8s/audit';
import type { Kind } from '../k8s/schema';
import type { Template } from '../k8s/templates';
import { validateAll } from '../k8s/validate';
import { useProject } from '../state/useProject';
import { IconButton } from '../ui/Button';
import { cx } from '../ui/cx';
import { Catalog } from './Catalog';
import { ResourceEditor } from './editor/ResourceEditor';
import { EmptyState } from './EmptyState';
import { Header } from './Header';
import { OutputPanel, type OutputTab } from './output/OutputPanel';
import { createSeeded } from './seed';
import { Sidebar } from './Sidebar';
import { useTheme } from './theme';

/** On narrow screens the three panes are shown one at a time. */
type Pane = 'resources' | 'editor' | 'output';

const PANES = [
  { id: 'resources', label: 'Resources', icon: Layers },
  { id: 'editor', label: 'Configure', icon: SlidersHorizontal },
  { id: 'output', label: 'Output', icon: Code2 },
] as const;

/** Whether the browser's own undo should handle the shortcut. */
function isEditingText(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

export function App() {
  const { resources, selectedId, dispatch, canUndo, canRedo, notice, dismissNotice } = useProject();
  const [theme, toggleTheme] = useTheme();
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [pane, setPane] = useState<Pane>('editor');
  const [tab, setTab] = useState<OutputTab>('yaml');

  const selected = resources.find((resource) => resource.id === selectedId) ?? null;
  const issues = useMemo(() => validateAll(resources), [resources]);
  const report = useMemo(() => audit(resources), [resources]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || isEditingText(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        dispatch({ type: 'undo' });
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        dispatch({ type: 'redo' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [dispatch]);

  const open = (id: string) => {
    dispatch({ type: 'select', id });
    setPane('editor');
  };

  const addTemplate = (template: Template) => {
    dispatch({ type: 'add', resources: template.build() });
    setCatalogOpen(false);
    setPane('editor');
  };

  const addKind = (kind: Kind) => {
    dispatch({ type: 'add', resources: [createSeeded(kind, resources, selected)] });
    setCatalogOpen(false);
    setPane('editor');
  };

  return (
    <div className="flex h-dvh flex-col bg-canvas text-ink">
      <Header
        report={resources.length > 0 ? report : null}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={() => {
          dispatch({ type: 'undo' });
        }}
        onRedo={() => {
          dispatch({ type: 'redo' });
        }}
        onReview={() => {
          setTab('review');
          setPane('output');
        }}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      {notice && (
        <div
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={cx(
            'flex shrink-0 items-center gap-2.5 border-b border-line px-4 py-2 text-[13px]',
            notice.tone === 'error' ? 'bg-bad-soft text-bad' : 'bg-accent-soft text-ink',
          )}
        >
          {notice.tone === 'error' ? (
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
          ) : (
            <Info aria-hidden className="size-4 shrink-0 text-accent" />
          )}
          <p className="min-w-0 flex-1">{notice.text}</p>
          <IconButton label="Dismiss" onClick={dismissNotice} className="-my-1 size-7">
            <X aria-hidden className="size-4" />
          </IconButton>
        </div>
      )}

      <main className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-[15rem_minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1.1fr)_minmax(0,1fr)]">
        <div
          className={cx(
            'min-h-0 flex-col border-line lg:flex lg:border-r',
            pane === 'resources' ? 'flex' : 'hidden',
          )}
        >
          <Sidebar
            resources={resources}
            selectedId={selectedId}
            issues={issues}
            onSelect={open}
            onAdd={() => {
              setCatalogOpen(true);
            }}
            onClear={() => {
              dispatch({ type: 'clear' });
            }}
          />
        </div>

        <div
          // A new key per resource resets the scroll position and the open sections.
          key={selected?.id ?? 'empty'}
          className={cx(
            '@container min-h-0 overflow-y-auto lg:block',
            pane === 'editor' ? 'block' : 'hidden',
          )}
        >
          {selected ? (
            <ResourceEditor
              resource={selected}
              issues={issues.get(selected.id) ?? []}
              onChange={(resource) => {
                dispatch({ type: 'update', resource });
              }}
              onDuplicate={() => {
                dispatch({ type: 'duplicate', id: selected.id });
              }}
              onRemove={() => {
                dispatch({ type: 'remove', id: selected.id });
              }}
            />
          ) : (
            <EmptyState
              onTemplate={addTemplate}
              onBrowse={() => {
                setCatalogOpen(true);
              }}
            />
          )}
        </div>

        <div
          className={cx(
            'min-h-0 flex-col border-line lg:flex lg:border-l',
            pane === 'output' ? 'flex' : 'hidden',
          )}
        >
          <OutputPanel
            resources={resources}
            selected={selected}
            issues={issues}
            report={report}
            tab={tab}
            onTab={setTab}
            onOpen={open}
            onSelect={(id) => {
              dispatch({ type: 'select', id });
            }}
            onChange={(resource) => {
              dispatch({ type: 'update', resource });
            }}
          />
        </div>
      </main>

      <nav
        aria-label="Panels"
        className="grid shrink-0 grid-cols-3 border-t border-line bg-surface lg:hidden"
      >
        {PANES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={pane === id ? 'page' : undefined}
            onClick={() => {
              setPane(id);
            }}
            className={cx(
              'flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition-colors',
              pane === id ? 'text-accent' : 'text-muted hover:text-ink',
            )}
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </button>
        ))}
      </nav>

      {catalogOpen && (
        <Catalog
          onClose={() => {
            setCatalogOpen(false);
          }}
          onKind={addKind}
          onTemplate={addTemplate}
        />
      )}
    </div>
  );
}
