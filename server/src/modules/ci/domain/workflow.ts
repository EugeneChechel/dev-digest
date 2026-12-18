import type { CiPostAs, CiTrigger } from '@devdigest/shared';
import {
  ACTION_CHECKOUT,
  ACTION_SETUP_NODE,
  ACTION_UPLOAD_ARTIFACT,
  ARTIFACT_PREFIX,
  RESULT_FILE,
  RUNNER_PATH,
} from '../constants.js';

const TRIGGER_ORDER: readonly CiTrigger[] = ['opened', 'synchronize', 'reopened'];

/**
 * The workflow every exported agent shares. Rules (M6-export-to-ci, "Workflow"):
 * `pull_request` only, minimal permissions, no fork or Dependabot PRs, pinned
 * actions, one job per PR (a new push cancels the older job), secrets by name.
 */
export function renderWorkflow(input: { version: number; triggers: CiTrigger[]; postAs: CiPostAs }): string {
  const types = TRIGGER_ORDER.filter((t) => input.triggers.includes(t)).join(', ');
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
    if: github.event.pull_request.head.repo.full_name == github.repository && github.event.pull_request.user.login != 'dependabot[bot]'
    steps:
      - uses: ${ACTION_CHECKOUT}
        with:
          persist-credentials: false
      - uses: ${ACTION_SETUP_NODE}
        with:
          node-version: 24
      - name: Review with DevDigest agents
        run: node ${RUNNER_PATH} --post-as ${input.postAs}
        env:
          OPENROUTER_API_KEY: \${{ secrets.OPENROUTER_API_KEY }}
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
      - uses: ${ACTION_UPLOAD_ARTIFACT}
        if: always()
        with:
          name: ${ARTIFACT_PREFIX}\${{ github.run_attempt }}
          path: ${RESULT_FILE}
`;
}
