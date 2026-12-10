import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../../k8s/templates';
import { bundleToYaml } from '../../k8s/yaml';
import { tokenizeYaml, type Token } from './highlight';

const types = (tokens: Token[] | undefined) =>
  (tokens ?? [])
    .filter((token) => token.text.trim() !== '')
    .map((token) => `${token.type}:${token.text}`);

function line(yaml: string) {
  return types(tokenizeYaml(yaml)[0]);
}

describe('tokenizeYaml', () => {
  it('classifies keys and scalar values', () => {
    expect(line('kind: Deployment')).toEqual(['key:kind', 'punctuation::', 'string:Deployment']);
    expect(line('  replicas: 2')).toEqual(['key:replicas', 'punctuation::', 'literal:2']);
    expect(line('  runAsNonRoot: true')).toEqual([
      'key:runAsNonRoot',
      'punctuation::',
      'literal:true',
    ]);
    expect(line('  value: "8080"')).toEqual(['key:value', 'punctuation::', 'string:"8080"']);
    expect(line('  cpu: 100m')).toEqual(['key:cpu', 'punctuation::', 'string:100m']);
    expect(line('  emptyDir: {}')).toEqual(['key:emptyDir', 'punctuation::', 'punctuation:{}']);
    expect(line('metadata:')).toEqual(['key:metadata', 'punctuation::']);
  });

  it('keeps colons inside values with the value', () => {
    expect(line('image: registry.local:5000/app:1.2')).toEqual([
      'key:image',
      'punctuation::',
      'string:registry.local:5000/app:1.2',
    ]);
    expect(line('schedule: 0 2 * * *')).toEqual([
      'key:schedule',
      'punctuation::',
      'string:0 2 * * *',
    ]);
  });

  it('handles keys with dots, slashes and quotes', () => {
    expect(line('    app.kubernetes.io/name: web')).toEqual([
      'key:app.kubernetes.io/name',
      'punctuation::',
      'string:web',
    ]);
    expect(line('  "n": "1"')).toEqual(['key:"n"', 'punctuation::', 'string:"1"']);
  });

  it('classifies sequence items', () => {
    expect(line('  - name: http')).toEqual([
      'punctuation:- ',
      'key:name',
      'punctuation::',
      'string:http',
    ]);
    expect(line('  - ALL')).toEqual(['punctuation:- ', 'string:ALL']);
    expect(line('  - -c')).toEqual(['punctuation:- ', 'string:-c']);
    // The serialiser quotes any scalar containing ": ", so it cannot be mistaken for a key.
    expect(line('  - "sh -c \\"echo a: b\\""')).toEqual([
      'punctuation:- ',
      'string:"sh -c \\"echo a: b\\""',
    ]);
    expect(line('  - pg_dump "$URL" | gzip > "/backup/x.gz"')).toEqual([
      'punctuation:- ',
      'string:pg_dump "$URL" | gzip > "/backup/x.gz"',
    ]);
  });

  it('marks document separators', () => {
    expect(line('---')).toEqual(['separator:---']);
  });

  it('treats the body of a block scalar as text, whatever it looks like', () => {
    const tokens = tokenizeYaml(
      [
        'data:',
        '  nginx.conf: |',
        '    server {',
        '      listen: 8080;',
        '',
        '    }',
        '  other: 1',
      ].join('\n'),
    );
    expect(tokens.map(types)).toEqual([
      ['key:data', 'punctuation::'],
      ['key:nginx.conf', 'punctuation::', 'punctuation:|'],
      ['string:    server {'],
      ['string:      listen: 8080;'],
      [],
      ['string:    }'],
      ['key:other', 'punctuation::', 'literal:1'],
    ]);
  });

  it('loses no text', () => {
    for (const template of TEMPLATES) {
      const yaml = bundleToYaml(template.build());
      const rebuilt = tokenizeYaml(yaml)
        .map((tokens) => tokens.map((token) => token.text).join(''))
        .join('\n');
      expect(`${rebuilt}\n`).toBe(yaml);
    }
  });

  it('returns a single empty line for empty input', () => {
    expect(tokenizeYaml('')).toEqual([[{ type: 'plain', text: '' }]]);
  });
});
