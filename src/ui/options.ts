export interface Option<T extends string> {
  value: T;
  label: string;
}

/** Options from plain values, labelled by the value itself. */
export function optionsOf<T extends string>(values: readonly T[], empty = 'Default'): Option<T>[] {
  return values.map((value) => ({ value, label: value === '' ? empty : value }));
}
