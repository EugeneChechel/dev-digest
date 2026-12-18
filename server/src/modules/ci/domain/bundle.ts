import { stringify } from 'yaml';
import type { AgentManifestInput, CiFile } from '@devdigest/shared';
import { renderSkills } from '../../_shared/skills-prompt.js';
import {
  AGENTS_DIR,
  MEMORY_PATH,
  RUNNER_PATH,
  SKILLS_DIR,
  SLUG_NAME_MAX,
  WORKFLOW_PATH,
} from '../constants.js';
import type { CiAgentBundle, ExportFile } from '../types.js';

/**
 * File name stem: readable kebab part (at most SLUG_NAME_MAX chars) + the first 8
 * hex digits of the id. The id suffix makes it unique with no lookup. A name with no
 * Latin letters falls back to `fallback`. Only [a-z0-9-] ever reaches a path.
 */
export function slugify(name: string, id: string, fallback: 'agent' | 'skill'): string {
  const kebab = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, SLUG_NAME_MAX)
    .replace(/-+$/, '');
  return `${kebab || fallback}-${id.replace(/[^a-f0-9]/gi, '').toLowerCase().slice(0, 8)}`;
}

/** The agent manifest the runner reads (`AgentManifest`), as YAML. */
export function agentManifestYaml(bundle: CiAgentBundle, skillSlugs: string[]): string {
  const { agent } = bundle;
  const manifest: AgentManifestInput = {
    name: agent.name,
    provider: agent.provider,
    model: agent.model,
    system_prompt: agent.systemPrompt,
    skills: skillSlugs,
    strategy: agent.strategy,
    ci_fail_on: agent.ciFailOn,
  };
  return stringify(manifest, { lineWidth: 0 });
}

/**
 * Every file one export commits. Skills are the enabled, non-empty linked ones, in
 * link order, rendered as in a local review prompt. Other agents' files stay in the
 * repo untouched: the commit is layered on the existing tree.
 */
export function buildFiles(input: {
  bundle: CiAgentBundle;
  agentSlug: string;
  workflow: string;
  runner: string;
}): ExportFile[] {
  const { bundle, agentSlug, workflow, runner } = input;
  const rendered = renderSkills(bundle.skills);
  const skillSlugs = rendered.ids.map((id, i) => slugify(rendered.names[i]!, id, 'skill'));
  return [
    { path: `${AGENTS_DIR}/${agentSlug}.yaml`, contents: agentManifestYaml(bundle, skillSlugs), editable: false },
    ...skillSlugs.map((slug, i) => ({
      path: `${SKILLS_DIR}/${slug}.md`,
      contents: `${rendered.blocks[i]!}\n`,
      editable: false,
    })),
    { path: MEMORY_PATH, contents: '', editable: false },
    { path: RUNNER_PATH, contents: runner, editable: false },
    { path: WORKFLOW_PATH, contents: workflow, editable: true },
  ];
}

/** Preview shape: the runner bundle shows only its size. */
export function toPreview(files: ExportFile[]): CiFile[] {
  return files.map((f) => ({
    path: f.path,
    contents: f.path === RUNNER_PATH ? null : f.contents,
    size: Buffer.byteLength(f.contents, 'utf8'),
    editable: f.editable,
  }));
}
