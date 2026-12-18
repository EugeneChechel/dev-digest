# Development Plan: Multi-Agent Review (M7)
Статус: verified · Дата: 2026-12-16 · Модулі: reviewer-core, server, client, обидві копії `@devdigest/shared` (mcp лише перевіряється) · Spec: `specs/server/M7-multi-agent-review.md` (SPEC-23, approved), `specs/client/M7-multi-agent-review.md` (SPEC-24, approved) · Режим: multi-agent

Шлях збереження: `docs/plans/2026-12-16-multi-agent-review.md`. Блокуючих питань немає. `S23` = SPEC-23, `S24` = SPEC-24. Під час планування код лише читався: тести, typecheck і build не запускалися.

**Рішення користувача (2026-12-16):**
- План погоджено з поділом частин P-1. Правки D-1 і D-2 внесено у S23 (R1). P-6 поза межами.
- Крок 7 (перенесення) і ключі baseline виконує головна сесія скриптом; implementer частини 2 починає з кроку 8.
- `/code-review low` — одразу після частини 1, лише для сервера. Далі `test-writer`, потім `architecture-reviewer` ∥ `plan-verifier` (Sonnet, final).
- Новий флоу `e2e/flows/11` не пишемо: наявні флоу й ручний прохід головної сесії на окремій тестовій БД.
- Агенти отримують вирізку `scripts/plan-slice.mjs`, а `plan-verifier` — таблицю `scripts/ac-coverage.mjs`.
- **Підсумок (2026-12-17):** architecture-reviewer PASS; plan-verifier final — блокували лише S24 AC-69 і AC-74, обидва виправлено й перевірено в браузері. Виправлено MAN-2, PV-1…PV-4, ARCH-1, CR-4, CR-5; прийнято як є CR-1, CR-2, CR-3, MAN-1. Усі перевірки й 10/10 e2e зелені. Міграцію 0018 на dev-БД застосовує користувач (таблиця `multi_agent_runs` має бути порожня).

## 1. Мета і Definition of Done
- Мета: один запит запускає вибраний набір агентів паралельно й зберігає їх як multi-agent run. Клієнт показує колонки, вкладки, розбіжності та наявний сайдбар Run Trace для кожного агента.
- DoD:
  - [ ] Старт набору: S23 AC-1…AC-9, NFR-1, NFR-3, NFR-7 → кроки 2–4
  - [ ] Паралельність та ізоляція збоїв: S23 AC-10…AC-14, NFR-2 → крок 5
  - [ ] Cancel: S23 AC-15…AC-18 → крок 5
  - [ ] Читання multi-agent run: S23 AC-19…AC-31 → кроки 2–4
  - [ ] Групи й розбіжності: S23 AC-32…AC-40 → кроки 1, 4
  - [ ] Оцінки: S23 AC-41…AC-44 → крок 4
  - [ ] Trace кожного run: S23 AC-45; логи NFR-5 → крок 5
  - [ ] Сумісність: S23 NFR-4 (копії shared однакові, mcp typecheck зелений) → кроки 2, 6
  - [ ] Вибір агентів: S24 AC-1…AC-15, AC-21, AC-24, AC-64, AC-65, AC-73 → кроки 13, 14
  - [ ] Configure run: S24 AC-16…AC-20, AC-22, AC-23 → кроки 15, 16
  - [ ] Сторінка результату: S24 AC-25…AC-43, AC-66, AC-67, AC-69…AC-72, AC-74…AC-76 → кроки 9–12
  - [ ] Сайдбар: S24 AC-44…AC-54, NFR-1, NFR-4, NFR-7 → кроки 7, 8, 10, 11
  - [ ] Розбіжності в UI: S24 AC-55…AC-63 → крок 12
  - [ ] Посилання з Agent runs і тексти: S24 AC-68, NFR-8 → кроки 9, 16
  - [ ] Зелені: `scripts/check.sh reviewer-core full`, `server full --it`, `mcp full`, `client full --build`

## 2. Аналіз вимог
| ID | Вимога | Проблема | Як закрито |
|---|---|---|---|
| S23 AC-1…AC-4 | набір агентів → runs і multi run | `now()` однаковий у межах tx, порядок запуску втрачається | колонка `position`; OK |
| S23 AC-5…AC-7 | валідація | повнота: не-uuid в `agentIds` | A-1 |
| S23 AC-8 | атомарність | зараз runs створюються циклом без tx | крок 4, `uow.run` |
| S23 AC-9 | вимкнений агент | — | OK |
| S23 AC-10…AC-13 | до 10 паралельно, ізоляція | спільний стан executor-а перевірено, безпечний (розділ 10) | крок 5 |
| S23 AC-14 | помилка diff → усі `failed` | суперечить AC-17 і AC-18 для вже скасованого run | дефект D-2, A-2 |
| S23 AC-15, AC-17, AC-18 | cancel | `runBus.complete()` одразу стирає прапорець; `completeAgentRun` безумовний | крок 5 |
| S23 AC-16 | стоп між викликами | повтор через невалідну схему йде всередині одного `completeStructured` | A-3, P-6 |
| S23 AC-19…AC-21, AC-28…AC-30 | читання | findings читаються без сортування | явний порядок, крок 4 |
| S23 AC-22 | ім'я та модель на момент запуску | ім'я в `agent_runs` не зберігається | колонка `agent_name` |
| S23 AC-23…AC-27, AC-31 | підсумки, stale, видалення | — | OK |
| S23 AC-32 | групування | узгодженість: «joins a group» і «результати не змінюються» означають first-match, а не «будь-які дві» | дефект D-1 |
| S23 AC-33…AC-40 | групи, takes, порядок | — | OK, обчислюється на читанні |
| S23 AC-41…AC-44 | оцінки | — | OK |
| S23 AC-45 | trace є завжди | зараз статус пишеться до trace | крок 5 |
| S24 AC-1…AC-15, AC-73 | вибір агентів | — | OK, один компонент на два місця |
| S24 AC-16…AC-24 | Configure run | — | OK |
| S24 AC-25 | номер і назва PR | повнота: джерела немає в Provenance | A-4 |
| S24 AC-26…AC-38, AC-70…AC-72 | shell і Columns | `useRunEvents` показує toast на кожну SSE-помилку | крок 8 |
| S24 AC-39…AC-43 | Tabs + detail | — | OK, наявний FindingCard |
| S24 AC-44…AC-54 | сайдбар | бракує polling trace, фокуса, початкового `running` | крок 8 |
| S24 AC-55…AC-63 | розбіжності | — | OK |
| S24 AC-64…AC-69, AC-74…AC-76 | a11y, розкладка, URL | AC-69 не тестується в jsdom | ручна перевірка (S24 Q-2) |

### Дефекти spec (не блокують; правку вносить `spec-creator`)
- **D-1 · S23 AC-32.** За Reference finding приєднується до групи, якщо збігся з будь-яким її членом. Тому третій finding може збігтися з двома групами, а потрапить лише в першу. Запропонований текст: «The API shall put a finding of a multi-agent run in the first group that already holds a finding matching it by the shared match rule in the Reference, taking columns in launch order, and in a new group when there is none.» План реалізує саме це.
- **D-2 · S23 AC-14.** Запропонований текст: «…shall mark every run of the request **that is still `running`** `failed` with the same reason.» План реалізує саме це.

### Рекомендації
- P-1. Змінити межу частин 2 і 3: спершу сторінка результату, потім точки входу. Інакше після частини 2 picker вестиме на неіснуючий маршрут. — застосовано в розділі 3.
- P-2. Лишитися в `modules/reviews`, а не створювати модуль. Він уже володіє runs, reviews і findings, а створення multi run має бути в тій самій tx (OA-A3). — застосовано в кроках 3–5.
- P-3. `AgentColumnFinding = FindingRecord`. Тоді FindingCard, EvalCaseAction і сайдбар працюють без мапінгу. — застосовано в кроці 2.
- P-4. Брати паралельність із `p-queue`: він уже є в `server/package.json` і в `platform/jobs.ts`. — застосовано в кроці 5.
- P-5. Писати review, findings, статус і trace в одній tx. Це закриває AC-17, AC-45 і відому гонку з `server/INSIGHTS.md`. — застосовано в кроці 5.
- P-6. Зупиняти також повтори схеми всередині `completeStructured`. `signal` для цього не підходить: він перериває і поточний виклик (S23 NG-4). — потребує рішення користувача; оновити spec через `spec-creator`.

## 3. Режим виконання (спитати користувача)
- Рекомендація: **multi-agent** — чотири модулі, зміна контрактів і схеми БД, нові тести. Користувач уже назвав цей режим.
- Частини для implementer (послідовно, по одному запуску):
  - **Частина 1: кроки 1–6** — reviewer-core, контракти, БД, сервер, seed. Наявний клієнт працює як раніше; «Run all» стає паралельним.
  - **Частина 2: кроки 7–12** — перенесення компонентів, сайдбар, дані, уся сторінка результату. Сторінка доступна за URL.
  - **Частина 3: кроки 13–16** — picker, dropdown, Configure run, навігація, посилання, старі тексти.
- Запусків implementer-а: 3 + 1 на виправлення = 4 (межа 5).
- Після частин, по одному запуску: `test-writer` → `architecture-reviewer` ∥ `plan-verifier` (final) і `/code-review low`. Без completeness, `/security-review`, cross-vendor review і `doc-writer`. Типовий `/run-plan` ці стадії запускає, тож головна сесія має їх пропустити явно.
- single-agent: головна сесія виконує кроки й розділ 9 сама.

Підготовка головної сесії:
- **До частини 1:** `pnpm install` у server і client; `npm ci` у reviewer-core, mcp, e2e. Запустити `full` для server і client, щоб знати вихідний стан.
- **До частини 2:** у `client/.fua-baseline.json` замінити префікси ключів, числа не міняти:
  - `src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/` → `src/components/finding-card/` (2 записи)
  - `…/_components/RunTraceDrawer/` → `src/components/run-trace-drawer/` (4 записи)

## 4. Використаний контекст
- Spec: SPEC-23, SPEC-24; `.claude/runs/spec-multi-agent-review/*`; `docs/design/M7-multi-agent-review/*`
- INSIGHTS, які треба застосувати:
  - `server/INSIGHTS.md` § Recurring Errors: «run-executor sets `status: 'done'` before `saveRunTrace`» → одна tx у кроці 5.
  - `server/INSIGHTS.md` § Tool & Library Notes: «NEVER combine MockUnitOfWork with a real repository» → unit-тести executor-а з in-memory repo.
  - `server/INSIGHTS.md` § Tool & Library Notes: «buildApp reaps 'running' agent_runs on boot» → у it-тестах спершу app, потім running-рядки.
  - `server/INSIGHTS.md` § Codebase Patterns: «`@devdigest/shared` exists twice» → обидві копії в кроці 2.
  - `client/INSIGHTS.md` § What Doesn't Work: «Value imports from @devdigest/shared break `pnpm build` only» → `import type`, константа дзеркалиться.
  - `client/INSIGHTS.md` § What Doesn't Work: «Any growth of a baselined fat page.tsx fails `pnpm arch`» → файл уже має `fua-allow: FUA-P1`; цей рядок не чіпати.
  - `client/INSIGHTS.md` § What Doesn't Work: «ALWAYS give per-entity stateful children `key={entity.id}`» → S24 AC-29, EC-7.
  - `client/INSIGHTS.md` § What Doesn't Work: «`pnpm build` while `pnpm dev` is running breaks the dev server» → `--build` лише без dev-сервера в цьому worktree.
  - `e2e/INSIGHTS.md`: «NEVER run e2e.sh while `pnpm dev` is up on :3000» → розділ 9.
- Зразки: `server/src/platform/jobs.ts` (p-queue), `client/src/app/repos/[repoId]/conventions/page.tsx` (тонка сторінка), `client/src/lib/hooks/smart-diff.ts` (key factory), `client/src/components/run-cost-badge/` (спільний компонент).

## 5. Зачеплені модулі та шари
| Модуль | Шар / зона | Файли | Скіли |
|---|---|---|---|
| reviewer-core | engine | `src/review/consensus.ts`, `src/index.ts` (існують) | onion-architecture |
| shared ×2 | contracts | `contracts/{platform,review-api,trace,observability}.ts` (існують) | zod |
| server | db | `src/db/schema/runs.ts`, `src/db/seed.ts` (існують); міграція `0018_*` (нова) | drizzle-orm-patterns, postgresql-table-design |
| server | domain | `src/modules/reviews/domain/multi-agent.ts` (новий); `constants.ts` (існує) | onion-architecture |
| server | infrastructure | `src/modules/reviews/repository/multi-agent.repo.ts` (новий); `repository.ts`, `repository/{run,review,pull}.repo.ts` (існують) | drizzle-orm-patterns |
| server | application, routes | `src/modules/reviews/{service,run-executor,routes}.ts`, `src/platform/sse.ts` (існують) | fastify-best-practices |
| client | components | `src/components/{run-trace-drawer,finding-card}/` (перенесені); `{agent-picker,hover-hint}/` (нові) | frontend-ui-architecture, react-best-practices |
| client | routes | `src/app/repos/[repoId]/multi-agent/**` (новий) | next-best-practices |
| client | lib | `src/lib/hooks/multi-agent.ts`, `src/lib/multi-agent.ts` (нові); `hooks/{reviews,trace,eval}.ts`, `format.ts` (існують) | frontend-ui-architecture |
| client | chrome, copy | `src/vendor/ui/nav.ts`, `messages/en/{runs,prReview,shell}.json` (існують) | frontend-ui-architecture |

## 6. Контракти
**`@devdigest/shared`**, імена полів — snake_case:
- `RunRequest`: `agentIds?: uuid[]`, min 1, max 10, без повторів; refine відхиляє `agentIds` разом з `agentId` або `all`.
- `ReviewRunResponse`, `RunSummary`: `multi_agent_run_id` — nullish.
- `AgentColumnFinding = FindingRecord`.
- `AgentColumn`: `run_id, agent_id|null, agent_name, model, status(running|done|failed|cancelled), verdict, score, summary, duration_ms, cost_usd, error` (nullable), `findings`. Наявні поля з такою ж роллю зберегти під їхніми іменами.
- `ConflictTake {run_id, agent_id|null, persona, verdict: Severity|'ignored'|'no_result', note, finding_ids}`, найсильніший id перший.
- `Conflict {file, start_line, end_line, title, disagreement, takes}`.
- `MultiAgentRun` додає `status(running|done), head_sha, stale, cost_incomplete`; `total_duration_ms` і `total_cost_usd` — nullable.
- `AgentRunEstimate {agent_id, duration_ms|null, cost_usd|null, runs_used}`.
- `MultiAgentRunSummary {id, ran_at, status, agent_names, total_duration_ms, total_cost_usd}`.

**API**
| Маршрут | Відповідь |
|---|---|
| `POST /pulls/:id/review` (`agentIds`) | `ReviewRunResponse` |
| `GET /multi-agent-runs/:id` | `MultiAgentRun`, 404 |
| `GET /pulls/:id/multi-agent-runs` | `MultiAgentRunSummary[]`, до 5, 404 |
| `GET /agents/run-estimates` | `AgentRunEstimate[]`; статичний шлях має пріоритет над `/agents/:id` |

**DB, міграція 0018 (адитивна)**
- `agent_runs`: `multi_agent_run_id uuid NULL` FK → `multi_agent_runs.id` ON DELETE SET NULL; `agent_name text NULL`; `position integer NULL`.
- `multi_agent_runs`: `head_sha text NOT NULL`.
- Індекси: `agent_runs(multi_agent_run_id, position)`, `agent_runs(agent_id, ran_at DESC)`, `multi_agent_runs(pr_id, ran_at DESC)`.
- Застосування: **користувач сам** виконує `pnpm db:migrate` у `server/` на своїй dev-БД. Перед цим `SELECT count(*) FROM multi_agent_runs` має дати 0: код у цю таблицю ніколи не писав, але наявний рядок зламав би `NOT NULL`. До міграції новий код сервера на цій БД не працюватиме.

**UI**
- `/repos/[repoId]/multi-agent?pr=<number>` — Configure run.
- `/repos/[repoId]/multi-agent/[runId]?view=columns|tabs&agent=<run_id>&trace=<run_id>` — результат.
- i18n: `runs.json` (`page.*`, `column.*`, `conflicts.*` уже є; доповнити), `prReview.json` (`runReview.*`), `shell.json` (ключ nav уже є). Єдина локаль — `en`.

## 7. Кроки

### Частина 1 — engine, контракти, БД, сервер

### Крок 1. Групи з усіма членами в engine
- Тип: ENGINE
- Модуль / файли: reviewer-core — `src/review/consensus.ts`, `src/index.ts`
- Вимоги: S23 AC-32, AC-33 (strongest), NFR-4
- Що зробити: винести наявний цикл групування в `groupFindings<F extends Finding>(inputs: { source: string; findings: F[] }[], opts?)`, що повертає `{ members: { source: string; finding: F }[]; strongest: F }[]` у порядку появи. `mergeModelFindings` викликає її; його результат, сортування й сигнатура не змінюються. Експортувати з `src/index.ts`.
- Скіл → правило: onion-architecture → OA-D1, OA-L3
- Перевірка: `scripts/check.sh reviewer-core full` → зелений, `test/consensus.test.ts` без змін; `pnpm typecheck` у `server/`
- Залежить від: —

### Крок 2. Контракти в обох копіях shared
- Тип: CONTRACT
- Модуль / файли: `server/src/vendor/shared/contracts/{platform,review-api,trace,observability}.ts` і ті самі в `client/src/vendor/shared/contracts/`
- Вимоги: S23 AC-3…AC-6, AC-20, AC-21, AC-30, NFR-4
- Що зробити: зміни з розділу 6. `trace.ts` зробити побайтово однаковим (зараз різняться два коментарі).
- Скіл → правило: zod → схема є джерелом типу (`z.infer`); onion-architecture → OA-D2; frontend-ui-architecture → FUA-C5
- Перевірка: `diff -q` для чотирьох пар → без виводу; typecheck у server, client, reviewer-core, mcp; `pnpm build` у `client/`
- Залежить від: —

### Крок 3. Схема БД і міграція
- Тип: DB
- Модуль / файли: server — `src/db/schema/runs.ts`, міграція `0018_*` через `pnpm db:generate`
- Вимоги: S23 AC-2, AC-19, AC-22, AC-26, AC-31, AC-42
- Що зробити: колонки та індекси з розділу 6. Перевірити, що SQL містить лише `ADD COLUMN`, `ADD CONSTRAINT`, `CREATE INDEX`. `db:migrate` не запускати.
- Скіл → правило: postgresql-table-design → індекс на FK; drizzle-orm-patterns → міграція лише генерується
- Перевірка: `scripts/check.sh server fast`; міграцію на чистій БД перевіряє `--it` у кроці 6
- Залежить від: 2

### Крок 4. Створення, читання, групи, оцінки
- Тип: API
- Модуль / файли: server — `src/modules/reviews/`: `domain/multi-agent.ts` (новий), `repository/multi-agent.repo.ts` (новий), `repository.ts`, `repository/run.repo.ts`, `service.ts`, `routes.ts`, `constants.ts`
- Вимоги: S23 AC-1…AC-9, AC-19…AC-44, NFR-1…NFR-4, NFR-7
- Що зробити:
  - **Старт.** `resolveTargets` приймає `agentIds`: `getById(workspaceId, id)` для кожного у порядку списку, вимкнені дозволені, відсутній → `NotFoundError`. Усі перевірки — до запису. В одній `uow.run`: multi run (якщо цілей ≥ 2, з `pull.headSha`) і всі runs з `agent_name`, `position`, `multi_agent_run_id`. Методи repo приймають `tx`.
  - **Domain, чисті функції:** підсумки й `cost_incomplete`; статус; групи через `groupFindings`; takes; медіана. `note` — `cutCodePoints(text, 200)` з `_shared/text.ts`. `file` групи — шлях найсильнішого finding. Порядок груп — AC-40, останній ключ — найменший finding id.
  - **Читання.** Колонки за `position`. Findings перед групуванням сортувати: severity, file, start_line, id. `stale` = `pull.headSha !== head_sha`. Eval case ids — через наявний `deps.caseIdsForFindings`.
  - **Оцінки.** Один window-запит: 10 найновіших `done` runs кожного агента з його поточними provider і model; медіана — в domain.
  - **`GET /pulls/:id/runs`:** додати `multi_agent_run_id`; порядок `ran_at DESC, position`.
  - **Видалення run.** В одній tx: заблокувати рядок multi run `FOR UPDATE`, видалити run, видалити multi run, якщо runs не лишилось.
- Скіл → правило: onion-architecture → OA-A1, OA-A3, OA-A4, OA-D1, OA-D2, OA-L2; fastify-best-practices → схема params на маршруті
- Перевірка: `scripts/check.sh server fast`; depcruise без нових порушень (новий domain-файл не імпортує `src/db`)
- Залежить від: 1, 2, 3

### Крок 5. Паралельний executor, cancel, trace
- Тип: API
- Модуль / файли: server — `src/modules/reviews/{run-executor,service,constants}.ts`, `repository/{run,review,pull}.repo.ts`, `repository.ts`, `src/platform/sse.ts`
- Вимоги: S23 AC-10…AC-18, AC-45, NFR-2, NFR-5, NFR-6
- Що зробити:
  - **Паралельність.** Замість `for … await` — `PQueue({ concurrency: MAX_PARALLEL_REVIEWS })`, константа 10. Помилку кожного агента ловити всередині задачі, як зараз. Diff та intent лишаються до черги; `chargeIntent` — за індексом 0.
  - **Прапорець cancel.** `RunBus.complete()` більше не видаляє `cancelled`.
  - **`cancelRun`.** Поставити прапорець → `cancelRunIfRunning`. Якщо оновлено: подія й `complete`. Якщо ні: нічого не публікувати й не завершувати.
  - **Перевірки cancel.** На початку `runOneAgent`, у наявному `checkCancelled` і після повернення моделі.
  - **Успіх.** Одна `uow.run`: спершу `completeAgentRun(done)` з `WHERE status = 'running'` (повертає boolean); `false` → `RunCancelledError`, tx відкочується. Далі review, findings, `markReviewed`, trace. `runBus.complete` — після commit.
  - **Збій і cancel.** Спершу trace, потім статус. `failed` — лише з `running`; фіналізація `cancelled` — з `running` або `cancelled`. `failAll` не перезаписує `cancelled`.
  - **Логи NFR-5.** Рядок на старті й рядок після завершення черги. Другий рахує статуси з БД, а не з пам'яті.
- Скіл → правило: onion-architecture → OA-A3, OA-P1 (p-queue — in-process бібліотека, не порт)
- Перевірка: `scripts/check.sh server fast`; `test/reviews.it.test.ts` проходить у кроці 6
- Залежить від: 4

### Крок 6. Seed і повна перевірка частини 1
- Тип: DB
- Модуль / файли: server — `src/db/seed.ts`
- Вимоги: S24 AC-16, AC-46 (дані для e2e), S24 NFR-6; S23 NFR-4
- Що зробити: ідемпотентно додати на PR #482 один multi-agent run: два `done` runs, reviews з findings на спільному місці з різною severity, traces з логом. `model: 'seed'`, щоб не впливати на оцінки. `created_at` старіший за наявний seed-review: флоу 04 очікує, що найновіший run відкритий і має «2 findings».
- Скіл → правило: drizzle-orm-patterns → ідемпотентна вставка
- Перевірка: `scripts/check.sh server full --it`, `scripts/check.sh mcp full`, `scripts/check.sh client full --build` → зелені. Без Docker `--it` пропускається: написати це у звіті.
- Залежить від: 5

### Частина 2 — сайдбар і сторінка результату

### Крок 7. Перенести сайдбар і картку finding у спільні компоненти
- Тип: UI (разом із TEST-UPDATE шляхів)
- Модуль / файли: client — `pulls/[number]/_components/RunTraceDrawer/` → `src/components/run-trace-drawer/`; `…/FindingCard/` (з `EvalCaseAction`) → `src/components/finding-card/`; імпорти в `page.tsx`, `FindingsPanel.tsx`, `DiffTab.tsx`; 5 наявних тестів
- Вимоги: S24 NFR-4, AC-46
- Що зробити: `git mv` без зміни поведінки. Імпорти — через `@/components/…`. У тестах міняти лише шляхи імпортів, `vi.mock` і messages; асерти не чіпати.
- Скіл → правило: frontend-ui-architecture → FUA-P3, FUA-I1, FUA-I2, FUA-I3
- Перевірка: `scripts/check.sh client full` → зелений. Якщо FUA показує нові порушення саме в перенесених файлах, baseline не підготовлено: крок `BLOCKED`, не обходити.
- Залежить від: 6, підготовка baseline

### Крок 8. Доробити сайдбар і картку
- Тип: UI (і UI-DATA для хуків)
- Модуль / файли: client — `src/components/run-trace-drawer/`, `src/components/finding-card/`, `src/components/hover-hint/` (новий), `src/lib/hooks/{reviews,trace}.ts`, `pulls/[number]/page.tsx`
- Вимоги: S24 AC-43, AC-47…AC-53, AC-72, NFR-1, NFR-4, NFR-7
- Що зробити:
  - **Trace.** `useRunTrace` повторює запит кожні 4 с лише на 404, не більше 15 разів за одне відкриття. Після першого 404 — «No trace available yet.».
  - **Live log.** Показувати збережений лог, якщо trace є, інакше отримані події. Вкладка не перемикається, коли run завершився.
  - **`useRunEvents`.** Початковий `running` = є runIds; однаковий текст помилки — один toast; опція вимкнути toasts, яку використовує сайдбар.
  - **Фокус.** На відкритті — на діалог, на закритті — на попередній елемент. `useFocusTrap` не брати: усередині є вкладений Modal з промптом.
  - **PR page.** Передати `running` і `key={runId}`.
  - **FindingCard.** Шеврон — `<button aria-expanded>`. Проп `showLearn` (за замовчуванням вимкнений): `aria-disabled` Learn з підказкою через `hover-hint` на hover і focus.
- Скіл → правило: frontend-ui-architecture → FUA-D1, FUA-D4, FUA-S1, FUA-S3; react-best-practices → очищення ефектів
- Перевірка: `scripts/check.sh client fast`; наявні тести сайдбара й картки зелені
- Залежить від: 7

### Крок 9. Хуки, утиліти, тексти
- Тип: UI-DATA (і I18N)
- Модуль / файли: client — `src/lib/hooks/multi-agent.ts` (новий), `src/lib/multi-agent.ts` (новий: `MAX_AGENTS_PER_RUN = 10`), `src/lib/hooks/{reviews,eval}.ts`, `src/lib/format.ts`, `messages/en/{runs,prReview}.json`
- Вимоги: S24 AC-12, AC-20, AC-30, AC-33, AC-36, AC-37, AC-41, NFR-2, NFR-8
- Що зробити:
  - `multiAgentKeys`; `useMultiAgentRun` (4 с, поки `running`), `usePullMultiAgentRuns`, `useRunEstimates`, `useCancelRuns(ids)` з інвалідацією.
  - `useRunReview` приймає `agentIds` та інвалідує runs і список multi runs. `useFindingAction` і збереження eval case інвалідують `multiAgentKeys`.
  - `formatDuration(ms | null)` → «—» для `null`.
  - Усі ключі сторінки результату, з plural. Замінити тексти про worktrees, чергу і «every enabled agent».
- Скіл → правило: frontend-ui-architecture → FUA-D2, FUA-D3, FUA-C3, FUA-S3
- Перевірка: `scripts/check.sh client fast`, `pnpm arch`, `pnpm test`
- Залежить від: 8

### Крок 10. Сторінка результату: shell і Columns
- Тип: UI
- Модуль / файли: client — `src/app/repos/[repoId]/multi-agent/[runId]/page.tsx` і `_components/MultiAgentRunView/` (`_components/ColumnsView/`, `helpers.ts`, `constants.ts`) — нові
- Вимоги: S24 AC-25…AC-38, AC-44, AC-46, AC-54, AC-66, AC-67, AC-69…AC-72, AC-74…AC-76, NFR-1
- Що зробити:
  - `page.tsx` читає params і рендерить `<MultiAgentRunView key={runId}>`. Стан — в URL; невідомі значення → Columns, перший агент, закритий сайдбар.
  - Номер і назва PR — `usePullDetail(run.pr_id)`; доки немає, сторінка працює без них.
  - Перемикач — кнопки з `aria-pressed`. Колонки — `min-w-[220px]`, горизонтальний скрол у власному блоці.
  - Статус словами; час, що минув; Cancel і Cancel all; polite live region лише на зміну статусу; один toast на унікальний текст помилки.
  - `stale` → напис і посилання `githubBlobUrl` на `head_sha`.
  - Один `RunTraceDrawer` з `key={traceRunId}`; findings — з колонки.
- Скіл → правило: frontend-ui-architecture → FUA-P1, FUA-P2, FUA-N1, FUA-D5, FUA-C2, FUA-S1
- Перевірка: `scripts/check.sh client fast`, `pnpm arch`
- Залежить від: 9

### Крок 11. Tabs + detail
- Тип: UI
- Модуль / файли: client — `MultiAgentRunView/_components/TabsView/` (новий)
- Вимоги: S24 AC-39…AC-45, AC-66
- Що зробити: вкладки — кнопки з `aria-pressed` (vendored `Tabs` не показує вибір для a11y). Detail: summary через наявний Markdown, score, duration, cost, View trace, `FindingCard` з `showLearn`. Finding для розкриття приходить пропом з батька (крок 12).
- Скіл → правило: frontend-ui-architecture → FUA-P2, FUA-I1; react-best-practices → стан виводиться, не копіюється
- Перевірка: `scripts/check.sh client fast`, `pnpm arch`
- Залежить від: 10

### Крок 12. Where agents disagree
- Тип: UI
- Модуль / файли: client — `MultiAgentRunView/_components/DisagreementsBlock/` (новий)
- Вимоги: S24 AC-55…AC-63, AC-69, AC-74
- Що зробити: блок під обома видами. «Є review» = `verdict != null`. `Toggle` отримує доступне ім'я. Локація — `buildDiffDeepLink`. Клік по take → Tabs + detail з розкритим `finding_ids[0]`. Take приглушений, коли всі його findings мають `dismissed_at`.
- Скіл → правило: frontend-ui-architecture → FUA-C2, FUA-S1, FUA-S3
- Перевірка: `scripts/check.sh client full --build` → зелений
- Залежить від: 11

### Частина 3 — точки входу

### Крок 13. Спільний вибір агентів
- Тип: UI
- Модуль / файли: client — `src/components/agent-picker/` (новий: `AgentPicker.tsx`, `helpers.ts`, `index.ts`); ключі в `messages/en/runs.json`
- Вимоги: S24 AC-2…AC-15, AC-21, AC-24, AC-64, AC-73, NFR-2
- Що зробити: `fieldset`/`legend` з нативними чекбоксами. Вибір за замовчуванням виводиться з агентів, доки користувач нічого не змінив. Компонент сам стартує run і веде на результат: `multi_agent_run_id` є → сторінка результату, інакше → вкладка Agent runs. Варіанти `popover` і `page` відрізняються лише описом агента та текстом кнопки.
- Скіл → правило: frontend-ui-architecture → FUA-P3, FUA-C1, FUA-C2, FUA-I2
- Перевірка: `scripts/check.sh client fast`, `pnpm arch`
- Залежить від: 12

### Крок 14. Picker у Run Review
- Тип: UI (разом із TEST-UPDATE, якщо є тести старого меню)
- Модуль / файли: client — `pulls/[number]/_components/RunReviewDropdown/`
- Вимоги: S24 AC-1, AC-19, AC-65, EC-1
- Що зробити: власний popover замість vendored `Dropdown`, який закривається на клік по пункту і не знає Escape. Клік поза ним закриває; Escape закриває і повертає фокус на «Run Review». Пункти «Configure run…» (`?pr=<number>`) і «Configure agents…». Попередження для merged і closed лишається.
- Скіл → правило: frontend-ui-architecture → FUA-S1, FUA-S2, FUA-I5 (`vendor/ui` не змінювати)
- Перевірка: `scripts/check.sh client fast`, `pnpm arch`
- Залежить від: 13

### Крок 15. Сторінка Configure run
- Тип: UI
- Модуль / файли: client — `src/app/repos/[repoId]/multi-agent/page.tsx`, `_components/ConfigureRunView/` (нові)
- Вимоги: S24 AC-17…AC-20, AC-22, AC-23, EC-12
- Що зробити: вибраний PR — в URL. PR — `SelectInput` (справжній `<select>`) усередині `<label>`. Відкритий PR = статус не `merged` і не `closed`. PR з URL поза списком додається як вибраний. Список останніх runs — посилання.
- Скіл → правило: frontend-ui-architecture → FUA-P1, FUA-D5, FUA-N1
- Перевірка: `scripts/check.sh client fast`, `pnpm arch`
- Залежить від: 13

### Крок 16. Навігація, посилання, старі тексти
- Тип: UI (і I18N)
- Модуль / файли: client — `src/vendor/ui/nav.ts`, `pulls/[number]/_components/RunHistory/`, `pulls/[number]/_components/FindingsTab/FindingsTab.tsx`, `messages/en/{prReview,shell}.json`
- Вимоги: S24 AC-16, AC-68, NFR-4, NFR-8
- Що зробити: пункт `multi-agent` у WORKSPACE одразу після `onboarding-tour` (наявний тест вимагає, щоб той ішов за `pulls`), без гарячої клавіші. Посилання в RunHistory — лише коли є `multi_agent_run_id`. Порожній стан FindingsTab перенести в i18n без «all enabled agents».
- Скіл → правило: frontend-ui-architecture → FUA-S3, FUA-I5 (зміна nav свідома, як для попередніх сторінок)
- Перевірка: `scripts/check.sh client full --build` → зелений
- Залежить від: 14, 15

## 8. Тест-план
| Suite | Команда | Коли запускати | Що має покрити |
|---|---|---|---|
| reviewer-core | `scripts/check.sh reviewer-core full` | крок 1, після test-writer | незмінний consensus, групи |
| server unit + arch | `scripts/check.sh server fast` / `full` | кожен крок / кінець частини 1 | executor, cancel, domain |
| server integration | `scripts/check.sh server full --it` | крок 6, після test-writer | створення, читання, міграція, seed |
| mcp | `scripts/check.sh mcp full` | крок 6 | сумісність `ReviewRunResponse` |
| client | `scripts/check.sh client full --build` | кроки 6, 12, 16 | компоненти, arch, build |
| e2e | `./scripts/e2e.sh` | після test-writer, без запущеного dev-сервера | наявні флоу |

## 9. Передача іншим агентам
| Робота | Агент (multi-agent) | Після кроку | Що передати |
|---|---|---|---|
| Тести за пріоритетами нижче | test-writer (1 запуск) | 16 | шлях плану, обидва spec, звіти implementer-ів |
| Архітектурне рев'ю | architecture-reviewer | після тестів | план, діапазон комітів |
| Звірка з планом і spec | plan-verifier (final) | паралельно | план, матриця доказів нижче |
| Рев'ю коду | `/code-review low` (головна сесія) | паралельно | діапазон |
| README server, client, reviewer-core; INSIGHTS | головна сесія | після рев'ю | розділ 6; баг cancel і гонка trace закриті |

**Пріоритети test-writer** (модель тримає й відпускає тест через `gate` у `MockLLMProvider`, без wall-clock):
1. Executor: рівно 10 одночасно, 11-й чекає; збій одного не чіпає інших; cancel до, між і під час виклику; trace у кожному статусі (S23 AC-10…AC-18, AC-45).
2. Атомарність і валідація старту: 404, 422, жодного рядка після відмови (S23 AC-1…AC-9).
3. Domain: групи з «мостовим» finding (D-1), takes, підсумки, медіана (S23 AC-23…AC-25, AC-32…AC-44).
4. Client: сайдбар у кожному статусі й межа 15 запитів; Cancel і Cancel all; вибір агентів та оцінка; відновлення з URL (S24 AC-3…AC-11, AC-28, AC-36, AC-37, AC-44…AC-54, AC-76).
5. Назви тестів містять номер критерію з префіксом spec (`S23 AC-10`), щоб їх бачив `scripts/ac-coverage.mjs`.

**Докази для решти AC** (plan-verifier не вимагає окремого тесту):
| AC | Доказ |
|---|---|
| S23 AC-20, AC-21, NFR-4 | typecheck, `diff -q`, `mcp full` |
| S23 AC-19, AC-22, AC-26…AC-31 | it-тести пріоритету 2, де дешево; інакше код із `файл:рядок` |
| S23 NFR-1, NFR-5, NFR-7 | код і наявні тести маршруту |
| S24 AC-12…AC-27, AC-29…AC-35, AC-38…AC-43, AC-55…AC-68, AC-70…AC-75 | код із `файл:рядок` і ручний прохід головної сесії на seed-даних |
| S24 AC-69 | вручну: 1280 px, 6 агентів |
| S24 NFR-4 | перенесені наявні тести з незміненими асертами |

## 10. Ризики та архітектурні обмеження
- **Спільний стан executor-а перевірено.** `RunBus` тримає буфери, seq і emitters за runId. `forRun` створює новий logger. `getRepoMap` на цьому шляху лише читає кеш. Intent рахується до черги, його вартість прив'язана до індексу 0. Паралельний запуск безпечний.
- **Вартість intent.** Якщо перший run упав або скасований, вартість свіжого intent ніде не врахована. Так і зараз; не змінюємо.
- **10 runs і пул БД з 10 з'єднань.** Tx короткі й відкриваються після виклику моделі, тож запити чекають, а не блокуються.
- **Ліміти провайдера.** 10 паралельних викликів можуть дати 429. Такий run стає `failed` з причиною, інші тривають.
- **Прапорець cancel живе до рестарту API.** Це кілька байтів на скасований run, як і наявний `completed`.
- **Частина 1 найбільша** (6 кроків). Якщо implementer зупиниться, природна межа — після кроку 3; тоді разом 5 запусків, і резерву не лишиться.
- **Перенесення компонентів** може зламати `vi.mock` за шляхом так, що тест мовчки використає справжній хук. Крок 7 окремий, з повним прогоном.
- **Seed.** Додатковий run на PR #482 може зачепити флоу 04 і it-тести; перевіряється в кроці 6 і в e2e.
- **Сайдбар** відкриває один потік подій і лише коли відкритий. На вкладці Agent runs їх і далі по одному на run (S24 Q-1).

## 11. Поза межами
- Non-goals обох spec; `ci/` та `agent-runner/` не чіпаємо.
- P-6: зупинка повторів схеми після cancel.
- Перевірка workspace на `/runs/:id/*` (S23 NG-8).
- Переведення `styles.ts` перенесених компонентів на Tailwind: інакше дифф змішає перенесення зі зміною вигляду.
- Зміни файлів у `specs/`.

## 12. Відкриті питання
- Q-1. Погодити поділ частин за P-1 — не блокує (типово: так) — користувач.
- Q-2. Прийняти правки D-1 і D-2 у S23 — не блокує, код однаковий — користувач, потім spec-creator.
- Q-3. Чи потрібна P-6 — не блокує — користувач.

## 13. Припущення
- A-1. Не-uuid в `agentIds` → 422; коректний uuid, якого немає у workspace, → 404.
- A-2. Скасований run лишається `cancelled`, навіть якщо потім упало завантаження diff.
- A-3. «Model call» в AC-16 — один виклик `completeStructured`; його внутрішні повтори не перериваються.
- A-4. Номер і назва PR на сторінці результату беруться з наявного `GET /pulls/:id`.
- A-5. Старі runs не мають `agent_name` і не входять у multi run, тому backfill не потрібен.
- A-6. `all: true` і далі без межі в 10 агентів; обмежена лише одночасність (S23 EC-6).
