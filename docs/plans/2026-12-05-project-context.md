# Development Plan: Project Context (M5)
Статус: approved · Дата: 2026-12-05 · Модулі: server, client, reviewer-core (мінімально), обидві копії `@devdigest/shared` · Spec: `specs/server/M5-project-context.md` (SPEC-13, approved), `specs/client/M5-project-context.md` (SPEC-14, approved) · Режим: multi-agent

## 1. Мета і Definition of Done
- Мета: API показує git-tracked `.md` клону, зберігає прив'язки документів до агентів і skills, а run executor додає прив'язані документи в prompt як untrusted project context і пише це в trace. Клієнт отримує сторінку Project Context (дерево, прев'ю, вкладки attach) і розширений рядок «Specs read» у trace.
- DoD:
  - [ ] Listing: AC-1, AC-2, AC-3, AC-4, AC-5 (SPEC-13), NFR-1 (без підрахунку токенів) → кроки 6–9; it/unit від test-writer.
  - [ ] Читання документа: AC-6…AC-13 (SPEC-13), NFR-5 → кроки 1, 5–9.
  - [ ] Attach/detach: AC-14…AC-21, AC-43, AC-44 (SPEC-13) → кроки 4, 7–9.
  - [ ] Context у run: AC-22…AC-35, NFR-2, NFR-3, NFR-7 (SPEC-13) → кроки 2, 6, 8, 10.
  - [ ] Trace і log: AC-36…AC-42, NFR-6, NFR-8 (SPEC-13) → кроки 1, 8, 10.
  - [ ] Path label в engine екранується (AC-26, NFR-4) → крок 2.
  - [ ] Nav і стани сторінки: AC-1…AC-9 (SPEC-14) → кроки 13, 14.
  - [ ] Дерево файлів: AC-10…AC-16 (SPEC-14) → крок 15.
  - [ ] Прев'ю: AC-17…AC-22 (SPEC-14) → крок 16.
  - [ ] Вкладки attach: AC-23…AC-33 (SPEC-14), NFR-7, NFR-8 → кроки 11, 13, 16.
  - [ ] Trace UI: AC-34…AC-37 (SPEC-14) → крок 17.
  - [ ] Безпечний рендер: AC-38, AC-39, NFR-3 (SPEC-14) → кроки 15–17.
  - [ ] i18n: NFR-9, NFR-10 (SPEC-14), застарілі рядки прибрано → крок 12.
  - [ ] Stub-контракти `SpecFile`/`IndexStatus` і хуки `useContextFiles`/`useReindexContext` видалено, копії shared збігаються для змінених файлів (NFR-4 SPEC-14, NFR-6 SPEC-13) → кроки 1, 11, 18.
  - [ ] `scripts/check.sh server full --it`, `scripts/check.sh reviewer-core full`, `scripts/check.sh client full --build` зелені.

## 2. Аналіз вимог
| ID | Вимога (≤1 рядок) | Проблема | Як закрито |
|---|---|---|---|
| S13 AC-1, AC-2 | список tracked `.md`, сортування, ліміт 2 000 + `truncated` | узгодженість: `listFiles` у mock не підтримує `**` | крок 5 (mock glob `**/`), A-1 (порядок за code units) |
| S13 AC-3 | used_by_agents: direct ∪ через enabled skills | — | OK, чиста функція (крок 6) |
| S13 AC-4 | missing-записи | повнота: при `truncated` шлях за межею 2 000 не можна вважати missing | A-2: missing рахується за повним списком до обрізання |
| S13 AC-5 | `clone_available: false` | — | OK (як conventions) |
| S13 AC-6…AC-8 | текст, токени, агенти, skills | обсяг: `context_tokens` агента вимагає прочитати всі прив'язані документи репо | P-3: один read на шлях, токени рахуються один раз; той самий алгоритм, що в run |
| S13 AC-9 | 422 для поганого path | однозначність: макс. довжина не задана | A-3 (≤1024, без NUL, `\`, `..`, абсолютних шляхів, закінчення `.md` у нижньому регістрі) |
| S13 AC-10 | 404 `context_doc_not_found` | повнота: клон недоступний на file/attach | A-4: теж 404 `context_doc_not_found` |
| S13 AC-11, AC-12 | too_large / unreadable | узгодженість: `GitClient.readFile` читає як `utf8` і мовчки ставить U+FFFD, тож UTF-8 перевірити неможливо | P-1: новий метод порту `readFileBytes` (крок 5) |
| S13 AC-13 | 404 для чужого workspace | — | OK |
| S13 AC-14…AC-17 | PUT attach, ідемпотентно | — | OK, `onConflictDoNothing` |
| S13 AC-18 | DELETE з `{path,target,target_id}` | узгодженість: `api.del` у `client/src/lib/api.ts` не передає body | P-2: DELETE приймає ці самі поля в querystring (зміст той самий) |
| S13 AC-19…AC-21 | без версій, персистентність, каскад | — | OK, нова таблиця з FK `on delete cascade` (крок 4) |
| S13 AC-22…AC-24 | кандидати, межі репо, порядок і дедуплікація | — | OK, чиста функція (крок 6) |
| S13 AC-25 | текст із default-branch checkout | — | OK: робоча копія клону завжди на default branch (`simple-git.ts` `sync` → `reset --hard origin/<branch>`, PR head лише fetch у ref) |
| S13 AC-26 | path-мітка всередині untrusted-блоку, екранована | узгодженість: зараз `wrapUntrusted(\`spec-${i}\`)` без шляху | крок 2 (ENGINE) |
| S13 AC-27…AC-32 | причини skip | однозначність: «total tokens» — це сума токенів тексту документів, без обгортки | A-5 |
| S13 AC-28 | clone_unavailable | — | OK: `readFileBytes` кидає `ExternalServiceError`, коли клону немає |
| S13 AC-33…AC-35 | repo-intel off, без секції, знімок на старті | — | OK (крок 10) |
| S13 AC-36…AC-38 | trace: шляхи, токени, total, skipped | Q-1 spec: назви полів | рішення: `RunTrace.project_context` (крок 1) |
| S13 AC-39…AC-41 | рядки run log + warn | узгодженість: `RunLogger` не має `warn`, а `runOneAgent` не отримує pino logger | warn пише `ProjectContextService` через `deps.log` з `runId` (крок 8) |
| S13 AC-42 | лише відносні шляхи | — | OK |
| S13 AC-43, AC-44 | rate limit 30/60 | — | OK, per-route `config.rateLimit` |
| S13 NFR-1 | listing ≤1 с на 2 000 | обсяг: адаптер робить stat для всіх `.md` до обрізання | ризик R-2; manual check |
| S13 NFR-6 | старі traces парсяться | — | нові поля `nullish` в обох копіях |
| S13 Q-1 | назви маршрутів і полів, доля stub | — | вирішено в розділі 6 |
| S13 Q-2 / S14 Q-2 | стан «Cloning…» | — | лише `clone_available` (у repos немає статусу clone-job; A-6) |
| S14 AC-1, AC-2 | nav-пункт, `g c` | узгодженість: `NAV`/`SHORTCUTS` живуть у `vendor/ui/nav.ts` (FUA-I5) | крок 13, ризик R-4 |
| S14 AC-3…AC-9 | стани сторінки | — | OK (крок 14) |
| S14 AC-10…AC-16 | дерево, фільтр, tooltip, missing | однозначність: чи можна згортати теки | A-7: теки завжди розгорнуті, з відступами |
| S14 AC-17…AC-22 | прев'ю і стани помилок | — | OK, primitive `Markdown` (без raw HTML, інертні img, `safeUrlTransform`) |
| S14 AC-23…AC-33 | вкладки, optimistic, revert, reload | повнота a11y: `Toggle` не має accessible name (NFR-7) | крок 13: опційний prop `label` → `aria-label` |
| S14 AC-34…AC-37 | trace «Specs read» | — | крок 17, fallback на `specs_read` |
| S14 AC-38, AC-39 | безпечний рендер | — | OK |
| S14 NFR-1 | 2 000 файлів, фільтр ≤200 мс | перевірюваність | S14 Q-3: manual з fixture (розділ 9) |
| S14 NFR-9, NFR-10 | i18n, plural, числа | — | крок 12 |

### Рекомендації
- P-1. Додати до порту `GitClient` метод `readFileBytes(repo, path, { maxBytes })`. Він повертає сирі байти й розмір і кидає помилку лише тоді, коли немає клону. Наявний `readFile` (`server/src/adapters/git/simple-git.ts`) декодує як `utf8` з втратами, тож AC-12/AC-30 інакше не виконати, а файл на 100 МБ читався б цілком — застосовано в кроці 5.
- P-2. DELETE detach приймає `path,target,target_id` у querystring, а не в body: `api.del` body не надсилає, а частина проксі відкидає body в DELETE. Зміст AC-18 не змінюється — застосовано в кроках 9 і 11.
- P-3. Одна чиста функція `selectProjectContext` обслуговує run (AC-27…AC-32) і `context_tokens` у file-відповіді (AC-7), тож цифри в UI і в trace збігаються — застосовано в кроках 6 і 8.
- P-4. Для «no repo» (`:repoId = "_"`) і невідомого репо використати наявний `components/repo-not-found` (`RepoNotFound`) замість нового empty state — застосовано в кроці 14.
- P-5. Stub-контракти `SpecFile`/`IndexStatus` і хуки `useContextFiles`/`useReindexContext` видалити, а не розширювати. Вони описують reindex/chunks, які spec прямо виключає (NG-5, SPEC-14 NG-2/NG-4) — застосовано в кроках 11 і 18.
- P-6. Детерміністичний e2e-флоу «nav → Project Context → Clone not available» на seeded-стеку. Spec його не вимагає — **прийнято користувачем 2026-12-05** (рядок у розділі 9).
- P-7. Ліміт у `listFiles` (ls-files уже сортує за шляхом), щоб не робити stat для всіх `.md` у величезних репо. Це зміна порту поза NFR — **рішення користувача: робити лише якщо manual NFR-1 не пройде** (після вимірювання).

## 3. Режим виконання (спитати користувача)
- Рекомендація: **multi-agent**. Зміна крос-модульна (server + client + reviewer-core), має `CONTRACT` в обох копіях shared, нову таблицю (`DB`), нову зміну порту, 18 кроків, багато нових тестів і untrusted input (документи з репо, path від клієнта).
- multi-agent: implementer → plan-verifier (completeness) → test-writer → `/code-review high` + `/security-review` (untrusted input, path traversal) → architecture-reviewer ∥ plan-verifier (final) → doc-writer.
- single-agent: головна сесія виконує кроки й передачі розділу 9 сама, за один прохід; рецензенти — за запитом користувача.
- Частини для implementer (multi-agent):
  - A = кроки 1–5 (contract, engine, test-update, DB, adapter);
  - B = кроки 6–10 (модуль server `project-context` і інтеграція в run executor);
  - C = кроки 11–14 (client: дані, i18n, nav/Toggle, сторінка-оболонка);
  - D = кроки 15–18 (client: дерево, прев'ю/вкладки, trace, прибирання stub-контрактів).

## 4. Використаний контекст
- Spec / рішення: `specs/server/M5-project-context.md`, `specs/client/M5-project-context.md`, `.claude/runs/spec-project-context/01-spec-analysis.md`, `.claude/runs/spec-project-context/02-answers.md`; ADR `server/docs/adr/0001-onion-architecture.md` (через скіл).
- INSIGHTS, які треба застосувати:
  - `server/INSIGHTS.md` § Codebase Patterns: «`@devdigest/shared` exists twice … update both and diff them» → кроки 1, 5, 18 змінюють обидві копії й перевіряються `diff`.
  - `server/INSIGHTS.md` § Codebase Patterns: «Skills are trusted instructions, not untrusted data … NEVER wrap skills as untrusted» → документи навпаки йдуть лише через `wrapUntrusted`, skills не чіпаємо.
  - `server/INSIGHTS.md` § What Doesn't Work: «Building a service + repository inside routes.ts → fails depcruise oa-routes-thin → ALWAYS wire services as a Container getter» → крок 8: getter `container.projectContext`.
  - `server/INSIGHTS.md` § Tool & Library Notes: «Rate limit is off under `NODE_ENV=test` → cover per-route caps explicitly» → передача test-writer: rate limit тестується з `nodeEnv: 'development'`, як `test/conventions.it.test.ts`.
  - `server/INSIGHTS.md` § Tool & Library Notes: «MockUnitOfWork passes a dummy {} TxHandle … NEVER combine MockUnitOfWork with a real repository» → service-тести беруть in-memory fake store; uow тут не потрібен (лише однозаписні операції).
  - `server/INSIGHTS.md` § Tool & Library Notes: «typecheck skips server/test» → кроки 3 і 10 перевіряються запуском тестів, а не лише typecheck.
  - `server/INSIGHTS.md` § Tool & Library Notes: «Run depcruise via nvm exec + root .nvmrc» → depcruise і `pnpm arch` запускати через `nvm exec --silent`.
  - `client/INSIGHTS.md` § What Doesn't Work: «Value imports from @devdigest/shared break `pnpm build` only → ALWAYS `import type`» → у client з shared лише `import type`; ліміти (64 KB, 2 000) живуть тільки в i18n-копії.
  - `client/INSIGHTS.md` § What Doesn't Work: «`pnpm build` while `pnpm dev` is running breaks the dev server» → `--build` збирати в копії в scratchpad (§ What Works).
  - `client/INSIGHTS.md` § Tool & Library Notes: «@testing-library/user-event is not installed» → test-writer використовує `fireEvent`.
  - `client/INSIGHTS.md` § Codebase Patterns: «Markdown primitive was unstyled … typography now lives in globals.css `.dd-md`» → прев'ю використовує `Markdown` без власних стилів markdown.
  - `reviewer-core/INSIGHTS.md` § Codebase Patterns: «`@devdigest/shared` resolves to `../server/src/vendor/shared`» → крок 1 перевіряється typecheck-ом reviewer-core.
- Зразки в коді:
  - `server/src/modules/conventions/` — ports `RepoLookup`/`ConventionFileSource`, `clone_available`, rate limit 30/min, getter у `container.ts`;
  - `server/src/modules/pulls/` — еталонна форма модуля;
  - `server/src/modules/reviews/run-executor.ts` `loadSkills` — формат рядка run log;
  - `client/src/lib/hooks/blast.ts` — key factory і мутації;
  - `client/src/app/skills/[id]/page.tsx` — thin page з `await params` і `Suspense`.

## 5. Зачеплені модулі та шари
| Модуль | Шар / зона | Файли (існує / новий) | Скіли |
|---|---|---|---|
| shared (обидві копії) | Domain contracts, port | `contracts/project-context.ts` (новий), `contracts/trace.ts`, `contracts/platform.ts`, `index.ts`, `adapters.ts` (існують) у `server/src/vendor/shared` і `client/src/vendor/shared` | zod, onion-architecture |
| reviewer-core | Domain (engine) | `src/prompt.ts`, `src/review/run.ts`, `src/index.ts` | onion-architecture, security |
| server | Infra DB | `src/db/schema/context.ts`, `src/db/schema.ts`, `src/db/migrations/00xx_*.sql` (новий, згенерований) | drizzle-orm-patterns, postgresql-table-design |
| server | Infra adapter | `src/adapters/git/simple-git.ts`, `src/adapters/mocks.ts` | onion-architecture, security |
| server | модуль `project-context` | `src/modules/project-context/{types,constants,helpers,ports,repository,service,routes}.ts` (нові), `src/platform/container.ts`, `src/modules/index.ts` | onion-architecture, fastify-best-practices, zod |
| server | модуль reviews | `src/modules/reviews/run-executor.ts`, `src/modules/reviews/helpers.ts` | onion-architecture |
| server tests | наявні | `test/prompt-structured.test.ts`, `test/prompt-callers.test.ts` | onion-architecture (T1) |
| client | data | `src/lib/hooks/project-context.ts` (новий), `src/lib/hooks/core.ts`, `src/lib/types.ts` | frontend-ui-architecture |
| client | i18n | `messages/en/context.json`, `messages/en/runs.json` | frontend-ui-architecture (S3) |
| client | vendor/ui | `src/vendor/ui/nav.ts`, `src/vendor/ui/primitives/Toggle.tsx` | frontend-ui-architecture (I5) |
| client | route | `src/app/repos/[repoId]/context/page.tsx` + `_components/ProjectContextView/**` (нові) | frontend-ui-architecture, next-best-practices, react-best-practices |
| client | trace | `src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/SpecsRead/` (новий), `.../TraceBody/TraceBody.tsx` | frontend-ui-architecture |

## 6. Контракти
- `@devdigest/shared` — новий `contracts/project-context.ts` (обидві копії, `export *` в `index.ts`):
  - `ContextDocPath = z.string()`: min 1, max 1024; refine — без `\0` і `\`; не починається з `/` і не має вигляду `X:`; жоден сегмент за `/` не дорівнює `..`; закінчується на `.md`. Ці правила закривають AC-9.
  - `ContextFileQuery = { path: ContextDocPath }`
  - `ContextAttachmentTarget = z.enum(['agent','skill'])`
  - `ContextAttachmentInput = { path: ContextDocPath, target: ContextAttachmentTarget, target_id: z.string().uuid() }` — для PUT body і DELETE querystring.
  - `ContextFile = { path, size: int, used_by_agents: int }`
  - `ContextMissingDoc = { path, agents: {id,name}[], skills: {id,name}[] }`
  - `ProjectContextListing = { clone_available: bool, truncated: bool, files: ContextFile[], missing: ContextMissingDoc[] }`
  - `ContextDocAgent = { id, name, attached: bool, via_skills: string[], context_tokens: int, strategy: enum('single-pass','map-reduce','auto') }`
  - `ContextDocSkill = { id, name, enabled: bool, attached: bool }`
  - `ProjectContextDoc = { path, size, tokens, text, used_by_agents, agents: ContextDocAgent[], skills: ContextDocSkill[] }`
- `contracts/trace.ts` (обидві копії):
  - `ContextSkipReason = z.enum(['missing','clone_unavailable','too_large','unreadable','empty','budget'])`
  - `ProjectContextTrace = { included: {path, tokens:int}[], total_tokens:int, skipped: {path, reason: ContextSkipReason}[] }`
  - `RunTrace.project_context: ProjectContextTrace.nullish()`
  - `specs_read` лишається масивом включених шляхів у порядку prompt.
- `contracts/platform.ts`: видалити `SpecFile`, `IndexStatus` (крок 18).
- `adapters.ts` `GitClient`: метод `readFileBytes(repo: RepoRef, path: string, opts: { maxBytes: number }): Promise<{ size: number; bytes: Uint8Array | null } | null>`. Семантика:
  - `null` — файлу немає, шлях виходить за межі клону або це не звичайний файл;
  - `bytes: null` — `size > maxBytes`;
  - кидає `ExternalServiceError('Repository clone is not available')`, коли кореня клону немає; повідомлення без шляхів.
- API (модуль `project-context`):
  - `GET /repos/:id/context` → `ProjectContextListing`; 404, 429; rate limit 30/min.
  - `GET /repos/:id/context/file?path=` → `ProjectContextDoc`; 404 `context_doc_not_found`, 422 `validation_error` | `context_doc_too_large` (`details: { size }`) | `context_doc_unreadable`, 429; 30/min.
  - `PUT /repos/:id/context/attachments` body `ContextAttachmentInput` → 204; 404 (`not_found` для repo/agent/skill, `context_doc_not_found`), 422 (`validation_error`, `context_doc_too_large`), 429; 60/min.
  - `DELETE /repos/:id/context/attachments?path=&target=&target_id=` → 204 (також для шляху, якого вже немає в клоні); 404 для repo/target; 422; 60/min.
- DB: таблиця `context_attachments` (export `contextAttachments` у `src/db/schema/context.ts`):
  - колонки: `id uuid pk default random`, `workspace_id uuid not null → workspaces on delete cascade`, `repo_id uuid not null → repos cascade`, `path text not null`, `agent_id uuid null → agents cascade`, `skill_id uuid null → skills cascade`, `created_at` (`now()` з `_shared`);
  - `CHECK (num_nonnulls(agent_id, skill_id) = 1)`;
  - partial unique index: `(repo_id, path, agent_id) WHERE agent_id IS NOT NULL` і `(repo_id, path, skill_id) WHERE skill_id IS NOT NULL`;
  - btree-індекси на `agent_id` і `skill_id` (FK);
  - міграція через `pnpm db:generate`.
- UI:
  - маршрут `/repos/[repoId]/context?doc=<path>`; nav key `context`, `gKey: "c"`;
  - компоненти: `ProjectContextView`, `ContextFileTree`, `MissingDocsGroup`, `DocPreview`, `AttachTabs`, `SpecsRead`;
  - namespace `context` (переписаний), `runs.trace.specs.*` (нові).

## 7. Кроки

### Крок 1. Контракти project context і trace
- Тип: CONTRACT
- Модуль / файли: `server/src/vendor/shared/contracts/project-context.ts` (новий), `client/src/vendor/shared/contracts/project-context.ts` (новий), `{server,client}/src/vendor/shared/contracts/trace.ts`, `{server,client}/src/vendor/shared/index.ts`
- Вимоги: S13 AC-9, AC-36, AC-38, NFR-6; S14 NFR-4
- Що зробити: додати схеми з розділу 6. Обидві копії `project-context.ts` мають бути ідентичні; у `trace.ts` додати лише нові схеми й поле `project_context` (наявний дрейф коментарів не чіпати). У `index.ts` додати `export * from './contracts/project-context.js'` і рядок у JSDoc-переліку.
- Скіл → правило: zod → Schema Definition / Refinements (refine з повідомленням); onion-architecture → OA-D2 (контракти лише в shared, shared залежить тільки від zod)
- Перевірка:
  - `diff server/src/vendor/shared/contracts/project-context.ts client/src/vendor/shared/contracts/project-context.ts` → порожньо; `diff` для `trace.ts` → лише наявні рядки коментарів 44–47;
  - `scripts/check.sh server fast` → OK; `scripts/check.sh reviewer-core fast` → OK; `scripts/check.sh client fast` → OK;
  - `cd mcp && npm run typecheck` → OK;
  - `pnpm build` у копії `client/` у scratchpad (`client/INSIGHTS.md` § What Works) → OK.
- Залежить від: —

### Крок 2. Engine: документи з path-міткою
- Тип: ENGINE
- Модуль / файли: `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts`, `reviewer-core/src/index.ts`
- Вимоги: S13 AC-26, AC-34, NFR-4, NFR-7
- Що зробити:
  - У `prompt.ts` додати й експортувати тип `ContextDoc = { path: string; text: string }`. `PromptParts.specs` і `ReviewInput.specs` міняють тип на `ContextDoc[]`; JSDoc оновити.
  - Додати експортовану чисту `escapeUntrustedLabel(s)`: `&`→`&amp;`, `"`→`&quot;`, `<`→`&lt;`, `>`→`&gt;`, керівні символи `[\u0000-\u001f\u007f]` → `?`.
  - `specsBlock` = `parts.specs.map(d => wrapUntrusted(\`project-context:${escapeUntrustedLabel(d.path)}\`, d.text)).join('\n\n')`. Заголовок `## Project context`, позиція секції та omit при порожньому масиві не змінюються.
  - Експортувати `type ContextDoc` і `escapeUntrustedLabel` з `src/index.ts`; також реекспорт типу в `server/src/platform/prompt.ts` не потрібен.
- Скіл → правило: onion-architecture → OA-L3 (engine чистий, без server); `reviewer-core/CLAUDE.md` «All untrusted content … wrapped with `wrapUntrusted()`»; security → A05 Injection (екранування атрибута)
- Перевірка: `scripts/check.sh reviewer-core fast` → OK; `cd server && pnpm typecheck` → OK
- Залежить від: —

### Крок 3. Оновити серверні тести prompt під новий тип `specs`
- Тип: TEST-UPDATE
- Модуль / файли: `server/test/prompt-structured.test.ts`, `server/test/prompt-callers.test.ts`
- Вимоги: S13 AC-26 (зміна поведінки кроку 2)
- Що зробити: замінити `specs: ['# Security baseline\n…']` на `specs: [{ path: 'docs/security-baseline.md', text: '# Security baseline\n…' }]`. Якщо `prompt-callers.test.ts` порівнює точний текст секції, оновити очікуване значення на `source="project-context:docs/security-baseline.md"`. Інших assertions не міняти.
- Скіл → правило: onion-architecture → OA-T1
- Перевірка: `cd server && pnpm exec vitest run test/prompt-structured.test.ts test/prompt-callers.test.ts` → зелено (typecheck тест-файлів не покриває, `server/INSIGHTS.md`)
- Залежить від: 2

### Крок 4. Таблиця `context_attachments`
- Тип: DB
- Модуль / файли: `server/src/db/schema/context.ts`, `server/src/db/schema.ts` (import + ключ у `schema`), `server/src/db/migrations/<generated>.sql` + `meta/`
- Вимоги: S13 AC-14, AC-15, AC-19, AC-20, AC-21
- Що зробити: оголосити `contextAttachments` за розділом 6. `check()`, partial `uniqueIndex(...).on(...).where(sql\`… is not null\`)` та `index()` на FK — засобами `drizzle-orm/pg-core`. Таблиця без версій, без змін у `agents`/`skills`. Потім `pnpm db:generate`. `db:migrate` на dev-DB не запускати.
- Скіл → правило: postgresql-table-design → «FK indexes: add them», «Unique + NULLs»; drizzle-orm-patterns → FK через arrow functions, `.where` для partial index
- Перевірка: `cd server && pnpm db:generate` → один новий SQL-файл з `CREATE TABLE "context_attachments"`, CHECK і 4 індексами; `scripts/check.sh server fast` → OK
- Залежить від: —

### Крок 5. Порт `readFileBytes` + адаптер + mock
- Тип: ADAPTER
- Модуль / файли: `server/src/vendor/shared/adapters.ts`, `client/src/vendor/shared/adapters.ts` (лише метод у `GitClient`), `server/src/adapters/git/simple-git.ts`, `server/src/adapters/mocks.ts`
- Вимоги: S13 AC-11, AC-12, AC-27, AC-28, AC-29, AC-30, AC-42, NFR-5, NFR-9
- Що зробити:
  - `SimpleGitClient.readFileBytes`: `realpath` кореня; якщо його немає → `ExternalServiceError('Repository clone is not available')`.
  - Далі `realpath(resolve(root, path))` з перевіркою containment, як у `readFile`. Escape, відсутній або не звичайний файл → `null`. `stat`: якщо `size > maxBytes` → `{ size, bytes: null }`, інакше `{ size, bytes: await readFile(target) }` (без кодування). Помилки без абсолютних шляхів.
  - `MockGitClient`: нові опції `cloneMissing?: boolean` (тоді `listFiles` і `readFileBytes` кидають `ExternalServiceError`) і `binaryFiles?: Record<string, Uint8Array>`. `readFileBytes` читає з `binaryFiles`, інакше з `files` (через `Buffer.from(text)`), інакше повертає `null`.
  - `listFiles` у mock також віддає `binaryFiles`. `globToRegExp` вчиться розуміти `**/` як «нуль або більше тек» (`(?:.*/)?`), як git `:(glob)`.
- Скіл → правило: onion-architecture → OA-P1/OA-P2 (fs лише в адаптері, помилки → `ExternalServiceError`), OA-P3 (fake у `mocks.ts`); security → A01 path traversal (containment)
- Перевірка:
  - `diff` блоку `GitClient` двох копій `adapters.ts` → відрізняються лише рядками, які відрізнялися до кроку (новий метод однаковий);
  - `scripts/check.sh server fast` → OK (наявні `test/mock-git-list-files.test.ts`, `test/git-list-files.test.ts` зелені);
  - depcruise (`nvm exec --silent pnpm exec depcruise …`) → без нових порушень.
- Залежить від: 1

### Крок 6. Модуль `project-context`: scaffold + домен
- Тип: API
- Модуль / файли: `node .claude/skills/onion-architecture/scripts/new-module.mjs project-context --table contextAttachments` → `server/src/modules/project-context/{types,constants,helpers,ports,repository,service,routes}.ts`, `server/test/project-context-service.test.ts` (scaffold), getter `projectContext` у `container.ts`, запис у `modules/index.ts`. Цей крок наповнює `types.ts`, `constants.ts`, `helpers.ts`.
- Вимоги: S13 AC-2, AC-3, AC-4, AC-22, AC-23, AC-24, AC-27, AC-29…AC-32, NFR-1
- Що зробити:
  - `constants.ts`: `CONTEXT_DOC_PATTERN = '**/*.md'`, `MAX_LISTED_CONTEXT_FILES = 2_000`, `MAX_CONTEXT_DOC_BYTES = 65_536`, `PROJECT_CONTEXT_TOKEN_BUDGET = 30_000`, `CONTEXT_LIST_RATE_LIMIT = 30`, `CONTEXT_ATTACH_RATE_LIMIT = 60`.
  - `types.ts`: `AttachmentGraph = { attachments: {path, agentId|null, skillId|null}[], agents: {id,name,strategy}[], skills: {id,name,enabled}[], links: {agentId, skillId, order}[] }` (лише repo PR-а), `DocRead = {kind:'missing'} | {kind:'read', size, bytes: Uint8Array|null}`, `ContextSelection = { included: {path,text,tokens}[], totalTokens, skipped: {path, reason}[] }`.
  - `helpers.ts`, лише чисті функції:
    - `sortAndCap(files, max)` — сортування за code units, `truncated`;
    - `usedByAgents(graph): Map<path, number>` — direct ∪ через linked skills з `enabled`; `enabled` агента ігнорується;
    - `missingDocs(graph, listedPaths: Set)`;
    - `candidatesForAgent(graph, agentId): string[]` — direct за шляхом, потім enabled skills за `order`, кожен зі своїми документами за шляхом; дедуплікація;
    - `decodeUtf8Strict(bytes): string | null` — `new TextDecoder('utf-8', { fatal: true })`;
    - `selectProjectContext(candidates, reads: Map<path, DocRead>, { maxBytes, budget, countTokens }): ContextSelection` — порядок перевірок: missing → too_large → unreadable → empty (`trim()`) → budget (пропустити й перейти до наступного);
    - `viaSkillsFor(graph, agentId, path): string[]`.
  - Видалити scaffold-TODO з `ports`/`repository`/`service`/`routes` лише в тій мірі, щоб модуль компілювався: наповнення — кроки 7–9.
- Скіл → правило: onion-architecture → OA-L2, OA-D1 (`countTokens` і ліміти приходять параметрами)
- Перевірка: `scripts/check.sh server fast server/src/modules/project-context/helpers.ts` → OK; depcruise → без нових порушень
- Залежить від: 1, 4

### Крок 7. Repository + ports
- Тип: API
- Модуль / файли: `server/src/modules/project-context/ports.ts`, `server/src/modules/project-context/repository.ts`
- Вимоги: S13 AC-13…AC-15, AC-18, AC-20, AC-21, AC-22
- Що зробити:
  - `ports.ts`:
    - `RepoLookup` (структурно як у conventions, `repoCoords`);
    - `ContextFileSource` (`listFiles`, `readFileBytes` — структурно з `GitClient`);
    - `TokenCounter { count(text): number }`;
    - `ProjectContextStore` з методами `attachmentGraph(workspaceId, repoId)`, `targetExists(workspaceId, target, id)`, `attach(row)`, `detach(row)`.
  - `repository.ts implements ProjectContextStore`:
    - `attachmentGraph` — 4 запити, лише читання: `context_attachments` з `repo_id`; `agents` і `skills` з `workspace_id`; `agent_skills` агентів workspace;
    - `attach` — `insert … onConflictDoNothing()`;
    - `detach` — `delete where repo_id, path, agent_id|skill_id`;
    - row→DTO маппер поруч із repository.
- Скіл → правило: onion-architecture → OA-R1, OA-R2, OA-R4, OA-B1 (лише читає `agents`/`skills`/`agent_skills`, як `skills/repository.ts` `agentUses`; пише лише свою таблицю), OA-D2 (без `*Row` назовні); drizzle-orm-patterns → upsert / `onConflictDoNothing`
- Перевірка: `scripts/check.sh server fast` → OK; depcruise → без нових порушень
- Залежить від: 6

### Крок 8. Service + wiring
- Тип: API
- Модуль / файли: `server/src/modules/project-context/service.ts`, `server/src/platform/container.ts` (getter `projectContext`)
- Вимоги: S13 AC-1…AC-8, AC-10…AC-17, AC-19, AC-22, AC-23, AC-25, AC-27…AC-32, AC-41, AC-42, NFR-1…NFR-3, NFR-5
- Що зробити: `ProjectContextService(deps: { repos, store, files, tokenizer, log })` з use cases:
  - `list(ws, repoId)`:
    - `repoCoords` → `files.listFiles(ref, [CONTEXT_DOC_PATTERN])`; якщо кинуто → `{clone_available:false, truncated:false, files:[], missing:[]}` + `log.warn({repoId})`;
    - `missing` за повним списком; `sortAndCap`; `used_by_agents` з графа;
    - жодного виклику `tokenizer`.
  - `readDoc(ws, repoId, path)`:
    - `repoCoords`; `listFiles(ref, [path])` з точним `===` збігом (інакше або коли клону немає → `AppError('context_doc_not_found', …, 404)`);
    - `readFileBytes` з `MAX_CONTEXT_DOC_BYTES`: `bytes:null` → `AppError('context_doc_too_large', …, 422, { size })`; `null` → 404 `context_doc_not_found`; decode `null` → `AppError('context_doc_unreadable', …, 422)`;
    - `tokens` — `tokenizer.count(text)`;
    - для `agents[].context_tokens` прочитати кожен шлях з `attachments` графа один раз і застосувати `selectProjectContext(candidatesForAgent(...))`.
  - `attach(ws, repoId, input)`:
    - `repoCoords`; `targetExists` (інакше `NotFoundError`); перевірка шляху в listing через точний `listFiles` (404 `context_doc_not_found`);
    - `bytes > MAX_CONTEXT_DOC_BYTES` за `size` з listing → 422 `context_doc_too_large`;
    - `store.attach` (один запис, без uow).
  - `detach(ws, repoId, input)`: `repoCoords`, `targetExists`, `store.detach`; listing не перевіряється (AC-18).
  - `collectForRun({ workspaceId, repo: {id, owner, name}, agentId, runId }): Promise<ContextSelection>`:
    - граф → кандидати; якщо їх немає, повернути порожній результат без I/O;
    - інакше `readFileBytes` для кожного; `ExternalServiceError` на будь-якому → усі кандидати `clone_unavailable`;
    - `selectProjectContext`; для кожного skipped — `log.warn({ runId, path, reason }, 'project context: document skipped')`.
  - Wiring: getter `projectContext` у `container.ts` з `repos: this.pulls, store: new ProjectContextRepository(this.db), files: this.git, tokenizer: this.tokenizer, log: this.log`.
- Скіл → правило: onion-architecture → OA-A1, OA-A2 (deps), OA-A4 (`AppError`), OA-C1; security → A01 (workspace scoping, читаються лише шляхи з listing)
- Перевірка: `scripts/check.sh server fast` → OK (scaffold-тест можна адаптувати під нові deps — це тест, створений кроком 6); depcruise → без нових порушень
- Залежить від: 5, 7

### Крок 9. Routes
- Тип: API
- Модуль / файли: `server/src/modules/project-context/routes.ts`, `server/src/modules/index.ts` (уже додано scaffold-ом — перевірити)
- Вимоги: S13 AC-1, AC-6, AC-9, AC-13, AC-14, AC-18, AC-43, AC-44
- Що зробити:
  - 4 маршрути з розділу 6: `params: IdParams` (`_shared/schemas.ts`), `querystring: ContextFileQuery` / `ContextAttachmentInput`, `body: ContextAttachmentInput` (лише PUT);
  - `response: {200: ProjectContextListing | ProjectContextDoc}`;
  - `config.rateLimit` `{ max: 30 | 60, timeWindow: '1 minute' }` із констант;
  - `getContext` → один виклик service; PUT/DELETE → `reply.status(204).send()`.
- Скіл → правило: onion-architecture → OA-F1, OA-F4; fastify-best-practices → schema-first routes
- Перевірка: `scripts/check.sh server fast` → OK (`test/routes-smoke.test.ts` зелений); depcruise → без нових порушень
- Залежить від: 8

### Крок 10. Run executor: project context у prompt, trace і log
- Тип: API
- Модуль / файли: `server/src/modules/reviews/run-executor.ts`, `server/src/modules/reviews/helpers.ts`
- Вимоги: S13 AC-22, AC-25, AC-28, AC-33…AC-40, AC-42, NFR-2, NFR-3, NFR-7, NFR-8
- Що зробити:
  - `helpers.ts`: чиста `projectContextLogLines(sel): string[]` → `Project context: <N> doc(s) (<T> tokens): <p>, <p>` (лише коли є included; T через `toLocaleString('en-US')`, як у `loadSkills`) + по рядку `Skipped project context <path> — <reason>`.
  - `runOneAgent`: після `loadSkills`, незалежно від `repoIntelOn`, викликати `this.container.projectContext.collectForRun({ workspaceId, repo: { id: repo.id, owner: repo.owner, name: repo.name }, agentId: agent.id, runId })`. Виклик у `try/catch`: на неочікувану помилку — `runLog.info('Project context unavailable — …')` і порожній результат.
  - Кожен рядок `projectContextLogLines` → `runLog.info`.
  - Якщо є included — передати `specs: sel.included.map(({path, text}) => ({ path, text }))` у `reviewPullRequest`, інакше поле не передавати.
  - У trace: `specs_read: sel.included.map(d => d.path)`; `project_context` = `{ included: [{path, tokens}], total_tokens, skipped }`, коли були кандидати, інакше `null`.
  - `traceFromBuffer` не змінювати.
- Скіл → правило: onion-architecture → OA-B1 (доступ через facade `container.projectContext`), OA-D1 (форматування в domain helper)
- Перевірка: `scripts/check.sh server fast` → OK; `scripts/check.sh server full --it` → OK (наявний `test/reviews.it.test.ts` зелений); depcruise → без нових порушень
- Залежить від: 2, 8

### Крок 11. Client data hooks
- Тип: UI-DATA
- Модуль / файли: `client/src/lib/hooks/project-context.ts` (новий), `client/src/lib/hooks/core.ts`, `client/src/lib/types.ts`, `client/src/lib/hooks/index.ts` (лише коментар)
- Вимоги: S14 AC-5, AC-6, AC-13, AC-15, AC-25…AC-28, AC-33, NFR-2
- Що зробити:
  - `projectContextKeys = { all: ['project-context'], list: (repoId) => [..., repoId, 'list'], doc: (repoId, path) => [..., repoId, 'doc', path] }`.
  - Запити:
    - `useProjectContext(repoId)` — `enabled: !!repoId && repoId !== '_'`;
    - `useProjectContextDoc(repoId, path)` — `api.get` з `encodeURIComponent(path)`, `retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2`.
  - `useSetContextAttachment(repoId)`:
    - `mutationFn({ path, target, targetId, attached })` → `api.put('/repos/:id/context/attachments', body)` або `api.del` з querystring (`URLSearchParams`);
    - `onMutate`: `cancelQueries` + `setQueryData` для doc (`attached` у відповідному agent/skill) + snapshot;
    - `onError`: rollback; `onSettled`: invalidate `doc` і `list`.
  - `useDetachMissingDoc(repoId)`: одна мутація, яка шле DELETE для кожного agent і skill missing-запису (`Promise.all`); `onSettled` invalidate `list`.
  - З `core.ts` видалити `useContextFiles`, `useReindexContext` та імпорти `SpecFile`/`IndexStatus`; з `types.ts` видалити реекспорт `SpecFile`, `IndexStatus`.
  - Типи — лише `import type` з `@devdigest/shared`.
- Скіл → правило: frontend-ui-architecture → FUA-D1, D2, D3, C5; client INSIGHTS «import type»
- Перевірка: `scripts/check.sh client fast` → OK; `nvm exec --silent pnpm arch` у `client/` → без нових порушень
- Залежить від: 1, 9

### Крок 12. i18n
- Тип: I18N
- Модуль / файли: `client/messages/en/context.json` (переписати), `client/messages/en/runs.json`
- Вимоги: S14 AC-3…AC-9, AC-12…AC-23, AC-28…AC-32, AC-34, AC-35, NFR-9, NFR-10
- Що зробити:
  - У `context.json` видалити `chunks`, `reindex`, `indexing`, `resync`, `resyncing`, `indexStatus`, `mode.*`, `editor.*`, `empty.body` з `.devdigest/specs/`.
  - Додати:
    - `title`, `refresh`, `retry`, `filterPlaceholder`;
    - `loadError: "Couldn’t load project context"`;
    - `noClone.{title: "Clone not available", body: <Refresh/Resync hint>}`;
    - `empty.{title: "No Markdown files in this repo", body: "Commit docs to the default branch, then Refresh"}`;
    - `truncated: "Showing the first 2,000 Markdown files"`;
    - `footer: "{count, plural, one {# Markdown file} other {# Markdown files}}"`;
    - `sizeKb: "{kb, number} KB"`;
    - `missing.{title: "Missing ({count})", detach, attachedTo}`;
    - `doc.{tokens: "≈ {tokens, number} tokens per prompt", usedBy: plural "Used by # agent(s)", gone: "This file no longer exists", tooLarge: "Too large to attach (over 64 KB)", unreadable: "Can’t read this file (not UTF-8)", loadError}`;
    - `tabs.{agents: "Agents ({count})", skills: "Skills ({count})"}`;
    - `agent.{via: "via {skill}", tokens: "≈ {tokens, number} tokens", perFile: "× per file", perFileHint}`;
    - `skill.disabled: "disabled — not sent"`;
    - `attachLabel: "Attach {path} to {target}"`, `attachError`.
  - У `runs.json` додати `trace.specs.{docTokens: "{tokens, number} tokens", total: "Total {tokens, number} tokens", skipped: "skipped — {reason}", reason.{missing, clone_unavailable, too_large, unreadable, empty, budget}}`.
  - Locale лише `en`.
- Скіл → правило: frontend-ui-architecture → FUA-S3
- Перевірка: `cd client && pnpm test` → зелено (JSON валідний)
- Залежить від: —

### Крок 13. Nav-пункт, shortcut і accessible name в Toggle
- Тип: UI
- Модуль / файли: `client/src/vendor/ui/nav.ts`, `client/src/vendor/ui/primitives/Toggle.tsx`
- Вимоги: S14 AC-1, AC-2, NFR-7
- Що зробити:
  - У `NAV` WORKSPACE після `pulls` додати `{ key: "context", label: "Project Context", icon: "FileText", href: "/repos/:repoId/context", gKey: "c" }`; у `SHORTCUTS` — `{ keys: "g c", label: "Go to Project Context", group: "Navigation" }`.
  - `Toggle` отримує опційні `label?: string` → `aria-label` і `disabled?: boolean`; рендер без них не змінюється.
  - `activeKeyFor` уже повертає `"context"`, а `shell.nav.context` уже є.
- Скіл → правило: frontend-ui-architecture → FUA-I5 (свідома зміна vendor: nav-реєстр живе там; README primitive → doc-writer); react-best-practices → component API
- Перевірка: `scripts/check.sh client fast` → OK; `nvm exec --silent pnpm arch` → без нових порушень
- Залежить від: —

### Крок 14. Маршрут і оболонка `ProjectContextView`
- Тип: UI
- Модуль / файли: `client/src/app/repos/[repoId]/context/page.tsx` (новий), `.../context/_components/ProjectContextView/{ProjectContextView.tsx, index.ts, constants.ts, helpers.ts}` (нові)
- Вимоги: S14 AC-3…AC-9, AC-13, AC-16
- Що зробити:
  - `page.tsx` — async Server Component: `await params` → `<Suspense><ProjectContextView repoId={repoId} /></Suspense>`, ≤ ~20 рядків.
  - `ProjectContextView` (`"use client"`) рендерить `AppShell` з crumb і обирає стан:
    - `repoId === "_"` або `useRepoNotFound` → `RepoNotFound`;
    - loading → `Skeleton` × `SKELETON_ROWS`;
    - error → `ErrorState` з `loadError` + Retry (`refetch`);
    - `!clone_available` → `EmptyState noClone`;
    - `files.length === 0 && missing.length === 0` → `EmptyState empty`;
    - інакше двопанельний layout: зліва Refresh (refetch listing і doc, без clone sync), `truncated`-банер, filter input, `ContextFileTree`, `MissingDocsGroup`, footer; справа `DocPreview`.
  - Обраний документ живе в `?doc=` (`useSearchParams` + `router.replace`).
  - `constants.ts`: `SKELETON_ROWS`, `DOC_PARAM = "doc"`. `helpers.ts`: `toKb(bytes)` (1 знак після коми), `docErrorKind(err): 'gone'|'tooLarge'|'unreadable'|'error'` за `ApiError.status/code`.
  - Tailwind-токени, без `styles.ts`.
- Скіл → правило: frontend-ui-architecture → FUA-P1, P2, N1, D5 (стан у URL), S1, S2, S3; next-best-practices → async params
- Перевірка: `scripts/check.sh client fast` → OK; `nvm exec --silent pnpm arch` → без нових порушень
- Залежить від: 11, 12

### Крок 15. Дерево файлів і група Missing
- Тип: UI
- Модуль / файли: `.../ProjectContextView/_components/ContextFileTree/{ContextFileTree.tsx, index.ts, helpers.ts}`, `.../ProjectContextView/_components/MissingDocsGroup/{MissingDocsGroup.tsx, index.ts}` (нові); підключення в `ProjectContextView.tsx`
- Вимоги: S14 AC-10, AC-11, AC-12, AC-14, AC-15, AC-39, NFR-1, NFR-7, NFR-8
- Що зробити:
  - `helpers.ts` (чисті): `filterFiles(files, q)` (case-insensitive `includes` по повному шляху) і `buildTree(files)` → впорядковані вузли тек/файлів (теки розгорнуті, A-7).
  - Фільтр через `useDeferredValue`.
  - Рядок файлу — `<button>` з `aria-current="true"` для обраного, `truncate` + `title={path}`, назва й `sizeKb`; видимий focus через токен-класи.
  - `MissingDocsGroup`: заголовок `missing.title`; кожен шлях текстом (plain text) з іменами агентів і skills та кнопкою Detach → `useDetachMissingDoc`.
  - Шляхи всюди рендеряться як текст, без `dangerouslySetInnerHTML`.
- Скіл → правило: frontend-ui-architecture → FUA-C2 (чисті helpers), P4, P5; react-best-practices → Derive, Don't Store
- Перевірка: `scripts/check.sh client fast` → OK; `nvm exec --silent pnpm arch` → без нових порушень
- Залежить від: 14

### Крок 16. Прев'ю документа і вкладки attach
- Тип: UI
- Модуль / файли: `.../ProjectContextView/_components/DocPreview/{DocPreview.tsx, index.ts}`, `.../ProjectContextView/_components/AttachTabs/{AttachTabs.tsx, index.ts, helpers.ts}` (нові)
- Вимоги: S14 AC-17…AC-33, AC-38, AC-39, NFR-2, NFR-3, NFR-7, NFR-8, NFR-10
- Що зробити:
  - `DocPreview` (`useProjectContextDoc`):
    - шапка: шлях (text), `doc.tokens`, `doc.usedBy`;
    - тіло: `<Markdown>{text}</Markdown>` без додаткових режимів (немає Edit, New file, New folder, Upload і coverage ring);
    - помилки за `docErrorKind`: `gone` + кнопка Refresh, `tooLarge`, `unreadable` — без `AttachTabs`.
  - `AttachTabs`:
    - локальний стан вкладки; `helpers.ts`: `countAttached(agents|skills)`;
    - рядок агента: назва, `agent.via` для кожного з `via_skills`, `agent.tokens` (`context_tokens`), `agent.perFile` з `title=perFileHint`, коли `strategy` ∈ {`map-reduce`, `auto`}; `Toggle on={attached} label={attachLabel}`;
    - рядок skill: назва, `skill.disabled` текстом, коли `!enabled`, і Toggle;
    - toggle → `useSetContextAttachment().mutate(..., { onError: () => toast(t('attachError'), 'error') })`;
    - optimistic-стан і reload дають хуки кроку 11.
- Скіл → правило: frontend-ui-architecture → FUA-D3 (без `useQueryClient` у компонентах), S3; security → XSS (лише `Markdown` primitive)
- Перевірка: `scripts/check.sh client fast` → OK; `nvm exec --silent pnpm arch` → без нових порушень
- Залежить від: 13, 14

### Крок 17. Trace: «Specs read» з токенами і skipped
- Тип: UI
- Модуль / файли: `.../RunTraceDrawer/_components/SpecsRead/{SpecsRead.tsx, index.ts, helpers.ts}` (нові), `.../RunTraceDrawer/_components/TraceBody/TraceBody.tsx`
- Вимоги: S14 AC-34…AC-37, AC-39, NFR-4, NFR-8
- Що зробити:
  - `helpers.ts`: чиста `specsReadView(trace)` → `{ included: {path, tokens|null}[], total|null, skipped: {path, reason}[] }`; без `project_context` — з `specs_read`, де tokens і total = null.
  - `SpecsRead` (Tailwind) рендерить шляхи як `font-mono` text із `trace.specs.docTokens`, рядок `total`, skipped-рядки `trace.specs.skipped` з `reason.<r>` текстом; для порожнього стану — наявний `trace.config.none`.
  - У `TraceBody` замінити вміст `Row specsRead` на `<SpecsRead trace={trace} />`. Блок «Project context (dynamic)» (`prompt_assembly.specs`) лишається як є (AC-36).
- Скіл → правило: frontend-ui-architecture → FUA-P2, C2, S1, S2 (нові частини на Tailwind, legacy `styles.ts` у TraceBody не розширювати)
- Перевірка: `scripts/check.sh client fast` → OK (наявний `RunTraceDrawer.test.tsx` зелений, AC-37); `nvm exec --silent pnpm arch` → без нових порушень
- Залежить від: 1, 12

### Крок 18. Видалити stub `SpecFile` / `IndexStatus`
- Тип: CONTRACT
- Модуль / файли: `{server,client}/src/vendor/shared/contracts/platform.ts`, `{server,client}/src/vendor/shared/index.ts` (JSDoc-рядок)
- Вимоги: S13 Q-1 (рішення P-5); S14 NFR-4
- Що зробити: видалити блок `// ---- Project Context ----` (`SpecFile`, `IndexStatus`) в обох копіях; у JSDoc `index.ts` замінити `SpecFile` на `ProjectContext*`.
- Скіл → правило: zod / onion-architecture → OA-D2
- Перевірка:
  - `diff` двох копій `platform.ts` та `index.ts` → не більше відмінностей, ніж до кроку;
  - `grep -rn "SpecFile\|useContextFiles\|useReindexContext" client/src server/src mcp/src` → лише `repo-intel/types.ts` `IndexStatus` (інший тип) і жодного `SpecFile`;
  - `scripts/check.sh server fast`, `scripts/check.sh client fast`, `cd mcp && npm run typecheck` → OK;
  - `pnpm build` копії client у scratchpad → OK.
- Залежить від: 11

## 8. Тест-план
| Suite | Команда | Коли запускати | Що має покрити |
|---|---|---|---|
| reviewer-core | `scripts/check.sh reviewer-core full` | після кроку 2 і в кінці A | prompt без регресій, label escaping (нові тести — test-writer) |
| server-unit | `scripts/check.sh server fast` / `full` | після кожного server-кроку / в кінці A і B | helpers, service, prompt-тести, smoke, depcruise |
| server-integration | `scripts/check.sh server full --it` | у кінці B (Docker) | міграція, `reviews.it.test.ts`, нові `project-context.it.test.ts` |
| client | `scripts/check.sh client fast` / `full --build` | після кожного client-кроку / в кінці C і D | компоненти, `pnpm arch`, build (у копії) |
| mcp | `cd mcp && npm run typecheck` | після кроків 1, 18 | контракти shared не ламають mcp |

## 9. Передача іншим агентам
| Робота | Агент (multi-agent) | Після кроку | Що передати |
|---|---|---|---|
| Unit reviewer-core: `## Project context` з `source="project-context:<escaped>"` для шляху з `"`, `<`, `>`, `&`, `\n`; кілька документів у порядку; `specs: []`/undefined → user-текст байт-у-байт як без поля | test-writer | 2 | S13 AC-26, AC-34, NFR-4, NFR-7; `reviewer-core/test/prompt.test.ts` |
| Server unit: `project-context` helpers — `sortAndCap`, `usedByAgents` (disabled skill, agent `enabled=false`), `missingDocs` (поза cap), `candidatesForAgent` (порядок, дедуплікація, enabled), `selectProjectContext` (кожна причина, budget пропускає й іде далі), `decodeUtf8Strict` | test-writer | 6 | S13 AC-2, AC-3, AC-4, AC-22, AC-24, AC-27, AC-29…AC-32 |
| Server unit: `ProjectContextService` з in-memory store, `MockGitClient` і fake tokenizer — `list` не викликає tokenizer; `cloneMissing` → `clone_available:false` і в run усі `clone_unavailable`; інший repo не потрапляє в кандидати; warn з `{runId,path,reason}`; немає LLM-залежності | test-writer | 8 | S13 AC-5, AC-22, AC-23, AC-28, AC-41, NFR-1, NFR-2, NFR-3 |
| Server unit: `projectContextLogLines`; `contracts.test.ts` — `RunTrace` з `project_context`, старий trace без поля парситься, `ContextDocPath` відхиляє `''`, `/abs.md`, `a/../b.md`, `x.txt`, `C:x.md`; mock `readFileBytes` і `**/` glob; adapter `readFileBytes` (escape → null, понад ліміт → `bytes:null`, без клону → `ExternalServiceError` без шляху) | test-writer | 5, 10 | S13 AC-9, AC-36, AC-38…AC-40, AC-42, NFR-6, NFR-8 |
| Server it: новий `test/project-context.it.test.ts` — listing (сортування, 2 001 файл → `truncated`, missing, `clone_available:false`), file (200/404/422 ×3), PUT/DELETE (204, ідемпотентність, рівно 1 рядок, detach відсутнього шляху, версії agent/skill не змінились), каскад видалення agent/skill/repo, 404 для чужого workspace, rate limit 30/60 з `nodeEnv: 'development'` | test-writer | 9 | S13 AC-1…AC-21, AC-43, AC-44, NFR-5, NFR-10 |
| Server it: run з прив'язаними документами — prompt містить текст (через mock LLM), `specs_read` і `project_context` у trace, `prompt_assembly.specs` дорівнює відправленому блоку, агент з `repoIntel=false` теж отримує документи, `missing` у trace і log, у trace немає абсолютного шляху | test-writer | 10 | S13 AC-25, AC-33, AC-36…AC-38, AC-42, NFR-3 |
| Client: `ProjectContextView` (усі стани, Retry, Refresh без sync, truncated, footer plural), `ContextFileTree` (фільтр, `title`, `aria-current`), `MissingDocsGroup` (Detach шле DELETE на кожну ціль), `DocPreview` (markdown без raw HTML і з інертним img, 404/too_large/unreadable без вкладок, відсутні Edit/Upload), `AttachTabs` (лічильники, via, tokens, × per file, disabled skill, optimistic → revert + toast, PUT/DELETE, accessible name), `SpecsRead` (новий і старий trace), nav `g c` + пункт меню | test-writer | 14–17 | S14 AC-1…AC-39, NFR-2, NFR-3, NFR-7, NFR-8, NFR-10; `fireEvent`, усі namespace (`context`, `runs`, `common`, `shell`) |
| E2E: новий детерміністичний флоу `e2e/flows/project-context.flow.json` — nav «Project Context» (або `g c`) → сторінка репо без клону → стан «Clone not available»; перевірка `./scripts/e2e.sh` | test-writer | 14 | P-6 (прийнято), S14 AC-1, AC-2, AC-5; правила `e2e/CLAUDE.md` |
| Manual NFR: listing ≤1 с на 2 000 `.md` на локальному клоні (S13 NFR-1); фільтр ≤200 мс з fixture на 2 000 файлів (S14 NFR-1, Q-3) | головна сесія / користувач | 10, 15 | результат вимірювання |
| `server/README.md` (API map, § Review context), `client/README.md` (route map), `reviewer-core/README.md` (тип `specs: ContextDoc[]`, label), `client/src/vendor/ui/README.md` (Toggle `label`/`disabled`), ADR про untrusted project context і polymorphic attachments | doc-writer | після `verified` | розділи 6, 10 плану |
| Code review / security review (path traversal, untrusted у prompt), architecture review, звірка з планом | `/code-review`, `/security-review`, architecture-reviewer, plan-verifier | після test-writer | діапазон комітів фічі |
| `pnpm db:migrate` на dev-DB | користувач | після кроку 4 | — |

## 10. Ризики та архітектурні обмеження
- R-1. Зміна типу `specs` у `reviewer-core` — публічне API (`ReviewInput`). У репо інших споживачів немає (grep по `server/src`, `mcp/src`); серверні тести оновлює крок 3. Альтернатива — нове поле `contextDocs` поряд зі `specs: string[]`; її відкинуто, бо вона лишила б мертвий шлях без path-мітки.
- R-2. `listFiles` робить `stat` для кожного `.md` до обрізання до 2 000. На репо з десятками тисяч `.md` NFR-1 може не виконатися. Manual check у розділі 9; запасний варіант — P-7.
- R-3. `ReviewRunExecutor` — legacy-клас із `container`-lookup (OA-A2). План не мігрує його, а лише додає ще один facade-виклик `container.projectContext` за наявним зразком `container.intent`.
- R-4. `NAV`, `SHORTCUTS` і `Toggle` лежать у `vendor/ui` (FUA-I5). Зміни свідомі й мінімальні (реєстр nav уже там), README primitive оновлює doc-writer.
- R-5. `TraceBody` використовує legacy `styles.ts` (FUA-S2). Нова частина (`SpecsRead`) — на Tailwind; повну міграцію `TraceBody` винесено поза межі, щоб не роздувати diff.
- R-6. Polymorphic attachment (дві nullable FK + CHECK). Partial unique індекси разом з `ON CONFLICT DO NOTHING` без target дають ідемпотентність. Альтернатива — дві таблиці (`context_agent_attachments`, `context_skill_attachments`): простіше FK, але дубльований код.
- R-7. Untrusted-текст документа: у prompt — лише через `wrapUntrusted` (закриття `</untrusted>` уже нейтралізується), у UI — лише `Markdown` primitive. `dangerouslySetInnerHTML` заборонено.
- R-8. `pnpm build` при запущеному `pnpm dev` ламає dev-сервер — збирати копію в scratchpad.

## 11. Поза межами
- P-7 (ліміт у `listFiles`) — лише якщо manual NFR-1 не пройде.
- Стан «Cloning…», per-agent override бюджету, файли `.MD`/`.mdx`, редагування документів, reindex/chunks, MCP-інструменти (S13 NG-1…NG-8, S14 NG-1…NG-5).
- Повна міграція `TraceBody`/`RunTraceDrawer` з `styles.ts` на Tailwind.
- Міграція `ReviewRunExecutor` на `deps` (OA-A2).

## 12. Відкриті питання
- Q-1. P-6 (e2e-флоу) — вирішено: прийнято (2026-12-05).
- Q-2. P-7 — вирішено: після вимірювання manual NFR-1; робити лише якщо не пройде (2026-12-05).

## 13. Припущення
- A-1. Сортування за шляхом — порівняння code units (`a < b`), детерміністичне й незалежне від локалі; збігається з порядком `git ls-files`.
- A-2. `missing` рахується за повним listing до обрізання, тож прив'язаний документ поза першими 2 000 не позначається як missing.
- A-3. `path`: ≤1024 символи; без NUL, `\`, абсолютних і drive-префіксів, без сегмента `..`; закінчення `.md` чутливе до регістру (`.MD` не входить, бо `NG-2` перелічує лише `.md`, а pathspec у git чутливий до регістру).
- A-4. Клон недоступний на `GET …/file` або `PUT …/attachments` → 404 `context_doc_not_found`: шляху немає в поточному listing (AC-10/AC-16).
- A-5. Бюджет і `total_tokens` — сума `tokenizer.count(text)` окремих документів (cl100k, як `skills_tokens`), без токенів обгортки `<untrusted>`. Це ті самі числа, що бачить UI.
- A-6. Окремого стану «cloning» немає: у `repos` немає статусу clone-job (лише `clone_path`), тож читання не дешеве (S13 Q-2).
- A-7. Теки в дереві завжди розгорнуті; навігація — Tab по кнопках файлів.
- A-8. На failed/cancelled run `traceFromBuffer` лишає `specs_read: []` і без `project_context`.
- A-9. Неочікувана помилка `collectForRun` не валить run: рядок у run log, review без project context.
- A-10. Detach для missing-запису — по одному DELETE на кожну ціль із запису; окремого маршруту «detach all» немає.

Пропонований шлях збереження: `docs/plans/2026-12-05-project-context.md`

---
**Для головної сесії (коротко):**
- Spec обидві `approved`, блокуючих уточнень немає. Відкриті питання spec (Q-1/Q-2/Q-3 в обох) вирішено в плані: назви в розділі 6, stub-и видаляються, лише `clone_available`, NFR-1 перевіряється вручну.
- Ключові знахідки в коді:
  - `GitClient.readFile` декодує як `utf8` з втратами (`server/src/adapters/git/simple-git.ts`), тож для AC-12/AC-30 потрібен новий метод порту `readFileBytes` (крок 5);
  - `api.del` у `client/src/lib/api.ts` не надсилає body, тож DELETE приймає параметри в querystring (P-2);
  - `MockGitClient` не розуміє glob `**` (`server/src/adapters/mocks.ts` `globToRegExp`);
  - серверні тести `test/prompt-structured.test.ts` і `test/prompt-callers.test.ts` передають `specs` як рядки (крок 3, TEST-UPDATE).
- Запитати користувача: режим (рекомендовано multi-agent, чанки A 1–5 · B 6–10 · C 11–14 · D 15–18), Q-1 (e2e, P-6), Q-2 (P-7).
