import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';

/** jsdom has no layout engine and therefore no media queries. */
export function stubColorScheme(scheme: 'light' | 'dark'): void {
  window.matchMedia = (query: string) =>
    ({
      matches: query.includes('dark') ? scheme === 'dark' : scheme === 'light',
      media: query,
    }) as MediaQueryList;
}

const resizeObservers = new Set<ResizeObserverCallback>();

/** Nor does it measure anything: this is the size every observed element reports. */
export function resizeTo(width: number, height: number): void {
  const entry = { contentRect: { width, height } } as ResizeObserverEntry;
  for (const notify of resizeObservers) notify([entry], {} as ResizeObserver);
}

window.ResizeObserver = class implements ResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(): void {
    resizeObservers.add(this.callback);
  }
  unobserve(): void {
    resizeObservers.delete(this.callback);
  }
  disconnect(): void {
    resizeObservers.delete(this.callback);
  }
};

beforeEach(() => {
  stubColorScheme('light');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  history.replaceState(null, '', location.pathname);
  delete document.documentElement.dataset.theme;
});
