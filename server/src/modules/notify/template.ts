export interface ReviewNotice {
  prTitle: string;
  prUrl: string;
  verdict: string;
  findings: number;
}

/** HTML body for the email / chat-card notification. */
export function renderReviewNotice(n: ReviewNotice): string {
  return `<div class="dd-notice">
  <h2>Review finished: ${n.prTitle}</h2>
  <p>Verdict: <strong>${n.verdict}</strong> · ${n.findings} findings</p>
  <a href="${n.prUrl}">Open the pull request</a>
</div>`;
}
