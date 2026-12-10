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

beforeEach(() => {
  stubColorScheme('light');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  history.replaceState(null, '', location.pathname);
  delete document.documentElement.dataset.theme;
});
