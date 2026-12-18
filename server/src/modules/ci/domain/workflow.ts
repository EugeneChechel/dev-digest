import type { CiPostAs, CiTrigger } from '@devdigest/shared';
import {
  ACTION_CHECKOUT,
  ACTION_SETUP_NODE,
  ACTION_UPLOAD_ARTIFACT,
  ARTIFACT_PREFIX,
  RESULT_FILE,
  MAX_DIFF_KB,
  RUNNER_PATH,
} from '../constants.js';

const TRIGGER_ORDER: readonly CiTrigger[] = ['opened', 'synchronize', 'reopened'];

/**
 * The workflow every exported agent shares. Rules (M6-export-to-ci, "Workflow"):
 * `pull_request` only, minimal permissions, no fork or Dependabot PRs, pinned
 * actions, one job per PR (a new push cancels the older job), secrets by name.
 * Cost: draft PRs are skipped and reviewed once marked ready, and checkout fetches
 * only `.devdigest/` (the runner reads the diff through the API).
 */
export function renderWorkflow(input: { version: number; triggers: CiTrigger[]; postAs: CiPostAs }): string {
  // ready_for_review always: a draft is skipped, so it is reviewed when it is marked ready.
  const types = [...TRIGGER_ORDER.filter((t) => input.triggers.includes(t)), 'ready_for_review'].join(', ');
  return `# DevDigest workflow v${input.version}
name: DevDigest review

on:
  pull_request:
    types: [${types}]

concurrency:
  group: devdigest-review-\${{ github.event.pull_request.number }}
  cancel-in-progress: true

permissions:
  contents: read
  pull-requests: write

jobs:
  review:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    if: github.event.pull_request.draft == false && github.event.pull_request.head.repo.full_name == github.repository && github.event.pull_request.user.login != 'dependabot[bot]'
    steps:
      - uses: ${ACTION_CHECKOUT}
        with:
          persist-credentials: false
          sparse-checkout: .devdigest
      - uses: ${ACTION_SETUP_NODE}
        with:
          node-version: 24
      - name: Review with DevDigest agents
        run: node ${RUNNER_PATH} --post-as ${input.postAs}
        env:
          OPENROUTER_API_KEY: \${{ secrets.OPENROUTER_API_KEY }}
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          # A larger PR diff (after excluded files) fails the check without a model call.
          DEVDIGEST_MAX_DIFF_KB: '${MAX_DIFF_KB}'
      - uses: ${ACTION_UPLOAD_ARTIFACT}
        if: always()
        with:
          name: ${ARTIFACT_PREFIX}\${{ github.run_attempt }}
          path: ${RESULT_FILE}
`;
}
