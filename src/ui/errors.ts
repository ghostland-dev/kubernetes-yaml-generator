import { createContext, useContext, useMemo } from 'react';
import type { Issue } from '../k8s/validate';

/** Validation issues of the resource being edited, available to every field below. */
export const ErrorsContext = createContext<readonly Issue[]>([]);

export interface FieldErrors {
  /** Message for exactly this path. */
  at: (path: string) => string | undefined;
  /** Messages for this path and everything nested under it. */
  under: (path: string) => string[];
}

export function useErrors(): FieldErrors {
  const issues = useContext(ErrorsContext);
  return useMemo(
    () => ({
      at: (path) => issues.find((issue) => issue.path === path)?.message,
      under: (path) =>
        issues
          .filter((issue) => issue.path === path || issue.path.startsWith(`${path}.`))
          .map((issue) => issue.message),
    }),
    [issues],
  );
}
