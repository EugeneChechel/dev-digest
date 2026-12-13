# Agents

Проєктні субагенти Claude Code для DevDigest. Цей файл описує, як вони пов'язані між собою: хто що робить, з якими правами, що отримує на вході й що повертає. Повні правила кожного агента лежать у його `<name>.md`, тут їх немає.

Скіли, на які посилаються агенти, перелічені в [../skills/README.md](../skills/README.md). Правила модулів описані в `<module>/CLAUDE.md`.

## Набір

| Агент | Статус | Відповідальність | Модель | Може писати? |
|---|---|---|---|---|
| [spec-creator](spec-creator.md) | активний | Пише feature spec (`specs/<module>/M<N>-<feature>.md`, SPEC-NN, EARS `AC-n`, англійською) у дві фази: `analysis` — питання, прогалини дизайну, corner cases, взаємодія модулів, UX-пропозиції з рекомендаціями; `write` — spec у `draft` з відповідями користувача | `opus` | лише `specs/` (хук) |
| [researcher](researcher.md) | активний | Знаходить і обґрунтовує відповідь на конкретне питання в репозиторії або в зовнішніх джерелах | `sonnet` | ні |
| [implementation-planner](implementation-planner.md) | активний | Перевіряє вимоги (погоджена spec або задача), повертає уточнення й рекомендації та готує Development Plan із прив'язкою до модулів, скілів, INSIGHTS.md і архітектурних обмежень; specs не пише; режим виконання (multi-agent / single-agent) лишає на вибір користувача | `opus` | ні |
| [implementer](implementer.md) | активний | Виконує план у `client/`, `server/`, `reviewer-core/`, `mcp/`, запускає наявні перевірки й звіряє свої зміни з планом | `sonnet` | так |
| [test-writer](test-writer.md) | активний | Пише нові тести (client, server, reviewer-core, mcp, e2e-флоу) за вимогами плану чи spec, запускає suite і звітує «вимога → тест → доказ» | `sonnet` | лише тестові файли (хук) |
| [architecture-reviewer](architecture-reviewer.md) | активний | Перевіряє архітектурні межі diff за правилами `OA-*`/`FUA-*`/depcruise і дві копії shared; сам запускає `pnpm arch` і depcruise | `opus` | ні |
| [plan-verifier](plan-verifier.md) | активний | Звіряє код з усіма пунктами плану й spec, повертає матрицю PASS / PARTIAL / MISSING / UNVERIFIED і вердикт | `opus` | ні |
| [doc-writer](doc-writer.md) | активний | Документує реалізоване в README, `<module>/docs/` (ADR, deep dives), `TESTING.md` зі схемами Mermaid, звіряючи твердження з кодом | `sonnet` | лише документацію (хук) |

Кожен агент має одну відповідальність. Безпекове рев'ю лишається окремим (скіл `security`), агента для нього немає. Рецензенти працюють зі свіжим контекстом, без міркувань автора коду, і на іншій моделі (`opus`), ніж автор (`sonnet`). Але `opus` і `sonnet` — моделі одного вендора, навчені на схожих даних, тож вони мають спільні сліпі зони й можуть пропускати помилки одна одної. Тому конвеєр додає **cross-vendor review (XR)**: той самий diff рецензують моделі інших вендорів (OpenAI і DeepSeek через OpenRouter) на нашому рушії `reviewer-core` (`scripts/cross-review.sh`).

## Потік

```mermaid
flowchart LR
  F[Фіча без approved spec] --> SC1[spec-creator<br/>analysis]
  SC1 -->|питання й пропозиції| SQ{{головна сесія:<br/>відповіді користувача}}
  SC1 -.->|запити R-n| RS[researcher × N<br/>паралельно]
  RS -.->|звіти| SQ
  SQ -->|рішення| SC2[spec-creator<br/>write]
  SC2 -->|spec · draft| SA{{головна сесія:<br/>погодження → approved}}
  SA --> U
  U[Задача / погоджена spec] --> R[researcher<br/>за потреби]
  R -->|звіт із джерелами| P[implementation-planner]
  U --> P
  P -.->|Потрібні уточнення| Q{{головна сесія:<br/>питання користувачу}}
  P -.->|знахідки щодо spec · ревізія| SC2
  Q -.-> P
  P -->|Development Plan · draft · Режим: ?| O{{головна сесія:<br/>режим + погодження → approved}}
  O -->|single-agent| S[головна сесія виконує<br/>кроки й передачі сама]
  O -->|multi-agent · /run-plan| I[implementer<br/>× частина плану]
  I -->|Implementation Report · план → implemented| PV1[plan-verifier<br/>completeness]
  PV1 -.->|INCOMPLETE · Режим: fix| I
  PV1 -->|COMPLETE| TW[test-writer<br/>якщо план доручає тести]
  PV1 -.->|тестів не доручено| CR
  TW -->|Test Report| CR[["/code-review high<br/>+ /security-review за потреби"]]
  CR --> AR[architecture-reviewer]
  CR --> PV[plan-verifier<br/>final]
  CR --> XR[["scripts/cross-review.sh<br/>OpenAI ∥ DeepSeek (XR)"]]
  XR -->|XR-n · або SKIPPED| G
  AR -->|Architecture Review| G{{головна сесія:<br/>показ знахідок → verified}}
  PV -->|Plan Verification| G
  G -.->|погоджені знахідки · Режим: fix ·<br/>повторне рев'ю лише Delta| I
  G -->|шлях до плану · verified| DW[doc-writer]
  DW -->|Documentation Report| C[користувач: коміт / PR]
```

Агенти не викликають один одного. Між ними все передає головна сесія; скіли `/sdd` (увесь конвеєр), `/new-spec` і `/run-plan` (по одній фазі) ([../skills/sdd](../skills/sdd/SKILL.md), [../skills/new-spec](../skills/new-spec/SKILL.md), [../skills/run-plan](../skills/run-plan/SKILL.md)) записують цей порядок як інструкцію для головної сесії, зберігають звіти й стан у `.claude/runs/<slug>/` (git-ignored) і передають агентам шляхи до звітів, а не їхній текст. Spec створюється до плану: spec-creator у фазі `analysis` нічого не пише, головна сесія показує його питання й пропозиції користувачеві, у фазі `write` spec записується як `draft`, а `approved` ставить головна сесія після погодження. Запити spec-creator до `researcher` (`R-n`) головна сесія запускає сама — кілька незалежних паралельно — і передає звіти в наступну фазу spec-creator. Якщо implementation-planner знаходить дефект spec, головна сесія повертає погоджену spec у `draft` з рядком `Revision:` і запускає spec-creator (`write`) з цими знахідками; після повторного погодження planner запускається знову. Режим виконання (multi-agent чи single-agent) обирає користувач: implementation-planner лише рекомендує, головна сесія питає перед погодженням плану. Схема вище від `implementer` і далі — це multi-agent; у single-agent режимі головна сесія виконує кроки плану і рядки «Передачі іншим агентам» сама, а рецензентів запускає лише на прохання користувача. Субагент починає роботу без історії розмови, тому план передається як файл або повний текст, а не переказом.

- `plan-verifier` запускається двічі: `Прохід: completeness` одразу після implementer — дешеві ворота перед тестами й рев'ю (чи всі кроки, DoD і контракти зроблено), і `Прохід: final` після test-writer — повна матриця з AC.
- Пошук багів і безпека — вбудовані скіли `/code-review high` і `/security-review` (другий — коли spec має недовірені входи або план чіпає auth, секрети, користувацький ввід); їх запускає головна сесія на pending-змінах фічі до `architecture-reviewer` ∥ `plan-verifier final`. Знахідки мають ID `CR-n`, `SR-n`.
- `architecture-reviewer` і `plan-verifier final` запускаються паралельно з однаковим діапазоном diff. Разом із ними у фоні запускається `scripts/cross-review.sh` на тому самому діапазоні. Це не субагент, а скрипт: `reviewPullRequest` з `general-reviewer` промптом для кожної не-Claude моделі, далі `mergeModelFindings` (дедуп, `agreed` = знахідку підняли ≥ 2 моделі). Знахідки мають ID `XR-n`. Блокуючі — `CRITICAL` або `agreed`. Головна сесія перевіряє кожну знахідку проти коду перед показом. Без ключа OpenRouter чи мережі стейдж отримує статус `SKIPPED` з причиною і не зупиняє конвеєр.
- Знахідки рецензентів автоматично не виправляються (крім класів, які користувач заздалегідь дозволив прапорцем `--auto-fix blocking|all`; цикл обмежений `--max-rounds`, застій чи `BLOCKED` ескалюються до користувача або до ревізії плану): головна сесія спершу показує їх користувачеві з доказами, погоджені виправлення йдуть назад через implementer у `Режим: fix`, а рецензенти перевіряють заново лише `Delta` (зміни після попереднього checkpoint) з попереднім звітом.
- `/run-plan` робить checkpoint-коміти `wip(<slug>): <етап>` між етапами — вони дають точні діапазони `B0...HEAD` і `Delta`; наприкінці головна сесія пропонує squash.
- `verified` = plan-verifier `VERIFIED` **і** architecture-reviewer `PASS` **і** кожна знахідка `CR` / `SR` / `TW` і кожна блокуюча `XR` виправлена (для XR — або відхилена з доказом) чи свідомо прийнята користувачем. XR `SKIPPED` не блокує `verified`, але причину видно в підсумку.

## Контракт implementation-planner ↔ implementer: типи кроків

Перевірки модулів запускаються через `scripts/check.sh`: після кожного кроку — `fast` (typecheck + `vitest related` на змінених файлах), один раз наприкінці запуску implementer — `full` (typecheck + увесь unit + `pnpm arch` / depcruise / `npm run arch`; `--build`, `--it` за потреби). Перевірки з колонки нижче, що входять у `full` (arch, depcruise, unit, build), виконуються саме там; після кроку — лише ті, яких у `check.sh` немає (`diff` копій shared, `db:generate`, typecheck споживача через `check.sh server fast`).

Implementation-planner планує **лише** кроки цих типів, бо саме їх уміє виконати implementer. Specs не плануються жодним типом: їх пише окремий процес (`spec-creator` або користувач), planner їх лише читає. Усе інше planner передає іншим агентам у розділі плану «Передача іншим агентам». Це єдине джерело контракту: обидва агенти читають цю таблицю, своїх копій не тримають. Скіли для кожного шляху задає таблиця «Path → skills map» у [../skills/README.md](../skills/README.md).

| Тип | Що входить | Сторона | Обов'язкова перевірка (крім стандартних для модуля) |
|---|---|---|---|
| `UI` | `client/src/app/**` (сторінки, `_components`), `src/components/**`, стилі Tailwind | frontend | `pnpm arch` |
| `UI-DATA` | `client/src/lib/api.ts`, хуки `src/lib/hooks/*`, query keys, константи `src/lib` | frontend | `pnpm arch` |
| `I18N` | ключі в `client/messages/<locale>/*.json`, для **кожної** локалі | frontend | `pnpm test` |
| `API` | `server/src/modules/<name>/` (routes, service, repository), реєстрація в `src/modules/index.ts`, новий модуль через `new-module.mjs` | backend | depcruise |
| `ADAPTER` | `server/src/adapters/*`, порт в `@devdigest/shared`, wiring у `src/platform/container.ts`, мок у `src/adapters/mocks.ts` | backend | depcruise, server unit |
| `DB` | Drizzle-схема в `server/src/db/`, міграція через `pnpm db:generate`, `seed.ts` | backend | server integration (за наявності Docker). `db:migrate` на dev-DB не запускається |
| `ENGINE` | `reviewer-core/src/**`, експорт у `src/index.ts`, промпт-слоти | backend | `pnpm typecheck` у `server/` |
| `MCP` | `mcp/src/**`, `mcp/package.json` + `package-lock.json`, `mcp/tsconfig.json`, `mcp/tsup.config.ts`, `mcp/vitest.config.ts`, `mcp/.dependency-cruiser.cjs`, `scripts/mcp.sh`, `.github/workflows/mcp.yml` | backend | `npm run typecheck`, `npm run arch` (через `nvm exec --silent`), `npm run build`, `npm test` у `mcp/` |
| `CONTRACT` | Zod-контракти `@devdigest/shared` в **обох** копіях: `server/src/vendor/shared` і `client/src/vendor/shared` | обидві | `diff` обох копій для змінених файлів, typecheck усіх споживачів, `pnpm build` у `client/` |
| `CONFIG` | налаштування й моделі (settings), env через `SecretsProvider`, нова залежність **лише якщо план називає пакет і версію** | обидві | typecheck |
| `TEST-UPDATE` | зміна **наявного** тесту, коли план явно змінює поведінку, яку тест перевіряє | обидві | тест модуля |

Що implementation-planner **не** включає в кроки implementer, а передає далі:

| Робота | Кому |
|---|---|
| Нові unit/integration тести, нові e2e-флоу (`e2e/flows/*.flow.json`) | `test-writer` |
| README, `docs/`, ADR, діаграми | `doc-writer` |
| Архітектурне рев'ю, безпекове рев'ю, звірка коду з планом | `architecture-reviewer`, `security`-рев'ю, `plan-verifier` |
| Коміти, PR, застосування міграцій на dev-DB, зовнішні дослідження | користувач / головна сесія (`researcher`) |

## spec-creator

- **Вхід:** `Фаза: analysis | write`; опис фічі (milestone, модулі, якщо відомі); для `write` — відповіді користувача на `Q-n` / `P-n` зі звіту аналізу; звіти researcher на запити `R-n`; для зміни — шлях до наявної spec (з `Revision:`, якщо її повернули з `approved`) і знахідки implementation-planner.
- **Читає сам:** кореневі `CLAUDE.md`, `README.md` (roadmap), `TESTING.md`; модульні `CLAUDE.md`, `README.md`, `docs/`, `INSIGHTS.md` лише модулів фічі; spec зачеплених модулів у `specs/`, `specs/GLOSSARY.md`; контракти `@devdigest/shared`, маршрути, хуки, MCP-інструменти на швах; дизайн — `docs/design/**` і `DevDigest Design (standalone).html` (стиснутий бандл: читає лише скриптом `read-design.mjs` скіла `spec-writing`).
- **Скіли:** передзавантажені `spec-writing` (EARS, чек-листи якості й аналізу, скрипти `lint-spec.mjs` і `read-design.mjs`) і `mermaid-diagram`; `security` читає через `Read`, коли фіча має недовірені входи. Скіли реалізації (onion, frontend-ui-architecture тощо) свідомо не підключені: «як» — зона planner.
- **Рівень деталізації:** spec — вхід для implementation-planner: поведінка, EARS-критерії, схеми workflow і комунікації між сервісами (Mermaid), контракти на межі; зазвичай без деталей імплементації (файли, класи, шари, колонки, бібліотеки — це план).
- **Робота:** аналіз за групами — прогалини дизайну, стани UI, corner cases, взаємодія модулів, UX, a11y/i18n, недовірені входи, NFR; кожна знахідка з доказом і рекомендацією. Суперечність дизайну й коду — пропозиція, а не вимога.
- **Вихід:** `analysis` — звіт «Аналіз для spec» (`Q-n` з позначкою блокує / не блокує, `P-n`, запити `R-n` для researcher, план spec, self-check A1–A6). `write` — spec за шаблоном (`Spec ID` наскрізний, `Status: draft`, 9 розділів, `AC-n` у формі EARS: The / WHEN / WHILE / IF…THEN / WHERE + `shall`), рядок індексу; AC з `(verify: …)`, трасованість G → US → AC, обов'язкові категорії NFR; Spec Report з картою «рішення → де», матрицею трасованості й self-check W1–W10. Фіча в кількох модулях — spec у кожному, взаємні `Related:`.
- **Дозволи:** `tools: Read, Grep, Glob, Edit, Write, Bash`; `disallowedTools: Agent, WebSearch, WebFetch, NotebookEdit, Skill`; `permissionMode: acceptEdits`; хук `agent-guard.py spec-writer`: Bash як readonly плюс точний allowlist `node .claude/skills/spec-writing/scripts/{lint-spec,read-design}.mjs …` (`SPEC_SCRIPTS`); Write/Edit лише `specs/<module>/M<N>-<feature>.md` (нова — тільки `draft`; редагування — тільки поки `draft`; у non-draft spec — лише рядок `Status:` → `superseded by SPEC-NN`) і додавання рядків в індекс `specs/README.md` та глосарій `specs/GLOSSARY.md`.

## researcher

- **Вхід:** конкретне питання з типом дослідження (репозиторій, зовнішні джерела чи змішане), межами та критерієм готовності. Якщо питання нечітке, агент повертає лише блок «Потрібні уточнення».
- **Вихід:** звіт із розділами «Коротка відповідь», «Висновки» (з оцінкою впевненості), «Докази», «Джерела» або «Карта місць», «Припущення» та обов'язковий розділ «Не знайдено».
- **Дозволи:** `tools: Read, Grep, Glob, Bash, WebSearch, WebFetch`; `disallowedTools: Write, Edit, NotebookEdit, Skill`. Записні Bash-команди блокує хук `agent-guard.py readonly`.

## implementation-planner

- **Вхід:** шлях до spec зі статусом `approved` у `specs/<module>/` або — для технічної зміни без нової поведінки — опис задачі з вимогами; звіт researcher, якщо треба було дослідити зовнішні практики; відповіді користувача на попередні «Потрібні уточнення».
- **Не робить:** не пише, не редагує й не планує specs (типу кроку `SPEC` немає); spec `draft` або відсутня spec для фічі → лише «Потрібні уточнення» з рекомендацією `spec-creator`.
- **Скіли:** передзавантажені `frontend-ui-architecture` і `onion-architecture`. Решту frontend- і backend-скілів читає через `Read` за картою «Path → skills map».
- **Читає сам:** кореневий і модульні `CLAUDE.md`, `README.md`, `docs/` (зокрема ADR), `specs/<module>/`, `<module>/INSIGHTS.md`, `TESTING.md`, `docs/plans/`, контракт типів кроків (вище).
- **Робота:** спершу перевіряє вимоги (однозначність, перевірюваність, повнота, узгодженість з кодом/ADR/INSIGHTS, обсяг); блокуючі неясності → лише «Потрібні уточнення» з запитаннями, рекомендаціями й попередньою рекомендацією режиму. Рекомендації щодо «як» застосовує в плані, а ті, що змінюють вимоги, лишає на рішення користувача.
- **Вихід:** Development Plan зі статусом `draft`, `Режим: ?` і такими розділами: мета й Definition of Done, аналіз вимог і рекомендації, режим виконання (рекомендація multi-agent / single-agent для питання користувачу), використаний контекст (spec, INSIGHTS із цитатами, ADR), зачеплені модулі та шари, контракти (`@devdigest/shared`, API, DB/міграції, UI-маршрути), пронумеровані кроки (тип кроку, файли, скіл і конкретне правило, команда перевірки), тест-план із наявних suite, ризики, передача іншим агентам, поза межами, відкриті питання. Головна сесія зберігає план у `docs/plans/` (правила в [../../docs/plans/README.md](../../docs/plans/README.md)), питає користувача про режим виконання і після погодження ставить статус `approved` та обраний `Режим`.
- **Дозволи:** тільки читання. `tools: Read, Grep, Glob, Bash`; `disallowedTools: Write, Edit, NotebookEdit, Skill, Agent`; `permissionMode: plan`; хук `agent-guard.py readonly`. Поле `memory` навмисно не задано, бо воно автоматично вмикає Write і Edit.

## implementer

- **Вхід:** шлях до Development Plan зі статусом `approved`, `Режим: steps` і, за потреби, частина кроків (`Кроки: N–M`, кожна частина — окремий запуск зі свіжим контекстом); або `Режим: fix` — план зі статусом `implemented` і погоджені знахідки рецензентів (ID, `файл:рядок`, що очікується).
- **Скіли:** передзавантажені `engineering-insights`, `frontend-ui-architecture` і `onion-architecture`. Решту frontend- і backend-скілів викликає через `Skill` за кроком плану або за картою «Path → skills map».
- **Робота:** виконує кроки всіх типів із контракту вище, як frontend, так і backend. Перед роботою читає `INSIGHTS.md` модуля. Після кожного кроку — `scripts/check.sh <module> fast` і обов'язкова перевірка типу кроку, якої немає в `check.sh`; наприкінці запуску — `scripts/check.sh <module> full` (з `--it` лише за змін DB, Docker перевіряє скрипт). Крок поза контрактом позначає `BLOCKED`. У `Режим: fix` виконує лише знахідки (FIXED / BLOCKED / DISPUTED), без контракту типів.
- **Вихід:** Implementation Report: статус кожного кроку (DONE, PARTIAL, BLOCKED) або знахідки (у `fix`), змінені файли, кожна виконана команда з exit code і хвостом виводу, відхилення від плану з причиною, що не зроблено, файли, на які рецензентам варто подивитися, записані інсайти.
- **Дозволи:** `tools: Read, Grep, Glob, Edit, Write, Bash, Skill`; `disallowedTools: Agent, WebSearch, WebFetch, NotebookEdit`; `permissionMode: acceptEdits`; `skills: engineering-insights` передзавантажено. Промпт забороняє `git commit` і `git push`, `docker compose down -v`, e2e на dev-DB та зміни поза файлами з плану. Більшість заборон технічно блокує хук `agent-guard.py implementer`: коміти й push, руйнівні git- і docker-команди, e2e на dev-стеку, правки baseline-файлів і `INSIGHTS.md`. Onion-перевірку правок робить проєктний `PostToolUse`-хук `onion-check.sh`.

## test-writer

- **Вхід:** шлях до плану зі статусом `implemented` і рядки «Передача іншим агентам», адресовані test-writer, або явний перелік поведінки з критерієм «готово». Інакше — «Потрібні уточнення».
- **Скіли:** передзавантажені `engineering-insights` і `react-testing-library`. `fastify-best-practices`, `drizzle-orm-patterns`, `zod`, `typescript-expert` викликає через `Skill` за картою; `onion-architecture/references/testing.md` (OA-T1) читає через `Read`.
- **Робота:** обирає шар тесту (OA-T1, RTL, e2e), пише тест, запускає suite модуля, для кожного тесту називає регресію, яку він ловить. Червоний тест через дефект продукту лишає червоним і звітує, а не послаблює. Продукт, моки, конфіги, i18n не змінює → `BLOCKED`.
- **Вихід:** Test Report: покриття вимог (вимога → тест → шар → регресія → статус GREEN / RED / SKIPPED / BLOCKED), записані файли, перевірки з exit code, дефекти продукту, не покрито, інсайти.
- **Дозволи:** `tools: Read, Grep, Glob, Edit, Write, Bash, Skill`; `disallowedTools: Agent, WebSearch, WebFetch, NotebookEdit`; `permissionMode: acceptEdits`; `maxTurns: 60`; хук `agent-guard.py test-writer`: правила implementer + Edit/Write лише на тестових шляхах + заборона shell-запису файлів, встановлення пакетів, `npx`, міграцій, `vitest -u`, inline-коду.

## architecture-reviewer

- **Вхід:** діапазон `<base>...<head>` або `working-tree`; опційно план/spec і Implementation Report («Перевірки», «Для рецензентів»); для повторного рев'ю — `Попередній звіт` і `Delta` (тоді лише `Delta`, попередні знахідки RESOLVED / OPEN).
- **Скіли:** передзавантажені `onion-architecture` і `frontend-ui-architecture` — джерело ID правил і severity.
- **Робота:** спершу автоматичні перевірки як факти (`pnpm arch`, depcruise), далі вручну лише правила, яких автоматика не бачить; diff двох копій shared для змінених файлів (5 файлів, що вже розходяться, — «наявний борг»); кожна CRITICAL/HIGH кандидатна знахідка проходить верифікацію `CONFIRMED`/`REJECTED` (introduced чи pre_existing, baseline, `fua-allow`).
- **Вихід:** Architecture Review: вердикт PASS / FAIL / INCOMPLETE, автоматичні перевірки (хто запустив), таблиця шести аспектів (межі модулів, залежності, контракти, зв'язність, потік даних, місце складання промпта), лише CONFIRMED знахідки з ID правила, `файл:рядок` і цитатою, контракти shared, REJECTED, спостереження, не перевірено.
- **Дозволи:** `tools: Read, Grep, Glob, Bash`; `disallowedTools: Write, Edit, NotebookEdit, Skill, Agent, WebSearch, WebFetch`; `permissionMode: plan`; хук `agent-guard.py reviewer`.

## plan-verifier

- **Вхід:** шлях до плану зі статусом `implemented`, діапазон diff, `Прохід: completeness | final`; spec — з шапки плану; опційно Implementation/Test Report як підказки; для повторного проходу — `Попередній звіт` і `Delta` (PASS-пункти з незміненими доказами переносяться).
- **Скіли:** не передзавантажує — правила беруться з плану й spec, щоб не підміняти звірку загальними порадами.
- **Робота:** розкладає план і spec на `DoD-n`, `AC-n`, `S-n`, `C-n`, `T-n`, `H-n`, `O-n`; для кожного шукає доказ у коді або у виводі дозволеної перевірки; двонапрямна трасованість (файли поза планом, дефекти самого плану).
- **Вихід:** Plan Verification: у проході completeness — COMPLETE / INCOMPLETE (DoD, кроки, контракти, поза межами; тестові DoD — `PENDING-TESTS`); у проході final — VERIFIED (лише коли всі DoD і AC — `PASS`) / NOT VERIFIED з переліком блокуючих ID, матриця, файли поза планом, «поза межами», передачі, дефекти плану, не перевірено.
- **Дозволи:** як у architecture-reviewer, без `skills`; хук `agent-guard.py reviewer`.

## doc-writer

- **Вхід:** шлях до матеріалу (бажано план зі статусом `verified`), модулі, очікуваний результат.
- **Скіли:** передзавантажений `mermaid-diagram`; `Skill` вимкнено.
- **Робота:** інвентар тверджень із доказами `шлях:рядок`, класифікація за Diátaxis, мапа «матеріал → куди» (README модуля, ADR, deep dive, `TESTING.md`, specs — лише статус і галочки AC), мінімальна зміна наявного розділу, діаграми в стилі проєкту, самоперевірка посилань і імен.
- **Вихід:** Documentation Report: записані файли, твердження і докази, діаграми (як перевірено), розбіжності план ↔ код, не задокументовано, пропозиції поза зоною (CLAUDE.md, README агентів, інсайти).
- **Дозволи:** `tools: Read, Grep, Glob, Edit, Write, Bash`; `disallowedTools: Agent, WebSearch, WebFetch, NotebookEdit, Skill`; `permissionMode: acceptEdits`; хук `agent-guard.py doc-writer`: Bash як readonly, Edit/Write лише на документаційних шляхах, ніколи `CLAUDE.md`, `INSIGHTS.md`, `docs/plans/`, `.claude/`.

## Джерела правил implementation-planner та implementer

Позначки в колонках: P — implementation-planner, I — implementer.

| # | Джерело | Що взято | P | I |
|---|---|---|---|---|
| 1 | [Create custom subagents](https://code.claude.com/docs/en/sub-agents) | Поля frontmatter; порядок застосування `disallowedTools` і `tools`; успадкування `permissionMode`; `skills` як повне передзавантаження; `memory` вмикає запис; субагент починає без історії розмови; вкладені агенти; `isolation: worktree` відгалужується від default-гілки | ✓ | ✓ |
| 2 | [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) | Обмеження через `tools` діє примусово, а не лише як прохання в промпті; «give Claude a check to run»; вимагати доказ (команду та її вивід); spec або план як письмовий Definition of Done; рецензент зі свіжим контекстом | ✓ | ✓ |
| 3 | [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) | description пояснює, що робить агент і коли його викликати; суворий шаблон для строгого формату виходу; одне рекомендоване рішення замість переліку варіантів | ✓ | ✓ |
| 4 | [Extend Claude with skills](https://code.claude.com/docs/en/skills) | Скіли викликаються через `Skill` за description; preload не обмежує доступу до інших скілів | ✓ | ✓ |
| 5 | [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) | Найпростіша схема, що працює; ускладнювати лише за потреби; ланцюжок кроків із перевіркою на кожному кроці | ✓ | ✓ |
| 6 | [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) | «Right altitude» для системного промпту; субагент повертає стислий підсумок; секції в промпті розділені заголовками | ✓ | ✓ |
| 7 | [Equipping agents for the real world with Agent Skills](https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills) | Progressive disclosure: агент читає SKILL.md лише для модуля, який зачіпає крок | ✓ | ✓ |
| 8 | [How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) | Кожному агентові потрібні мета, формат виходу, вказівки щодо інструментів і чіткі межі; паралельних задач у коді менше, ніж у дослідженні | ✓ | ✓ |

## Джерела правил test-writer, architecture-reviewer, plan-verifier, doc-writer

Позначки: TW — test-writer, AR — architecture-reviewer, PV — plan-verifier, DW — doc-writer. Повне обґрунтування — у плані [docs/plans/2026-11-29-review-test-doc-agents.md](../../docs/plans/2026-11-29-review-test-doc-agents.md).

| # | Джерело | Що взято | TW | AR | PV | DW |
|---|---|---|---|---|---|---|
| 1 | [Create custom subagents](https://code.claude.com/docs/en/sub-agents) | Свіжий контекст; `disallowedTools` першим; `skills` — повний preload; `memory` вмикає запис; `maxTurns`; `isolation: worktree` не бачить незакомічених змін; у frontmatter немає allowlist шляхів | ✓ | ✓ | ✓ | ✓ |
| 2 | [Hooks](https://code.claude.com/docs/en/hooks) | PreToolUse у frontmatter; `tool_input.file_path` і `cwd`; exit 2 блокує, stderr — агенту; Edit\|Write не покриває Bash-запис | ✓ | ✓ | ✓ | ✓ |
| 3 | [Permissions](https://code.claude.com/docs/en/permissions) | `Edit(...)` у settings діє на всю сесію → для одного агента — режим хука | ✓ | | | ✓ |
| 4 | [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices) | «Give Claude a check to run»; failing test first; доказ = команда і вивід; `tools` «enforced by Claude Code»; рецензент «skip style»; «check every requirement is implemented» | ✓ | ✓ | ✓ | ✓ |
| 5 | [Code review (local)](https://code.claude.com/docs/en/code-review-local) | Рецензент у форку «isn't swayed by the reasoning that produced the code»; знахідка = місце + речення + категорія, ліміт 32 | | ✓ | ✓ | |
| 6 | [Extend Claude with skills](https://code.claude.com/docs/en/skills) | Preload без `disable-model-invocation`; решта — через `Skill` | ✓ | | | ✓ |
| 7 | [Testing Library — Guiding principles](https://testing-library.com/docs/guiding-principles/) | Тести схожі на використання: role/text, `userEvent` | ✓ | | | |
| 8 | [Fastify — Testing](https://fastify.dev/docs/latest/Guides/Testing/) | `build()` окремо від `listen`, `inject()`, `close()` | ✓ | | | |
| 9 | [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) | Evaluator бере «ground truth from the environment» → рецензент сам запускає перевірки | | ✓ | ✓ | |
| 10 | [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) | Бриф: мета, формат, інструменти, межі; одна рубрика pass/fail | ✓ | ✓ | ✓ | ✓ |
| 11 | [claude-code-security-review](https://github.com/anthropics/claude-code-security-review) | Фільтр «false positive prone findings» → CONFIRMED / REJECTED | | ✓ | | |
| 12 | [MT-Bench / LLM-as-a-judge](https://arxiv.org/pdf/2306.05685) | Упередження судді → модель рецензента ≠ модель автора (інтерпретація) | | ✓ | ✓ | |
| 13 | [Checkmarx](https://checkmarx.com/zero-post/bypassing-claude-code-how-easy-is-it-to-trick-an-ai-security-reviewer/), [ProjectDiscovery](https://projectdiscovery.io/blog/ai-code-review-vs-neo) (вторинні) | AI-рецензент має і хибні спрацьовування, і пропуски → автоматика обов'язкова | | ✓ | | |
| 14 | [Building Evolutionary Architectures, ch.2](https://oreilly.com/library/view/building-evolutionary-architectures/9781492097532/ch02.html), [Thoughtworks Radar](https://www.thoughtworks.com/radar/techniques/architectural-fitness-function) | Fitness function — об'єктивна перевірка → вивід depcruise / `pnpm arch` як факт | | ✓ | | |
| 15 | [dependency-cruiser rules](https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md) | Знахідка посилається на назву правила | | ✓ | | |
| 16 | [NASA SWEHB SWE-052](https://swehb.nasa.gov/display/SWEHBVB/SWE-052+-+Bidirectional+Traceability+Between+Higher+Level+Requirements+and+Software+Requirements) | Двонапрямна трасованість → файли поза планом, дефекти плану | | | ✓ | |
| 17 | [Scrum.org — Definition of Done](https://www.scrum.org/resources/what-definition-done) | DoD — формальний опис стану → `VERIFIED` лише за всіх DoD `PASS` | | | ✓ | |
| 18 | [Diátaxis](https://diataxis.fr/) | Чотири типи, не змішувати; start small | | | | ✓ |
| 19 | [Nygard ADR](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions) | Context / Decision / Consequences; superseded замість переписування | | | | ✓ |
| 20 | [MADR](https://adr.github.io/madr/) | Нумерація `NNNN-`; «Considered options» лише з альтернативами | | | | ✓ |
| 21 | [C4 model](https://c4model.com/diagrams) | Зазвичай досить Context і Container | | | | ✓ |
| 22 | [Reduce hallucinations](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-hallucinations) | Твердження з доказом, непідтверджене видаляти | | | | ✓ |
| 23 | [Docs as Code](https://www.writethedocs.org/guide/docs-as-code/) | Документація поряд із кодом, той самий процес | | | | ✓ |
| 24 | [Google developer style](https://developers.google.com/style/highlights) | you, активний стан, sentence case | | | | ✓ |
| 25 | [mermaid-cli](https://github.com/mermaid-js/mermaid-cli) | `mmdc` недоступний → «не перевірено рендером» | | | | ✓ |
| — | Репозиторій: `TESTING.md`, OA-T1, `react-testing-library` | «Typological, not exhaustive»; вибір шару тесту | ✓ | | | |
| — | Репозиторій: `.claude/skills/pr-self-review/PLAN.md` | Верифікація introduced CRITICAL/HIGH | | ✓ | | |
| — | Рекомендація дослідника (офіційного формулювання не знайдено) | Тест має падати без фічі; не змінювати продукт заради зеленого тесту | ✓ | | | |

Промпти агентів посилань не містять, щоб не витрачати контекст. Яке правило з якого джерела реалізоване в якому полі чи розділі, видно з колонок цієї таблиці та з розділів «Дозволи» вище.

## Хуки

| Файл | Подія | Де підключено | Що робить |
|---|---|---|---|
| [../hooks/agent-guard.py](../hooks/agent-guard.py) | `PreToolUse` | frontmatter `researcher`, `implementation-planner` (`readonly`), `implementer` (`implementer`), `test-writer` (`test-writer`), `architecture-reviewer`, `plan-verifier` (`reviewer`), `doc-writer` (`doc-writer`), `spec-creator` (`spec-writer`) | Блокує (exit 2) заборонені команди й правки; на помилці теж блокує. Writer-агенти мають allowlist шляхів (`TEST_PATHS`, `DOC_PATHS`, `SPEC_FILE` / `SPEC_INDEX`; `spec-writer` ще й читає поточний `Status:` spec на диску), `reviewer` — readonly плюс точний allowlist команд перевірки за модулем (`REVIEWER_CMDS`; дозволено префікс `nvm exec` без версії — Node з кореневого `.nvmrc`), `scripts/check.sh <module> fast|full` без `--build` / `--it` (`CHECK_SCRIPT`), а з кореня ще й тест самого хука. Readonly-режими не запускають скриптів і бінарників за шляхом (`./scripts/*.sh`, `node_modules/.bin/*`). Зміна структури тестів чи docs потребує правки цих списків. Тести: `python3 .claude/hooks/test_agent_guard.py` |
| [../hooks/onion-check.sh](../hooks/onion-check.sh) | `PostToolUse` | `.claude/settings.json` (уся сесія) | depcruise на відредагованому файлі в `server/src`, `reviewer-core/src` |
| [../hooks/push-gate.sh](../hooks/push-gate.sh) | `PreToolUse` (Bash) | `.claude/settings.json` (уся сесія) | Hard gate перед `git push`: запускає фіксований `cd server && pnpm verify:l06` і повертає `deny`, якщо він червоний. Текст команди лише матчиться, не виконується; агенту повертаються тільки імена тестових файлів. Журнал рішень — `.claude/hooks/push-gate.log` (у .gitignore). Тести: `bash .claude/hooks/test_push_gate.sh` |

Хуки у frontmatter проєктних агентів спрацьовують лише після того, як робочу папку схвалено в діалозі довіри. Хук — це огорожа, а не пісочниця, тому заборони лишаються і в промптах.

## Додавання агента

1. Одна відповідальність, явні межі («чого не робить») і фіксований формат виходу.
2. Мінімальні `tools`. Агентові без права запису додатково задати `disallowedTools: Write, Edit, NotebookEdit` і не вмикати `memory`.
3. У `description` написати, коли викликати агента, від третьої особи.
4. Додати рядок у таблицю «Набір» і, якщо агент бере участь у потоці, у схему.
