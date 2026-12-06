# Development Plan: Onboarding Generator (M5)
Статус: implemented · Дата: 2026-12-05 · Модулі: server, client, reviewer-core (мінімально), обидві копії `@devdigest/shared`, e2e (лише передача) · Spec: `specs/server/M5-onboarding-generator.md` (SPEC-15, approved, Revision R1), `specs/client/M5-onboarding-generator.md` (SPEC-16, approved, Revision R1) · Режим: multi-agent

Позначення: `S15 AC-n` — SPEC-15 (76 AC), `S16 AC-n` — SPEC-16 (63 AC). Шляхи відносні до кореня репо, команди запускаються з кореня.

## 0. Ревізія плану (рев'ю `05-cross-model-review-fable.md`, рішення `06-review-answers.md`, spec R1, рев'ю `09-cross-model-review-sonnet.md`)
| Знахідка | Що змінено | Де |
|---|---|---|
| X-1 | OpenAI/Anthropic передають per-request `{ maxRetries, timeout, signal }` у `create()` разом із `withRetry({ retries })`. До порту додано `signal`. Q-3/R-1 закрито: рев'ю перевірило `core.d.ts` обох SDK | кроки 3, 5; I-3 |
| X-2 | Герметичні транспортні тести для OpenRouter, OpenAI й Anthropic на локальному HTTP-стабі (500, 429, повільна відповідь, невалідний JSON) перевіряють, що запит рівно 1. Для стаба додано `baseURL` у конструктори адаптерів | кроки 5, T6, T7; R-9 прибрано |
| X-3 | Claim перевіряється на старті job і перед викликом моделі; timeout моделі обмежено рештою 120 s; запізнілий job робить 0 викликів і отримує `discarded` | крок 13; T5, T8; I-3 |
| X-4 | Читаються лише регулярні файли з `walk.rootFiles`; файл, чий realpath має basename `.env`, відкидається; кейс із symlink | крок 8; T2 |
| X-5 | OpenRouter передає per-request опції лише коли задано `transportRetries`, тож intent лишається з дефолтом 90 s | крок 4 |
| X-6 | `getTourSnapshot` читає `repository.tryGetIndexState`, а не `getIndexState` | крок 9; T5 |
| X-7 | Єдиний `info`-лог пишеться у `finally`; `outcome: discarded` тепер у spec (S15 AC-74, AC-75) | крок 13; T5 |
| X-8 | Якщо після claim `enqueue` падає, виконується `finish(failed, [])`, пишеться лог `discarded` і помилка кидається далі | крок 13; T5 |
| X-9 | Точне правило станів «немає репо» і «Repo not found»; для `_` запит вимкнено | крок 20; T12 |
| X-10 | Номер міграції не зашитий («рівно одна нова»); порядок відносно Project Context описано в R-11 | крок 6; R-11 |
| X-11 | e2e за новим S16 AC-58: skeleton, 0 викликів, ідемпотентний прогін, дозволений виняток із read-only | T15; Q-1 |
| X-12 | T8 використовує мок на deferred-promise для двох POST; p95 — м'яка перевірка | T8 |
| X-13 | Дочірні компоненти лежать у `OnboardingTourView/_components/` | кроки 18–20, розділ 5 |
| X-14 | Причини в контракті структуровані (`reason: { … }`), клієнт рендерить їх через `onboarding` | кроки 1, 11, 16, 19; A-5 |
| X-15 | `/models` price-book — не модельний виклик (NFR-4 рахує лише completion-запити). Задокументовано | R-12; doc-writer |
| spec R1 | S15 AC-61/AC-76 (без `index_partial` для `no_files`), AC-74/AC-75 (`discarded`), S16 AC-12/AC-63 (попередження без Resync), AC-58. S16 Q-4 закрито: `no_files` уже приходить у полі `IndexState.reason` (`repository.tryGetIndexState` → `stats.reason`) | кроки 11, 13, 16, 20 |
| S-1 | Перевірку міграції переписано: заборонені лише `DROP TABLE` і `DROP COLUMN`; `ALTER COLUMN "json" DROP NOT NULL` дозволено й очікується | крок 6 |
| S-2 | T15 записано справжнім синтаксисом flow `["find","role","button","click","--name","onboarding tour"]`. Правило e2e-винятку додається і в `e2e/CLAUDE.md`, не лише в README. Залежність від seed без індексу записано явно. Test-writer спершу перевіряє, чи `--name` збігається за підрядком. Однакові accessible names для двох кнопок не робимо, бо це порушило б WCAG 2.5.3 і S16 AC-10; fallback описано в R-13 | T15; Docs; R-13; Q-1; A-18 |
| S-3 | S16 AC-11 реалізовано: helper `onboardingModelLabel(settings)` (override `feature_models.onboarding.model`, інакше дефолт `FEATURE_MODELS`). Порожній стан бере дані з `useSettings()`. T12 перевіряє override, дефолт і стан завантаження | кроки 18, 20; T12; A-17; матриця |
| S-4 | S15 AC-11 і AC-12 реалізовано. Крок 8: факти живуть лише в Postgres. Resync на тому самому SHA тепер **завжди** перезаписує факти: гілка `sha_unchanged` пише, коли `opts.healIncomplete === true` або фактів немає. Нова real-DB suite T16: два індекси з різним вмістом → один рядок із новими фактами; новий `buildApp` (рестарт) читає ті самі факти через facade; Resync на тому самому SHA замінює рядок | крок 8; T16; матриця; розділ 8 |
| S-5 | `recordRepoFacts` отримує інжектований `io = { readFile, realpath }` (дефолт: `readContainedFile`, `fs.realpath`). Через нього T2 рахує читання без мокання ESM. T2 отримує прямий кейс realpath-guard: `rootFiles` штучно містить `.env.example` і `README.md`, які на диску є symlink на `.env` → не читаються | крок 8; T2 |
| S-6 | T6/T7 явно задають `maxRetries: 0` **і** `transportRetries: 0`. Додатковий кейс: невалідний JSON при дефолтному `maxRetries` (2) і `transportRetries: 0` дає 3 запити, тобто repair-цикл керується саме `maxRetries` | T6, T7 |
| S-7 | Крок 9 пояснює, чому не перевикористано `getTopFilesByRank` і `getCriticalPaths`. Stub-и `conventions.it.test.ts:20-29` і `blast.it.test.ts:38` мають каст `as unknown as RepoIntel`, тож новий метод інтерфейсу їх не ламає; змін не потрібно (перевірено) | крок 9 |
| S-8 | Крок 20: View сам обгортає `<AppShell crumb=…>` (зразок `AgentsListView.tsx:28`). `full_name` береться з `useActiveRepo().repos` за `repoId` з URL. Поки `reposLoaded === false`, шапка без назви репо, а картки рендерять шлях без посилання «Open» (`fullName: string|null`) | кроки 16, 19, 20; T12, T13 |
| S-9 | `readmeExcerpt: string|null`: README понад 2 MB (`readContainedFile` → null) дає `null`, і це відповідає AC-8 | крок 8; розділ 6 |

## 1. Мета і Definition of Done
- Мета: repo-intel під час індексації записує факти рівня репо в таблицю `repo_facts`. Новий модуль `onboarding` будує тур із п'яти розділів лише з facade repo-intel: детерміновані списки й діаграма, не більше одного HTTP-запиту до провайдера, skeleton із чесними структурованими причинами. Генерація йде фоновим job, зберігається останній тур. Клієнт отримує сторінку `/repos/:repoId/tour`.
- DoD:
  - [ ] Факти репо, S15 AC-1…AC-12 → кроки 6–8; тести T1, T2, T8, T16.
  - [ ] Маршрути й життєвий цикл, S15 AC-13…AC-29 → кроки 1, 13, 14; тести T5, T8, T9.
  - [ ] Детерміновані розділи, S15 AC-30…AC-42 → кроки 9, 11, 13; тести T3, T5, T8.
  - [ ] Виклик моделі, S15 AC-43…AC-56 → кроки 3–5, 12, 13; тести T4–T7.
  - [ ] Статуси й skeleton, S15 AC-57…AC-69 і AC-76 → кроки 11, 13; тести T3, T5.
  - [ ] Метадані, вартість, лог, S15 AC-70…AC-75 → кроки 1, 9, 13; тести T5, T8, T9.
  - [ ] Навігація, S16 AC-1…AC-6 → кроки 17, 20; тести T10, T12, T15.
  - [ ] Стани сторінки, S16 AC-7…AC-21 і AC-63 → кроки 15, 18, 20; тести T11, T12.
  - [ ] Шапка й причини, S16 AC-22…AC-31 → кроки 18, 20; тест T12.
  - [ ] Копіювання, S16 AC-32…AC-35 → кроки 18–20; тести T12, T14.
  - [ ] Розділи, S16 AC-36…AC-52 → кроки 18, 19; тест T13.
  - [ ] Навігація сторінкою, a11y, i18n, e2e, S16 AC-53…AC-62 → кроки 16, 18–20; тести T12–T15.
  - [ ] NFR: `scripts/check.sh server full --it`, `client full --build`, `reviewer-core full`, `mcp fast` зелені; depcruise і `pnpm arch` без нових порушень.

### Матриця AC → крок → тест (для plan-verifier)
| AC | Кроки | Тести |
|---|---|---|
| S15 AC-1…AC-4, AC-6…AC-9 | 7, 8 | T1 (+T2 для AC-9) |
| S15 AC-5 | 8 | T1, T2 |
| S15 AC-10 | 8 | T2 |
| S15 AC-11 | 6, 8 | T16 (рестарт, real DB) |
| S15 AC-12 | 8 | T16 (re-index і Resync на тому самому SHA, real DB), T2 (гілки пайплайна) |
| S15 AC-13, AC-15, AC-17, AC-29 | 1, 13, 14 | T8 (+T9 для AC-13) |
| S15 AC-14, AC-16 | 13 | T5, T8 |
| S15 AC-18…AC-21 | 11, 13 | T5, T8 |
| S15 AC-22 | 10, 13 | T5, T8 |
| S15 AC-23, AC-24, AC-26, AC-27, AC-28 | 6, 13 | T8 |
| S15 AC-25 | 10, 13 | T5, T8 |
| S15 AC-30 | 9, 13 | T5 |
| S15 AC-31 | 9, 11 | T8 |
| S15 AC-32…AC-37, AC-39, AC-40 | 11 | T3 |
| S15 AC-38, AC-41 | 1, 11 | T9, T3 |
| S15 AC-42 | 13 | T5 |
| S15 AC-43 | 5, 13 | T5, T8 |
| S15 AC-44 | 3, 4, 5, 13 | T5, T6, T7 |
| S15 AC-45 | 4, 12 | T4 |
| S15 AC-46…AC-54 | 10, 12 | T4 |
| S15 AC-55 | 4, 5, 12 | T4, T5, T6, T7 |
| S15 AC-56 | 12, 13 | T5 |
| S15 AC-57…AC-64, AC-66 | 9, 11, 13 | T5, T3 |
| S15 AC-65 | 8, 11 | T5, T8 |
| S15 AC-67…AC-69 | 11 | T3 |
| S15 AC-70 | 9, 13 | T5, T8 |
| S15 AC-71 | 1, 13 | T9 |
| S15 AC-72…AC-74 | 13 | T5 |
| S15 AC-75 | 13 | T5, T8 |
| S15 AC-76 | 11 | T3, T5 |
| S16 AC-1…AC-4 | 17 | T10 |
| S16 AC-5…AC-10, AC-12…AC-15, AC-19…AC-21, AC-24…AC-31, AC-35, AC-62, AC-63 | 16, 20 | T12 (+T15 для AC-6) |
| S16 AC-11 | 16, 18, 20 | T12 (override, дефолт, завантаження settings) |
| S16 AC-16…AC-18 | 15 | T11 (+T15 для AC-16) |
| S16 AC-22, AC-23 | 18, 20 | T12 |
| S16 AC-32 | 19, 20 | T12, T14 |
| S16 AC-33, AC-34, AC-52…AC-57 | 18 | T14 |
| S16 AC-36…AC-51, AC-59 | 19 | T13 |
| S16 AC-58 | 20 | T15 |
| S16 AC-60 | 19, 20 | T12, T13 |
| S16 AC-61 | 16, 19 | T13, T14 |

## 2. Аналіз вимог
| ID | Вимога (≤1 рядок) | Проблема | Як закрито |
|---|---|---|---|
| S15 AC-1…AC-9 | факти рівня репо | lockfile може бути більшим за 2 MB (`readContainedFile` → null) | A-1: існування з `walk.rootFiles` |
| S15 AC-5 | `.env` не читається ніколи | `readContainedFile` іде за symlink усередині клону (X-4) | крок 8: лише регулярні файли з `rootFiles` + відмова за realpath basename `.env` |
| S15 AC-7 | мови | walk рахує лише `SUPPORTED_EXT` | крок 7: окремий підрахунок усіх розширень; A-2 |
| S15 AC-8 | README ≤ 4 096 байт | README > 2 MB → `readContainedFile` null (S-9) | `readmeExcerpt: null`, допустимо за AC-8 |
| S15 AC-10 | статус індексу не змінюється | старі stub-и пайплайн-тестів без нових методів | крок 8: окрема таблиця + `try/catch` |
| S15 AC-11, AC-12 | факти переживають рестарт і замінюються | incremental перезаписує `stats`; Resync на тому самому SHA нічого не пише (S-4) | P-4, крок 8: Resync завжди перезаписує; T16 на real DB |
| S15 AC-16, NFR-9 | одна генерація на репо | черга JobRunner спільна; job після timeout + новий claim (X-3) | P-3 + крок 13: повторна перевірка claim, timeout моделі ≤ решти 120 s |
| S15 AC-22 | 120 s → `generation_timeout` | рестарт втрачає чергу | P-8: timeout виводиться під час читання; `finish` умовний |
| S15 AC-35 | entry points | spec Q-2 залишила визначення planner'у | A-4 |
| S15 AC-36 / S16 AC-61 | фактична причина / тексти лише з i18n | англійський текст сервера (X-14) | структурована `reason` у контракті, текст на клієнті |
| S15 AC-39 | ключі env | формат | A-6 |
| S15 AC-41 | порядок розділів | — | A-7 |
| S15 AC-43, AC-44 | ≤1 запит, 60 s | HTTP-повтори SDK і `withRetry`, повтор у JobRunner (X-1) | P-1, кроки 3–5, 13 |
| S15 AC-46, AC-47 | бюджет | список цілей поза таблицею | A-8 |
| S15 AC-55, AC-56 | invalid vs error | помилки нетипізовані | `StructuredOutputError` (крок 4) |
| S15 AC-57…AC-66, AC-76 | матриця статусів | EC-10 у S16 | A-9; AC-76: `state.reason === 'no_files'` не дає `index_partial` |
| S15 AC-58 | `no_index` | `getIndexState` синтезує `degraded` (X-6) | крок 9: `tryGetIndexState` |
| S15 AC-62 | лічильники | `filesIndexed` завищується в incremental | A-10 (поза межами: P-7) |
| S15 AC-63 | «facts exist» | — | A-11 |
| S15 AC-74, AC-75 | один info-лог, `discarded` | — | крок 13 (`finally`) |
| S15 AC-29 | 404 | не-uuid дає 422 | A-12 |
| NFR-4 | ≤1 запит | `/models` price-book (X-15) | R-12: не модельний виклик |
| S15 інші AC, NFR-1…NFR-9 | — | — | OK |
| S16 AC-1 | між Pull Requests і Project Context | пункту `context` ще немає | рішення: `pulls → onboarding-tour → context`; R-5 |
| S16 AC-5, AC-9 | немає репо / 404 | `useRepoNotFound` поглинає 404 (X-9) | A-13, крок 20 |
| S16 AC-11 | модель у порожньому стані | джерело моделі не назване (S-3) | кроки 18, 20: `useSettings()` + дефолт `FEATURE_MODELS`; A-17 |
| S16 AC-12, AC-63 | попередження індексу | Q-4 spec: звідки `no_files` | закрито: `GET /repos/:id/index-state` уже віддає `reason: 'no_files'` (`repository.tryGetIndexState` → `stats.reason`); клієнтський `RepoIntelState.reason` уже є |
| S16 AC-21 | sha7 нового індексу | у відповіді немає поточного SHA | A-14: `index_sha` |
| S16 AC-27, AC-36 | назва репо, посилання «Open» | список репо вантажиться асинхронно (S-8) | крок 20: дані з `useActiveRepo().repos` за URL id; до завантаження посилань немає |
| S16 AC-52 | обрізання посередині | CSS не вміє | A-15 |
| S16 AC-58 | e2e | ідемпотентність, синтаксис локатора (S-2) | T15, Q-1, R-13, A-18 |
| S16 інші AC, NFR-1…NFR-8 | — | — | OK |

### Рекомендації
- P-1. Гарантія ≤1 запиту лежить у порті: `transportRetries` + `signal` і per-request опції в усіх трьох провайдерах; типізований `StructuredOutputError`. Застосовано в кроках 3–5. Альтернатива: окремі інстанси провайдерів з `maxRetries: 0`.
- P-2. Окремий файл `contracts/onboarding.ts`, ідентичний в обох копіях. Застосовано в кроці 1.
- P-3. Атомарний claim одним upsert з `WHERE`. Застосовано в кроці 13.
- P-4. Таблиця `repo_facts` замість `stats`. Застосовано в кроках 6, 8.
- P-7. `потребує окремої задачі`: виправити завищений `filesIndexed` в incremental. Поза межами; тур бере лічильники з `repo_facts`.
- P-8. GET лише читає; timeout виводиться на читанні. Застосовано в кроці 13.
- P-9. Експорт `INJECTION_GUARD` з reviewer-core. Застосовано в кроках 4, 12.

## 3. Режим виконання: multi-agent (обрав користувач)
- Обрано **multi-agent**. Зміна крос-модульна (shared ×2, reviewer-core, server, client, e2e), має CONTRACT, DB, новий модуль, 20 кроків і багато нових тестів. Є недовірений вхід (файли репо, вихід моделі) і гарантія вартості.
- Конвеєр: implementer → plan-verifier (completeness) → test-writer → `/code-review high` + `/security-review` → architecture-reviewer ∥ plan-verifier (final) → doc-writer.
- Частини для implementer. Кожна — окремий запуск і окремий коміт `wip(onboarding-generator): implement steps N–M`:

  | Частина | Кроки | Зміст |
  |---|---|---|
  | A | 1–5 | contract, port, engine, LLM-адаптери |
  | B | 6–9 | DB, факти repo-intel, facade |
  | C | 10–14 | модуль `onboarding` на сервері |
  | D | 15–17 | client: дані, i18n, nav |
  | E | 18–20 | client: сторінка |

  Далі окремі коміти `tests`, `review snapshot`, звіт verifier і fix-раунди. Наприкінці A, C і E запускається `scripts/check.sh <module> full` (`--it` для C, `--build` для E).

## 4. Використаний контекст
- Spec R1 і звіти `.claude/runs/spec-onboarding-generator/{01,02,05,06,07,09}-*.md`. ADR `server/docs/adr/0001` (onion), `0003` (blast читає лише persistent index).
- INSIGHTS, які треба застосувати:
  - `server/INSIGHTS.md`:
    - «`@devdigest/shared` exists twice … diff them» → кроки 1, 3.
    - «only Resync heals … NEVER pass healIncomplete from refresh/poll» → крок 8 лише **читає** `opts.healIncomplete`, щоб на Resync перезаписати факти; хто передає прапорець, не змінюється.
    - «Rate limit is off under NODE_ENV=test» → T8 явно перевіряє одну генерацію.
    - «NEVER combine MockUnitOfWork with a real repository» → T5 з in-memory store.
    - «buildApp reaps running … build the app first» → T8, T16.
    - «typecheck skips server/test» → test-writer звітує про типи тестів.
    - «Blast radius endpoints come only from files that import the symbol» → фікстури T3 задають `file_facts` явно.
  - `client/INSIGHTS.md`:
    - «ALWAYS `import type` from shared» → кроки 15–20.
    - «`pnpm build` while `pnpm dev`» → `--build` у копії в scratchpad.
    - «user-event is not installed → fireEvent».
    - «RunCostBadge reads `common`» → тести передають усі namespace.
    - «Markdown primitive .dd-md».
  - `reviewer-core/INSIGHTS.md`: «ALWAYS pass an explicit maxTokens» → 2500; «INJECTION_GUARD, not text filtering» → P-9.
  - `e2e/CLAUDE.md` (рядки 19–22): «Flows target read-only seeded data» → виняток S16 NFR-6 / AC-58 (T15); правило оновлюється в самому `e2e/CLAUDE.md` (S-2).
- Зразки:
  - `server/src/modules/conventions/` — repo-scoped read model, `RepoLookup`;
  - `server/src/modules/intent/service.ts` — один виклик, лог; stale за моделлю **не** копіювати (S15 AC-26);
  - `server/src/modules/repo-intel/routes.ts` — job handler у плагіні, 202;
  - `server/test/indexer-pipeline.test.ts` — `runFullIndex` по tmpdir-клону;
  - `server/test/repo-intel-symbol-clamp.it.test.ts` — `startPg` + `seed` + справжній `RepoIntelRepository` (для T16);
  - `client/src/lib/hooks/blast.ts`, `client/src/app/agents/page.tsx`;
  - `client/src/app/agents/_components/AgentsListView/AgentsListView.tsx:28` — `<AppShell crumb>` у View.

## 5. Зачеплені модулі та шари
| Модуль | Шар | Файли (існує / новий) | Скіли |
|---|---|---|---|
| shared ×2 | Domain contract | `contracts/onboarding.ts` (новий), `contracts/knowledge.ts`, `index.ts`, `adapters.ts` | zod, OA-D2, FUA-C5 |
| reviewer-core | Engine | `src/llm/structured.ts`, `src/llm/openrouter.ts`, `src/index.ts` | OA-L3 |
| server | Adapters | `src/adapters/llm/{openai,anthropic}.ts`, `src/adapters/mocks.ts`, `src/platform/structured.ts` | OA-P1–P3 |
| server | DB | `src/db/schema/{repo-intel,context}.ts`, `src/db/schema.ts`, нова міграція | drizzle-orm-patterns, postgresql-table-design |
| server | repo-intel | `domain/repo-facts.ts` (новий), `pipeline/repo-facts.ts` (новий), `pipeline/{walk,full,incremental}.ts`, `constants.ts`, `types.ts`, `repository.ts`, `service.ts` | OA-L2, OA-R2, OA-B1; security |
| server | onboarding (новий) | `src/modules/onboarding/{types,constants,helpers,ports,repository,service,routes}.ts`, `domain/{sections,status,prompt,model-output}.ts`, `src/prompts/onboarding.system.md` (переписати), `platform/container.ts`, `modules/index.ts` | onion, fastify-best-practices, zod, security |
| server | test (TEST-UPDATE) | `test/contracts.test.ts` | OA-T1 |
| client | lib | `src/lib/hooks/onboarding.ts` (новий), `src/lib/format.ts` | FUA D1–D3, C3 |
| client | i18n | `messages/en/onboarding.json` | FUA S3 |
| client | shell | `src/vendor/ui/nav.ts`, `src/components/app-shell/helpers.ts` | FUA I5 |
| client | route | `src/app/repos/[repoId]/tour/page.tsx`; `tour/_components/OnboardingTourView/{OnboardingTourView.tsx,index.ts,constants.ts,helpers.ts}`; `OnboardingTourView/_components/{TourSection,OnThisPage,PathText,CopyButton,TourStatus,ArchitectureCard,CriticalPathsCard,RunStepsCard,ReadingPathCard,FirstTasksCard}/` (усі нові) | FUA P1–P6, C1–C2, S1–S3; react-, next-best-practices |

## 6. Контракти
### `@devdigest/shared` → `contracts/onboarding.ts` (обидві копії байт-у-байт; закриває Q-1 spec)
- Enum'и:
  - `OnboardingTourStatus` (`full|partial|skeleton`)
  - `OnboardingReason` (`flag_off|no_index|index_failed|unsupported_language|no_api_key|model_failed|model_output_invalid|index_partial|index_bounded|repo_facts_missing|generation_timeout`)
  - `OnboardingStaleReason` (`index_moved|generator_changed`)
  - `OnboardingGenerationState` (`idle|generating|failed`)
  - `OnboardingPackageManager` (`pnpm|npm|yarn|bun|none`)
  - `OnboardingRankSignal` (`import_graph|import_graph_and_hotness`)
  - `OnboardingCriticalPathKind` (`endpoint|cron|entry_point`)
  - `OnboardingRunStepKind` (`install|environment|services|run`)
  - `OnboardingDifficulty` (`Low|Medium|High`)
- Структуровані причини (X-14):
  - `OnboardingCriticalReason = { endpoints:int, crons:int, imports:int, imported_by:int }`
  - `OnboardingReadingReason = { rank_position:int≥1, imported_by:int }`
- `Onboarding`. Порядок ключів фіксований (A-7):
  - `architecture_overview: { narrative: string|null, facts: { languages: {language, files:int}[], package_manager: OnboardingPackageManager|null, top_level_dirs: string[], entry_points: string[] }, diagram: string, components: {name, kind:'directory'|'service'}[], connections: {from, to}[] }`
  - `critical_paths: {path, kind, reason: OnboardingCriticalReason, note: string|null}[]`
  - `how_to_run: {step: OnboardingRunStepKind, command, source}[]`
  - `guided_reading: {position:int≥1, path, reason: OnboardingReadingReason, why: string|null}[]`
  - `first_tasks: {title, scope, difficulty, description}[]`
  - `metadata: { status, reasons: OnboardingReason[], generated_at, indexed_sha, generator_version:int, files_indexed:int, files_total:int, rank_signal, truncated:boolean, provider: Provider, model, llm_calls: 0|1, tokens_in:int, tokens_out:int, cost_usd: number|null }`
- Відповіді:
  - `OnboardingGeneration = { state, started_at: string|null, reasons: OnboardingReason[] }`
  - `OnboardingResponse = { tour: Onboarding|null, stale: boolean, stale_reasons: OnboardingStaleReason[], index_sha: string|null, generation }`
  - `OnboardingGenerateResponse = { generation }`
- `knowledge.ts` ×2: прибрати `OnboardingLink`, `OnboardingSection` і старий `Onboarding`. `index.ts` ×2: re-export.
- `adapters.ts` ×2 (`StructuredRequest`):
  - `transportRetries?: number` — HTTP-повтори (429/5xx/network/timeout); `undefined` = дефолт провайдера, `0` = рівно один запит;
  - `signal?: AbortSignal` — скасування запиту.

### API, DB, константи, UI
- API:
  - `GET /repos/:id/onboarding` → 200 `OnboardingResponse` (404).
  - `POST /repos/:id/onboarding` → 202 `OnboardingGenerateResponse` (404).
  - `GET /repos/:id/index-state` не змінюється: `reason: 'no_files'` уже є в `IndexState` (S16 Q-4).
- DB (рівно одна нова міграція, номер — наступний вільний):
  - `repo_facts(repo_id uuid PK FK repos ON DELETE CASCADE, facts jsonb NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now())`;
  - `onboarding`: `json` стає nullable; нові `generation_state text NOT NULL DEFAULT 'idle'` (`idle|generating|failed`), `generation_id uuid NULL`, `generation_started_at timestamptz NULL`, `generation_reasons jsonb NOT NULL DEFAULT '[]'`;
  - `pnpm db:migrate` на dev-DB запускає користувач.
- Внутрішні типи сервера:
  - `RepoFacts = { version: 1, packageManager, lockfile: string|null, scripts: {name, command}[], composeFile: string|null, composeServices: string[], envKeys: string[], makeTargets: string[], languages: {language, files}[], readmeExcerpt: string|null, sourceFiles: { indexed, total } }` (`readmeExcerpt` = null, якщо README немає або він понад 2 MB; S-9);
  - `TourSnapshot` (крок 9).
- Константи `modules/onboarding/constants.ts`:
  - `ONBOARDING_GENERATOR_VERSION = 1` (JSDoc: збільшувати, коли змінюються правила розділів, Reference-таблиці чи форма виходу);
  - `ONBOARDING_JOB_KIND = 'onboarding-generate'`;
  - `GENERATION_TIMEOUT_MS = 120_000`, `MODEL_TIMEOUT_MS = 60_000`, `MIN_MODEL_WINDOW_MS = 5_000`;
  - `MAX_OUTPUT_TOKENS = 2_500`, `FACTS_TOKEN_BUDGET = 6_000`;
  - ліміти 40/50/20/20/1 500 з таблиці «Prompt budget»;
  - `READING_PATH_SIZE = 10`, `CRITICAL_PATHS_MAX = 6`, `FIRST_TASKS_MAX = 3`, `DIAGRAM_NODES_MAX = 20`;
  - `TEXT_LIMITS = { narrative: 2000, line: 200, taskTitle: 100, taskDescription: 400 }`.
- Константи repo-intel: `README_EXCERPT_BYTES = 4096`, `ROOT_FACT_FILES`, `LANGUAGE_BY_EXT`.
- UI: маршрут `/repos/[repoId]/tour`; nav key `onboarding-tour`, `gKey: "o"`; namespace `onboarding` переписується.

## 7. Кроки

### Крок 1. Контракт `Onboarding` в обох копіях shared
- Тип: CONTRACT
- Файли: `{server,client}/src/vendor/shared/contracts/onboarding.ts` (нові), `…/contracts/knowledge.ts`, `…/index.ts`
- Вимоги: S15 AC-13, AC-36, AC-38, AC-41, AC-71; S16 AC-21, AC-61; NFR-6
- Що зробити: схеми з розділу 6 (включно зі структурованими `reason`) спершу в серверній копії, потім байт-у-байт копія в клієнтську. Прибрати старий блок Onboarding з обох `knowledge.ts`, додати re-export.
- Скіл → правило: zod → schema definition і type inference; OA-D2; FUA-C5
- Перевірка:
  - `diff server/src/vendor/shared/contracts/onboarding.ts client/src/vendor/shared/contracts/onboarding.ts` → порожньо;
  - `diff server/src/vendor/shared/index.ts client/src/vendor/shared/index.ts` → порожньо;
  - `diff -r server/src/vendor/shared client/src/vendor/shared | wc -l` → ≤ 147;
  - `scripts/check.sh server fast`, `client fast`, `reviewer-core fast`, `mcp fast` → зелено, крім `test/contracts.test.ts` (його лагодить крок 2).
- Залежить від: —

### Крок 2. Оновити наявний контрактний тест
- Тип: TEST-UPDATE
- Файли: `server/test/contracts.test.ts` (кейс «Conformance / Onboarding / …»)
- Вимоги: S15 AC-41, AC-71
- Що зробити: замінити `Onboarding.parse` старої форми на мінімальний валідний тур нової форми.
- Скіл → правило: OA-T1
- Перевірка: `scripts/check.sh server fast server/test/contracts.test.ts`
- Залежить від: 1

### Крок 3. Порт: `transportRetries` і `signal`
- Тип: ADAPTER
- Файли: `{server,client}/src/vendor/shared/adapters.ts` (`StructuredRequest`)
- Вимоги: S15 AC-44; NFR-4
- Що зробити: два необов'язкові поля з JSDoc в одне й те саме місце обох копій.
- Скіл → правило: OA-P2; typescript-expert
- Перевірка: `diff -r … | wc -l` не більше, ніж після кроку 1; `scripts/check.sh server fast`, `reviewer-core fast`
- Залежить від: 1

### Крок 4. Engine: `StructuredOutputError`, OpenRouter, `INJECTION_GUARD`
- Тип: ENGINE
- Файли: `reviewer-core/src/llm/structured.ts`, `src/llm/openrouter.ts`, `src/index.ts`
- Вимоги: S15 AC-44, AC-45, AC-55, AC-56
- Що зробити:
  1. `export class StructuredOutputError extends Error` (`name`, `raw`) і `isStructuredOutputError(err)`.
  2. OpenRouter: **лише коли `req.transportRetries !== undefined`**, другий аргумент `create(body, { maxRetries: req.transportRetries, timeout: req.timeoutMs, signal: req.signal })` (тільки задані ключі). Без `transportRetries` поведінка не змінюється, зокрема intent зберігає клієнтський timeout 90 s (X-5). Фінальна невдача парсингу кидає `StructuredOutputError`.
  3. Експорт `StructuredOutputError`, `isStructuredOutputError`, `INJECTION_GUARD` з `index.ts`.
- Скіл → правило: OA-L3; typescript-expert
- Перевірка: `scripts/check.sh reviewer-core fast`; `scripts/check.sh server fast`
- Залежить від: 3

### Крок 5. Серверні LLM-адаптери й мок
- Тип: ADAPTER
- Файли: `server/src/adapters/llm/openai.ts`, `anthropic.ts`, `server/src/platform/structured.ts`, `server/src/adapters/mocks.ts`
- Вимоги: S15 AC-43, AC-44, AC-55; NFR-4, NFR-8
- Що зробити:
  - `platform/structured.ts` ре-експортує `StructuredOutputError` і `isStructuredOutputError`.
  - OpenAI та Anthropic (X-1):
    - коли `req.transportRetries !== undefined`, у `create(body, { maxRetries: req.transportRetries, timeout: req.timeoutMs, signal: req.signal })` (лише задані) **і** `withRetry(fn, { retries: req.transportRetries })`; інакше як зараз;
    - `withTimeout` лишається;
    - фінальна помилка схеми → `StructuredOutputError`;
    - конструктор приймає необов'язковий другий аргумент `{ baseURL?: string }` і передає його в SDK-клієнт. Це шов для транспортних тестів; дефолти не змінюються.
  - `MockLLMProvider`:
    - невідповідність фікстури → `StructuredOutputError`;
    - нові опції: `structuredError?: unknown` (записати виклик, кинути помилку) і `gate?: Promise<unknown>` (виконати `await` перед відповіддю, для детермінованої конкурентності в T8).
- Скіл → правило: OA-P2, OA-P3
- Перевірка: `scripts/check.sh server fast` (intent і review тести не змінюються)
- Залежить від: 4

### Крок 6. Схема: `repo_facts` і стан генерації в `onboarding`
- Тип: DB
- Файли: `server/src/db/schema/repo-intel.ts` (`repoFacts`), `server/src/db/schema/context.ts` (`onboarding`), `server/src/db/schema.ts`, нова міграція
- Вимоги: S15 AC-11, AC-23, AC-28, AC-65
- Що зробити: схема за розділом 6, потім `cd server && pnpm db:generate`. Номер міграції не зашивати: план Project Context теж змінює `context.ts`, і той, хто лягає другим, бере наступний номер (R-11). Факти зберігаються лише в Postgres (переживають рестарт, AC-11); `ON DELETE CASCADE` прибирає їх разом із репо.
- Скіл → правило: drizzle → FK через `() => table.col`; postgresql-table-design → TEXT-статус, `TIMESTAMPTZ`
- Перевірка (S-1):
  - `git status --porcelain server/src/db/migrations | grep -c '\.sql$'` → 1;
  - цей файл містить `CREATE TABLE "repo_facts"` і `ALTER TABLE "onboarding"`;
  - `grep -E 'DROP (TABLE|COLUMN)' <файл>` → порожньо (`ALTER COLUMN "json" DROP NOT NULL` дозволено й очікується);
  - `scripts/check.sh server fast`.
- Залежить від: —

### Крок 7. repo-intel: чисті парсери й підрахунки walk
- Тип: API
- Файли: `server/src/modules/repo-intel/domain/repo-facts.ts` (новий), `constants.ts`, `types.ts` (`RepoFacts`), `pipeline/walk.ts`
- Вимоги: S15 AC-1…AC-4, AC-6…AC-9; NFR-3
- Що зробити:
  - Чисті функції:
    - `detectPackageManager(rootFiles)` — `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `bun.lockb|bun.lock`, інакше `none`;
    - `parseRootScripts`;
    - `parseComposeServices` — рядковий парсер ключів під top-level `services:`;
    - `parseEnvKeys` — лише назви;
    - `parseMakeTargets`;
    - `readmeExcerpt(content: string|null)` — ≤ 4 096 байт без розірваного символу; `null` на вході → `null` (S-9);
    - `tallyLanguages` (A-2);
    - `emptyRepoFacts`.
  - `WalkResult` отримує нові поля `extCounts` і `rootFiles` (лише регулярні файли кореня; symlink-и walk уже пропускає). Відбір файлів і `stats` не змінюються.
- Скіл → правило: OA-L2, OA-D1; security
- Перевірка: `scripts/check.sh server fast` (`indexer-walk.test.ts` без змін)
- Залежить від: —

### Крок 8. repo-intel: запис фактів
- Тип: API
- Файли: `pipeline/repo-facts.ts` (новий), `pipeline/full.ts`, `pipeline/incremental.ts`, `repository.ts`
- Вимоги: S15 AC-1…AC-12, AC-65; NFR-3, NFR-5
- Що зробити:
  - `recordRepoFacts(repository, repoId, clonePath, walk, io = defaultFactsIo)`, де `io = { readFile: readContainedFile, realpath: fs.realpath }`. Інжектований `io` — шов для T2 без ESM-моків (S-5). Поведінка (X-4):
    - кандидати з allowlist `ROOT_FACT_FILES` беруться **лише якщо ім'я є у `walk.rootFiles`** (перший знайдений для compose і README);
    - перед читанням `io.realpath` файлу — basename `.env` або файл поза кореневою текою → пропустити;
    - читання через `io.readFile` (`readContainedFile`). Якщо результат `null` (наприклад, README понад 2 MB), поле лишається порожнім, а `readmeExcerpt` = `null` (S-9). Lockfile визначається лише за `rootFiles`;
    - `sourceFiles = { indexed: walk.files.length, total: walk.stats.totalCandidates }`;
    - результат пишеться через `repository.replaceRepoFacts`, який **замінює** попередній рядок (AC-12);
    - тіло в `try/catch`, функція ніколи не кидає (AC-10).
  - Виклики:
    - `runFullIndex` — у гілці `no_files` і після основного проходу;
    - `runIncremental`, slice — з наявним результатом `walkClone`;
    - `runIncremental`, `no_supported_changes` — `walkClone` + запис;
    - `runIncremental`, `sha_unchanged` — `walkClone` + запис, **коли `opts.healIncomplete === true` (Resync) або `getRepoFacts` повертає null**. Так Resync завжди замінює факти (AC-12, S-4), а звичайний refresh на тому самому SHA нічого не пише. Прапорець лише читається; хто його передає, не змінюється (INSIGHTS).
  - Репозиторій:
    - `replaceRepoFacts(repoId, facts)` — `INSERT … ON CONFLICT (repo_id) DO UPDATE SET facts, recorded_at = now()`;
    - `getRepoFacts(repoId)` → `RepoFacts|null`;
    - `clonePath` не зберігається;
    - факти не кешуються в пам'яті процесу: джерело лише таблиця (AC-11).
- Скіл → правило: OA-R2, OA-R4; security → allowlist, `.env` ніколи
- Перевірка: `scripts/check.sh server fast` (наявні `indexer-*` і `repo-intel-resync` без змін); `grep -rn "'\.env'" server/src/modules/repo-intel` → лише деннілист у `pipeline/repo-facts.ts`
- Залежить від: 6, 7

### Крок 9. Facade `getTourSnapshot`
- Тип: API
- Файли: `repo-intel/types.ts`, `service.ts`, `repository.ts`
- Вимоги: S15 AC-30, AC-31, AC-32, AC-58, AC-70, AC-76; NFR-2
- Що зробити: `getTourSnapshot(repoId): Promise<TourSnapshot>`, де
  `TourSnapshot = { enabled, state: IndexState|null, repoFacts: RepoFacts|null, files: {path, rank, hotness, importedBy, imports}[] /* rank DESC, path ASC */, edges: {from,to}[], fileFacts: {path, endpoints, crons}[], repoMap: string }`.
  - `state` береться **з `this.repo.tryGetIndexState`** (null, якщо рядка немає; X-6). Поле `state.reason` несе `no_files`.
  - Флаг вимкнено → `enabled:false`.
  - Нові методи репозиторію: `getRankRows`, `getAllFileFacts`.
  - Метод ніколи не читає клон і не кидає.
  - Чому новий метод, а не наявні з блоку «T3: onboarding» (`types.ts:170-177`) (S-7). Обидва методи лишаються без змін; `getTopFilesByRank` далі використовує `getConventionSamples`.
    - `getTopFilesByRank` повертає лише шляхи. Він фільтрує за `JUNK_PATH_PATTERNS`, а не за таблицею виключень spec, і не дає `imports`/`importedBy` для структурованих `reason`.
    - `getCriticalPaths` повертає ланцюжки імпортів, а не файли з endpoints/crons і entry points (S15 AC-33…AC-35).
    - Один snapshot дає узгоджений знімок даних і один вхід facade (NFR-2).
  - Test stub-и `conventions.it.test.ts:20-29` і `blast.it.test.ts:38` мають каст `as unknown as RepoIntel`, тож новий метод інтерфейсу їх не ламає; змін не потрібно.
- Скіл → правило: OA-B1, OA-R2
- Перевірка: `scripts/check.sh server fast`
- Залежить від: 8

### Крок 10. Модуль `onboarding`: каркас, типи, константи, порти
- Тип: API
- Файли: `cd server && node ../.claude/skills/onion-architecture/scripts/new-module.mjs onboarding --table onboarding`; видалити згенерований placeholder `server/test/onboarding-service.test.ts` (справжній тест — T5)
- Вимоги: S15 AC-22, AC-25, AC-48
- Що зробити:
  - `constants.ts` з розділу 6;
  - `types.ts`: структурний `IndexSnapshotView`, `StoredOnboardingRow`, `GenerationPayload = { workspaceId, repoId, generationId }`;
  - `ports.ts`: `OnboardingStore`, `RepoLookup`, `TourIndexReader { getTourSnapshot; getIndexState }`, `JobQueue { register; enqueue }`.
- Скіл → правило: OA-A2, OA-B1, OA-C1
- Перевірка: `scripts/check.sh server fast`
- Залежить від: 9

### Крок 11. Домен: детерміновані розділи й статуси
- Тип: API
- Файли: `onboarding/domain/sections.ts`, `onboarding/domain/status.ts`
- Вимоги: S15 AC-18…AC-20, AC-31…AC-41, AC-57…AC-69, AC-76
- Що зробити (усе чисте):
  - `isExcludedFromReadingPath` — таблиця spec, включно з `test/`, `tests/` у корені.
  - `selectReadingPath`: топ-10, rank DESC, path ASC; `reason = { rank_position, imported_by }`.
  - `selectCriticalPaths`: кандидати — файли з endpoints або crons плюс entry points (A-4); `kind` за пріоритетом endpoint > cron > entry_point; не більше 6; `reason = { endpoints, crons, imports, imported_by }`.
  - `factualReasonText(reason)` — англійський рядок **лише для prompt**, у тур не потрапляє.
  - `buildDiagram`: ≤ 20 тек за сумою рангу, ребра між теками, сервіси як `[(name)]`, `components` і `connections`.
  - `buildRunSteps` (A-6), `buildArchitectureFacts`, `rankSignal`.
  - `status.ts`:
    - `gateBeforeCall(snapshot)` → `{ skeletonReason|null, partialReasons[] }` (A-9, A-11). `index_partial` додається лише коли `state.status === 'partial' && state.reason !== 'no_files'` (AC-61, AC-76);
    - `finalizeStatus`;
    - `decideOutcome(newStatus, storedStatus|null)` → `store|keep`;
    - `staleReasons`;
    - `generationView(row, now)`.
  - `buildDeterministicTour` — skeleton-вміст (AC-67, AC-68).
- Скіл → правило: OA-D1, OA-L2
- Перевірка: `scripts/check.sh server fast`
- Залежить від: 10

### Крок 12. Домен: бюджет, повідомлення, вихід моделі
- Тип: API
- Файли: `onboarding/domain/prompt.ts`, `onboarding/domain/model-output.ts`, `server/src/prompts/onboarding.system.md` (переписати)
- Вимоги: S15 AC-45…AC-55
- Що зробити:
  - `fitFactsToBudget(facts, count)` — ліміти таблиці + цілі (A-8); різання в порядку repo map → endpoints/crons → ranked files → README; бінарний пошук; повертає `{ blocks, truncated, factsTokens }`.
  - `buildTourMessages`: system = шаблон + `INJECTION_GUARD`; кожен блок фактів через `wrapUntrusted`.
  - `TourModelOutput` — lenient Zod.
  - `validateModelText` — `TEXT_LIMITS`, інакше `invalid`.
  - `mergeModelText` — рядки прив'язуються лише за path до вже обраних елементів; drop невідомих path, недійсних scope та difficulty; не більше 3 задач; відсутній рядок → `null`.
  - `classifyModelError` через `isStructuredOutputError`.
- Скіл → правило: zod → `safeParse`; security → prompt injection; OA-L2
- Перевірка: `scripts/check.sh server fast`
- Залежить від: 4, 11

### Крок 13. Репозиторій і сервіс onboarding
- Тип: API
- Файли: `onboarding/repository.ts`, `service.ts`, `helpers.ts`
- Вимоги: S15 AC-13…AC-30, AC-42…AC-44, AC-48, AC-56…AC-66, AC-70…AC-75; NFR-1, NFR-4, NFR-7, NFR-9

**Репозиторій**
- `find(repoId)`.
- `claim(repoId, genId, now, staleBefore)` — один upsert з `WHERE generation_state <> 'generating' OR generation_started_at < staleBefore RETURNING`. Якщо рядок не повернувся → `{ claimed:false, current }`.
- `finish(repoId, genId, notBefore, { tourJson?, state, reasons })` — один умовний `UPDATE`, повертає `boolean`.

**Сервіс.** Залежності: `store`, `repos`, `index`, `llm(provider)`, `resolveModel`, `countTokens`, `systemPrompt`, `jobs`, `log`, `now`, `newId`.
- `getTour`:
  - `repoCoords` (404);
  - `find`;
  - `Onboarding.safeParse` (невдача → `tour:null`);
  - `getIndexState`;
  - stale лише за SHA і версією генератора (AC-26);
  - `generationView`;
  - `index_sha`;
  - без LLM і без записів.
- `startGeneration`:
  - `repoCoords` → `claim`;
  - якщо claimed — `jobs.enqueue` у `try/catch`; при помилці `finish(failed, [])`, лог `discarded` з `llmCalls 0`, помилка кидається далі (X-8);
  - повертає `{ generation }`.
- `runGeneration(payload)` — `try/catch/finally`, ніколи не кидає:
  1. **Перевірка claim (X-3):** `find`; якщо `generation_id ≠ payload.generationId`, стан ≠ `generating` або минуло ≥ 120 s → `outcome: discarded`, 0 викликів.
  2. `getTourSnapshot` → `resolveModel` → `gateBeforeCall`.
  3. Якщо skeleton-причини немає: `llm(provider)`; `ConfigError` → `no_api_key`.
  4. **Друга перевірка claim** безпосередньо перед викликом. `effectiveTimeout = min(MODEL_TIMEOUT_MS, started_at + GENERATION_TIMEOUT_MS − now − 2 000)`. Якщо `effectiveTimeout < MIN_MODEL_WINDOW_MS` → `discarded`, 0 викликів.
  5. Рівно один `completeStructured({ model, schema: TourModelOutput, schemaName: 'OnboardingTourText', messages, temperature: 0, maxTokens: 2500, timeoutMs: effectiveTimeout, maxRetries: 0, transportRetries: 0, signal })`. `signal` — від `AbortController`, який скасовується при `withTimeout(effectiveTimeout)`. `llmCalls = 1` з моменту виклику. Помилка → `classifyModelError` → skeleton (tokens 0, cost null); успіх → `validateModelText` → `mergeModelText`.
  6. Метадані за A-10; `cost_usd` береться з провайдера як є.
  7. `find` → `decideOutcome` → `finish(...)`. Наслідки:
     - `store` → `idle`;
     - `keep` → `failed`, reasons нового туру;
     - `finish` повернув `false` → `discarded`.
  8. **`finally`:** рівно один `log.info({repoId, status, reasons, outcome, llmCalls, provider, model, tokensIn, tokensOut, costUsd, durationMs, indexedSha, factsTokens, truncated}, 'onboarding: generated')` для кожної генерації, що завершилась (AC-74, AC-75). Неочікуваний виняток → спроба `finish(failed, [])` і `outcome: discarded`, без `error`-логу. У лозі немає шляхів клону й секретів.
- Окремий виклик `withTimeout` гарантує, що одночасно не йде дві моделі: старий job закінчує виклик до 120 s від свого claim, а новий claim можливий лише після 120 s (NFR-9).
- `registerJobHandler()`.
- Залежностей від git, clone і project-context немає.

- Скіл → правило: OA-A1…OA-A4 (одноінструкційні записи, мережа поза транзакцією), OA-F5; security
- Перевірка: `scripts/check.sh server fast`
- Залежить від: 5, 11, 12

### Крок 14. Маршрути, wiring, реєстрація
- Тип: API
- Файли: `onboarding/routes.ts`, `platform/container.ts`, `modules/index.ts`
- Вимоги: S15 AC-13, AC-15, AC-29
- Що зробити:
  - `GET /repos/:id/onboarding`: `params: IdParams`, `response: { 200: OnboardingResponse }`.
  - `POST /repos/:id/onboarding`: `reply.code(202)`.
  - `container.onboarding.registerJobHandler()` на старті плагіна.
  - Getter у container: `repos: this.pulls`, `index: this.repoIntel`, `llm: (p) => this.llm(p)`, `resolveModel: (ws) => resolveFeatureModel(this, ws, 'onboarding')`, `countTokens: (s) => this.tokenizer.count(s)`, `systemPrompt: () => loadPromptTemplate('onboarding.system.md')`, `jobs: this.jobs`, `log: this.log`.
- Скіл → правило: OA-F1, OA-F2, OA-C1; fastify → schema-first
- Перевірка: `scripts/check.sh server fast`; наприкінці C — `scripts/check.sh server full --it`
- Залежить від: 13

### Крок 15. Client data layer
- Тип: UI-DATA
- Файли: `client/src/lib/hooks/onboarding.ts`
- Вимоги: S16 AC-13, AC-16…AC-18; NFR-1, NFR-2
- Що зробити:
  - `onboardingKeys`;
  - `useOnboardingTour(repoId, { enabled })`, `refetchInterval` = `ONBOARDING_POLL_MS = 2000` лише коли стан `generating`;
  - `useGenerateOnboarding(repoId)`: `onSuccess` → `setQueryData` + `invalidateQueries`;
  - лише `import type`.
  - Модель для S16 AC-11 береться з наявного `useSettings()` (`lib/hooks/core.ts:23`); нового хука не потрібно.
- Скіл → правило: FUA D1–D3
- Перевірка: `scripts/check.sh client fast`
- Залежить від: 1, 14

### Крок 16. i18n `onboarding`
- Тип: I18N
- Файли: `client/messages/en/onboarding.json` (єдина локаль)
- Вимоги: S16 AC-61 і тексти для AC-5, AC-8…AC-12, AC-15, AC-19…AC-31, AC-33…AC-36, AC-41…AC-51, AC-53, AC-59, AC-63
- Що зробити: прибрати старі тексти. Групи ключів:
  - `title`, `breadcrumb`, `pickRepo.*`, `notFound.*`, `loadError.*`;
  - `empty.{title, body, cta: "Generate onboarding tour", oneCall: "Uses one model call ({model})", indexWarning, indexMissing, unsupportedLanguage}`;
  - `generating`;
  - `actions.{regenerate, regenerateLabel: "Regenerate onboarding tour", retry, resync, resyncStarted, addKey, copyMarkdown, copied, copyFailed}`;
  - `header.*` (ICU-множина для model calls);
  - `status.*`;
  - `reason.<11 кодів>`;
  - `failed.title`, `stale.*`, `sections.<5>`, `onThisPage`, `architecture.*`, `critical.open`;
  - `critical.reason`: ICU з `{endpoints}`, `{crons}`, `{imports}`, `{importedBy}` для кожного `kind`;
  - `reading.reason`: `#{position} by import rank · imported by {importedBy, plural…}`;
  - `reading.rankedByImportGraph`;
  - `run.{copyCommand, empty}`;
  - `tasks.*`;
  - `markdown.*`.
- Скіл → правило: FUA-S3
- Перевірка: JSON парситься (`node -e …`); `scripts/check.sh client fast`
- Залежить від: —

### Крок 17. Nav, шорткат, активний пункт
- Тип: UI
- Файли: `client/src/vendor/ui/nav.ts`, `client/src/components/app-shell/helpers.ts`
- Вимоги: S16 AC-1…AC-4
- Що зробити:
  - Порядок WORKSPACE: `pulls → onboarding-tour → context` (якщо `context` уже є) → `agents`. Новий пункт: `{ key: "onboarding-tour", label: "Onboarding Tour", icon: "Workflow", href: "/repos/:repoId/tour", gKey: "o" }`.
  - `SHORTCUTS += g o`.
  - `activeKeyFor`: `/^\/repos\/[^/]+\/tour(\/|$)/` → `onboarding-tour`; гілку `/onboarding` прибрати.
- Скіл → правило: FUA-I5, C2
- Перевірка: `scripts/check.sh client fast`
- Залежить від: —

### Крок 18. Будівельні блоки сторінки
- Тип: UI
- Файли: `tour/_components/OnboardingTourView/{constants.ts,helpers.ts}`; `OnboardingTourView/_components/{TourSection,OnThisPage,PathText,CopyButton,TourStatus}/` (`Name.tsx`, `index.ts`, хуки `OnThisPage/use-active-section.ts`, `CopyButton/use-clipboard.ts`); `client/src/lib/format.ts` (`truncateMiddle`)
- Вимоги: S16 AC-11, AC-22, AC-23, AC-33, AC-34, AC-52…AC-57, AC-60
- Що зробити:
  - `constants.ts`: `SECTION_IDS`, `REASON_ORDER`, `REASON_RECOVERY`, `COPIED_FEEDBACK_MS = 2000`, `PATH_MAX_CHARS`.
  - `helpers.ts`:
    - `firstRecoveryAction`, `sha7`;
    - `indexWarning(state)` → `none | warn(status) | unsupportedLanguage`. Правило: `status === 'partial' && reason === 'no_files'` → `unsupportedLanguage` (без Resync); відсутній або не `full` → `warn`;
    - `onboardingModelLabel(settings: Settings|undefined)` (S-3) повертає `settings?.feature_models.onboarding?.model ?? <defaultModel запису "onboarding" з FEATURE_MODELS у lib/feature-models.ts>`. Settings імпортуються лише через `import type`; рантайм-дефолт береться з `lib/feature-models.ts` (FUA-C5).
  - `TourSection`: `<h2><button aria-expanded>`.
  - `OnThisPage`: landmark, IntersectionObserver з guard, scroll і фокус.
  - `PathText`.
  - `CopyButton`: Copied 2 s або «Couldn’t copy».
  - `TourStatus`: бейдж + текст причин з i18n.
- Скіл → правило: FUA P2 (вкладені `_components`, X-13), P4, P6, C1–C3, C5, S1, S3; react-best-practices
- Перевірка: `scripts/check.sh client fast`
- Залежить від: 16

### Крок 19. Картки розділів і Markdown
- Тип: UI
- Файли: `OnboardingTourView/_components/{ArchitectureCard,CriticalPathsCard,RunStepsCard,ReadingPathCard,FirstTasksCard}/`; `OnboardingTourView/helpers.ts` (`tourToMarkdown`)
- Вимоги: S16 AC-32, AC-36…AC-51, AC-59…AC-61
- Що зробити:
  - Architecture: наратив через vendor `Markdown`, діаграма через наявний strict-компонент `components/mermaid-diagram`, текстовий список компонентів і зв'язків.
  - Critical paths: path, текст причини з `t("critical.reason", reason)`, note, «Open» → `githubBlobUrl(full_name, indexed_sha, path)` з `rel="noopener noreferrer"`.
  - Run: `<ol>` з моноширинним шрифтом і «Copy command N»; без кроків — «No run commands detected».
  - Reading: `why ?? t("reading.reason", …)`, посилання; «Ranked by import graph only».
  - Tasks: усі порожні стани.
  - Картки з посиланнями отримують prop `fullName: string|null`. Якщо він `null` (список репо ще вантажиться), шлях рендериться через `PathText` без посилання «Open» (S-8).
  - `tourToMarkdown(tour, repo, t)` — чиста функція, отримує форматер тексту.
- Скіл → правило: FUA-C2, S3; security → URL лише через `lib/github-urls.ts`
- Перевірка: `scripts/check.sh client fast`
- Залежить від: 18

### Крок 20. Сторінка й View зі станами
- Тип: UI
- Файли: `client/src/app/repos/[repoId]/tour/page.tsx` (Server Component, `await params`), `tour/_components/OnboardingTourView/{OnboardingTourView.tsx,index.ts}`
- Вимоги: S16 AC-5…AC-15, AC-19…AC-31, AC-35, AC-58 (UI), AC-60, AC-62, AC-63
- Що зробити:
  - Обгортка (S-8): View сам рендерить `<AppShell crumb={[{ label: t("breadcrumb") }]}>…</AppShell>`, як `AgentsListView.tsx:28`; `page.tsx` лише передає `repoId`.
  - Правило репо (X-9): `pickRepo`, коли `repoId === "_"` або немає активного репо; тоді запит вимкнено. Для будь-якого іншого `repoId` запит виконується, а `ApiError.status === 404` → `notFound` з посиланням `/`. `useRepoNotFound` тут не використовується.
  - Дані репо (S-8): `repo = useActiveRepo().repos.find(r => r.id === repoId) ?? null`. Поки `reposLoaded === false` або `repo` = null, шапка показується без назви репо, а картки отримують `fullName: null` (без посилань «Open»). Copy as Markdown вимкнено, доки немає `repo`.
  - Стани:
    - loading → 5 skeleton-карток;
    - `loadError` + Retry;
    - empty: кнопка «Generate onboarding tour» (`empty.cta`).
      - Рядок `t("empty.oneCall", { model: onboardingModelLabel(settings.data) })` (S16 AC-11, S-3), де `settings = useSettings()`. Поки settings вантажаться, рядок не показується; при помилці settings береться дефолт (A-17).
      - Далі `indexWarning` через `useRepoIntelStatus`. Resync через `useResyncRepoIntel` → «Resync started»; для `unsupportedLanguage` Resync немає.
    - `generating` → банер, кнопки disabled;
    - `failed` → банер + Retry;
    - stale → банер з `index_sha`.
  - Шапка через `useFormatter()`; одна recovery-дія.
  - Regenerate має видимий текст «Regenerate» і `aria-label` «Regenerate onboarding tour» (опора для ідемпотентного e2e; label-in-name дотримано).
  - Copy as Markdown; Share link немає.
- Скіл → правило: FUA P1, N1, D3, D5, S3; next-best-practices
- Перевірка: `scripts/check.sh client fast`; наприкінці E — `scripts/check.sh client full --build` (у копії в scratchpad, якщо працює dev-сервер)
- Залежить від: 15, 17, 18, 19

## 8. Тест-план
| Suite | Команда | Коли | Що покриває |
|---|---|---|---|
| server-unit | `scripts/check.sh server fast` / `full` | кожен серверний крок; кінець A, B, C | наявні тести + T1–T5, T7, T9 |
| server-integration | `scripts/check.sh server full --it` | кінець C; після test-writer | T8, T16 |
| reviewer-core | `scripts/check.sh reviewer-core fast` / `full` | кроки 1, 3, 4 | наявні + T6 |
| mcp | `scripts/check.sh mcp fast` | крок 1 | typecheck споживача |
| client | `scripts/check.sh client fast` / `full --build` | кроки 15–20 | T10–T14, `pnpm arch` |
| e2e web | `./scripts/e2e.sh` | після test-writer | T15 |

## 9. Передача іншим агентам
| Робота | Агент | Після кроку | Що передати / AC, які тест доводить |
|---|---|---|---|
| **T1** unit `test/repo-intel-facts.test.ts` | test-writer | 7 | Парсери; `extCounts` і `rootFiles` (symlink у `rootFiles` не потрапляє); `readmeExcerpt(null)` → `null`. Доводить S15 AC-1, AC-2, AC-3, AC-4, AC-6, AC-7, AC-8, AC-9; NFR-3 |
| **T2** unit `test/repo-intel-facts-pipeline.test.ts` (temp dir, stub repo, інжектований `io` зі spy-обгорткою над справжніми `readContainedFile`/`realpath`; без `vi.mock` ESM) | test-writer | 8 | `.env` не читається поруч із `.env.example`. **Прямий realpath-guard (S-5):** `walk.rootFiles` штучно містить `.env.example` і `README.md`, які на диску є symlink на `.env` (і окремо symlink поза корінь) → `io.readFile` для них не викликано. README понад 2 MB → `readmeExcerpt: null`. Збій запису не змінює статус. Гілки incremental: `sha_unchanged` без фактів пише, з фактами без Resync не пише, з `healIncomplete: true` пише. Доводить S15 AC-5, AC-8, AC-9, AC-10, AC-12, AC-65; NFR-5 |
| **T3** unit `test/onboarding-sections.test.ts` | test-writer | 11 | Виключення, top-10, ≤ 6 critical, структуровані `reason`, діаграма, run steps (`curl \| sh` дослівно), skeleton, детермінізм; `partial`+`no_files` → `unsupported_language` без `index_partial`. Доводить S15 AC-32…AC-41, AC-61, AC-67, AC-68, AC-69, AC-76 |
| **T4** unit `test/onboarding-prompt.test.ts` | test-writer | 12 | Бюджет і порядок різання, `truncated`, `<untrusted>`, `INJECTION_GUARD`, ліміти → invalid, grounding. Доводить S15 AC-45…AC-55 |
| **T5** unit `test/onboarding-service.test.ts` (in-memory store, fake facade, `MockLLMProvider`, fake `now`) | test-writer | 13 | Лічильник `calls`: 1 на шляху виклику включно з error, invalid і timeout; 0 на кожному skeleton-шляху і в GET. Параметри запиту (`maxTokens` 2500, `maxRetries` 0, `transportRetries` 0, `signal`). Матриця причин; **без рядка індексу → `no_index`, не `index_failed`**; `decideOutcome`; stale за версією; timeout-вигляд. **Job із claim, старшим за 120 s, або з чужим `generation_id` → 0 викликів, `outcome: discarded`**; **збій `enqueue` → `finish(failed)` + лог `discarded`**; рівно один `info`-лог із усіма полями на кожному шляху, включно з винятком; немає абсолютних шляхів; немає context-залежності. Доводить S15 AC-14, AC-16, AC-18…AC-22, AC-25, AC-30, AC-42, AC-43, AC-44, AC-55…AC-66, AC-70, AC-72, AC-73, AC-74, AC-75, AC-76; NFR-4, NFR-7, NFR-8 |
| **T6** reviewer-core `test/openrouter-transport.test.ts` (локальний `node:http` стаб через `baseURL`) | test-writer | 4 | Усі запити з **`maxRetries: 0` і `transportRetries: 0`** (S-6): 500, 429, повільна відповідь (`timeoutMs` 200) і невалідний JSON дають **рівно 1 HTTP-запит**, а невалідний JSON — ще й `StructuredOutputError`. Контрольні кейси: без `transportRetries` поведінка стара (≥ 2 запити на 500); невалідний JSON з дефолтним `maxRetries` (2) і `transportRetries: 0` → 3 запити (repair-цикл керується `maxRetries`). Доводить S15 AC-44, AC-55 |
| **T7** server `test/llm-transport.test.ts` (той самий стаб; `OpenAIProvider` і `AnthropicProvider` з `{ baseURL }`) | test-writer | 5 | Ті самі 4 сценарії з `maxRetries: 0` і `transportRetries: 0`, кожен рівно 1 HTTP-запит; `signal.abort()` скасовує запит. Доводить S15 AC-44, AC-55; NFR-4 |
| **T8** integration `test/onboarding.it.test.ts` | test-writer | 14 | Сценарії: GET null; POST 202; **два POST при `MockLLMProvider({ gate })`, гейт відпускається після обох відповідей → одна генерація, однаковий `started_at`, `calls` = 1**; full замінює; skeleton не замінює full; рядок −121 s → `generation_timeout`, `finish` нічого не пише + `discarded`; рестарт; stale `index_moved`; зміна моделі не робить stale; битий json; видалення репо → `discarded`, без error; 404; індекс без клону; `repo_facts_missing` → Resync. GET < 300 ms — м'яка перевірка (лише лог тривалості, без assert). Доводить S15 AC-13…AC-18, AC-20…AC-29, AC-31, AC-43, AC-65, AC-70, AC-75; NFR-9 |
| **T9** доповнити `test/contracts.test.ts` | test-writer | 2 | Порядок `Object.keys`, метадані, `components`, структуровані `reason`, відмова старого формату. Доводить S15 AC-13, AC-38, AC-41, AC-71; NFR-6 |
| **T10** client shell | test-writer | 17 | Порядок `pulls → onboarding-tour → context`, `g o`, активний пункт. Доводить S16 AC-1…AC-4 |
| **T11** client hooks | test-writer | 15 | Поллінг лише під час `generating`, 2 s; POST лише з мутації. Доводить S16 AC-13, AC-16, AC-17, AC-18; NFR-1, NFR-2 |
| **T12** client `OnboardingTourView.test.tsx` (namespaces `onboarding`, `shell`, `common`) | test-writer | 20 | Усі стани; `_` → pickRepo без запиту; uuid + 404 → notFound; попередження з Resync і `unsupportedLanguage` без Resync; банери, recovery, шапка, форматери, відсутність Share link. **AC-11 (S-3):** settings з `feature_models.onboarding.model = "x/y"` → «Uses one model call (x/y)»; без override → дефолт `FEATURE_MODELS`; settings вантажаться → рядка немає. **S-8:** `reposLoaded=false` → шапка без назви, без «Open». Доводить S16 AC-5, AC-6, AC-7…AC-15, AC-19…AC-32, AC-35, AC-60, AC-62, AC-63 |
| **T13** client картки | test-writer | 19 | Порядок, Markdown без HTML, strict і fallback діаграми, GitHub URL, копіювання, порожні стани, тексти причин з i18n зі структурованих даних; `fullName: null` → без посилань. Доводить S16 AC-36…AC-51, AC-59, AC-60, AC-61 |
| **T14** client блоки | test-writer | 18, 19 | `tourToMarkdown`, `CopyButton`, `TourSection`, `OnThisPage`, `PathText`, `onboardingModelLabel`, повнота ключів i18n. Доводить S16 AC-11 (helper), AC-32, AC-33, AC-34, AC-52…AC-57, AC-61 |
| **T15** e2e `e2e/flows/NN-onboarding-tour.flow.json` (NN — наступний вільний) + рядок у README coverage з позначкою «allowed exception: writes only the hermetic DB» | test-writer | 20 | Спершу перевірити, чи agent-browser `--name` збігається за підрядком (Q-1), і записати результат у звіт. Кроки в синтаксисі flow (S-2): `["open","{BASE}/"]` → `["wait","--url","/pulls"]` → перехід на `/repos/:id/tour` через `g o` (або nav «Onboarding Tour») → `["wait","--url","/tour"]` → `["find","role","button","click","--name","onboarding tour"]` (при підрядковому збігу підходить і до «Generate onboarding tour», і до aria-label «Regenerate onboarding tour») → протягом 5 s `["wait","--text",…]` для п'яти заголовків розділів, «Skeleton», «0 model calls». Якщо збіг точний — `--name "Generate onboarding tour"` (R-13, A-18). Flow залежить від того, що в seed немає індексу repo-intel для `acme/payments-api` (у seed немає `repo_index_state`); записати це в `description` flow. Доводить S16 AC-6, AC-16, AC-58; NFR-6 |
| **T16** integration `test/repo-intel-facts.it.test.ts` (S-4; `startPg` + `seed` + справжній `RepoIntelRepository`, tmpdir-клон як в `indexer-pipeline.test.ts`) | test-writer | 8 (після 9 — читання через facade) | 1) `runFullIndex` по клону з `package-lock.json` і `scripts.dev` → рядок `repo_facts` з `npm` і `dev`. 2) Клон змінено (`pnpm-lock.yaml`, інший script, новий commit), повторний індекс → **рівно один** рядок для `repo_id`, нові факти, `recorded_at` новіший. 3) Resync на тому самому SHA (`runIncremental(..., { healIncomplete: true })`) після зміни файлу в робочому дереві → рядок замінено (AC-12). 4) «Рестарт»: новий `buildApp` / новий інстанс репозиторію на тій самій БД (без повторного індексу) → `container.repoIntel.getTourSnapshot(repoId).repoFacts` дорівнює фактам з кроку 3 (AC-11). 5) Видалення репо → рядок зник (cascade). Без мережі й без LLM. Доводить S15 AC-11, AC-12 |
| Docs | doc-writer | після verified | Server README (API, onboarding); repo-intel README (repo facts, `getTourSnapshot`, перезапис фактів на Resync); client README (маршрут); reviewer-core README (`StructuredOutputError`, `transportRetries`/`signal`); ADR `server/docs/adr/<наступний>-onboarding-generation-lifecycle.md` (claim, повторна перевірка, `finish`, timeout на читанні, ≤ 1 запит, `/models` — не модельний виклик, X-15; чому `getTourSnapshot`, а не `getTopFilesByRank`/`getCriticalPaths`, S-7); e2e README (виняток read-only) **і `e2e/CLAUDE.md` рядки 19–22**: правило «read-only seeded data» з єдиним задокументованим винятком (onboarding flow пише лише в ефемерну hermetic DB, ідемпотентний) (S-2) |
| Рев'ю архітектури | architecture-reviewer | після test-writer | I-1…I-13 нижче |
| Матриця AC → крок → тест → коміт | plan-verifier | completeness після E; final після рев'ю | розділ 1 |
| Безпека | `/security-review` | після test-writer | кроки 7, 8, 12, 13, 19 |

### Архітектурні інваріанти для architecture-reviewer
- **I-1.** `modules/onboarding/**` читає repo-intel лише через `container.repoIntel`. Жодних імпортів `modules/repo-intel/*`, git, clone чи `readContainedFile`.
- **I-2.** `repo_facts` пише лише repo-intel; `onboarding` пише лише модуль onboarding.
- **I-3.** ≤ 1 запит до провайдера:
  - одне місце виклику з `maxRetries: 0`, `transportRetries: 0`, `signal`;
  - **усі три провайдери** передають `maxRetries` і `timeout` per-request у SDK `create()` і обмежують `withRetry`;
  - `runGeneration` не кидає;
  - claim перевіряється перед викликом, а timeout обмежено рештою 120 s;
  - T6 і T7 доводять 1 HTTP-запит.
- **I-4.** Модель не змінює склад і порядок reading path та critical paths.
- **I-5.** `contracts/onboarding.ts`, `index.ts` і поля `adapters.ts` ідентичні в обох копіях; `diff -r` не зростає; на клієнті лише `import type`.
- **I-6.** GET не викликає LLM і `jobs`, нічого не пише.
- **I-7.** Факти йдуть у prompt лише через `wrapUntrusted`, у system є `INJECTION_GUARD`. `.env` не читається (allowlist ∩ `rootFiles` + перевірка realpath). `clonePath` немає в snapshot, фактах, лозі й відповіді.
- **I-8.** Домен чистий і детермінований.
- **I-9.** Маршрути тонкі; помилки — лише `AppError`.
- **I-10.** `claim` і `finish` — одноінструкційні умовні записи; мережа поза транзакцією.
- **I-11.** Client: дані лише через `lib/hooks/onboarding.ts`, `onboardingKeys` і наявні `useSettings`/`useRepoIntelStatus`/`useResyncRepoIntel`; без `useQueryClient` у компонентах; усі видимі рядки (включно з причинами файлів) — з `onboarding` і `shell`; Markdown через vendor; Mermaid strict; URL через `lib/github-urls.ts`; рантайм-дефолт моделі — з `lib/feature-models.ts`, не з shared.
- **I-12.** Зміна vendor мінімальна: nav-пункт і шорткат.
- **I-13.** Рівно один `info`-лог `onboarding: generated` на кожну завершену генерацію (`finally`), включно з `discarded`.

## 10. Ризики та архітектурні обмеження
- **R-2.** Нова помилка `StructuredOutputError` в OpenAI й Anthropic. Intent обгортає не-AppError у 502, review-run ловить будь-яку помилку.
- **R-3.** Спільна черга JobRunner: генерація може дочекатися `discarded` або `generation_timeout` без витрат. Альтернатива — fire-and-forget без JobRunner.
- **R-4.** Додатковий `walkClone` у гілці `no_supported_changes` і на Resync з `sha_unchanged` (сотні мс; Resync — ручна дія); `healIncomplete` не передається з нових місць.
- **R-5.** Порядок nav `pulls → onboarding-tour → context`. План, що лягає другим, зберігає його.
- **R-6.** Список виключень дублює `JUNK_PATH_PATTERNS` (у spec власна таблиця). Альтернатива — винести в facade.
- **R-8.** Ручний парсер Compose без anchors і flow-style. Альтернатива — пакет `yaml`.
- **R-10.** Старих турів немає; битий `json` → `tour: null`.
- **R-11 (X-10).** План Project Context теж змінює `db/schema/context.ts` і генерує міграцію. Хто лягає другим, робить rebase схеми й генерує наступний номер; snapshot-и `meta/` мають іти послідовно — не генерувати дві міграції паралельно на різних гілках без перегенерації.
- **R-12 (X-15).** На OpenRouter без `usage.cost` `priceBook.estimate` може запустити фоновий `GET /models`. Це не модельний виклик: NFR-4 рахує лише completion-запити, рішення користувача. Документує doc-writer.
- **R-13 (S-2).** Ідемпотентність T15 при повторному прогоні на тій самій БД спирається на підрядковий збіг `--name` в agent-browser. Однакові accessible names для Generate і Regenerate свідомо не робимо: «Regenerate» з aria-label «Generate…» порушує WCAG 2.5.3 (label-in-name), а S16 AC-10 фіксує назву Generate. Якщо збіг точний, flow клікає «Generate onboarding tour», а ідемпотентність забезпечує свіжа hermetic DB на кожен прогін `./scripts/e2e.sh` і CI. Це записується в e2e README і `e2e/CLAUDE.md`.
- **R-14.** Шов `{ baseURL }` у конструкторах OpenAI й Anthropic — лише для тестів, дефолти без змін.
- **R-15 (S-8).** Назва репо береться з клієнтського списку репо, а не з відповіді onboarding. Поки список вантажиться, посилань «Open» немає. Альтернатива — додати `full_name` у `OnboardingResponse` (зміна контракту; відхилено).

## 11. Поза межами
- **P-7** — завищення `filesIndexed` в incremental: окрема задача.
- NG-1…NG-10 SPEC-15, NG-1…NG-6 SPEC-16.
- MCP-інструмент, hotness, пакети монорепо, історія турів.
- Зміна контракту `IndexState` (S16 Q-4 закрито без неї).
- Зміна наявних `getTopFilesByRank` і `getCriticalPaths` (S-7).

## 12. Відкриті питання
- **Q-1.** Чи збігає agent-browser `find role button click --name "<name>"` за підрядком? Не блокує; закриває test-writer першим пунктом T15. Fallback описано в R-13 і A-18.
- Закриті:
  - Q-1 (старе), X-11 → S16 AC-58 R1;
  - Q-2 → S15 AC-76;
  - Q-3 → верифіковано рев'ю (`core.d.ts`);
  - Q-4 → порядок nav (рішення користувача);
  - Q-5 → S15 AC-75;
  - S16 Q-4 → `IndexState.reason`.

## 13. Припущення
- **A-1.** Lockfile визначається за `walk.rootFiles`.
- **A-2.** `LANGUAGE_BY_EXT`: ts/tsx/mts/cts→TypeScript, js/jsx/mjs/cjs→JavaScript, py→Python, go→Go, rs→Rust, java→Java, kt/kts→Kotlin, rb→Ruby, php→PHP, cs→C#, swift→Swift, c/h→C, cc/cpp/cxx/hpp→C++, scala→Scala, sh→Shell. Сортування: files DESC, language ASC.
- **A-4.** Entry point — файл, який не виключений, не імпортується жодним індексованим файлом і сам імпортує ≥ 1 файл.
- **A-5.** Причини файлів у турі — структуровані дані; англійський текст будується лише для prompt.
- **A-6.** Формати кроків запуску:
  - env: `cp .env.example .env  # KEY1 KEY2`;
  - services: `docker compose up -d svc…`;
  - make лише коли pm = `none`;
  - без `dev` чи `start` кроку Run немає.
- **A-7.** Порядок розділів = порядок ключів `Onboarding`; клієнт бере `SECTION_IDS`.
- **A-8.** Цілі (≤ 16 шляхів) входять у бюджет і не ріжуться; `truncated` ставиться лише при різанні понад 6 000.
- **A-9.** `reasons` = перша skeleton-причина + усі застосовні partial-причини в порядку таблиці (з урахуванням AC-76).
- **A-10.** `files_indexed` і `files_total` беруться з `repo_facts.sourceFiles`; без фактів — `state.filesIndexed` для обох.
- **A-11.** «Facts exist» = pm ≠ `none`, scripts, compose, env keys, make targets або README; languages не рахуються.
- **A-12.** Не-uuid id → 422; для `_` клієнт запит не робить.
- **A-13.** `pickRepo` і `notFound` — власні тексти в `onboarding`; «repo list» = `/`.
- **A-14.** `index_sha` = поточний `lastIndexedSha` або null.
- **A-15.** Обрізання шляху посередині — за символами; повний шлях у `title` і `aria-label`.
- **A-16.** Невдалий виклик: tokens 0, `cost_usd` null, `llm_calls` 1. Мова моделі — англійська.
- **A-17.** Модель у порожньому стані (S16 AC-11) — це workspace-override `feature_models.onboarding.model` або `defaultModel` запису `onboarding` з `client/src/lib/feature-models.ts`. Поки settings вантажаться, рядок не показується; при помилці settings показується дефолт. Провайдер не показується (AC-11 вимагає лише модель).
- **A-18.** Якщо `--name` в agent-browser збігається точно, T15 клікає «Generate onboarding tour» і покладається на свіжу hermetic DB на кожен прогін (R-13).
