import { unzipSync } from 'fflate';
import { CiResultArtifact } from '@devdigest/shared';
import { MAX_ARTIFACT_BYTES, RESULT_FILE } from '../constants.js';

export type ParsedArtifact =
  | { ok: true; artifact: CiResultArtifact }
  | { ok: false; reason: string };

const decoder = new TextDecoder();

/**
 * Read the artifact zip of a CI run. The zip is untrusted (any workflow in the repo can
 * upload one): exactly one entry `devdigest-result.json`, at most 1 MB before and after
 * unpacking, then JSON and schema validation. The reason is safe to store and show.
 */
export function parseArtifact(zip: Uint8Array): ParsedArtifact {
  const seen: string[] = [];
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(zip, {
      filter: (f) => {
        seen.push(f.name);
        return f.name === RESULT_FILE && f.originalSize <= MAX_ARTIFACT_BYTES;
      },
    });
  } catch {
    return { ok: false, reason: 'Result artifact is not a valid zip file.' };
  }
  if (seen.length !== 1 || seen[0] !== RESULT_FILE) {
    return { ok: false, reason: `Result artifact must hold only ${RESULT_FILE}.` };
  }
  const bytes = files[RESULT_FILE];
  if (!bytes) return { ok: false, reason: 'Result artifact is larger than 1 MB.' };
  if (bytes.length > MAX_ARTIFACT_BYTES) return { ok: false, reason: 'Result artifact is larger than 1 MB.' };
  let json: unknown;
  try {
    json = JSON.parse(decoder.decode(bytes));
  } catch {
    return { ok: false, reason: 'Result artifact is not valid JSON.' };
  }
  const parsed = CiResultArtifact.safeParse(json);
  if (!parsed.success) return { ok: false, reason: 'Result artifact does not match the result format.' };
  return { ok: true, artifact: parsed.data };
}

/** Why a run has no readable artifact, for a `failed` CI run. */
export const ARTIFACT_FAILURE_REASON = {
  missing: 'The workflow run has no result artifact.',
  expired: 'The result artifact has expired on GitHub.',
  too_large: 'Result artifact is larger than 1 MB.',
} as const;

/** The artifact names another repo or commit than the workflow run it came from. */
export const ARTIFACT_MISMATCH_REASON = 'Result artifact does not belong to this workflow run (repository or commit differs).';
