import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createResource } from '../k8s/defaults';
import type { Resource } from '../k8s/schema';
import { encodeShareFragment } from '../k8s/share';
import { STORAGE_KEY, useProject } from './useProject';

const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Resource[] | null;

function visit(fragment: string) {
  history.replaceState(null, '', `${location.pathname}#${fragment}`);
}

describe('useProject', () => {
  it('starts empty', () => {
    const { result } = renderHook(() => useProject());
    expect(result.current.resources).toEqual([]);
    expect(result.current.selectedId).toBeNull();
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
    expect(result.current.notice).toBeNull();
  });

  it('saves every change and restores it on the next visit', () => {
    const deployment = createResource('Deployment', { name: 'web' });
    const first = renderHook(() => useProject());
    act(() => {
      first.result.current.dispatch({ type: 'add', resources: [deployment] });
    });
    expect(stored()).toEqual([deployment]);
    first.unmount();

    const second = renderHook(() => useProject());
    // Identifiers are internal and reissued on load; everything else comes back.
    const [restored] = second.result.current.resources;
    expect({ ...restored, id: deployment.id }).toEqual(deployment);
    expect(second.result.current.selectedId).toBe(restored?.id);
    // A restored project is a starting point, not something to undo.
    expect(second.result.current.canUndo).toBe(false);
  });

  it('never writes secret values to storage', () => {
    const secret = {
      ...createResource('Secret'),
      data: [{ key: 'token', value: 'very-secret-value' }],
    };
    const { result } = renderHook(() => useProject());
    act(() => {
      result.current.dispatch({ type: 'add', resources: [secret] });
    });

    expect(localStorage.getItem(STORAGE_KEY)).not.toContain('very-secret-value');
    expect(stored()?.[0]).toMatchObject({ data: [{ key: 'token', value: '' }] });
    // The value is still there to export during this visit.
    expect(result.current.resources[0]).toEqual(secret);
  });

  it.each([
    ['unparseable', '{not json'],
    ['of another shape', '{"resources":[]}'],
    ['invalid', '[{"kind":"Deployment","replicas":"many"}]'],
  ])('starts empty when the saved project is %s', (_, value) => {
    localStorage.setItem(STORAGE_KEY, value);
    const { result } = renderHook(() => useProject());
    expect(result.current.resources).toEqual([]);
  });

  it('works without browser storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

    const { result } = renderHook(() => useProject());
    act(() => {
      result.current.dispatch({ type: 'add', resources: [createResource('Job')] });
    });
    expect(result.current.resources).toHaveLength(1);
  });

  it('tracks what can be undone and redone', () => {
    const { result } = renderHook(() => useProject());
    act(() => {
      result.current.dispatch({ type: 'add', resources: [createResource('Job')] });
    });
    expect(result.current).toMatchObject({ canUndo: true, canRedo: false });

    act(() => {
      result.current.dispatch({ type: 'undo' });
    });
    expect(result.current).toMatchObject({ canUndo: false, canRedo: true });
    expect(result.current.resources).toEqual([]);
  });

  describe('shared links', () => {
    const shared = [createResource('Deployment', { name: 'shared' })];

    it('opens the project carried by the address and cleans the address', () => {
      visit(encodeShareFragment(shared));
      const { result } = renderHook(() => useProject());

      expect(result.current.resources).toMatchObject([{ kind: 'Deployment', name: 'shared' }]);
      expect(result.current.notice).toEqual({ tone: 'info', text: 'Opened a shared project.' });
      expect(location.hash).toBe('');
      // Not the sender's identifiers: nothing in a link is trusted as-is.
      expect(result.current.resources[0]?.id).not.toBe(shared[0]?.id);
    });

    it('keeps the previous project one undo away', () => {
      const mine = createResource('Job', { name: 'mine' });
      localStorage.setItem(STORAGE_KEY, JSON.stringify([mine]));
      visit(encodeShareFragment(shared));
      const { result } = renderHook(() => useProject());

      expect(result.current.resources).toMatchObject([{ name: 'shared' }]);
      expect(result.current.notice?.text).toMatch(/Undo brings back/);

      act(() => {
        result.current.dispatch({ type: 'undo' });
      });
      expect(result.current.resources).toMatchObject([{ kind: 'Job', name: 'mine' }]);
    });

    it('refuses a damaged link and keeps the saved project', () => {
      const mine = createResource('Job', { name: 'mine' });
      localStorage.setItem(STORAGE_KEY, JSON.stringify([mine]));
      visit('project=v1.AAAA');
      const { result } = renderHook(() => useProject());

      expect(result.current.resources).toMatchObject([{ kind: 'Job', name: 'mine' }]);
      expect(result.current.notice).toMatchObject({ tone: 'error' });
      expect(location.hash).toBe('');

      act(() => {
        result.current.dismissNotice();
      });
      expect(result.current.notice).toBeNull();
    });

    it('ignores unrelated fragments', () => {
      visit('readme');
      const { result } = renderHook(() => useProject());
      expect(result.current.notice).toBeNull();
      expect(location.hash).toBe('#readme');
    });

    it('opens a link pasted into a tab that is already open', () => {
      const { result } = renderHook(() => useProject());

      act(() => {
        visit(encodeShareFragment(shared));
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      expect(result.current.resources).toMatchObject([{ name: 'shared' }]);
      expect(result.current.notice?.tone).toBe('info');
      expect(location.hash).toBe('');

      act(() => {
        visit('project=v1.broken');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      expect(result.current.resources).toMatchObject([{ name: 'shared' }]);
      expect(result.current.notice?.tone).toBe('error');

      act(() => {
        visit('elsewhere');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      expect(result.current.notice?.tone).toBe('error');
      expect(location.hash).toBe('#elsewhere');
    });

    it('stops listening once unmounted', () => {
      const { result, unmount } = renderHook(() => useProject());
      unmount();
      visit(encodeShareFragment(shared));
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      expect(result.current.resources).toEqual([]);
    });
  });
});
