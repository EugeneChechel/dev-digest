# Development Plan: Conventions Extractor (scan → candidates → skills)
Статус: implemented · Дата: 2026-12-09 · Модулі: server, client (shared ×2; регресія mcp, e2e) · Spec: `specs/server/M2-conventions-extractor.md` (SPEC-19, approved), `specs/client/M2-conventions-extractor.md` (SPEC-20, approved) · Режим: multi-agent (обрав користувач 2026-12-09)

## 1. Мета і Definition of Done
- Мета: користувач запускає скан конвенцій репо (одна структурована відповідь моделі на файли, вибрані кодом), бачить заземлені кандидати, приймає / відхиляє / редагує їх і створює з прийнятих один чи кілька skills (`convention`/`extracted`); `GET /repos/:id/conventions` (MCP) не змінюється.
- DoD:
  - [ ] Контракти SPEC-19 Reference (Candidate, Scan, Response, тіла запитів) в обох копіях shared, блок ідентичний байт-у-байт (SPEC-19 AC-26, AC-38, AC-71; SPEC-20 NFR-4) → кроки 1, 9
  - [ ] Міграція: 3-станний `status` з backfill з `accepted`, нові колонки кандидата, таблиця `convention_scans` з single-flight індексом (SPEC-19 AC-4, AC-53, AC-60) → крок 2
  - [ ] `GET …/conventions/candidates`: стан скану, `stale`, порядок; без LLM/git (SPEC-19 AC-1…AC-7, AC-61) → кроки 5–8
  - [ ] `POST …/extract`: вхід за таблицею «Scan input», рівно 1 запит до моделі, 60 с, без retry, ліміти виходу, grounding + причини відкидання, атомарна заміна pending, лог `conventions: scanned`, 429 (SPEC-19 AC-8…AC-35, AC-60, AC-63…AC-70) → кроки 4–8
  - [ ] PATCH / bulk / skills-маршрути: рішення, редагування, атомарний skill + позначка кандидатів (SPEC-19 AC-36…AC-58) → кроки 3, 6, 7, 8
  - [ ] Skill з кандидатів потрапляє в `## Skills / rules` і `skill_names` (SPEC-19 AC-59, без змін рушія) → перевіряє test-writer (розділ 9)
  - [ ] `GET /repos/:id/conventions` і MCP `get_conventions` як раніше (SPEC-19 AC-62) → кроки 7–8 не чіпають `ConventionsService`; наявні `conventions*.test.ts` + `npm test` у `mcp/`
  - [ ] Nav-пункт, сторінка, усі стани, картка, рішення, модалка, a11y, i18n (SPEC-20 AC-1…AC-60, NFR-2, NFR-3, NFR-7, NFR-8) → кроки 9–13
  - [ ] Нові unit / it / component тести та e2e flow (SPEC-19 NFR-6, NFR-7; SPEC-20 NFR-6, AC-56) → test-writer
  - [ ] `scripts/check.sh server full --it`, `scripts/check.sh client full --build` зелені; depcruise і `pnpm arch` без нових порушень

## 2. Аналіз вимог
| ID | Вимога (≤1 рядок) | Проблема | Як закрито |
|---|---|---|---|
| S19 AC-1…AC-6 | GET candidates, 404/422 | — | OK |
| S19 AC-7 | `stale` за head SHA «відомим серверу» | узгодженість: у `repos` немає head SHA; spec Q-2 віддала вибір planner'у | A-1 |
| S19 AC-8, AC-9, AC-34 | вхід скану й кепи | однозначність: «depth up to 2» і що рахувати в `skipped_files` | A-2, A-3 |
| S19 AC-10…AC-12, AC-35 | одна відповідь моделі, 60 с, known rules, 8000 токенів | — | OK (зразок `brief/service.ts`) |
| S19 AC-13…AC-18 | статуси й коди помилок | повнота: порядок перевірок при одночасних помилках | A-4 |
| S19 AC-19…AC-29, AC-32, AC-33 | grounding, причини, дедуп | — | OK (чисті функції, крок 5) |
| S19 AC-30, AC-31 | атомарна заміна pending | повнота: результат скану, якого вже зняли через 90 с | A-5 |
| S19 AC-36…AC-46 | PATCH і bulk | — | OK |
| S19 AC-47…AC-57 | skill з кандидатів | узгодженість: таблицю `skills` володіє модуль skills (OA-B1), а атомарність вимагає однієї транзакції | P-1 (крок 3) |
| S19 AC-51 | порожній список → `conventions_invalid_candidates` | контракт не може мати `min(1)`, інакше прийде загальний validation_error | контракт без `min`, перевірка в сервісі (кроки 1, 7) |
| S19 AC-58, AC-59 | skill поводиться як звичайний | — | OK; лише тест |
| S19 AC-60, AC-61 | single-flight, 90 с → `scan_interrupted` | — | P-2 |
| S19 AC-62 | MCP-маршрут без змін | — | P-3 |
| S19 AC-63…AC-70 | лог, 429, шляхи, untrusted, валідація | INSIGHTS: rate limit вимкнено в тестах | NFR-7 окремим it-тестом у dev-конфігурації |
| S20 AC-1, AC-2 | nav-пункт і активний стан | `NAV` живе у vendored `@devdigest/ui` (FUA-I5) | свідома зміна `vendor/ui/nav.ts`, як для `onboarding-tour`; `activeKeyFor` уже повертає `conventions` |
| S20 AC-3…AC-15 | стани сторінки | — | OK |
| S20 AC-16…AC-20 | картка, посилання на GitHub | узгодженість: `githubBlobUrl` дає `#L5` при start = end, AC-17 вимагає `#L5-L5` | A-6 |
| S20 AC-17, AC-18 | SHA у посиланні | повнота: збережені accepted/rejected зі старих сканів отримують SHA останнього скану | P-5 (поза межами) |
| S20 AC-21…AC-35 | рішення і bulk | — | OK |
| S20 AC-36…AC-55 | модалка | повнота: `Modal` з `@devdigest/ui` без focus trap і Esc | P-4 |
| S20 AC-45 | орієнтовні токени | узгодженість: клієнтської оцінки токенів немає (рахує сервер у `/skills/:id/stats`) | A-7 |
| S20 AC-50 | тост з діями «Open skill», «Link to an agent» | `lib/toast.tsx` не має дій | крок 9 (адитивно) + A-8 |
| S20 AC-56 | Skills page «Extracted» | — | e2e (test-writer) |
| S20 AC-57…AC-60 | a11y | AC-60 частково ручна (spec Q-3) | unit + ручна перевірка |
| S19/S20 NFR | perf/cost/security/i18n | — | OK |

### Рекомендації
- P-1. Атомарний skill + кандидати: новий `SkillsService.createExtracted(workspaceId, input, tx)` (вставка + snapshot у переданій tx); conventions-сервіс викликає його через порт `SkillWriter` усередині свого `uow.run`. Таблицю `skills` і далі пише лише модуль skills (OA-B1, OA-A3) — кроки 3, 7.
- P-2. Single-flight у БД, не в пам'яті: `convention_scans` + partial unique index `(repo_id) WHERE status='running'`; claim в одній tx: running-рядки старші за 90 с → `failed/scan_interrupted`, потім `INSERT … ON CONFLICT DO NOTHING`. Межу рахує годинник застосунку (INSIGHTS «Mixing DB now() and the app clock»). Переживає рестарт (AC-61) — кроки 2, 6, 7.
- P-3. Новий клас `ConventionsExtractorService` (`container.conventionsExtractor`) поруч із наявним `ConventionsService`, а не розширення його deps: G-6/AC-62 тримаються за побудовою, `test/conventions-service.test.ts` не змінюється — кроки 7, 8.
- P-4. Focus trap / Esc / «Discard changes?» — behaviour-хук `use-focus-trap.ts` і inline-підтвердження в папці модалки; vendored `Modal` не змінюємо (FUA-P6, FUA-I5) — крок 12.
- P-5. Зберігати SHA скану на кожному кандидаті (`evidence_sha`) — **поза межами** (рішення користувача 2026-12-09, див. розділ 12).
- P-6. Хелпер обрізання по code point → `modules/_shared/text.ts`; переведення `brief/domain/prompt.ts#cutChars` — окрема задача (крок 4 частково, решта в «Поза межами»).

## 3. Режим виконання (спитати користувача)
- Рекомендація: **multi-agent** — крос-модульна зміна (shared ×2, server, client), `CONTRACT` + `DB` з міграцією даних, 13 кроків, багато нових unit/it/component тестів і e2e flow, підвищений безпековий ризик (untrusted файли репо → модель → довірений skill).
- multi-agent: implementer → plan-verifier (completeness) → test-writer → `/code-review high` + `/security-review` → architecture-reviewer ∥ plan-verifier (final) ∥ cross-review → doc-writer
- single-agent: головна сесія виконує кроки й передачі розділу 9 за один прохід; рецензенти — на запит
- Частини для implementer: **A: 1–5** (contract, DB, skills facade, домен conventions) · **B: 6–8** (repository, service + prompt, routes + wiring) · **C: 9–13** (client)

## 4. Використаний контекст
- Spec / ADR: SPEC-19, SPEC-20 (approved); SPEC-04 (skills), SPEC-10 (MCP); `server/docs/adr/0001-onion-architecture.md`; `.claude/agents/README.md`; `.claude/skills/README.md`
- INSIGHTS, які треба застосувати:
  - server § Codebase Patterns «`@devdigest/shared` exists twice … update both and diff them» → крок 1, перевірка `diff`.
  - server § Codebase Patterns «Skills are trusted instructions … NEVER wrap skills as untrusted or let an import auto-enable» → `enabled` лише із запиту (крок 7), тіло skill не обгортаємо.
  - server § Codebase Patterns (UoW) «ALWAYS wrap new multi-writes in uow.run and thread tx through every call in it, reads included» → кроки 3, 7.
  - server § What Doesn't Work «Mixing DB `now()` and the app clock …» → крок 6 (claim, finish), крок 5 (`scanView`).
  - server § Tool & Library Notes «Date params in raw drizzle sql`` break … `toISOString()` + `::timestamptz`» → крок 6.
  - server § Tool & Library Notes «SDK per-request `timeout` without `maxRetries` re-arms …» і § What Doesn't Work «NEVER change adapter behaviour … inside a feature» → крок 7: `maxRetries: 0, transportRetries: 0, timeoutMs, signal` + `withTimeout`, як у brief; адаптери не чіпаємо.
  - server § Tool & Library Notes «Budget cuts with String.slice can split a surrogate pair» → крок 4.
  - server § Tool & Library Notes «Rate limit is off under `NODE_ENV=test`» → окремий it-тест 429.
  - server § Tool & Library Notes «MockUnitOfWork passes a dummy {} TxHandle …» → service-тести з in-memory fake store.
  - server § Tool & Library Notes «typecheck skips server/test» → test-writer окремо перевіряє типи нових тестів.
  - client § What Doesn't Work «Value imports from @devdigest/shared break `pnpm build` only …» → крок 9 (`src/lib/conventions.ts`).
  - client § What Doesn't Work «`pnpm build` while `pnpm dev` is running breaks the dev server» → build лише в копії в scratchpad.
  - client § Tool & Library Notes «user-event is not installed» і «relativeTime needs a `now`» → розділ 9.
  - client § Codebase Patterns «Design tokens are already Tailwind utilities» → кроки 11–13.
- Зразки в коді: `server/src/modules/brief/` (одна відповідь моделі, `withTimeout`, `classifyModelError`, `wrapUntrusted`/`INJECTION_GUARD`, один лог-рядок, `workspaceRateLimitKey`); `server/src/modules/onboarding/repository.ts` (умовний claim/finish); `server/src/modules/conventions/{constants,helpers}.ts`; `client/src/app/repos/[repoId]/tour/` (тонка page → View, 404, relativeTime); `client/src/lib/hooks/onboarding.ts` (polling через `refetchInterval`); `client/src/app/skills/_components/ImportSkillModal/` (форма skill, `SKILL_TYPES`)

## 5. Зачеплені модулі та шари
| Модуль | Шар / зона | Файли (існує / новий) | Скіли |
|---|---|---|---|
| shared ×2 | Domain contract | `server/src/vendor/shared/contracts/knowledge.ts`, `client/src/vendor/shared/contracts/knowledge.ts` (існують) | zod, typescript-expert |
| server | DB | `src/db/schema/knowledge.ts`, `src/db/schema.ts` (існують), `src/db/migrations/0015_*.sql` (новий, згенерований) | drizzle-orm-patterns, postgresql-table-design |
| server | skills (app + infra) | `src/modules/skills/{service,types}.ts` (існують) | onion-architecture |
| server | conventions domain | `src/modules/conventions/constants.ts`, `types.ts` (існують); `domain/{scan-input,prompt,model-output,grounding,status}.ts` (нові); `src/modules/_shared/text.ts` (новий) | onion-architecture, security |
| server | conventions ports/infra/app/transport | `ports.ts`, `routes.ts` (існують); `repository.ts`, `extractor-service.ts` (нові); `src/prompts/conventions.system.md` (новий); `src/platform/container.ts` (існує) | onion-architecture, fastify-best-practices, drizzle-orm-patterns, security |
| client | lib | `src/lib/conventions.ts`, `src/lib/hooks/conventions.ts` (нові); `src/lib/toast.tsx` (існує) | frontend-ui-architecture, react-best-practices |
| client | i18n | `messages/en/conventions.json` (існує) | frontend-ui-architecture (S3) |
| client | UI | `src/vendor/ui/nav.ts` (існує); `src/app/repos/[repoId]/conventions/page.tsx` і `_components/ConventionsView/**` (нові) | frontend-ui-architecture, next-best-practices, react-best-practices |

## 6. Контракти
- `@devdigest/shared` (блок `// ---- Conventions ----` у `knowledge.ts`, ідентичний в обох копіях):
  - `CONVENTION_RULE_MAX = 500`, `SKILL_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/` (+ `.max(SKILL_NAME_MAX)`)
  - `ConventionCandidateStatus = enum(pending, accepted, rejected)`; `ConventionDropReason = enum(path_not_sampled, snippet_not_found, snippet_too_long, invalid, secret_like, duplicate, over_limit)`
  - `ConventionCandidate` = наявні `id, rule, evidence_path, evidence_snippet, confidence, accepted` + `category, evidence_start_line, evidence_end_line (int ≥1), status, edited, skill: {id,name}|null`
  - `ConventionScan` = поля SPEC-19 Reference «Convention scan»; `dropped` — `z.object` з усіма 7 причинами (int ≥0); `index_status: enum(full, partial, degraded, failed)`; nullable `sha, finished_at, error, provider, model, cost_usd`; `llm_calls: 0|1`
  - `ConventionCandidatesResponse = { repo_id, full_name, scan: ConventionScan|null, stale, candidates[] }`
  - `ConventionCandidatePatch = { status?, rule?: trim().min(1).max(500) }` + refine «хоча б одне поле»
  - `ConventionBulkRequest = { action: enum(accept_pending, reject_pending, reset_accepted) }`
  - `ConventionSkillRequest = { name: trim + regex SKILL_SLUG_RE + max 80, description: trim().min(1).max(SKILL_DESCRIPTION_MAX), type: SkillType.default('convention'), body: min(1).max(SKILL_BODY_MAX), enabled: boolean, candidate_ids: array(uuid).max(200) }` (без `min`, див. AC-51)
  - `ConventionCandidateParams = { id: uuid, candidateId: uuid }`
- API (усі маршрути: `getContext`, 404 поза workspace):
  - `GET /repos/:id/conventions/candidates` → 200 `ConventionCandidatesResponse`
  - `POST /repos/:id/conventions/extract` → 200 Response · 400 `no_api_key` (details.provider) · 409 `conventions_clone_unavailable` | `conventions_scan_running` | `scan_interrupted` (A-5) · 422 `conventions_no_samples` · 429 · 502 `conventions_model_failed` | `conventions_model_output_invalid`; rateLimit 10/хв, ключ `workspaceRateLimitKey`
  - `PATCH /repos/:id/conventions/candidates/:candidateId` (Patch) → 200 `ConventionCandidate`
  - `POST /repos/:id/conventions/candidates/bulk` (Bulk) → 200 Response
  - `POST /repos/:id/conventions/skills` (SkillRequest) → 201 `Skill` · 422 `conventions_invalid_candidates`
  - `GET /repos/:id/conventions` — без змін
- DB (міграція 0015):
  - `conventions`: + `status text NOT NULL DEFAULT 'pending'` (pending/accepted/rejected), `category text NOT NULL DEFAULT 'general'`, `evidence_start_line int`, `evidence_end_line int`, `edited boolean NOT NULL DEFAULT false`, `skill_id uuid REFERENCES skills(id) ON DELETE SET NULL`, `created_at timestamptz DEFAULT now()`; backfill `UPDATE conventions SET status='accepted' WHERE accepted` **перед** `DROP COLUMN accepted`; індекси `(repo_id, status)`, `(skill_id)`. `repo_id` лишається nullable (A-9).
  - Нова `convention_scans`: `id uuid pk`, `workspace_id` FK cascade, `repo_id NOT NULL` FK cascade, `status text` (running/done/failed), `started_at NOT NULL`, `finished_at`, `sha`, `sampled_files int`, `skipped_files int`, `index_status text`, `proposed int`, `kept int`, `dropped jsonb`, `error text`, `provider`, `model`, `llm_calls int`, `tokens_in int`, `tokens_out int`, `cost_usd double`; індекси `(repo_id, started_at)` і unique `(repo_id) WHERE status='running'`.
- UI: маршрут `/repos/[repoId]/conventions`; `NAV`-пункт «Conventions» (SKILLS LAB, `href: /repos/:repoId/conventions`, без `gKey`); компоненти `ConventionsView`, `ConventionCard`, `CreateSkillModal`; ключі `conventions.*` (крок 10)

## 7. Кроки

### Крок 1. Контракти conventions в обох копіях shared
- Тип: CONTRACT
- Модуль / файли: `server/src/vendor/shared/contracts/knowledge.ts`, `client/src/vendor/shared/contracts/knowledge.ts`
- Вимоги: S19 AC-26, AC-38, AC-41, AC-54, AC-55, AC-71; S20 NFR-4
- Що зробити: замінити блок `// ---- Conventions ----` в обох файлах ідентичним текстом за розділом 6 (блок стоїть після `SkillType`/`SKILL_*`). `RepoConventions` (`mcp-api.ts`) не чіпати. Інші розбіжності файлів не вирівнювати.
- Скіл → правило: zod; onion-architecture OA-D2 (`oa-shared-pure`); frontend-ui-architecture FUA-C5
- Перевірка: `diff <(sed -n '/---- Conventions ----/,/---- Agents ----/p' server/src/vendor/shared/contracts/knowledge.ts) <(sed -n '/---- Conventions ----/,/---- Agents ----/p' client/src/vendor/shared/contracts/knowledge.ts)` → порожньо; `scripts/check.sh server fast`; `scripts/check.sh client fast` → зелено; `pnpm build` у копії `client/` у scratchpad → зелено
- Залежить від: —

### Крок 2. Схема БД і міграція 0015
- Тип: DB
- Модуль / файли: `server/src/db/schema/knowledge.ts` (`conventions` + новий `conventionScans`; імпорт `skills` з `./skills`), `server/src/db/schema.ts` (експорт `conventionScans`), `server/src/db/migrations/0015_*.sql` (згенерована)
- Вимоги: S19 AC-4, AC-30, AC-53, AC-60, AC-61; рішення користувача «3-state status with migration»
- Що зробити: колонки й індекси за розділом 6; partial unique — `uniqueIndex(...).on(t.repoId).where(sql\`status = 'running'\`)`. Після `pnpm db:generate` вручну вставити в SQL backfill-`UPDATE` перед `DROP COLUMN "accepted"`. Snapshot у `meta/` не редагувати. `db:migrate` на dev-DB не запускати.
- Скіл → правило: drizzle-orm-patterns; postgresql-table-design (NOT NULL + DEFAULT, індекси на FK, `ON DELETE SET NULL` для AC-53)
- Перевірка: `pnpm db:generate` повторно → «No schema changes»; `scripts/check.sh server fast`; `pnpm exec vitest run .it.test` (Docker) → наявні it зелені, міграції застосовуються на чистому Postgres
- Залежить від: 1

### Крок 3. Фасад skills: створення extracted-skill у зовнішній транзакції
- Тип: API
- Модуль / файли: `server/src/modules/skills/types.ts` (`NewSkill.evidenceFiles?: string[] | null`), `server/src/modules/skills/service.ts`
- Вимоги: S19 AC-47, AC-48, AC-50, AC-56, AC-57
- Що зробити: публічний `createExtracted(workspaceId, input: {name, description, type, body, enabled, evidenceFiles}, tx: TxHandle): Promise<Skill>` — вставка з `source: 'extracted'`, `enabled` рівно з input, snapshot v1 тим самим `tx`, повертає DTO. `create()` переписати на спільний приватний `insertWithSnapshot(…, tx)` у своєму `uow.run`; поведінка `create` не змінюється. `SkillsRepository.insert` уже передає `values(skill)`, тож `evidenceFiles` дійде до колонки.
- Скіл → правило: onion-architecture OA-A3, OA-B1, OA-R3
- Перевірка: `scripts/check.sh server fast src/modules/skills/service.ts` → typecheck + `skills-service.test.ts` зелені
- Залежить від: 1

### Крок 4. Домен: вибір файлів, бюджет входу, повідомлення моделі
- Тип: API
- Модуль / файли: `server/src/modules/_shared/text.ts` (новий: `cutCodePoints(text, max)` — логіка як у `brief/domain/prompt.ts#cutChars`), `server/src/modules/conventions/constants.ts`, `server/src/modules/conventions/domain/scan-input.ts` (новий), `server/src/modules/conventions/domain/prompt.ts` (новий)
- Вимоги: S19 AC-8, AC-9, AC-12, AC-17, AC-34, AC-67; NFR-3
- Що зробити:
  - Константи (UPPER_SNAKE + JSDoc): `CONFIG_PATTERNS` (globs `lint_config` з `CONVENTION_PATTERNS` + `tsconfig.json`, `tsconfig.*.json`, `*/…`, `*/*/…` — A-2), `MAX_CONFIG_FILES=8`, `MAX_CONFIG_BYTES=65_536`, `MAX_SAMPLE_FILES=12`, `SCAN_FILE_CHARS=6_000`, `SCAN_TOTAL_CHARS=40_000`, `KNOWN_RULES_MAX=50`, `KNOWN_RULES_CHARS=6_000`, `MODEL_TIMEOUT_MS=60_000`, `MAX_OUTPUT_TOKENS=8_000`, `SCAN_STALE_MS=90_000`, `MAX_KEPT=20`, `MODEL_OUTPUT_MAX_CANDIDATES=40`, ліміти полів виходу, `SNIPPET_MAX_LINES=20`, `SNIPPET_MAX_CHARS=1_500`, `CATEGORY_MAX=40`, `DEFAULT_CATEGORY='general'`, `SCAN_LOG_MESSAGE='conventions: scanned'`, `SCHEMA_NAME='ConventionExtraction'`.
  - `scan-input.ts` (чисті функції):
    - `planConfigFiles(listed)`: порядок — патерни lint_config, потім tsconfig за глибиною й шляхом; dedupe; понад байтовий кеп → `skipped`; кеп 8.
    - `buildScanInput(configs, samples, texts)`: конфіги, потім семпли в порядку рангу без дублів; кожен файл `cutCodePoints` до 6000; файли, що не вміщаються в 40 000, пропускаються й рахуються в `skipped_files`. Повертає `{ files: {path, text}[], skippedFiles }`.
    - `pickKnownRules(records)`: за confidence desc, ≤50 правил, ≤6000 символів.
  - `prompt.ts`: `buildConventionMessages(systemTemplate, files, knownRules)` → system = шаблон + `INJECTION_GUARD`; user = кожен файл через `wrapUntrusted('file:<path>', text)` + блок known rules (теж `wrapUntrusted`). `sanitizeUntrusted` **не** застосовувати (R-3).
- Скіл → правило: onion-architecture OA-L2/OA-D1, OA-B1; security
- Перевірка: `scripts/check.sh server fast src/modules/conventions/domain src/modules/_shared/text.ts` → зелено; depcruise (у `full`) без нових порушень
- Залежить від: 1

### Крок 5. Домен: схема виходу моделі, grounding, стан скану
- Тип: API
- Модуль / файли: `server/src/modules/conventions/domain/model-output.ts`, `domain/grounding.ts`, `domain/status.ts` (нові); `server/src/modules/conventions/types.ts` (`CandidateRecord`, `ScanRecord`, `GroundedCandidate`, `ScanOutcome`)
- Вимоги: S19 AC-7, AC-19…AC-25, AC-28, AC-29, AC-32, AC-33, AC-61, AC-68
- Що зробити:
  - `model-output.ts`: `ConventionModelOutput = { candidates: [{ rule, category, evidence_path, evidence_snippet, confidence }] }` без optional (strict json_schema, як `BriefModelOutput`); порожній `category` = «відсутній». `validateModelOutput` за «Model output limits» → invalid. `classifyModelError` за зразком brief → `conventions_model_output_invalid` / `conventions_model_failed`.
  - `grounding.ts`: `normalisePath`, `matchSnippet(fileText, snippet)` → `{start, end, text}|null` («Snippet matching», перший збіг), `isSecretLike(line)` («Secret-like lines»), `normaliseRule`, `normaliseCategory`, `groundCandidates(output, files, known)` → `{ kept, dropped: Record<DropReason, number>, proposed }`. Порядок: `invalid`/`snippet_too_long` → `path_not_sampled` → `snippet_not_found` → `secret_like` → `duplicate` (правило або шлях+рядки проти known і раніших у скані) → `over_limit` (топ-20 за confidence). Evidence = точний текст файлу, рядки з 1.
  - `status.ts`: `scanView(record, nowMs)` (running старший за 90 с → `failed`/`scan_interrupted`), `isStale(lastDoneSha, indexSha)` (false, якщо будь-який порожній). `accepted = status === 'accepted'` — у mapper репозиторію (OA-R2).
- Скіл → правило: onion-architecture OA-D1 (`now` параметром), OA-L2; zod; security (shape-check до grounding, AC-68)
- Перевірка: `scripts/check.sh server fast src/modules/conventions/domain` → зелено
- Залежить від: 4

### Крок 6. Порти й репозиторій conventions
- Тип: API
- Модуль / файли: `server/src/modules/conventions/ports.ts` (доповнити), `server/src/modules/conventions/repository.ts` (новий)
- Вимоги: S19 AC-1, AC-2, AC-4, AC-30, AC-31, AC-36…AC-45, AC-50, AC-52, AC-53, AC-60, AC-61
- Що зробити:
  - Порт `ConventionsStore`:
    - `listCandidates(repoId)` — LEFT JOIN `skills` для `{id,name}` (лише читання, прецедент `SkillAgentUseRecord`); порядок `confidence desc nulls last, rule asc`
    - `findCandidate(repoId, id)`; `updateCandidate(repoId, id, changes)` → record | undefined
    - `bulkSetStatus(repoId, from, to, { onlyWithoutSkill? })`; `knownRules(repoId)`
    - `findAccepted(repoId, ids, tx)`; `setSkill(repoId, ids, skillId, tx)`
    - `latestScan(repoId)`, `lastDoneSha(repoId)`
    - `claimScan(input, now, staleBefore)` → `{ claimed: ScanRecord } | { running: ScanRecord }` (одна tx: reap + `INSERT … ON CONFLICT DO NOTHING`)
    - `completeScan(scanId, fields, keptRows, tx)` → boolean (умовний UPDATE `WHERE id AND status='running'`, потім `DELETE pending` + `INSERT kept`)
    - `failScan(scanId, fields)` (умовний)
  - Порти `CloneReader = Pick<GitClient,'currentHead'|'listFiles'|'readFile'>`, `SkillWriter { createExtracted(...) }`, `ConventionIndexReader` + `getIndexState` з `lastIndexedSha`.
  - Repository: mapper row → домен, `executor(this.db, tx)`, дати в raw `sql` — `toISOString()::timestamptz`.
- Скіл → правило: onion-architecture OA-R1…OA-R4, OA-D2, OA-P3; drizzle-orm-patterns
- Перевірка: `scripts/check.sh server fast src/modules/conventions/repository.ts` → зелено; `onion-check.sh` без нових порушень
- Залежить від: 2, 5

### Крок 7. Use cases: `ConventionsExtractorService` + системний промпт
- Тип: API
- Модуль / файли: `server/src/modules/conventions/extractor-service.ts` (новий), `server/src/prompts/conventions.system.md` (новий)
- Вимоги: S19 AC-1…AC-3, AC-5, AC-7…AC-18, AC-27, AC-30, AC-31, AC-36…AC-57, AC-60, AC-61, AC-63, AC-65, AC-66, AC-69, AC-70; NFR-2, NFR-3, NFR-5
- Що зробити:
  - deps (OA-A2): `store, repos: RepoLookup, index, clone: CloneReader, skills: SkillWriter, llm, resolveModel, systemPrompt, uow, log, now?`.
  - Методи:
    - `list(ws, repoId)`: repoCoords → latestScan (`scanView`) → stale (`lastDoneSha` vs `getIndexState().lastIndexedSha`, A-1) → candidates. Без LLM і git.
    - `extract(ws, repoId)`:
      1. repo (404)
      2. живий running у latestScan → 409 `conventions_scan_running`
      3. `resolveModel`; `llm(provider)` кидає `ConfigError` → 400 `no_api_key` + `{provider}`
      4. `clone.currentHead` кидає → 409 `conventions_clone_unavailable` (власне повідомлення, без `err.message` — AC-65)
      5. index state + samples (`catch → []`), `listFiles(CONFIG_PATTERNS)`, `readFile` (помилка → skipped), `buildScanInput`; немає файлів → 422 `conventions_no_samples`
      6. `knownRules`
      7. `claimScan` (не claimed → 409 running)
      8. модель, як `BriefService.run`: `completeStructured({ schema, schemaName: SCHEMA_NAME, temperature: 0, maxTokens: 8000, timeoutMs: 60_000, maxRetries: 0, transportRetries: 0, signal })` у `withTimeout`; помилка → `failScan` + 502 за `classifyModelError`; `validateModelOutput` провал → `failScan` + 502 `conventions_model_output_invalid`
      9. `groundCandidates`
      10. `uow.run(tx → completeScan)`; `false` → 409 `scan_interrupted` (A-5)
      11. повернути `list(...)`
      У `finally` — рівно один `log.info(fields, SCAN_LOG_MESSAGE)` з полями «Scan log fields»; `outcome` = done | failed | rejected_before_call; без тексту, правил і шляхів.
    - `updateCandidate`: 404, якщо немає; `rule` → trim, `edited: true`; статус і skill не чіпати.
    - `bulk(action)` → `list`.
    - `createSkill(req)`: `candidate_ids` порожній або хоч один не accepted цього репо → 422 `conventions_invalid_candidates`; далі в одному `uow.run`: `findAccepted(tx)` → `skills.createExtracted(…, evidenceFiles = distinct evidence paths sorted, tx)` → `setSkill(tx)`; повернути `Skill`.
  - Промпт (англійською): запропонувати house conventions лише з наданих файлів; `evidence_path` дослівно як мітка файлу; `evidence_snippet` — дослівні суцільні рядки ≤20; не повторювати known rules; `category` — коротке lowercase слово; `confidence` 0–1; ≤20 найкращих кандидатів.
- Скіл → правило: onion-architecture OA-A1, OA-A2, OA-A3 (мережа поза tx), OA-A4 (`AppError`); security
- Перевірка: `scripts/check.sh server fast src/modules/conventions` → зелено, `conventions-service.test.ts` без змін зелений
- Залежить від: 3, 6

### Крок 8. Маршрути і wiring у composition root
- Тип: API
- Модуль / файли: `server/src/modules/conventions/routes.ts`, `server/src/platform/container.ts` (getter `conventionsExtractor` біля `onion:module-getters`)
- Вимоги: S19 AC-1, AC-5, AC-6, AC-13, AC-46, AC-57, AC-62, AC-64; NFR-7
- Що зробити: 5 маршрутів за розділом 6 у наявному плагіні: Zod `params`/`body`/`response` з shared, `getContext`, один виклик сервісу, 201 для skills; `POST …/extract` — `config.rateLimit: { max: 10, timeWindow: '1 minute', keyGenerator: workspaceRateLimitKey(container) }`. Наявний `GET /repos/:id/conventions` не змінювати. Container:
  ```
  new ConventionsExtractorService({
    store: new ConventionsRepository(this.db), repos: this.pulls, index: this.repoIntel,
    clone: this.git, skills: this.skills, llm: (p) => this.llm(p),
    resolveModel: (ws) => resolveFeatureModel(this, ws, 'conventions'),
    systemPrompt: () => loadPromptTemplate('conventions.system.md'), uow: this.uow, log: this.log,
  })
  ```
  `modules/index.ts` уже реєструє `conventions`.
- Скіл → правило: fastify-best-practices; onion-architecture OA-F1, OA-F4, OA-C1
- Перевірка: `scripts/check.sh server full --it` → typecheck, unit, depcruise, it зелені (включно з `conventions.it.test.ts`, `routes-smoke.test.ts`); `mcp/`: `npm test` → зелено (AC-62)
- Залежить від: 7

### Крок 9. Data-шар клієнта: константи, хуки, дії тосту
- Тип: UI-DATA
- Модуль / файли: `client/src/lib/conventions.ts` (новий), `client/src/lib/hooks/conventions.ts` (новий), `client/src/lib/toast.tsx`
- Вимоги: S20 AC-8, AC-9, AC-21, AC-22, AC-25, AC-27, AC-32…AC-34, AC-49, AC-50; NFR-2, NFR-4
- Що зробити:
  - `lib/conventions.ts`: дзеркала `CONVENTION_RULE_MAX`, `SKILL_SLUG_RE` (JSDoc «sync with shared», як `skill-limits.ts`).
  - `hooks/conventions.ts`: `conventionsKeys` (`all`, `candidates(repoId)`); `CONVENTIONS_POLL_MS = 5000`.
    - `useConventionCandidates(repoId, {enabled})`: `refetchInterval` лише коли `scan?.status === 'running'`.
    - `useExtractConventions(repoId)`: `onSuccess` → `setQueryData`; `onError` з `conventions_scan_running` → invalidate (сторінка переходить у polling).
    - `useUpdateCandidate(repoId)`: `onSuccess` замінює кандидата в кеші; `onError` 404 → invalidate.
    - `useBulkCandidates(repoId)` → `setQueryData`.
    - `useCreateConventionSkill(repoId)`: invalidate `conventionsKeys.candidates` і `skillsKeys.all`.
    - Типи лише через `import type`.
  - `toast.tsx`: адитивно — опційні `actions?: {label, href}[]` у `toast`/`success` (рендер `next/link`); тост з діями живе довше (const). Наявні виклики без змін.
- Скіл → правило: frontend-ui-architecture FUA-D1, D2, D3, C4, C5; react-best-practices
- Перевірка: `scripts/check.sh client fast src/lib` → зелено; `pnpm arch` без нових порушень
- Залежить від: 1, 8

### Крок 10. i18n-ключі `conventions`
- Тип: I18N
- Модуль / файли: `client/messages/en/conventions.json` (єдина локаль `en`)
- Вимоги: S20 NFR-8; рядки AC-3…AC-60, таблиця «Scan errors», «Default skill body» (заголовок і вступне речення)
- Що зробити: розширити namespace гілками `page` (статуси, stale, degraded, subtitle, dropped + ICU plural і причини, counter, filter, bulk, Deselect, liveRegion, notFound), `errors` (8 кодів + `generic`), `card` (Accepted, Rejected, Edited, Undo, Edit, Save, Cancel, Copy, Copied, inSkill, confidenceText `{percent}`, replaced, aria-labels), `modal` (title, subtitle, поля, hint, slugError, nameExists, bodyEdited, regenerate, unsaved, tokens, discard, create), `toast` (created, openSkill, linkAgent). Наявні ключі (`card.acceptAsSkill` тощо) не видаляти. Відсотки й час — через `useFormatter`.
- Скіл → правило: frontend-ui-architecture FUA-S3
- Перевірка: `pnpm test` у `client/` → зелено (зокрема `tour/.../i18n.test.ts`)
- Залежить від: —

### Крок 11. Компонент `ConventionCard`
- Тип: UI
- Модуль / файли: `client/src/app/repos/[repoId]/conventions/_components/ConventionsView/_components/ConventionCard/{ConventionCard.tsx,helpers.ts,constants.ts,index.ts}` (нові)
- Вимоги: S20 AC-16…AC-20, AC-23…AC-31, AC-57, AC-58; NFR-3
- Що зробити:
  - Props: `candidate`, `fullName`, `ref` (scan sha або default branch), колбеки `onDecide(status)`, `onSaveRule(rule)`, `pending`, `error`.
  - `helpers.ts`: `evidenceHref` через `githubBlobUrl` (A-6), `percent(confidence)`, `canSaveRule(text)` (trim 1–`CONVENTION_RULE_MAX`).
  - Plain text для rule / category / snippet (`<pre>` з горизонтальним скролом, без `Markdown`). Inline-edit: лічильник ≤500, Ctrl/Cmd+Enter зберігає, Esc скасовує; помилка дії — inline, текст лишається.
  - Meter: `role="meter"`, `aria-valuenow/min/max` + текст відсотка; icon-кнопки (copy, undo, external) з `aria-label`; copy через `navigator.clipboard.writeText` + оголошення «Copied».
  - «In skill: {name}» → `/skills/{id}`. Accepted: бейдж + зелена рамка (token-клас). Rejected: бейдж + приглушене тіло.
- Скіл → правило: frontend-ui-architecture FUA-P2, P4, C1, C2, C3, S1, S2, S3; react-best-practices
- Перевірка: `scripts/check.sh client fast <папка>`; `pnpm arch` → зелено
- Залежить від: 9, 10

### Крок 12. Компонент `CreateSkillModal`
- Тип: UI
- Модуль / файли: `…/ConventionsView/_components/CreateSkillModal/{CreateSkillModal.tsx,helpers.ts,constants.ts,use-focus-trap.ts,index.ts}` (нові)
- Вимоги: S20 AC-37…AC-55; NFR-2, NFR-3
- Що зробити:
  - `constants.ts`: `DEFAULT_SKILL_NAME='repo-conventions'`, `DEFAULT_SKILL_TYPE='convention'`, `CHARS_PER_TOKEN=4`.
  - `helpers.ts` (чисті): `initialChecked(accepted)` (кандидати без skill); `buildDefaultBody(name, intro, checked)` за «Default skill body» (категорії за макс. confidence, потім за назвою; правила за confidence, потім за текстом); `isSlug`; `approxTokens` (A-7); `nameExists(name, skills)`; `canCreate`.
  - Модалка на `Modal` з `@devdigest/ui`: список лише accepted (чекбокс або назва skill); Name, Description, Type (`SKILL_TYPES`), Enabled (off) з hint; Body під заголовком `{name}.md` з pill «unsaved» і ≈токенами. Поки тіло не редагували вручну, воно перебудовується при зміні name або вибору; після ручного редагування — кнопка «Regenerate body».
  - Попередження про дубль імені через `useSkills()` (кнопка лишається активною). Один POST через `useCreateConventionSkill`, кнопка неактивна, поки `isPending`. Помилка — в модалці, поля зберігаються.
  - Cancel / Esc / клік по фону без змін просто закривають; зі змінами — inline «Discard changes?» (Discard / Keep editing).
  - `use-focus-trap.ts`: Tab циклить у діалозі, при закритті фокус повертається на тригер (ref передає View).
- Скіл → правило: frontend-ui-architecture FUA-C1, C2, P6, D5, I5; react-best-practices
- Перевірка: `scripts/check.sh client fast <папка>`; `pnpm arch` → зелено
- Залежить від: 9, 10

### Крок 13. Nav-пункт, тонка сторінка і `ConventionsView`
- Тип: UI
- Модуль / файли: `client/src/vendor/ui/nav.ts` (пункт `{ key: "conventions", label: "Conventions", icon: <наявна IconName>, href: "/repos/:repoId/conventions" }` у SKILLS LAB після `skills`, без `gKey` — NG-4); `client/src/app/repos/[repoId]/conventions/page.tsx` (новий, за зразком `tour/page.tsx`); `…/_components/ConventionsView/{ConventionsView.tsx,helpers.ts,constants.ts,index.ts}` (нові)
- Вимоги: S20 AC-1…AC-15, AC-21, AC-22, AC-25, AC-32…AC-37, AC-50, AC-55, AC-59, AC-60
- Що зробити:
  - `page.tsx`: тонка, `await params` → `<ConventionsView repoId/>`.
  - `helpers.ts` (чисті): `counts(candidates)` (All / Pending / Accepted / Rejected / acceptedInNoSkill), `filterCandidates`, `bulkActionsFor(counts)` (AC-33/34), `scanErrorKey(code, status)` → `errors.*` (429 за статусом), `liveMessage(...)`, `evidenceRef(scan, defaultBranch)`.
  - View, стани:
    - pickRepo, 404 → `RepoNotFound` (`components/repo-not-found`), LoadError + Retry, skeleton карток
    - Empty: `scan === null`, без кандидатів
    - Список: header «Conventions in» + mono full_name, subtitle з `relativeTime`, Run/Re-scan («Scanning…» і disabled під час mutation або `running`)
    - Банери: failed (помилка мутації або `scan.status==='failed'`) + Retry; stale + Re-scan; degraded (`index_status !== 'full'`) з підказкою Resync; dropped з розбивкою (`<details>`)
    - Лічильник + фільтр, bulk-кнопки (Deselect all = `reset_accepted`, підтверджено користувачем)
    - «Create skill»: disabled без accepted, відкриває модалку, ref на кнопку для повернення фокусу
    - Після успіху — тост з діями «Open skill» (`/skills/{id}`) і «Link to an agent» (`/agents`, A-8)
    - 404 дії над кандидатом → notice `card.replaced`
    - `aria-live="polite"` для результату скану
  - Repo (full_name, default_branch) з `useActiveRepo`; `full_name` з відповіді має пріоритет.
- Скіл → правило: frontend-ui-architecture FUA-P1, N1, D3, D5, I1, I2, I5; next-best-practices
- Перевірка: `scripts/check.sh client full --build` (build у копії в scratchpad, якщо працює dev) → typecheck, unit, `pnpm arch`, build зелені; `components/app-shell/onboarding-nav.test.tsx` зелений
- Залежить від: 11, 12

## 8. Тест-план
| Suite | Команда | Коли запускати | Що має покрити |
|---|---|---|---|
| server-unit | `scripts/check.sh server fast …` / `full` | після кроків 1, 3–8 / кінець частин A, B | typecheck, наявні `conventions-*`, `skills-service`, `routes-smoke`, depcruise |
| server-integration | `scripts/check.sh server full --it` | кінець частини B | міграція 0015 на чистому PG, наявний `conventions.it.test.ts` (AC-62), skills it |
| mcp | `npm test` у `mcp/` | після кроку 8 | `get_conventions` без змін (AC-62) |
| client | `scripts/check.sh client fast …` / `full --build` | після кроків 9–13 | typecheck, наявні тести (app-shell, i18n), `pnpm arch`, build |
| e2e web | `./scripts/e2e.sh` | після test-writer | наявні flow 01–09 + новий flow |

Нові тести пише test-writer (розділ 9).

## 9. Передача іншим агентам
| Робота | Агент (multi-agent) | Після кроку | Що передати |
|---|---|---|---|
| Server unit: `scan-input` (кепи, глибина tsconfig, code points, порядок, skipped), `grounding` (7 причин, CRLF, trailing, відступ, перший збіг, `:12-18`, secret-like, дедуп правило/рядки, over_limit), `model-output` (ліміти), `status` (90 с, stale), `ConventionsExtractorService` з in-memory store + `MockLLMProvider` (`structuredBySchema.ConventionExtraction`): рівно 1 виклик, 0 викликів на 400/409/422, без retry на error/timeout/invalid, known rules у запиті, `maxTokens` 8000, рівно 1 лог `conventions: scanned` без тексту/шляхів (S19 AC-8…AC-35, AC-63, AC-65…AC-68, NFR-2, NFR-6) | test-writer | 8 | план, спеки, `server/test/brief-service.test.ts` як зразок |
| Server it: усі маршрути (200/404/422/400/409/502), атомарна заміна pending зі збереженням accepted/rejected, невдалий скан не чіпає кандидатів, 409 на одночасний скан (`gate` у мок-LLM), running > 90 с → `scan_interrupted` (running-рядок вставляти **після** `buildApp`), PATCH/bulk, skills: 201 + `source extracted` + `evidence_files` + `skill` на кандидатах, 422 invalid, перенесення в інший skill, delete skill → `skill: null`; повний флоу scan → accept → skill → link → run trace (`skill_names`, `## Skills / rules`, AC-59); 429 у `NODE_ENV=development` (NFR-7); backfill `accepted → status` | test-writer | 8 | `test/conventions.it.test.ts` і `test/brief.it.test.ts` як зразок, INSIGHTS про reaper і dev-конфіг |
| Contract-тести: нові схеми, `accepted ⇔ status`, тіла запитів (AC-41, AC-54, AC-71) | test-writer | 1 | — |
| Client component: `ConventionsView` (усі стани, polling 5 с, помилки за кодами, stale/degraded/dropped, лічильник/фільтр, bulk, live region, 404 кандидата), `ConventionCard`, `CreateSkillModal` (default body, rebuild/regenerate, slug, дубль імені, один POST, Esc/discard, focus trap, AC-55), helpers, app-shell nav (AC-1, AC-2) — `fireEvent`, провайдер з `now` | test-writer | 13 | client INSIGHTS (user-event відсутній, relativeTime `now`) |
| e2e flow `10-conventions.flow.json`: сторінка → empty state → Run extraction → `no_api_key` (S20 NFR-6); AC-56 (Skills page «Extracted») — якщо є шлях без LLM на герметичному стеку, інакше ручна перевірка | test-writer | 13 | `e2e/CLAUDE.md`, flow 09 як зразок |
| `/code-review high` + `/security-review` (untrusted файли → модель → довірений skill, секрети в evidence, абсолютні шляхи) | головна сесія | після test-writer | діапазон комітів |
| Архітектурне рев'ю; звірка з планом (completeness, final) | architecture-reviewer, plan-verifier | після implementer / test-writer | шлях плану і звітів |
| Docs: `server/README.md` (5 маршрутів, коди помилок, лог, міграція 0015, rate limit), ADR про single-flight через partial unique index (P-2), `client/README.md` (маршрут), `e2e/README.md` (flow 10), `docs/agent-prompts/README.md` (`conventions.system.md`, модель `conventions`) | doc-writer | verified | план, звіти |
| `pnpm db:migrate` на dev-DB перед ручною перевіркою | користувач | 2 | — |

## 10. Ризики та архітектурні обмеження
- R-1. Атомарність skill + кандидати перетинає межу модулів → порт `SkillWriter` + `createExtracted(tx)` (P-1); conventions таблицю `skills` не пише, лише читає JOIN-ом назву.
- R-2. Partial unique index і backfill — ручні правки згенерованої міграції → перевірка повторним `db:generate` і it-тестом на чистому PG; `db:migrate` на dev — користувач.
- R-3. `sanitizeUntrusted` (NFKC, видалення HTML-коментарів) зсунув би рядки й зламав grounding → у кроці 4 лише `wrapUntrusted` (замінює `</untrusted>` у межах рядка, рядки не зсуваються).
- R-4. `stale` рахується за `lastIndexedSha`, SHA скану — HEAD клону; якщо індекс відстає від клону, одразу після скану `stale: true` → чесний сигнал «Resync»; описати в README.
- R-5. Повідомлення git-адаптера можуть містити абсолютний шлях клону → сервіс віддає власні повідомлення AppError і не логує `err.message` (AC-65).
- R-6. Коментар `MockLLMOptions.structuredBySchema` у `src/adapters/mocks.ts` описує «2-step dialogue» конвенцій, що суперечить NG-1 → не змінюємо; `schemaName 'ConventionExtraction'` сумісний.
- R-7. Зміна `vendor/ui/nav.ts` — vendored-код (FUA-I5) → свідома, прецедент `onboarding-tour`; label хардкод, як в інших пунктах.
- R-8. Модель за замовчуванням `conventions` = `openai/gpt-5.4` (NG-8) → без ціни в price book `cost_usd` = `null`; контракт допускає.
- Альтернатива P-2 (in-process `Set`, як у brief) не переживає рестарт і не дає `scan_interrupted` — відкинута.

## 11. Поза межами
- P-5 (SHA скану на кандидаті для посилань).
- P-6, друга частина: перевести `brief` на `_shared/text.ts`.
- `g`-шорткат для Conventions (S20 NG-4), оновлення наявного skill (NG-3), SSE (NG-6), зміни рушія чи trace (S19 NG-7).
- Виправлення коментаря в `mocks.ts` (R-6); i18n міток `NAV`.

## 12. Відкриті питання
- Q-1. Зберігати SHA скану на кожному кандидаті (P-5)? — **закрито 2026-12-09: ні, поза межами (користувач)**
- Q-2. AC-17 вимагає `#L{start}-L{end}` навіть для одного рядка, наявний `githubBlobUrl` дає `#L5` (A-6) — прийняти? — **закрито 2026-12-09: прийнято `#L5` (користувач)**
- Q-3. «Link to an agent» веде на `/agents` (A-8) — влаштовує? — **закрито 2026-12-09: так (користувач)**

## 13. Припущення
- A-1. «Head SHA, відомий серверу» (S19 Q-2) = `repo_intel` `lastIndexedSha` з `getIndexState`; порожній (немає індексу / flag off) → `stale: false`; порівнюється з `sha` останнього `done`-скану.
- A-2. «tsconfig at any depth up to 2» = корінь + 1 і 2 рівні (`tsconfig.json`, `tsconfig.*.json`, `*/…`, `*/*/…`); lint_config — як наявні `CONVENTION_PATTERNS` (лише корінь).
- A-3. `skipped_files` = конфіги понад байтовий кеп + файли, що не вмістилися в 40 000 + файли, які не вдалося прочитати; «characters» — UTF-16 units з обрізанням по code point (як brief).
- A-4. Порядок перевірок `extract`: 404 → живий running (409) → key (400) → clone (409) → no samples (422) → атомарний claim (409). Лог пишеться для кожного результату після 404 (`rejected_before_call` для відмов до виклику). Рядок скану створюється лише при claim, тож відмови до виклику не лишають `failed`-рядків (AC-18).
- A-5. Скан, знятий як прострочений (> 90 с) до моменту запису: результат відкидається, кандидати не змінюються, відповідь 409 `scan_interrupted` (код є в «Scan errors» SPEC-20).
- A-6. Посилання будує наявний `githubBlobUrl` (FUA-C3); для одного рядка `#L5` — GitHub-еквівалент (Q-2).
- A-7. Орієнтовні токени тіла в модалці = `ceil(chars / 4)` з префіксом «≈».
- A-8. Дія тосту «Link to an agent» веде на `/agents` (агента не обрано, S20 NG-1).
- A-9. `conventions.repo_id` лишається nullable; сервіс завжди його заповнює й фільтрує за ним.
- A-10. `candidate_ids` ≤ 200; порожній список приймає контракт, відхиляє сервіс кодом `conventions_invalid_candidates`.
