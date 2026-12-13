import { randomUUID } from 'node:crypto';

export interface RunStats {
  agent: string;
  pr: number;
  findings: number;
  tokensIn: number;
  tokensOut: number;
  startedAt: Date;
  finishedAt: Date;
}

export interface RunReport {
  id: string;
  generatedAt: string;
  title: string;
  durationSec: number;
  costUsd: number;
  markdown: string;
}

function pricePer1k(): number {
  const raw = process.env.DEVDIGEST_PRICE_PER_1K;
  const parsed = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0.002;
}

export function buildRunReport(stats: RunStats): RunReport {
  const durationSec = Math.max(0, Math.round((stats.finishedAt.getTime() - stats.startedAt.getTime()) / 1000));
  const costUsd = Math.round(((stats.tokensIn + stats.tokensOut) / 1000) * pricePer1k() * 10_000) / 10_000;
  const title = `${stats.agent} on PR #${stats.pr}: ${stats.findings === 0 ? 'clean' : `${stats.findings} finding${stats.findings === 1 ? '' : 's'}`}`;
  const generatedAt = new Date().toISOString();
  const markdown = [
    `## ${title}`,
    '',
    `| Duration | Tokens | Cost |`,
    `|---|---|---|`,
    `| ${durationSec}s | ${stats.tokensIn + stats.tokensOut} | $${costUsd.toFixed(4)} |`,
    '',
    `_Generated ${generatedAt}_`,
  ].join('\n');

  return { id: randomUUID(), generatedAt, title, durationSec, costUsd, markdown };
}

export async function postReport(report: RunReport): Promise<boolean> {
  const url = process.env.DEVDIGEST_WEBHOOK_URL;
  if (!url) throw new Error('DEVDIGEST_WEBHOOK_URL is not set');

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: report.id, text: report.markdown }),
  });
  return res.ok;
}
