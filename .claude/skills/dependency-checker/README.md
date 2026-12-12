# dependency-checker

Repo-wide dependency report for DevDigest: scope, Mermaid graph, size table, P0–Info findings with fixes, summary.

```
SKILL.md                   workflow, repo facts, importance + priority rubrics, report template (the contract)
scripts/collect-deps.mjs   offline, read-only collector → JSON (+ ready Mermaid). ~1 s
evals/evals.json           skill-creator behaviour evals on the live repo
```

Quality evals with inline data: `evals/skills/dependency-checker/` (run `pnpm eval:skills` in `evals/`).

Quick look without the model:

```sh
node .claude/skills/dependency-checker/scripts/collect-deps.mjs --mermaid          # chart only
node .claude/skills/dependency-checker/scripts/collect-deps.mjs --packages server  # JSON for one package
```

Heuristics and their limits: usage = import/require/`vi.mock` specifiers, script bins, config files, string literals,
and peers of used deps. Import-looking text in fixtures is ignored when it can't be resolved. Always verify an
`unused?` candidate before removing it.
