/**
 * Git file paths in a unified diff (M6-export-to-ci). A COPY of the helpers in
 * server/src/modules/evals/domain/draft.ts: the runner cannot import the server.
 * Keep both in step until they move into reviewer-core.
 */
const QUOTED = '"((?:[^"\\\\]|\\\\.)*)"';
const QUOTED_PATH_LINE = new RegExp(`^(---|\\+\\+\\+) ${QUOTED}(\t.*)?$`);
const QUOTED_GIT_HEADER = new RegExp(`^diff --git (?:${QUOTED}|(\\S+)) (?:${QUOTED}|(\\S+))$`);
const C_ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };

/** Decodes git's C-quoted path (core.quotepath): `\303\251` octal bytes → UTF-8. */
function unquoteCPath(inner: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (ch !== '\\') {
      bytes.push(...Buffer.from(ch, 'utf8'));
      continue;
    }
    const oct = /^[0-7]{1,3}/.exec(inner.slice(i + 1));
    if (oct) {
      bytes.push(parseInt(oct[0], 8) & 0xff);
      i += oct[0].length;
    } else {
      const next = inner[i + 1] ?? '';
      bytes.push(next in C_ESCAPES ? C_ESCAPES[next]! : next.charCodeAt(0));
      i += 1;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

/** A decoded path with control characters (`\n`, `\t`, `\0`…) would corrupt the header, so it stays quoted. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * Rewrites git's C-quoted path headers (`diff --git "a/caf\303\251.ts" …`, `+++ "b/…"`)
 * to plain UTF-8 paths, so file lookup and the review engine's diff parser see the real
 * path. Only file-header lines change: `diff --git`, and the `---`/`+++` lines between it
 * and the file's first `@@`. Hunk bodies and paths that decode to control characters are
 * left as they are.
 */
export function normalizeDiffPaths(raw: string): string {
  if (!raw.includes('"')) return raw;
  let inHeader = false;
  return raw
    .split('\n')
    .map((line) => {
      if (line.startsWith('diff --git ')) {
        inHeader = true;
        const m = QUOTED_GIT_HEADER.exec(line);
        if (!m || (m[1] === undefined && m[3] === undefined)) return line;
        const a = m[1] !== undefined ? unquoteCPath(m[1]) : m[2]!;
        const b = m[3] !== undefined ? unquoteCPath(m[3]) : m[4]!;
        if (CONTROL_CHARS.test(a) || CONTROL_CHARS.test(b)) return line;
        return `diff --git ${a} ${b}`;
      }
      if (!inHeader) return line;
      if (line.startsWith('@@')) {
        inHeader = false;
        return line;
      }
      const m = QUOTED_PATH_LINE.exec(line);
      if (!m) return line;
      const path = unquoteCPath(m[2]!);
      return CONTROL_CHARS.test(path) ? line : `${m[1]} ${path}${m[3] ?? ''}`;
    })
    .join('\n');
}

/** The file a `diff --git` block is about: `+++ b/X`, else `--- a/X` (deleted), else `rename to X`, else an `a/X b/X` header. */
export function blockPath(block: string[]): string | null {
  let minus: string | null = null;
  let rename: string | null = null;
  for (let i = 1; i < block.length; i++) {
    const line = block[i]!;
    if (line.startsWith('@@')) break;
    if (line.startsWith('+++ ')) {
      const p = line.slice(4).split('\t')[0]!;
      if (p !== '/dev/null') return p.replace(/^b\//, '');
    } else if (line.startsWith('--- ')) {
      const p = line.slice(4).split('\t')[0]!;
      if (p !== '/dev/null') minus = p.replace(/^a\//, '');
    } else if (line.startsWith('rename to ')) {
      rename = line.slice('rename to '.length);
    }
  }
  if (minus !== null) return minus;
  if (rename !== null) return rename;
  const rest = block[0]!.slice('diff --git '.length);
  const half = (rest.length - 1) / 2;
  if (Number.isInteger(half) && rest[half] === ' ' && rest.startsWith('a/') && rest.slice(half + 1).startsWith('b/')) {
    const a = rest.slice(2, half);
    if (a === rest.slice(half + 3)) return a;
  }
  return null;
}
