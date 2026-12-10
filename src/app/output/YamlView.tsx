import { useMemo } from 'react';
import { cx } from '../../ui/cx';
import { tokenizeYaml, type TokenType } from './highlight';

const COLORS: Record<TokenType, string> = {
  plain: '',
  key: 'text-code-key',
  string: 'text-code-string',
  literal: 'text-code-literal',
  punctuation: 'text-subtle',
  separator: 'text-subtle',
};

/** Gutter width by number of digits. Classes rather than inline styles, which the CSP forbids. */
const GUTTERS: Record<number, string> = { 1: 'w-11', 2: 'w-12', 3: 'w-14', 4: 'w-16' };

/** Read-only, syntax-highlighted YAML with line numbers. */
export function YamlView({ yaml }: { yaml: string }) {
  const lines = useMemo(() => tokenizeYaml(yaml), [yaml]);
  // Wide enough for the largest line number, so the code does not shift while scrolling.
  const gutter = GUTTERS[String(lines.length).length] ?? GUTTERS[4];

  return (
    <pre
      aria-label="Generated YAML"
      // Focusable so the code can be scrolled with the keyboard.
      tabIndex={0}
      className="min-h-full overflow-x-auto py-4 font-mono text-[12.5px] leading-[1.65] text-ink"
    >
      <code className="block min-w-max">
        {lines.map((tokens, index) => (
          // Lines are positional by nature.
          <span key={index} className="flex pr-6">
            <span
              aria-hidden
              className={cx(
                'sticky left-0 shrink-0 bg-surface pr-4 pl-4 text-right text-subtle/70 select-none',
                gutter,
              )}
            >
              {index + 1}
            </span>
            <span className="whitespace-pre">
              {tokens.map((token, tokenIndex) => (
                <span key={tokenIndex} className={cx(COLORS[token.type])}>
                  {token.text}
                </span>
              ))}
              {'\n'}
            </span>
          </span>
        ))}
      </code>
    </pre>
  );
}
