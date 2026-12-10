/**
 * A small YAML highlighter for the subset this app emits: block mappings and
 * sequences, plain and double-quoted scalars, block scalars and document
 * separators. It classifies text for colouring; it does not validate.
 */

export type TokenType = 'plain' | 'key' | 'string' | 'literal' | 'punctuation' | 'separator';

export interface Token {
  type: TokenType;
  text: string;
}

const LITERAL = /^(true|false|null|~|-?\d+(\.\d+)?)$/;
/** indent, optional sequence dash, key, colon, rest of line */
const ENTRY = /^(\s*)(- )?("(?:[^"\\]|\\.)*"|[^\s"#:-][^:#]*?|-[^\s:][^:#]*?)(:)(?:(\s+)(.*))?$/;
const ITEM = /^(\s*)(- )(.*)$/;
const BLOCK_SCALAR = /^[|>][+-]?\d?$/;

function scalar(text: string): Token {
  return { type: LITERAL.test(text) ? 'literal' : 'string', text };
}

function tokenizeLine(line: string): { tokens: Token[]; opensBlock: boolean } {
  if (line === '---') return { tokens: [{ type: 'separator', text: line }], opensBlock: false };

  const entry = ENTRY.exec(line);
  if (entry) {
    const [, indent = '', dash, key = '', colon = ':', gap, value] = entry;
    const tokens: Token[] = [{ type: 'plain', text: indent }];
    if (dash) tokens.push({ type: 'punctuation', text: dash });
    tokens.push({ type: 'key', text: key }, { type: 'punctuation', text: colon });
    if (value === undefined || value === '') return { tokens, opensBlock: false };
    tokens.push({ type: 'plain', text: gap ?? ' ' });
    if (BLOCK_SCALAR.test(value)) {
      tokens.push({ type: 'punctuation', text: value });
      return { tokens, opensBlock: true };
    }
    tokens.push(
      value === '{}' || value === '[]' ? { type: 'punctuation', text: value } : scalar(value),
    );
    return { tokens, opensBlock: false };
  }

  const item = ITEM.exec(line);
  if (item) {
    const [, indent = '', dash = '- ', value = ''] = item;
    return {
      tokens: [{ type: 'plain', text: indent }, { type: 'punctuation', text: dash }, scalar(value)],
      opensBlock: false,
    };
  }

  return { tokens: [{ type: 'plain', text: line }], opensBlock: false };
}

const indentOf = (line: string) => line.length - line.trimStart().length;

/** Tokens for each line of a YAML document. Concatenating the token text restores the input. */
export function tokenizeYaml(yaml: string): Token[][] {
  const lines = yaml.replace(/\n$/, '').split('\n');
  const result: Token[][] = [];
  /** Indentation of the key that opened the block scalar we are inside of, if any. */
  let blockIndent: number | null = null;

  for (const line of lines) {
    if (blockIndent !== null) {
      // A block scalar runs until a line that is indented no deeper than its key.
      if (line.trim() === '' || indentOf(line) > blockIndent) {
        result.push([{ type: 'string', text: line }]);
        continue;
      }
      blockIndent = null;
    }
    const { tokens, opensBlock } = tokenizeLine(line);
    if (opensBlock) blockIndent = indentOf(line);
    result.push(tokens);
  }

  return result;
}
