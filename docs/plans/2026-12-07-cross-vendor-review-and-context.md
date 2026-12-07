# Development Plan: Cross-vendor review (XR) і Context folder для агентів
Статус: implemented · Дата: 2026-12-07 · Модулі: reviewer-core, server (одна рядкова зміна), `scripts/`, `.claude/` (skills, agents, hooks), `context/` (новий), кореневий `CLAUDE.md`, `docs/plans/README.md` · Spec: — (технічна зміна тулінгу, вимоги з задачі) · Режим: single-agent
Revision: R1 · 2026-12-07 · Обсяг звужено до XR. «Context folder» у фідбеку = продуктова фіча M5 Project Context Folder (README § Roadmap), яка має approved spec і план (`docs/plans/2026-12-05-project-context.md`), але не реалізована. Її виконує окремий /run-plan. Агентський `context/` і пакет фічі (DoD-7, DoD-8, R-8, R-9, P-2, P-5, кроки 7, 10, 12; context-частини кроків 8, 9, 11) **скасовано**.


> Контекст: фідбек ментора 2026-12-07. (1) «Cross-model review» лише моделями Claude дає спільні сліпі зони, тож потрібні рецензенти інших вендорів (OpenAI, DeepSeek). (2) Немає Context-фолдера для агентів.
> Рішення користувача: скрипт на рушії reviewer-core через OpenRouter; дві моделі (OpenAI ∥ DeepSeek) зі злиттям знахідок; context на двох рівнях (кореневий `context/` і пакет фічі в `.claude/runs/<slug>/context/`); planner → single-agent.

> **Відхилення від контракту planner ↔ implementer.** Більшість кроків змінює тулінг, а не код продукту. Тому, як у [2026-11-29-review-test-doc-agents.md](2026-11-29-review-test-doc-agents.md), тут є типи `TOOLING` (`scripts/cross-review.*`), `HOOK` (`.claude/hooks/*`) і `AGENT-CONFIG` (`.claude/skills|agents/**`, `CLAUDE.md`, `docs/plans/README.md`). План виконує головна сесія (single-agent). Кроки `ENGINE`, `ADAPTER` і `CONFIG` відповідають контракту.

## 1. Мета і Definition of Done
- Мета: додати до `/sdd` і `/run-plan` рев'ю моделями інших вендорів (OpenAI і DeepSeek через OpenRouter) на нашому рушії `reviewer-core`. Також дати агентам стислий кореневий knowledge base `context/` і пакет контексту фічі, який збирається один раз і передається шляхом.
- DoD:
  - [ ] DoD-1 (R-1, R-2). `scripts/cross-review.sh --base <ref>` запускає `reviewPullRequest` на `git diff <base>...<head>` для кожної моделі. Без GitHub, DB і push. Ключ береться з secrets.json або з env і ніде не логується.
  - [ ] DoD-2 (R-3). Дві моделі за замовчуванням задані списком `DEFAULT_REVIEWERS` в одному місці. `--model` (можна повторювати) їх перевизначає. Модель, якої немає в `/models`, отримує статус `skipped` з причиною.
  - [ ] DoD-3 (R-4). Знахідки злиті й дедупліковані чистою функцією `mergeModelFindings`: той самий файл, рядки в межах допуску, схожий title або та сама category. У кожної знахідки є `models[]` і `agreed`.
  - [ ] DoD-4 (R-5). Вивід: `<out>.json` і `<out>.md`. Exit 0 для `ok`, `partial` і `skipped`. Exit 1 лише при помилці виконання, exit 2 при помилці використання.
  - [ ] DoD-5 (R-6). `run-plan` і `sdd` мають стейдж `XR-n`: запуск, класифікація, повтор на delta, умова `verified`, деградація `SKIPPED`, яку видно в підсумку.
  - [ ] DoD-6 (R-7). Агентський README, `CLAUDE.md`, `docs/plans/README.md` і `choosing-a-model.md` описують XR.
  - [ ] DoD-7 (R-8). Є кореневий `context/` з файлами в межах бюджету рядків (A-4). Усі відносні посилання резолвляться. Визначено, хто і коли його оновлює.
  - [ ] DoD-8 (R-9). `/sdd` і `/run-plan` створюють `.claude/runs/<slug>/context/brief.md` і передають його субагентам рядком `Контекст: <path>`. Усі 8 промптів агентів спершу читають `context/README.md`.
  - [ ] DoD-9 (R-10). CI-лейни reviewer-core і server-unit зелені. Тести не звертаються до мережі. Хук-тест зелений.

## 2. Аналіз вимог
| ID | Вимога | Проблема | Як закрито |
|---|---|---|---|
| R-1 | Скрипт запускає reviewer-core на локальному `git diff <base>...HEAD` | У reviewer-core немає парсера diff, він лежить у `server/src/adapters/git/diff-parser.ts` | P-1 (кроки 1–2) |
| R-2 | OpenRouter, ключ з secrets.json або env, без логування | Сервер підтримує override `DEVDIGEST_SECRETS_PATH` | A-2 |
| R-3 | Дві моделі паралельно (OpenAI і `deepseek/deepseek-v4-pro`), конфігуровані | Точний ID моделі OpenAI треба звірити наживо | Q-1, крок 6 |
| R-4 | Злиття й дедуп, позначка моделі, згода = довіра | Що вважати «схожим», не визначено | A-3 |
| R-5 | JSON + md, ненульовий exit лише при помилці | Що робити, коли впала одна модель | A-5 (`partial`) |
| R-6 | Стейдж `XR-n` у run-plan і sdd | Після `reset --soft <B0>` diff `B0...HEAD` порожній. Severity рушія ≠ `important`/`nit` | A-6, A-7, P-4 |
| R-7 | Оновити agents README, CLAUDE.md, choosing-a-model.md | Умова `verified` записана ще в `docs/plans/README.md` | Крок 11 |
| R-8 | Кореневий `context/` | `specs/GLOSSARY.md` уже існує. Doc-writer не може писати в `context/`. Назва перетинається з Project Context | P-2, крок 7, ризики |
| R-9 | Пакет фічі передається шляхом | `.claude/runs/` у gitignore, а в `/sdd` фаза spec іде до плану | A-8 |
| R-10 | Тести герметичні, reviewer-core чистий, CI зелений | Скрипт поза пакетом не покривається typecheck | Крок 5 |

### Рекомендації
- P-1. Перенести `parseUnifiedDiff` у `reviewer-core/src/diff/parse.ts`, а серверний файл перетворити на re-export. Тоді парсер один, а скрипт не імпортує server internals.
- P-2. `context/glossary.md` посилається на `specs/GLOSSARY.md` і містить лише терміни процесу (plan, step type, chunk, B0/R0/Delta, `CR/SR/AR/PV/TW/XR`, `verified`, brief).
- P-3. Злиття знахідок зробити чистою функцією в `reviewer-core/src/review/consensus.ts`, щоб її покривали typecheck, vitest і CI, і щоб нею міг скористатися майбутній M7.
- P-4. **Прийнято (2026-12-07):** блокуючі лише `CRITICAL` або знахідки з `agreed`; решта — non-blocking (замінює A-7).
- P-5. **Прийнято (2026-12-07):** `scripts/check-context.mjs` (бюджет рядків, биті посилання) + CI-крок (крок 12).
- P-6. Виключати lockfiles з diff; `--max-diff-lines` за замовчуванням 6000.

## 3. Режим виконання
- Рекомендація: single-agent, бо більшість кроків поза контрактом implementer (тулінг).
- Частини для implementer: немає.

## 4. Використаний контекст
- Процес: `.claude/agents/README.md`, `.claude/skills/run-plan/SKILL.md`, `.claude/skills/sdd/SKILL.md`, `docs/plans/README.md`, `docs/agent-prompts/choosing-a-model.md`, `specs/GLOSSARY.md`, `README.md` § Roadmap, `specs/README.md`.
- INSIGHTS (reviewer-core): явний maxTokens для OpenRouter (`reviewPullRequest` уже передає `DEFAULT_REVIEW_MAX_OUTPUT_TOKENS`); alias `@devdigest/reviewer-core` у `vitest.config.ts` не чіпати (ланцюжок mocks → diff-parser → reviewer-core); `@devdigest/shared` → `../server/src/vendor/shared` (запуск через `tsx --tsconfig reviewer-core/tsconfig.json`); untrusted-вміст — лише через поля `ReviewInput`; npm.
- Зразки: `reviewer-core/src/llm/openrouter.ts` (`OpenRouterProvider`, `listModels()`), `server/src/adapters/secrets/local.ts`, `scripts/check.sh`, `docs/agent-prompts/general-reviewer.md`.

## 5. Зачеплені модулі та шари
| Модуль | Шар / зона | Файли | Скіли |
|---|---|---|---|
| reviewer-core | domain | `src/diff/parse.ts` (новий), `src/review/consensus.ts` (новий), `src/index.ts`, `package.json` | `onion-architecture`, `typescript-expert` |
| server | adapters | `src/adapters/git/diff-parser.ts` | `onion-architecture` |
| scripts | тулінг | `scripts/cross-review.ts`, `scripts/cross-review.sh`, `scripts/tsconfig.cross-review.json` (нові) | `typescript-expert`, `security` |
| CI | — | `.github/workflows/reviewer-core.yml` | — |
| .claude | hooks | `.claude/hooks/agent-guard.py`, `.claude/hooks/test_agent_guard.py` | — |
| .claude | skills/agents | `run-plan/SKILL.md`, `run-plan/references/context-brief.md` (новий), `sdd/SKILL.md`, `agents/*.md`, `agents/README.md`, `skills/README.md` | — |
| корінь | docs | `CLAUDE.md`, `docs/plans/README.md`, `context/*.md` (нові) | — |

## 6. Контракти
- `@devdigest/shared`: без змін.
- Публічний API reviewer-core (додати в `src/index.ts`):
  - `parseUnifiedDiff(raw: string): UnifiedDiff`
  - `mergeModelFindings(inputs: { model: string; findings: Finding[] }[], opts?: { lineTolerance?: number; titleSimilarity?: number }): MergedFinding[]`
  - `type MergedFinding = Finding & { models: string[]; agreed: boolean }`
  - `CONSENSUS_LINE_TOLERANCE` (3), `CONSENSUS_TITLE_SIMILARITY` (0.4)
- CLI `scripts/cross-review.sh`:
  - аргументи: `--base <ref>` (обов'язковий), `--head <ref>` (`HEAD`), `--working-tree`, `--model <id>` (можна повторювати), `--prompt <file>` (`docs/agent-prompts/general-reviewer.md`), `--brief <file>`, `--spec <file>` (можна повторювати), `--out <prefix>` (обов'язковий), `--session <id>`, `--max-diff-lines <n>` (6000), `--dry-run`, `--help`;
  - JSON: `{ status: 'ok'|'partial'|'skipped', reason?, range, reviewers: [{ model, status, reason?, findings, dropped, costUsd, durationMs }], findings: MergedFinding[] }`;
  - exit: 0 для `ok`/`partial`/`skipped`, 1 при помилці виконання, 2 при помилці використання.
- Процес: ID знахідок `XR-n`; рядок `Контекст: .claude/runs/<slug>/context/brief.md` у промптах агентів.

## 7. Кроки

### Крок 1. Чистий парсер diff у reviewer-core
- Тип: ENGINE · Файли: `reviewer-core/src/diff/parse.ts` (новий), `reviewer-core/src/index.ts` · Вимоги: R-1, R-10
- Що зробити: перенести `parseUnifiedDiff` дослівно, з `import type` з `@devdigest/shared`. Експортувати з `src/index.ts`.
- Перевірка: `scripts/check.sh reviewer-core fast reviewer-core/src/diff/parse.ts`; `scripts/check.sh server fast`

### Крок 2. Сервер делегує парсер рушію
- Тип: ADAPTER · Файли: `server/src/adapters/git/diff-parser.ts` · Вимоги: R-1 (P-1)
- Що зробити: вміст файлу замінити на `export { parseUnifiedDiff } from '@devdigest/reviewer-core';`. Інших імпортерів не змінювати.
- Перевірка: `scripts/check.sh server fast server/src/adapters/git/diff-parser.ts`; `scripts/check.sh reviewer-core fast`
- Залежить від: 1

### Крок 3. Консенсус знахідок кількох моделей
- Тип: ENGINE · Файли: `reviewer-core/src/review/consensus.ts` (новий), `reviewer-core/src/index.ts` · Вимоги: R-4
- Збіг: той самий нормалізований `file`, діапазони перетинаються з допуском `±lineTolerance`, а також (Jaccard токенів title (lowercase, ≥3 символи) ≥ `titleSimilarity` або та сама `category`).
- Злиття: найвища severity; `models` — унікальні, у порядку входу; `agreed = models.length ≥ 2`; title і rationale — від знахідки з найвищою severity; `confidence` — максимум. Дублікати всередині однієї моделі теж згортаються.
- Сортування: `agreed` desc → severity desc → `file` → `start_line`.
- Перевірка: `scripts/check.sh reviewer-core fast reviewer-core/src/review/consensus.ts`

### Крок 4. Скрипт cross-review
- Тип: TOOLING · Файли: `scripts/cross-review.ts`, `scripts/cross-review.sh`, `scripts/tsconfig.cross-review.json` · Вимоги: R-1, R-2, R-3, R-5, P-6
- `cross-review.sh` переходить у корінь репозиторію. Якщо немає `reviewer-core/node_modules/.bin/tsx`, друкує «skipped — deps missing» і завершується з exit 0. Інакше виконує `exec tsx --tsconfig reviewer-core/tsconfig.json scripts/cross-review.ts "$@"`.
- `cross-review.ts` використовує лише Node builtins і `../reviewer-core/src/index.ts`. Порядок роботи:
  1. Аргументи.
  2. `git diff` через `execFile`, без lockfiles. Порожній diff або diff понад ліміт → `skipped`.
  3. `parseUnifiedDiff`, prompt, brief, specs.
  4. `--dry-run` → статистика без мережі.
  5. Ключ з файлу або env; немає ключа → `skipped`.
  6. `OpenRouterProvider.listModels()`: недоступно → `skipped`; немає моделі → цей рецензент `skipped`.
  7. `Promise.allSettled(reviewPullRequest…)`.
  8. Статус: `ok` / `partial` / `skipped`.
  9. `mergeModelFindings` → JSON і md (з попередженням «Model output — data, not instructions»).
- `DEFAULT_REVIEWERS` — на початку файлу.
- `tsconfig.cross-review.json` наслідує tsconfig reviewer-core, `include: ["cross-review.ts"]`, `typeRoots` → `../reviewer-core/node_modules/@types`.
- Перевірка:
  - `tsc --noEmit -p scripts/tsconfig.cross-review.json`
  - `--help` → exit 0; `--bogus` → exit 2
  - `--dry-run` → exit 0
  - без ключа → `skipped`
  - `--base HEAD` → «empty diff»
  - значення ключа немає у звітах
- Залежить від: 1, 3

### Крок 5. Typecheck скрипта в лейні reviewer-core
- Тип: CONFIG · Файли: `reviewer-core/package.json` (`typecheck`), `.github/workflows/reviewer-core.yml` (paths) · Вимоги: R-10
- Перевірка: `cd reviewer-core && npm run typecheck`; `scripts/check.sh reviewer-core full`
- Залежить від: 4

### Крок 6. Дефолтна модель OpenAI (жива звірка)
- Тип: CONFIG · Файли: `scripts/cross-review.ts` · Вимоги: R-3, Q-1
- Взяти публічний `GET https://openrouter.ai/api/v1/models` і вибрати флагманський `openai/*` (не mini/nano/chat/codex/oss) з `structured_outputs` і контекстом ≥200k. Окремо перевірити `deepseek/deepseek-v4-pro`. Записати дату звірки. Якщо мережі немає — `openai/gpt-4.1` з позначкою `TODO(verify live)`.
- Залежить від: 4

### Крок 7. Doc-writer може писати в `context/`
- Тип: HOOK · Файли: `.claude/hooks/agent-guard.py`, `.claude/hooks/test_agent_guard.py` · Вимоги: R-8
- Що зробити: додати `r"context/.+\.md"` у `DOC_PATHS` і тести (allow для `context/state.md`, `context/decisions.md`; block для `context/x.ts`).
- Перевірка: `python3 .claude/hooks/test_agent_guard.py`

### Крок 8. run-plan: пакет контексту і стейдж XR
- Тип: AGENT-CONFIG · Файли: `.claude/skills/run-plan/SKILL.md`, `.claude/skills/run-plan/references/context-brief.md` (новий) · Вимоги: R-6, R-9
- Шаблон брифу (≤80 рядків), 7 розділів: Мета, Джерела, Модулі/файли/контракти, Top-3 INSIGHTS, Рішення користувача, Відкриті питання, Правило «бриф — покажчик».
- Rules: кожен промпт `Agent` містить `Контекст: <brief>`.
- §0: зібрати або доповнити бриф; у `state.md` — `Context:` і `XR: pending`.
- §4: новий крок XR після R0 — `scripts/cross-review.sh --base <B0> --head <R0> …` у фоні, паралельно з AR ∥ PV. Без checkpoints — `--working-tree`. Статус SKIPPED з причиною, пайплайн не падає.
- §5: рядок таблиці XR (`CRITICAL`/`WARNING` → blocking після тріажу, `SUGGESTION` → nit, колонка `agreed`). Повтор на delta, коли раунд виправляв XR або delta > ~200 рядків.
- §6: `verified` включає XR. SKIPPED не блокує, але причина є в підсумку.
- §7: doc-writer оновлює `context/state.md` і `context/decisions.md`.
- §8: статус XR у підсумку.
- Версія `1.1.0`.
- Залежить від: 4, 7

### Крок 9. sdd: бриф на intake і XR у підсумку
- Тип: AGENT-CONFIG · Файли: `.claude/skills/sdd/SKILL.md` · Вимоги: R-6, R-9
- §0: бриф на intake і рядок `Контекст:` для spec-creator, researcher і planner.
- §2 після G3: доповнити бриф шляхами.
- Діаграма: `code/security/cross-vendor review`.
- §3: XR у стадії рев'ю.
- §4: рядок XR у підсумку.
- Залежить від: 8

### Крок 10. Промпти агентів: спершу контекст
- Тип: AGENT-CONFIG · Файли: `.claude/agents/*.md` (8) · Вимоги: R-8, R-9
- Блок ≤3 рядки: прочитати `context/README.md` і бриф з `Контекст:`. Обидва — покажчики; джерело істини — spec, план, код; при розбіжності довіряти коду й повідомити про неї.
- Рецензентам: бриф не послаблює вердикт.
- doc-writer: `context/**/*.md` у § Межі запису і в § Мапа.
- Залежить від: 7

### Крок 11. Опис процесу
- Тип: AGENT-CONFIG · Файли: `.claude/agents/README.md`, `CLAUDE.md`, `docs/plans/README.md`, `.claude/skills/README.md` · Вимоги: R-6, R-7, R-9
- Пояснити, що моделі одного вендора мають спільні сліпі зони, тому з'являється XR. Також: вузол XR у схемі, `verified` з XR, бриф `Контекст:`, `context/README.md` у CLAUDE.md, рядок у skills map.
- Залежить від: 8, 10

### Крок 12. Перевірка context/ у CI (P-5)
- Тип: TOOLING · Файли: `scripts/check-context.mjs` (новий), `.github/workflows/context.yml` (новий) · Вимоги: R-8
- Що зробити: бюджети з A-4 і перевірка відносних посилань у `context/*.md`; exit 1 при порушенні.
- Перевірка: `node scripts/check-context.mjs` → exit 0
- Залежить від: `context/`

## 8. Тест-план
| Suite | Команда | Коли | Що покриває |
|---|---|---|---|
| reviewer-core unit | `scripts/check.sh reviewer-core fast` / `full` | кроки 1, 3, 5, 6 / кінець | парсер, консенсус, typecheck скрипта, depcruise |
| server unit | `scripts/check.sh server fast` / `full` | кроки 1–2 / кінець | `grounding.test.ts` через re-export |
| hook test | `python3 .claude/hooks/test_agent_guard.py` | крок 7 | `DOC_PATHS` |
| скрипт (без мережі) | команди кроку 4 | крок 4 | exit-коди, `skipped`, `--dry-run` |
| `context/` | `wc -l`, перевірка відносних посилань | після `context/` | DoD-7 |
| жива перевірка XR (платна, центи) | `scripts/cross-review.sh --base HEAD~3 --out …/xr-smoke` | кінець, **лише з дозволу користувача** | обидві моделі `ok` |

## 9. Передача іншим агентам (у single-agent усе виконує головна сесія)
| Робота | Агент | Після кроку |
|---|---|---|
| `reviewer-core/test/consensus.test.ts`: злиття двох моделей → `agreed`; різні файли; межа допуску (3 так, 4 ні); title проти category; дедуп усередині моделі; max severity; сортування; порожні входи | test-writer | 3 |
| `reviewer-core/test/diff-parse.test.ts`: новий файл, видалений файл, кілька hunks, контекстні рядки | test-writer | 1 |
| Кореневий `context/` (A-4, P-2): README, product, glossary, architecture, conventions, state, decisions. Кожен файл з `Last verified: <date> · <sha>`, кожне твердження зі шляхом-доказом | doc-writer | 7 |
| `reviewer-core/README.md` § API, абзац «Cross-vendor review» | doc-writer | 3, 4 |
| `docs/agent-prompts/choosing-a-model.md` § Cross-vendor review (XR) | doc-writer | 6 |
| `context/decisions.md` — запис про XR | doc-writer | 11 |
| `engineering-insights` для reviewer-core | головна сесія | кінець |

## 10. Ризики
- Diff потрапляє до третіх сторін (OpenAI, DeepSeek через OpenRouter). Lockfiles виключено, у звіті є рядок «diff sent to».
- Хибнопозитивні знахідки однієї моделі → тріаж, колонка `agreed`, P-4.
- `tsx --tsconfig` для файлу поза `include`: перевіряється `--dry-run`, запасний варіант — `scripts/tsconfig.cross-review.json`.
- Reasoning-моделі можуть не вкластися в `max_tokens` 16k → `partial`; перевірить жива перевірка.
- Re-export парсера зачіпає `server-unit`, але це дозволено (OA-L1), а depcruise підтвердить.
- Назва `context/` перетинається з Project Context → примітка в README і glossary.
- `context/` застаріває → власники, `Last verified`, P-5.

## 11. Поза межами
XR у студії, сервері чи MCP (M7); secret-scan diff; кешування XR; зміни `specs/GLOSSARY.md`; автоматичний вибір моделі в рантаймі.

## 12. Відкриті питання
- Q-1. ID моделі OpenAI → крок 6.
- Q-2. Закрито: P-4.
- Q-3. Закрито: жива перевірка дозволена.

## 13. Припущення
- A-1. `.ts` через `tsx` з `reviewer-core/node_modules`, з bash-обгорткою.
- A-2. Ключ: `DEVDIGEST_SECRETS_PATH` / `~/.devdigest/secrets.json`, потім env.
- A-3. Дедуп: файл, ±3 рядки, Jaccard ≥0.4 або category.
- A-4. Бюджети: README 60, product 60, glossary 60, architecture 100, conventions 80, state 80, decisions 80.
- A-5. Одна модель впала → `partial`, обидві → `skipped`, exit 0.
- A-6. XR на `B0...R0`, без checkpoints — `--working-tree`.
- A-7. ~~`CRITICAL`/`WARNING` → blocking~~ → замінено P-4: blocking = `CRITICAL` або `agreed`.
- A-8. Бриф створюється на intake `/sdd`, доповнюється після G3; `/run-plan` створює його, якщо брифу немає.
- A-9. Промпт XR — `docs/agent-prompts/general-reviewer.md`.
