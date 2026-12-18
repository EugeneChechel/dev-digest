// Covers:
//   - AC-2: the exported manifest holds name, provider, model, prompt, strategy, "Fail CI on" and the slugs of enabled linked skills in link order
//   - AC-3: file slugs are [a-z0-9-], unique per id, readable part capped, non-Latin names still valid
//   - AC-4: the generated workflow meets every rule of the "Workflow" table (event, permissions, fork gate, concurrency, pinned actions, secrets, first line)
//   - AC-23: an untrusted artifact is rejected when oversized (zip bomb), invalid, or carries extra files
//   - NFR-3: no secret value is part of the generated files; the runner bundle shows only its size in a preview
//   - NFR-4: the changed shared contract eval-ci.ts is byte-identical in the server and client copies
// Pure functions: no clock, no network, no doubles.
import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';
import { AgentManifest } from '@devdigest/shared';
import { buildFiles, slugify, toPreview } from '../src/modules/ci/domain/bundle.js';
import { renderWorkflow } from '../src/modules/ci/domain/workflow.js';
import { parseArtifact } from '../src/modules/ci/domain/artifact.js';
import { MAX_ARTIFACT_BYTES, RESULT_FILE } from '../src/modules/ci/constants.js';
import type { CiAgentBundle } from '../src/modules/ci/types.js';

const ID_A = 'abcdef12-0000-4000-8000-000000000001';
const ID_B = 'abcdef34-0000-4000-8000-000000000002';

const skill = (id: string, name: string, enabled = true, body = 'rule body') => ({
  id,
  name,
  description: 'desc',
  body,
  enabled,
});

function bundle(over: Partial<CiAgentBundle['agent']> = {}, skills = [skill('11111111-0000-4000-8000-000000000001', 'First Rule')]): CiAgentBundle {
  return {
    agent: {
      id: ID_A,
      name: 'Security Reviewer',
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet',
      systemPrompt: 'You review: security\nsecond line',
      strategy: 'map-reduce',
      ciFailOn: 'warning',
      ...over,
    },
    skills,
  };
}

const workflow = (over: Partial<Parameters<typeof renderWorkflow>[0]> = {}) =>
  renderWorkflow({ version: 3, triggers: ['opened', 'synchronize'], postAs: 'github_review', ...over });

describe('slugify', () => {
  it('AC-3 gives only [a-z0-9-] and keeps the readable part short', () => {
    const slug = slugify('  ../../Etc/Passwd & Co: A very long agent name that goes on and on and on  ', ID_A, 'agent');
    // path separators and symbols never reach a file name
    expect(slug).toMatch(/^[a-z0-9-]+$/);
    // the readable part is capped at 40 chars plus "-" and the 8-char id suffix
    expect(slug.length).toBeLessThanOrEqual(40 + 1 + 8);
    // the id suffix is the first 8 hex digits of the id
    expect(slug.endsWith('-abcdef12')).toBe(true);
  });

  it('AC-3 gives two agents with the same name different slugs', () => {
    // equal names must not collide in the repo
    expect(slugify('Reviewer', ID_A, 'agent')).not.toBe(slugify('Reviewer', ID_B, 'agent'));
  });

  it('AC-3 gives a name without Latin letters a valid fallback slug', () => {
    // EC-4: a Cyrillic name still yields a usable stem
    expect(slugify('Рев\'ювер безпеки', ID_A, 'agent')).toBe('agent-abcdef12');
    // a skill falls back to its own word
    expect(slugify('你好', ID_B, 'skill')).toBe('skill-abcdef34');
  });
});

describe('buildFiles / toPreview', () => {
  const build = (b: CiAgentBundle) => {
    const agentSlug = slugify(b.agent.name, b.agent.id, 'agent');
    return { agentSlug, files: buildFiles({ bundle: b, agentSlug, workflow: workflow(), runner: 'RUNNER-BUNDLE-TEXT' }) };
  };

  it('AC-2 writes a manifest that the shared AgentManifest contract accepts, with enabled skill slugs in link order', () => {
    const s1 = skill('11111111-0000-4000-8000-000000000001', 'Zeta Rule');
    const s2 = skill('22222222-0000-4000-8000-000000000002', 'Disabled Rule', false);
    const s3 = skill('33333333-0000-4000-8000-000000000003', 'Alpha Rule');
    const { agentSlug, files } = build(bundle({}, [s1, s2, s3]));
    const manifestFile = files.find((f) => f.path === `.devdigest/agents/${agentSlug}.yaml`)!;
    const manifest = AgentManifest.parse(parseYaml(manifestFile.contents));
    // every field of the agent config is carried over
    expect(manifest).toMatchObject({
      name: 'Security Reviewer',
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet',
      system_prompt: 'You review: security\nsecond line',
      strategy: 'map-reduce',
      ci_fail_on: 'warning',
    });
    // disabled skills are left out and the link order is kept (not alphabetical)
    expect(manifest.skills).toEqual(['zeta-rule-11111111', 'alpha-rule-33333333']);
    // each listed skill has its own file in the export
    expect(files.map((f) => f.path)).toEqual(
      expect.arrayContaining(['.devdigest/skills/zeta-rule-11111111.md', '.devdigest/skills/alpha-rule-33333333.md']),
    );
    // the disabled skill gets no file
    expect(files.some((f) => f.path.includes('disabled-rule'))).toBe(false);
  });

  it('AC-1 lists the five kinds of files and only the workflow is editable', () => {
    const { agentSlug, files } = build(bundle());
    // the Reference table lists exactly these paths
    expect(files.map((f) => f.path).sort()).toEqual(
      [
        `.devdigest/agents/${agentSlug}.yaml`,
        '.devdigest/skills/first-rule-11111111.md',
        '.devdigest/memory.jsonl',
        '.devdigest/runner.mjs',
        '.github/workflows/devdigest-review.yml',
      ].sort(),
    );
    // the memory file is empty and only the workflow can be edited
    expect(files.find((f) => f.path === '.devdigest/memory.jsonl')!.contents).toBe('');
    expect(files.filter((f) => f.editable).map((f) => f.path)).toEqual(['.github/workflows/devdigest-review.yml']);
  });

  it('NFR-3 shows the runner bundle by size only in a preview', () => {
    const { files } = build(bundle());
    const preview = toPreview(files);
    const runner = preview.find((f) => f.path === '.devdigest/runner.mjs')!;
    // the bundle text is not sent to the client, only its byte size
    expect(runner).toMatchObject({ contents: null, size: Buffer.byteLength('RUNNER-BUNDLE-TEXT') });
    // every other file carries its contents
    expect(preview.filter((f) => f.contents === null)).toHaveLength(1);
  });
});

describe('renderWorkflow', () => {
  const doc = (w = workflow()) => parseYaml(w) as Record<string, any>;

  it('AC-4 reacts to pull_request only, with the chosen types plus ready_for_review and no paths filter', () => {
    const w = doc(workflow({ triggers: ['reopened', 'opened'] }));
    // never pull_request_target, and no other event
    expect(Object.keys(w.on)).toEqual(['pull_request']);
    // types follow the chosen triggers in a fixed order; a draft is reviewed once marked ready
    expect(w.on.pull_request.types).toEqual(['opened', 'reopened', 'ready_for_review']);
    // a paths filter would hide pushes that only touch other files
    expect(w.on.pull_request.paths).toBeUndefined();
    expect(workflow()).not.toContain('pull_request_target');
  });

  it('AC-4 grants contents read and pull-requests write and nothing else', () => {
    // minimal token permissions
    expect(doc().permissions).toEqual({ contents: 'read', 'pull-requests': 'write' });
  });

  it('AC-4 skips draft, fork and Dependabot PRs and caps the job at 15 minutes', () => {
    const job = doc().jobs.review;
    // a draft PR costs nothing until it is marked ready
    expect(job.if).toContain('github.event.pull_request.draft == false');
    // the job condition compares the head repo with this repo and names the bot
    expect(job.if).toContain('github.event.pull_request.head.repo.full_name == github.repository');
    expect(job.if).toContain("dependabot[bot]");
    // NFR-2: a stuck job cannot run longer than 15 minutes
    expect(job['timeout-minutes']).toBe(15);
  });

  it('AC-4 cancels the older job of the same PR', () => {
    // EC-11: one job per PR number, a new push cancels the one still running
    expect(doc().concurrency).toEqual({
      group: 'devdigest-review-${{ github.event.pull_request.number }}',
      'cancel-in-progress': true,
    });
  });

  it('AC-4 uses only three actions, each pinned by a 40-hex commit SHA, and uploads even after a failure', () => {
    const steps = doc().jobs.review.steps as Array<Record<string, any>>;
    const uses = steps.filter((s) => s.uses).map((s) => s.uses as string);
    // only the three allowed actions, no DevDigest action
    expect(uses.map((u) => u.split('@')[0])).toEqual([
      'actions/checkout',
      'actions/setup-node',
      'actions/upload-artifact',
    ]);
    // a tag can be moved: every one is pinned by SHA
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/);
    // checkout fetches only the DevDigest files and does not keep the token in git config
    expect(steps[0]!.with).toEqual({ 'persist-credentials': false, 'sparse-checkout': '.devdigest' });
    // Node 24
    expect(steps[1]!.with['node-version']).toBe(24);
    // the artifact is uploaded after a failed review too
    const upload = steps.find((s) => String(s.uses).startsWith('actions/upload-artifact'))!;
    expect(upload.if).toBe('always()');
    expect(upload.with.path).toBe(RESULT_FILE);
  });

  it('AC-4 passes secrets by name only and runs the bundled runner with the post mode', () => {
    const run = (doc(workflow({ postAs: 'pr_comment' })).jobs.review.steps as Array<Record<string, any>>).find((s) => s.run)!;
    // the runner is the bundle in the repo, with the chosen post mode
    expect(run.run).toBe('node .devdigest/runner.mjs --post-as pr_comment');
    // keys come from Actions secrets by reference, never as text
    expect(run.env).toEqual({
      OPENROUTER_API_KEY: '${{ secrets.OPENROUTER_API_KEY }}',
      GITHUB_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
      // the diff size limit is plain text the user can edit in the preview
      DEVDIGEST_MAX_DIFF_KB: '300',
    });
  });

  it('AC-4 starts with a comment that carries the workflow version', () => {
    // the first line is how a later export finds the installed version
    expect(workflow({ version: 12 }).split('\n')[0]).toBe('# DevDigest workflow v12');
  });
});

describe('parseArtifact (untrusted zip)', () => {
  const entry = { agent: 'sec-abcdef12', status: 'succeeded', error: null, verdict: 'comment', findings_count: 2, cost_usd: 0.01, duration_ms: 1200 };
  const good = { pr_number: 7, repository_id: 4242, head_sha: '0123456789abcdef0123456789abcdef01234567', results: [entry] };
  const zip = (files: Record<string, string | Uint8Array>) =>
    zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])));

  it('AC-23 accepts the one expected, valid result file', () => {
    const parsed = parseArtifact(zip({ [RESULT_FILE]: JSON.stringify(good) }));
    // a valid artifact is returned as parsed data
    expect(parsed).toEqual({ ok: true, artifact: good });
  });

  it('AC-23 rejects a zip bomb: a result file that unpacks to more than 1 MB', () => {
    const bomb = zip({ [RESULT_FILE]: new Uint8Array(MAX_ARTIFACT_BYTES + 1) });
    // the zip itself is tiny, so only the unpacked size check can stop it
    expect(bomb.length).toBeLessThan(10_000);
    // the artifact is refused with the size reason
    expect(parseArtifact(bomb)).toEqual({ ok: false, reason: 'Result artifact is larger than 1 MB.' });
  });

  it('AC-23 accepts a result file exactly 1 MB unpacked as far as size goes', () => {
    // 1 MB of padding is not JSON, so it fails later on content, not on size
    const parsed = parseArtifact(zip({ [RESULT_FILE]: new Uint8Array(MAX_ARTIFACT_BYTES).fill(32) }));
    // the size limit is inclusive: exactly 1 MB is not "too large"
    expect(parsed).toEqual({ ok: false, reason: 'Result artifact is not valid JSON.' });
  });

  it('AC-23 rejects extra files and a wrong file name', () => {
    // a second file is not allowed
    expect(parseArtifact(zip({ [RESULT_FILE]: JSON.stringify(good), 'other.txt': 'x' }))).toMatchObject({ ok: false });
    // a differently named file is not the result
    expect(parseArtifact(zip({ 'result.json': JSON.stringify(good) }))).toMatchObject({ ok: false });
  });

  it('AC-23 rejects text that is not a zip, not JSON, or not the result schema', () => {
    // garbage bytes
    expect(parseArtifact(strToU8('not a zip'))).toMatchObject({ ok: false });
    // a zip with broken JSON
    expect(parseArtifact(zip({ [RESULT_FILE]: '{oops' }))).toEqual({ ok: false, reason: 'Result artifact is not valid JSON.' });
    // JSON of another shape: an agent name that is not a slug
    const bad = { pr_number: 1, results: [{ ...entry, agent: '../../etc' }] };
    expect(parseArtifact(zip({ [RESULT_FILE]: JSON.stringify(bad) }))).toEqual({
      ok: false,
      reason: 'Result artifact does not match the result format.',
    });
  });

  it('AC-23 rejects a PR number Postgres cannot store and an error text with a NUL (CR-2)', () => {
    for (const bad of [
      { pr_number: 3_000_000_000, results: [entry] },
      { pr_number: 1, results: [{ ...entry, status: 'failed', error: 'a\u0000b' }] },
    ]) {
      // both would abort the insert, so the artifact is invalid
      expect(parseArtifact(zip({ [RESULT_FILE]: JSON.stringify(bad) }))).toMatchObject({ ok: false });
    }
  });
});

describe('shared contract parity (NFR-4)', () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

  it('NFR-4 eval-ci.ts is byte-identical in the server and client copies', () => {
    // a drifted copy would make the wizard parse a different shape than the API sends
    expect(read('../../client/src/vendor/shared/contracts/eval-ci.ts')).toBe(
      read('../src/vendor/shared/contracts/eval-ci.ts'),
    );
  });
});
