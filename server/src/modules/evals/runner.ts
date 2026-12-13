import type { LLMProvider } from '@devdigest/shared';
import { parseUnifiedDiff, reviewPullRequest } from '@devdigest/reviewer-core';
import { withTimeout } from '../../platform/resilience.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import { renderSkills } from '../_shared/skills-prompt.js';
import { EVAL_CASE_TIMEOUT_MS, EVAL_MARK_FAILED_RETRY_MS, EVAL_RUN_LOG_MESSAGE } from './constants.js';
import { evalTaskLine } from './domain/draft.js';
import { redactErrorText } from './domain/redact.js';
import { aggregateRun, scoreCase } from './domain/scoring.js';
import type { EvalStore } from './ports.js';
import type { CaseOutcome, EvalRunRecord, EvalsLogger, RunResultRecord } from './types.js';

export interface EvalRunnerDeps {
  store: EvalStore;
  uow: UnitOfWork;
  llm: (provider: EvalRunRecord['config']['provider']) => Promise<LLMProvider>;
  now: () => Date;
  log: EvalsLogger;
}

/**
 * The provider with every call tied to `signal`: after a case timeout the engine's
 * next model call (repair retry, map-reduce chunk) is refused and the in-flight
 * HTTP request is cancelled, so a timed-out case stops spending (CR-9).
 */
function abortable(llm: LLMProvider, signal: AbortSignal): LLMProvider {
  const guard = () => {
    if (signal.aborted) throw new Error('Eval case aborted after timeout');
  };
  return {
    id: llm.id,
    listModels: () => llm.listModels(),
    embed: (texts) => llm.embed(texts),
    complete: (req) => {
      guard();
      return llm.complete(req);
    },
    completeStructured: (req) => {
      guard();
      return llm.completeStructured({ ...req, signal });
    },
  };
}

/**
 * Background execution of one eval run (AC-27, AC-32…AC-37). Reads ONLY the
 * run's stored config and case snapshots: no intent call, no repo-intel, no
 * live agent or case rows. Cases run one after another; one failing case is
 * recorded as `errored` and the run continues. The network call is never
 * inside a transaction.
 */
export class EvalRunner {
  constructor(private readonly deps: EvalRunnerDeps) {}

  async execute(workspaceId: string, runId: string): Promise<void> {
    const { store } = this.deps;
    let run: EvalRunRecord | undefined;
    const startedMs = this.deps.now().getTime();

    try {
      run = await store.getRun(workspaceId, runId);
      if (!run) return;
      if (!(await store.markRunning(runId, this.deps.now()))) return;
      const results = await store.runResults(runId);
      let llm: LLMProvider;
      try {
        llm = await this.deps.llm(run.config.provider);
      } catch (err) {
        await this.finish(run, startedMs, [], redactErrorText((err as Error).message));
        return;
      }
      const outcomes: CaseOutcome[] = [];
      for (const result of results) {
        const outcome = await this.runCase(run, result, llm);
        await this.deps.uow.run(async (tx) => {
          await store.saveCaseResult(runId, result.position, outcome, tx);
          await store.incrementFinished(
            runId,
            { passed: outcome.passed, errored: outcome.status === 'errored' },
            tx,
          );
        });
        outcomes.push(outcome);
      }
      await this.finish(run, startedMs, outcomes, null);
    } catch (err) {
      // Storage failure mid-run: close the run instead of leaving it `running`.
      const message = redactErrorText((err as Error).message);
      this.deps.log.warn({ eval_run_id: runId, err: message }, 'evals: run crashed');
      try {
        // A start failure leaves `run` unread: `finish` needs the record, so go straight to the plain UPDATE.
        if (!run) {
          await this.markFailedBestEffort(workspaceId, runId, message);
        } else {
          await this.finish(run, startedMs, [], message);
        }
      } catch {
        await this.markFailedBestEffort(workspaceId, runId, message);
      }
    }
  }

  /**
   * Last resort when `finish` itself failed: one plain UPDATE (no transaction), retried
   * once after a pause, so the run does not stay `running` and block the agent with 409.
   */
  private async markFailedBestEffort(workspaceId: string, runId: string, message: string): Promise<void> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await this.deps.store.markRunFailed(workspaceId, runId, message, this.deps.now());
        return;
      } catch (err) {
        if (attempt === 2) {
          this.deps.log.warn(
            { eval_run_id: runId, err: redactErrorText((err as Error).message) },
            'evals: could not mark crashed run as failed',
          );
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, EVAL_MARK_FAILED_RETRY_MS));
      }
    }
  }

  private async runCase(run: EvalRunRecord, result: RunResultRecord, llm: LLMProvider): Promise<CaseOutcome> {
    const snap = result.caseSnapshot;
    const t0 = this.deps.now().getTime();
    const abort = new AbortController();
    try {
      const skills = renderSkills(run.config.skills.map((s) => ({ ...s, enabled: true })));
      const outcome = await withTimeout(
        reviewPullRequest({
          systemPrompt: run.config.system_prompt,
          model: run.config.model,
          diff: parseUnifiedDiff(snap.input_diff),
          llm: abortable(llm, abort.signal),
          strategy: run.config.strategy,
          ...(skills.blocks.length > 0 ? { skills: skills.blocks } : {}),
          // The PR body is untrusted: it goes only through the engine's description channel (AC-65).
          ...(snap.pr_body ? { prDescription: snap.pr_body } : {}),
          task: evalTaskLine(snap.pr_title),
          sessionId: `eval:${run.id}:${result.position}`,
        }),
        EVAL_CASE_TIMEOUT_MS,
      );
      const score = scoreCase(outcome.review.findings, outcome.dropped, snap.expectations);
      return {
        status: 'scored',
        passed: score.passed,
        result: score.result,
        tokensIn: outcome.tokensIn,
        tokensOut: outcome.tokensOut,
        costUsd: outcome.costUsd,
        durationMs: this.deps.now().getTime() - t0,
        error: null,
      };
    } catch (err) {
      abort.abort();
      return {
        status: 'errored',
        passed: false,
        result: null,
        tokensIn: 0,
        tokensOut: 0,
        costUsd: null,
        durationMs: this.deps.now().getTime() - t0,
        error: redactErrorText((err as Error).message),
      };
    }
  }

  /** Aggregates → `done` / `failed`, then the one log entry (AC-36, AC-37, AC-63). */
  private async finish(
    run: EvalRunRecord,
    startedMs: number,
    outcomes: CaseOutcome[],
    forcedError: string | null,
  ): Promise<void> {
    const agg = aggregateRun(outcomes);
    const failed = forcedError !== null || agg.status === 'failed';
    const finishedAt = this.deps.now();
    const durationMs = finishedAt.getTime() - startedMs;
    const status = failed ? 'failed' : 'done';
    const error = forcedError ?? agg.error;
    await this.deps.store.finishRun(run.id, {
      status,
      error,
      recall: agg.recall,
      precision: agg.precision,
      citationPassRate: agg.citationPassRate,
      invalidCitations: agg.invalidCitations,
      unlabelled: agg.unlabelled,
      costUsd: agg.costUsd,
      durationMs,
      finishedAt,
    });
    // Counts and ids only: no prompt, diff or finding text (AC-63).
    this.deps.log.info(
      {
        eval_run_id: run.id,
        agent_id: run.agentId,
        agent_version: run.config.agent_version,
        provider: run.config.provider,
        model: run.config.model,
        dataset_version: run.datasetVersion,
        cases: run.caseCount,
        cases_passed: agg.casesPassed,
        cases_errored: agg.casesErrored,
        recall: agg.recall,
        precision: agg.precision,
        citation_pass_rate: agg.citationPassRate,
        invalid_citations: agg.invalidCitations,
        cost_usd: agg.costUsd,
        duration_ms: durationMs,
        status,
        error,
      },
      EVAL_RUN_LOG_MESSAGE,
    );
  }
}
