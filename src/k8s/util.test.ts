import { describe, expect, it } from 'vitest';
import { parseImage, parseQuantity, selects, splitArgs, toBase64, toRecord } from './util';

describe('splitArgs', () => {
  it.each([
    ['', []],
    ['   ', []],
    ['migrate up', ['migrate', 'up']],
    ['  spaced   out  ', ['spaced', 'out']],
    ['sh -c "echo hello world"', ['sh', '-c', 'echo hello world']],
    [`sh -c 'pg_dump "$URL" | gzip'`, ['sh', '-c', 'pg_dump "$URL" | gzip']],
    ['--flag=""', ['--flag=']],
    ['""', ['']],
    ['say "a \\"quoted\\" word"', ['say', 'a "quoted" word']],
    ['path\\ with\\ spaces', ['path with spaces']],
    [`'single \\n stays'`, ['single \\n stays']],
  ])('splits %j', (input, expected) => {
    expect(splitArgs(input)).toEqual(expected);
  });

  it('reports an unclosed quote', () => {
    expect(splitArgs('sh -c "oops')).toBeNull();
    expect(splitArgs("it's")).toBeNull();
  });
});

describe('parseQuantity', () => {
  it.each([
    ['100m', 0.1],
    ['0.5', 0.5],
    ['.5', 0.5],
    ['2', 2],
    ['128Mi', 128 * 2 ** 20],
    ['1Gi', 2 ** 30],
    ['1G', 1e9],
    ['500k', 500_000],
    ['1e3', 1000],
  ])('parses %s', (input, expected) => {
    expect(parseQuantity(input)).toBeCloseTo(expected);
  });

  it.each(['', 'abc', '1 Gi', '128MB', '-1', '1Gib', '1.2.3'])('rejects %j', (input) => {
    expect(parseQuantity(input)).toBeNull();
  });
});

describe('parseImage', () => {
  it.each([
    ['nginx', { tag: null, digest: null }],
    ['nginx:1.27', { tag: '1.27', digest: null }],
    ['nginx:latest', { tag: 'latest', digest: null }],
    ['registry.local:5000/team/app', { tag: null, digest: null }],
    ['registry.local:5000/team/app:2.0', { tag: '2.0', digest: null }],
    ['app@sha256:abc', { tag: null, digest: 'sha256:abc' }],
    ['app:1.0@sha256:abc', { tag: '1.0', digest: 'sha256:abc' }],
  ])('reads %s', (image, expected) => {
    expect(parseImage(image)).toEqual(expected);
  });
});

describe('toBase64', () => {
  it('encodes non-Latin-1 text as UTF-8', () => {
    expect(toBase64('pässwörd ✓')).toBe(Buffer.from('pässwörd ✓', 'utf8').toString('base64'));
  });
});

describe('toRecord', () => {
  it('skips rows without a key and lets later rows win', () => {
    expect(
      toRecord([
        { key: 'a', value: '1' },
        { key: '', value: 'ignored' },
        { key: 'a', value: '2' },
      ]),
    ).toEqual({ a: '2' });
  });
});

describe('selects', () => {
  const labels = { app: 'web', tier: 'frontend' };

  it('matches when every selector label is present', () => {
    expect(selects([{ key: 'app', value: 'web' }], labels)).toBe(true);
    expect(selects([{ key: 'app', value: 'api' }], labels)).toBe(false);
    expect(selects([{ key: 'missing', value: 'x' }], labels)).toBe(false);
  });

  it('selects nothing when empty', () => {
    expect(selects([], labels)).toBe(false);
  });
});
