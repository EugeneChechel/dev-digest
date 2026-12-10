import type { ConventionSource } from '@devdigest/shared';

/** Max representative file paths taken from the repo-intel index. */
export const CONVENTION_SAMPLES_N = 12;

/** Max convention files whose content is returned. */
export const MAX_CONVENTION_FILES = 20;

/** Files bigger than this are never read; they are only listed in `omitted_files`. */
export const MAX_CONVENTION_FILE_BYTES = 65_536;

/** Max characters of one file's content (longer content is cut and flagged `truncated`). */
export const MAX_FILE_CHARS = 6_000;

/** Max characters of all returned file contents together. */
export const MAX_TOTAL_CHARS = 20_000;

/** Git glob pathspecs (`*` does not cross `/`) of convention files, in priority order. */
export const CONVENTION_PATTERNS: ReadonlyArray<{
  source: ConventionSource;
  patterns: readonly string[];
}> = [
  {
    source: 'agent_instructions',
    patterns: ['CLAUDE.md', 'AGENTS.md', '*/CLAUDE.md', '*/AGENTS.md', '.github/copilot-instructions.md'],
  },
  { source: 'skill', patterns: ['.claude/skills/*/SKILL.md'] },
  {
    source: 'contributing',
    patterns: ['CONTRIBUTING*', '.github/CONTRIBUTING*', 'docs/CONTRIBUTING*'],
  },
  {
    source: 'lint_config',
    patterns: [
      '.editorconfig',
      '.eslintrc*',
      'eslint.config.*',
      '.prettierrc*',
      'prettier.config.*',
      'biome.json',
      'biome.jsonc',
      '.stylelintrc*',
      'ruff.toml',
      '.ruff.toml',
      '.rubocop.yml',
      '.golangci.yml',
      '.golangci.yaml',
      'rustfmt.toml',
      '.clang-format',
    ],
  },
];

// ---- Conventions extractor (scan → candidates) ----

/** Glob pathspecs of the lint config files, taken from the existing convention patterns. */
const LINT_CONFIG_PATTERNS: readonly string[] =
  CONVENTION_PATTERNS.find((p) => p.source === 'lint_config')?.patterns ?? [];

/** Glob pathspecs of `tsconfig` files at the root and up to two levels deep. */
export const TSCONFIG_PATTERNS: readonly string[] = [
  'tsconfig.json',
  'tsconfig.*.json',
  '*/tsconfig.json',
  '*/tsconfig.*.json',
  '*/*/tsconfig.json',
  '*/*/tsconfig.*.json',
];

/** Glob pathspecs of the config files a scan reads: lint configs, then tsconfig files. */
export const CONFIG_PATTERNS: readonly string[] = [...LINT_CONFIG_PATTERNS, ...TSCONFIG_PATTERNS];

/** Max config files in a scan input. */
export const MAX_CONFIG_FILES = 8;

/** Config files bigger than this on disk are skipped. */
export const MAX_CONFIG_BYTES = 65_536;

/** Max repo-intel sample files in a scan input. */
export const MAX_SAMPLE_FILES = 12;

/** Max characters of one file sent to the model. */
export const SCAN_FILE_CHARS = 6_000;

/** Max characters of all file text sent to the model; files that do not fit are skipped. */
export const SCAN_TOTAL_CHARS = 40_000;

/** Max stored rules sent to the model as "do not propose again". */
export const KNOWN_RULES_MAX = 50;

/** Max characters of the known rules block. */
export const KNOWN_RULES_CHARS = 6_000;

/** The model call is abandoned after this long (no retry). */
export const MODEL_TIMEOUT_MS = 60_000;

/** Output token cap of the single model call. */
export const MAX_OUTPUT_TOKENS = 8_000;

/** A `running` scan older than this is treated as interrupted. */
export const SCAN_STALE_MS = 90_000;

/** Max candidates kept from one scan (top by confidence). */
export const MAX_KEPT = 20;

/** Max candidates the model may return; more is an invalid output. */
export const MODEL_OUTPUT_MAX_CANDIDATES = 40;

/** Max characters of a model-proposed rule. */
export const OUTPUT_RULE_MAX = 500;

/** Max characters of a model-proposed category. */
export const OUTPUT_CATEGORY_MAX = 60;

/** Max characters of a model-proposed evidence path. */
export const OUTPUT_PATH_MAX = 400;

/** Max characters of a model-proposed evidence snippet. */
export const OUTPUT_SNIPPET_MAX = 4_000;

/** A snippet longer than this many lines is dropped as `snippet_too_long`. */
export const SNIPPET_MAX_LINES = 20;

/** A snippet longer than this many characters is dropped as `snippet_too_long`. */
export const SNIPPET_MAX_CHARS = 1_500;

/** Max characters of a stored category. */
export const CATEGORY_MAX = 40;

/** Category used when the model gives none. */
export const DEFAULT_CATEGORY = 'general';

/** The one log message written per scan. */
export const SCAN_LOG_MESSAGE = 'conventions: scanned';

/** Schema name of the structured model output (also the mock-LLM key). */
export const SCHEMA_NAME = 'ConventionExtraction';

/** Attempts of the scan-result write when Postgres reports a deadlock (40P01); the model is not called again. */
export const WRITE_DEADLOCK_ATTEMPTS = 3;
