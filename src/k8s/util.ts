import { NAME_LABEL } from './defaults';
import type { Pair, Workload } from './schema';

/** Key-value rows as an object; rows without a key are still being typed and are skipped. */
export function toRecord(pairs: readonly Pair[]): Record<string, string> {
  const record: Record<string, string> = {};
  for (const { key, value } of pairs) {
    if (key !== '') record[key] = value;
  }
  return record;
}

/**
 * Splits a command line into argv the way a POSIX shell would for the simple
 * cases: whitespace separates words, quotes group them, a backslash escapes
 * the next character outside single quotes.
 *
 * Returns `null` when a quote is left open.
 */
export function splitArgs(input: string): string[] | null {
  const words: string[] = [];
  let word = '';
  let inWord = false;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i++) {
    const char = input.charAt(i);
    if (quote) {
      if (char === quote) {
        quote = null;
      } else if (char === '\\' && quote === '"' && i + 1 < input.length) {
        word += input.charAt(++i);
      } else {
        word += char;
      }
    } else if (char === '"' || char === "'") {
      quote = char;
      inWord = true;
    } else if (char === '\\' && i + 1 < input.length) {
      word += input.charAt(++i);
      inWord = true;
    } else if (/\s/.test(char)) {
      if (inWord) words.push(word);
      word = '';
      inWord = false;
    } else {
      word += char;
      inWord = true;
    }
  }

  if (quote) return null;
  if (inWord) words.push(word);
  return words;
}

const QUANTITY_SUFFIXES: Record<string, number> = {
  m: 1e-3,
  '': 1,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Ki: 2 ** 10,
  Mi: 2 ** 20,
  Gi: 2 ** 30,
  Ti: 2 ** 40,
  Pi: 2 ** 50,
  Ei: 2 ** 60,
};

const QUANTITY = /^(\d+(?:\.\d+)?|\.\d+)(m|k|M|G|T|P|E|Ki|Mi|Gi|Ti|Pi|Ei)?$/;
const QUANTITY_EXPONENT = /^(?:\d+(?:\.\d+)?|\.\d+)[eE][+-]?\d+$/;

/** A Kubernetes resource quantity in base units, or `null` if it does not parse. */
export function parseQuantity(input: string): number | null {
  if (QUANTITY_EXPONENT.test(input)) return Number(input);
  const match = QUANTITY.exec(input);
  if (!match) return null;
  return Number(match[1]) * (QUANTITY_SUFFIXES[match[2] ?? ''] ?? 1);
}

export interface ImageReference {
  tag: string | null;
  digest: string | null;
}

/** Extracts the tag and digest from an image reference such as `registry:5000/app:1.2@sha256:…`. */
export function parseImage(image: string): ImageReference {
  const [withoutDigest = '', digest = null] = image.split('@');
  // A colon before the last slash belongs to the registry port, not to a tag.
  const lastSegment = withoutDigest.slice(withoutDigest.lastIndexOf('/') + 1);
  const colon = lastSegment.indexOf(':');
  return { tag: colon === -1 ? null : lastSegment.slice(colon + 1), digest };
}

/** UTF-8 safe base64; `btoa` on its own only accepts Latin-1. */
export function toBase64(value: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(value)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Labels carried by the pods of a workload. The name label always wins: the selector depends on it. */
export function podLabels(workload: Workload): Record<string, string> {
  return { ...toRecord(workload.labels), [NAME_LABEL]: workload.name };
}

/** Whether a label selector written as key-value rows selects the given labels. */
export function selects(selector: readonly Pair[], labels: Record<string, string>): boolean {
  const wanted = Object.entries(toRecord(selector));
  return wanted.length > 0 && wanted.every(([key, value]) => labels[key] === value);
}

/** Like `selects`, but an empty selector means "every pod in the namespace", as for policies and budgets. */
export function covers(selector: readonly Pair[], workload: Workload): boolean {
  return Object.keys(toRecord(selector)).length === 0 || selects(selector, podLabels(workload));
}
