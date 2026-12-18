# server — docs

Deep dives and architecture decisions for `server/`. The overview lives in
[../README.md](../README.md); keep this folder for anything too long or too
detailed for it.

## Conventions

- One topic per file, kebab-case: `<topic>.md`.
- Architecture decisions go in `adr/NNNN-<title>.md` with the sections
  **Context · Decision · Consequences**.
- Link every new file from the index below.

## Index

- [adr/0001-onion-architecture.md](adr/0001-onion-architecture.md): onion (ports & adapters) layering, enforced by dependency-cruiser
- [adr/0002-smart-diff-classifier-rule-order.md](adr/0002-smart-diff-classifier-rule-order.md): Smart Diff classifier as an ordered, deterministic rule list (snapshots before tests, `.claude/**` and `e2e/` before docs)
- [adr/0003-blast-radius-persistent-index-bfs.md](adr/0003-blast-radius-persistent-index-bfs.md): blast radius reads only the persistent repo-intel index, breadth-first to `BFS_DEPTH`, per-symbol cap across depths, Resync-only healing of an incomplete index
- [adr/0004-onboarding-generation-lifecycle.md](adr/0004-onboarding-generation-lifecycle.md): onboarding tour generation as a background job: conditional claim/finish, 120 s deadline on the app clock, JobRunner timeout 132 s, exactly one provider request, `index_unreadable` vs `index_failed`
- [adr/0005-eval-run-snapshot-storage.md](adr/0005-eval-run-snapshot-storage.md): eval runs copy cases and agent config at creation and read only the copy; `eval_sets` row lock and dataset version; results without a case FK; unique indexes settle races; always-closing runner
- [adr/0006-ci-runner-copied-into-user-repo.md](adr/0006-ci-runner-copied-into-user-repo.md): the CI runner is bundled and copied into the user's repository (`.devdigest/runner.mjs`), not published as a marketplace action; accepted limits CR-1, CR-3, CR-5, CR-11
