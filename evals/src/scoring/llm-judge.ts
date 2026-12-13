/**
 * LLM Message Pattern judge, on the subscription. Binary PASS/FAIL per practice, PASS only with
 * a verbatim evidence quote. The judge defaults to a stronger family than the task to soften
 * single-model self-preference; the structural mitigations (blind + binary + verbatim) do the
 * rest, since on a shared subscription the families overlap.
 */

import { EVAL_JUDGE_MODEL } from "../config.js";
import { runContent } from "../runtime/dispatch.js";

const JUDGE_RUBRIC =
  "You are a strict, blind evaluator. Given an OUTPUT and a list of PRACTICES, judge each " +
  "practice independently.\n" +
  "Rules: (1) exactly PASS or FAIL per practice, no scales. (2) PASS only when a direct " +
  "verbatim quote from the OUTPUT is evidence the practice was met — a keyword is not " +
  "evidence. (3) Reply with ONLY minified JSON:\n" +
  '{"results":[{"practice":"<text>","passed":true,"evidence":"<verbatim quote>"}]}';

export interface Verdict {
  results: { practice: string; passed: boolean; evidence: string }[];
  passed: number;
  total: number;
  score: number;
}

function parseVerdict(text: string): Verdict["results"] {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) throw new Error(`judge returned no JSON: ${text.slice(0, 200)}`);
  const obj = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(obj.results)) throw new Error("judge JSON missing results[]");
  return obj.results;
}

/**
 * A provider rate limit (OpenRouter's new-account cap is 20 req/min per model, and the CI jobs run
 * in parallel) comes back as the judge's TEXT, not as a thrown error. That is infrastructure, not
 * a verdict, so wait and ask again instead of failing the case with "judge returned no JSON".
 */
const RATE_LIMIT_TEXT = /\b429\b|rate limit/i;
const JUDGE_RETRY_DELAYS_MS = [15_000, 30_000, 45_000];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function judgeText(prompt: string, model: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const res = await runContent(prompt, { allowedTools: [], maxTurns: 1, model });
    const rateLimited = !res.text.includes("{") && RATE_LIMIT_TEXT.test(res.text);
    if (!rateLimited || attempt >= JUDGE_RETRY_DELAYS_MS.length) return res.text;
    await sleep(JUDGE_RETRY_DELAYS_MS[attempt]);
  }
}

/**
 * A malformed verdict is infrastructure too: the judge quotes code as evidence and sometimes leaves
 * a `"` unescaped, so JSON.parse throws. Ask again (the verdict itself is independent per call)
 * instead of failing a case whose OUTPUT was never actually judged.
 */
const JUDGE_PARSE_ATTEMPTS = 3;

/** Judge an output against a list of practices. Model defaults to the stronger judge family. */
export async function llmJudge(output: string, practices: string[], model = EVAL_JUDGE_MODEL): Promise<Verdict> {
  const listed = practices.map((p, i) => `${i + 1}. ${p}`).join("\n");
  const prompt =
    `${JUDGE_RUBRIC}\nEscape every double quote inside evidence as \\" so the JSON stays valid.` +
    `\n\n## PRACTICES\n${listed}\n\n## OUTPUT\n${output}\n\nReturn the JSON now.`;
  let results: Verdict["results"] | undefined;
  for (let attempt = 1; !results; attempt++) {
    try {
      results = parseVerdict(await judgeText(prompt, model));
    } catch (err) {
      if (attempt >= JUDGE_PARSE_ATTEMPTS) throw err;
    }
  }
  const total = results.length || 1;
  const passed = results.filter((r) => r.passed).length;
  return { results, passed, total, score: passed / total };
}
