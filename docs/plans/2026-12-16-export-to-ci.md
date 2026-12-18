# Development Plan: M6 Export to CI (Export Wizard, CI runner, CI Runs)
Статус: verified · Дата: 2026-12-16 · Модулі: server, client, agent-runner (новий пакет), shared (обидві копії) · Spec: `specs/server/M6-export-to-ci.md` (SPEC-25, approved), `specs/client/M6-export-to-ci.md` (SPEC-26, approved) · Режим: multi-agent · Погоджено 2026-12-16: локальні wip-коміти, SPEC-25 R1, `/code-review medium`
> Злиття у `feature/L07` (2026-12-17): міграція стала `0019_*` (`0018` — Multi-Agent Review), specs — SPEC-25/26; `agent-runner/` з L07 замінено раннером цього плану (рішення користувача).

Скорочення: S = server spec (SPEC-25), C = client spec (SPEC-26). У коментарях коду посилайся на `M6-export-to-ci`, а не на номер SPEC (див. Q-1).

## 1. Мета і Definition of Done
- Мета: агент зі студії одним PR їде в репозиторій як manifest + скіли + workflow + збандлений раннер. GitHub Actions рев'ює кожен PR, студія за запитом підтягує результати.
- DoD:
  - [ ] S AC-1…AC-5, AC-12 (preview, manifest, slug, workflow, правка YAML, відмови) → кроки 1, 4, 5 → `ci-domain`, `ci.it`
  - [ ] S AC-6…AC-11 (коміт, гілка, PR, zip, інсталяція, 502) → кроки 2, 3, 5 → `github-ci`, `ci.it`
  - [ ] S AC-13…AC-19 (раннер) → крок 7 → `ci-runner`
  - [ ] S AC-20…AC-25 (refresh, імпорт, список) → кроки 1–5 → `ci.it`, `ci-domain`
  - [ ] S NFR-1…NFR-6 → кроки 1, 5, 7, 8 → `ci.it`, `ci-runner-bundle` (зібраний бандл проти стабів)
  - [ ] C AC-1…AC-10 (майстер) → кроки 9, 10, 12 → `ExportWizard.test`, e2e
  - [ ] C AC-11, AC-12 (вкладка CI) → кроки 10, 13 → `CiTab.test`
  - [ ] C AC-13…AC-15 (CI Runs) → кроки 10, 11 → `CiRunsView.test`
  - [ ] C NFR-1…NFR-8 → кроки 9–13 → client tests, `pnpm arch`
  - [ ] `scripts/check.sh server full --it`, `scripts/check.sh client full --build`, `npm run typecheck && npm run build` в `agent-runner/` зелені
  - [ ] Не більше 5 запусків агентів, що пишуть код (розд. 3)

## 2. Аналіз вимог
| ID | Вимога | Проблема | Як закрито |
|---|---|---|---|
| S AC-1 | Preview файлів | Бандл не зібрано: що показати? | A-1 |
| S AC-2, AC-13 | Manifest і скіли | `AgentManifest` є лише в серверній копії shared | крок 1 |
| S AC-3 | Унікальний стабільний slug | Дві студії або дві однакові назви | A-2 |
| S AC-4 | Workflow | SHA екшенів звірено головною сесією | OK |
| S AC-6, AC-8 | База = default branch | **Узгодженість:** `repos.default_branch` ніхто не записує, там завжди `'main'`; репо з `master` зламається | P-1 |
| S AC-7, AC-8 | Рестарт гілки | `commitFiles` будує на старому tip; будь-яка помилка читання = «гілки немає» | крок 3 |
| S AC-10 | Версія workflow на репо | Файл один на репо, рядків інсталяцій кілька | A-3 |
| S AC-11 | 502 + права токена | — | OK, крок 5 |
| S AC-13 | Title PR недовірений | Серверний `taskLine` вставляє title поза untrusted-блоком | раннер так не робить (крок 7) |
| S AC-19, AC-20, EC-7 | Артефакт і повторні спроби | Не доведено, що артефакти різних спроб розрізняються | A-4 |
| S AC-20 | Workflow ще не змержено | GitHub дає 404, як і при втраті доступу | A-5 |
| S AC-21 | CI-прогон не псує локальні дані | Паралельна фіча рахує estimates за `done`-прогонами з provider+model | A-6 |
| S AC-22 | Без дублів | Два refresh одночасно | унікальний індекс (крок 2) |
| S AC-23 | `failed` без агента | Мережевий збій ≠ зіпсований артефакт | A-7 |
| S AC-25, NFR-4 | Контракти | `CiRun`, `CiExport`, `CiResultArtifact` у shared є, але ніким не вживані й іншої форми | змінюємо вільно, крок 1 |
| C AC-7 | Regenerate + confirm | Зміна репо на Target теж змінює YAML | A-8 |
| C AC-9 (e2e) | Install в e2e | У hermetic-стеку немає GitHub | e2e іде через zip (P-4) |
| C AC-11 | Статус інсталяції | `failed` без артефакту не має агента, у вкладці не видний | OK, видно на CI Runs |
| C NFR-7 | Поточний крок для AT | `ExportWizardSteps` без `aria-current` | sr-only рядок, vendor не чіпаємо |
| решта AC | — | — | OK |

### Рекомендації
- P-1. Default branch при експорті брати з GitHub (`repos.get`), а не з БД, бо `server/src/modules/repos/repository.ts` `insert` його не пише. Застосовано, кроки 3, 5.
- P-2. `agent-runner/dist` не комітити: інакше кожна зміна `reviewer-core` (її робить і паралельна гілка) дає конфлікт у бандлі. Збирає `dev.sh`; якщо бандла немає, спрацьовує S AC-12. Застосовано, крок 8.
- P-3. Тести раннера лежать у `server/test/`: хук test-writer не дозволяє `agent-runner/test/**`, а lane `server-unit` уже реагує на `reviewer-core/**`. Окремі CI-lane, vitest і зміни `check.sh` не потрібні. Застосовано.
- P-4. Найдорожчі за користю AC: e2e для C AC-9 (збірка раннера в `e2e.sh` і CI) і confirm при регенерації YAML (C AC-7). Обидва в плані у найпростішій формі. Викинути їх можна лише зміною spec — потребує рішення користувача (spec через spec-creator). Моя порада: лишити.
- P-5. Для UI узяти наявні `ExportWizardSteps`, `Modal`, `useFocusTrap`, `useUpdateAgent`, `useRepos`; `shell.nav.ci-runs` і `activeKeyFor('/ci-runs')` уже є. Застосовано.

## 3. Режим виконання
- Рекомендація: **multi-agent** — 4 пакети, `CONTRACT` + `DB`, новий пакет, недовірені входи й секрети, багато нових тестів.
- **Свідоме відхилення від `/run-plan` (рішення користувача):** без completeness-проходу і без XR. `/run-plan` виконує їх завжди, тому головна сесія веде конвеєр вручну за цим розділом. Checkpoint-коміти — лише якщо користувач їх дозволить.

**Запуски, що пишуть код (максимум 5 разом):**
| # | Агент | Кроки | Зона файлів | Коли |
|---|---|---|---|---|
| 1 | implementer A | 1–6 | `server/**`, обидві копії shared | перший |
| 2 | implementer B | 7–8 | `agent-runner/**`, `scripts/{dev,e2e}.sh`, `.github/workflows/{server-unit,e2e-web}.yml`, `.gitignore` | після 1, **паралельно з 3** |
| 3 | implementer C | 9–13 | `client/src/**` (крім `vendor/shared`), `client/messages/en/ci.json` | після 1, **паралельно з 2** |
| 4 | test-writer | розд. 9, рядки 1–4 | лише тестові файли | після 2 і 3 |
| 5 | implementer, `Режим: fix` | знахідки рев'ю + RED від test-writer | за знахідками | після рев'ю, **резерв** |

Файли запусків 2 і 3 не перетинаються. Якщо запуск 1–3 повертає `BLOCKED`, дрібне доробляє головна сесія сама; резерв № 5 на це не витрачаємо.

**Рецензенти (не пишуть код, у ліміт не входять):** після запуску 4 — architecture-reviewer (лише `server/src/modules/ci`, GitHub-адаптер, `agent-runner`, новий код клієнта) ∥ `/code-review medium` ∥ `/security-review`. Знахідки показуємо користувачу → запуск 5 → **plan-verifier один раз** (`Прохід: final`). Повторного рев'ю дельти немає: закриття CRITICAL/HIGH перевіряє головна сесія за diff запуску 5 і `check.sh full`. Прогалини від plan-verifier закриває головна сесія або приймає користувач.

- single-agent: головна сесія виконує кроки й передачі сама; ті самі три рецензенти й plan-verifier.
- Частини для implementer: A = 1–6 · B = 7–8 · C = 9–13.

**Preflight головної сесії (у worktree немає `node_modules`):** `pnpm install --frozen-lockfile` у `server/` і `client/`, `npm ci` у `reviewer-core/`, Docker для `--it`, checkpoint поточного дерева.

## 4. Використаний контекст
- Spec / ADR: SPEC-25, SPEC-26; `server/docs/adr/0001-onion-architecture.md`; `.claude/runs/spec-export-to-ci/` (`07`, R-1…R-4).
- INSIGHTS, які треба застосувати:
  - `server/INSIGHTS.md` § Tool: «`pnpm db:generate` needs a TTY when a column is dropped/added in the same table … run it under a pty (python `pty.fork` sending Enter = 'create column')» → крок 2.
  - § Patterns: «Unique-index races inside uow.run: use ON CONFLICT DO NOTHING, not a caught 23505» → імпорт.
  - § Patterns: «wrap new multi-writes in uow.run and thread tx through every call» → експорт, імпорт.
  - § Patterns: «Skills are trusted instructions» → скіли в раннері йдуть у `skills`, не в untrusted.
  - § Tool: «delete the generated test/<name>-service.test.ts placeholder» → крок 4. «ERR_PNPM_UNEXPECTED_STORE» → крок 4, якщо `pnpm add` упаде.
  - § Tool: «typecheck skips server/test»; «NEVER combine MockUnitOfWork with a real repository» → test-writer.
  - `client/INSIGHTS.md`: «ALWAYS `import type` from shared and mirror runtime constants in src/lib»; «Any growth of a baselined fat page.tsx fails `pnpm arch`»; «give per-entity stateful children `key={entity.id}`»; «NEVER build in client/ while the user's dev server runs»; для тестів — `fireEvent`, `now` у `NextIntlClientProvider`, «mockApi routes match pathname only».
  - `reviewer-core/INSIGHTS.md`: «Type-checking engine consumers outside reviewer-core needs typeRoots» → крок 7.
- Зразок у коді: `server/src/modules/conventions/` (deps-сервіс, `domain/`), `server/src/modules/skills/domain/skill-import.ts` (безпечний unzip), `scripts/cross-review.ts` (споживач рушія поза сервером), `client/src/app/eval/_components/EvalDashboardView/` (таблиця), `EvalsTab/_components/CompareModal/` (модалка з focus trap).

## 5. Зачеплені модулі та шари
| Модуль | Шар / зона | Файли | Скіли |
|---|---|---|---|
| shared ×2 | contracts | `contracts/eval-ci.ts`, `adapters.ts` (існують) | zod |
| server | DB | `src/db/schema/ci.ts` (існує), міграція `0018_*` (нова) | drizzle-orm-patterns, postgresql-table-design |
| server | adapter | `src/adapters/github/octokit.ts`, `src/adapters/mocks.ts` | onion-architecture, security |
| server | модуль `ci` (новий) | `src/modules/ci/{types,constants,ports,repository,service,routes}.ts`, `domain/{bundle,workflow,artifact}.ts` | onion-architecture, fastify-best-practices |
| server | composition | `src/platform/{container,config}.ts`, `src/modules/index.ts`, `package.json`, lockfile | onion-architecture |
| agent-runner (новий) | CLI | `package.json`, lockfile, `tsconfig.json`, `build.mjs`, `src/{main,run,github}.ts` | typescript-expert, security |
| infra | scripts / CI | `scripts/dev.sh`, `scripts/e2e.sh`, `server-unit.yml`, `e2e-web.yml`, `.gitignore` | — |
| client | data | `src/lib/api.ts`; `src/lib/ci.ts`, `src/lib/hooks/ci.ts` (нові) | frontend-ui-architecture |
| client | UI | `src/app/ci-runs/**`, `src/components/ci-runs-table/**`, `AgentEditor/_components/CiTab/**` (нові); `AgentEditor.tsx`, `constants.ts`, `agents/[id]/page.tsx`, `ConfigTab/*`, `vendor/ui/nav.ts` | frontend-ui-architecture, react-best-practices |

**Обсяг:** близько 38 нових файлів коду (з них міграція, lockfile і дрібні `index.ts`), близько 25 змінених, близько 10 нових тестових.

**Конфлікти злиття з гілкою `emdash/multi-agent-review-n0g5h`:**
| Файл | Імовірність | Як зменшити |
|---|---|---|
| `server/src/db/migrations/0018_*`, `meta/_journal.json`, `0018_snapshot.json` | певна | Хто мержиться другим: видаляє **свою** міграцію та snapshot, бере чужі, знову `pnpm db:generate` (pty). Руками snapshot не зливати. Ми не чіпаємо `schema/runs.ts` |
| `container.ts`, `modules/index.ts` | висока, тривіальна | Наші рядки перенести від маркера `onion:*` на місце **перед** `evals` |
| `client/src/vendor/ui/nav.ts` | низька | Ми додаємо окрему групу в кінець, вони — пункт у WORKSPACE |
| `server/src/adapters/mocks.ts` | низька | Змінюємо лише блок Mock GitHub |
| `@devdigest/shared` | низька | Наші зміни лише в `eval-ci.ts` і GitHub-частині `adapters.ts` |
| `specs/README.md`, `specs/GLOSSARY.md`, номери SPEC-25/24 | певна | Q-1 |

Не чіпаємо: `server/src/modules/reviews/**`, `server/src/modules/pulls/**`, `reviewer-core/**`, `schema/runs.ts`, сторінку PR.

## 6. Контракти
**`@devdigest/shared/contracts/eval-ci.ts`** — обидві копії **байт у байт** однакові (клієнтська отримує й `AgentManifest`; імпорти `Provider`, `CiFailOn` з `knowledge.ts` там уже є):
```ts
CiTrigger   = z.enum(['opened','synchronize','reopened'])
CiPostAs    = z.enum(['github_review','pr_comment','none'])
CiRunStatus = z.enum(['succeeded','no_findings','failed'])
CiFile = { path, contents: string | null, size: int, editable: boolean }   // null = лише розмір
CiPreviewInput = { repo, triggers: CiTrigger[] min 1 default [opened,synchronize], post_as default github_review }
CiPreview      = { files: CiFile[] }
CiExportInput  = CiPreviewInput + { target: literal 'gha' default, action: 'open_pr'|'files', workflow?: string max 102_400 }
CiInstallation = { id, agent_id, repo, target_type: CiTarget, workflow_version: int, installed_at,
                   last_run_status: CiRunStatus|null, last_run_at: string|null }
CiExport       = { installation: CiInstallation, pr_url: string|null }
CiRun = { id, repo, pr_number|null, agent_id|null, agent: string|null, status: CiRunStatus, error|null,
          verdict: Verdict|null, findings_count|null, cost_usd|null, duration_ms|null, ran_at, github_url|null }
CiRefreshResult = { imported: int, errors: { repo, message }[] }
CiAgentResult   = { agent: /^[a-z0-9-]{1,100}$/, status: CiRunStatus, error: max 1000|null, verdict: Verdict|null,
                    findings_count: int 0…10_000|null, cost_usd: 0…10_000|null, duration_ms: int 0…86_400_000|null }
CiResultArtifact = { pr_number: int positive|null, results: CiAgentResult[] min 1 max 50 }
```
`CiExportInput.base`, `CiExport.files`, `CiRun.ci_installation_id`, `CiRun.source` прибираємо: споживачів немає (перевірено grep).

**Порт `GitHubClient`:**
```ts
CommitFilesPayload.reset?: boolean      // true: parent = tip `base`, навіть якщо `branch` існує
defaultBranch(repo): Promise<string>
listWorkflowRuns(repo, workflowFile: string, limit: number): Promise<WorkflowRunInfo[]>
  // WorkflowRunInfo = { id, attempt, conclusion|null, url, startedAt, prNumber|null, headRepo: string|null }
downloadRunArtifact(repo, runId, name, maxBytes):
  Promise<{ ok: true; zip: Uint8Array } | { ok: false; reason: 'missing'|'expired'|'too_large' }>
```

**API:** `POST /agents/:id/export-ci/preview` → `CiPreview` · `POST /agents/:id/export-ci` → `CiExport` або `application/zip` (`action: files`) · `GET /ci/installations?agent_id=` → `CiInstallation[]` · `GET /ci/runs?agent_id=` → `CiRun[]` (до 100) · `POST /ci/refresh` → `CiRefreshResult`.

**DB (Q-4 spec):**
- `ci_installations`: + `slug text not null`, `workflow_version integer not null`, unique `(agent_id, repo)`.
- `ci_runs` — 1:1 супутник `agent_runs`. Лишаються `id`, `ci_installation_id`, `pr_number`, `github_url`. Додаються `workspace_id` (FK cascade), `agent_run_id` (not null, unique, FK `agent_runs` cascade), `repo`, `github_run_id bigint`, `run_attempt integer`, `agent_slug text not null default ''`, `verdict text null`. Видаляються дублі `ran_at`, `status`, `findings_count`, `cost_usd`, `source`: вони живуть в `agent_runs`, таблицю ніхто не писав.
- unique `(workspace_id, repo, github_run_id, run_attempt, agent_slug)`, index `(ci_installation_id)`.

**Файли в репо:** `.devdigest/agents/<slug>.yaml`, `.devdigest/skills/<slug>.md`, `.devdigest/memory.jsonl`, `.devdigest/runner.mjs`, `.github/workflows/devdigest-review.yml`. Артефакт `devdigest-result-<run_attempt>` з одним файлом `devdigest-result.json`.

**UI:** `/ci-runs`; вкладка `?tab=ci`; namespace `ci`.

## 7. Кроки

### Крок 1. Контракти CI і порт GitHub
- Тип: CONTRACT
- Модуль / файли: `{server,client}/src/vendor/shared/contracts/eval-ci.ts`, `{server,client}/src/vendor/shared/adapters.ts`
- Вимоги: S AC-1, AC-2, AC-19, AC-25, NFR-4
- Що зробити: CI-секцію привести до розд. 6; правиться лише серверна копія `eval-ci.ts`, потім `scripts/sync-shared.sh contracts/eval-ci.ts` (клієнтська `ConformanceInput.provider` стає як серверна). В `adapters.ts` додати порт із розд. 6; у клієнтську копію дописати й відсутні там `CommitFile`, `CommitFilesPayload`, `commitFiles`, `findOpenPr`. Інший дрейф `adapters.ts` не чіпати.
- Скіл → правило: onion-architecture → OA-D2, OA-P2; zod → межі для недовірених рядків і чисел
- Перевірка: `scripts/sync-shared.sh --check contracts/eval-ci.ts`; `scripts/check.sh server fast`, `scripts/check.sh client fast`; `pnpm build` клієнта — у фінальній перевірці
- Залежить від: —

### Крок 2. Схема `ci_installations` / `ci_runs`
- Тип: DB
- Модуль / файли: `server/src/db/schema/ci.ts`, міграція `0018_*` (нова)
- Вимоги: S AC-10, AC-21, AC-22
- Що зробити: схема з розд. 6, одна міграція через `scripts/db-generate.py` (pty всередині; вручну `db:generate` не запускати). Перевірити, що SQL не торкається інших таблиць і повторний generate каже «No schema changes». `db:migrate` не запускати.
- Скіл → правило: postgresql-table-design → FK з індексом, unique як гарант ідемпотентності; drizzle-orm-patterns → схема й міграція
- Перевірка: `scripts/check.sh server fast`; `pnpm exec vitest run agents-atomic.it.test` (у `server/`) → міграції застосовуються
- Залежить від: —

### Крок 3. GitHub-адаптер і мок
- Тип: ADAPTER
- Модуль / файли: `server/src/adapters/github/octokit.ts`, `server/src/adapters/mocks.ts`
- Вимоги: S AC-6, AC-8, AC-20, AC-23, AC-24; Q-5 spec
- Що зробити:
  - `commitFiles`: «гілки немає» лише при `status === 404`, інші помилки кидати далі. За `reset: true` parent = tip `base`; наявну гілку рухати `updateRef force`, відсутню створювати. Для файлу з порожнім вмістом спершу `createBlob` і в дерево передавати `sha`.
  - `defaultBranch` через `repos.get`.
  - `listWorkflowRuns` через `actions.listWorkflowRuns` (ім'я файлу, `event=pull_request`, `status=completed`, `per_page=limit`), відповідь валідувати Zod. На 404 викликати `repos.get`: репо доступне → `[]`, інакше кинути помилку.
  - `downloadRunArtifact`: list artifacts run з фільтром `name`; `expired` або 410 → `expired`; `size_in_bytes > maxBytes` → `too_large`; після завантаження перевірити довжину ще раз.
  - `MockGitHubClient`: опції `defaultBranch`, `commitError`, `openPrError`, `workflowRuns` (за `owner/name`), `workflowRunsError` (за репо), `artifacts` (ключ `runId:name`); лічильники викликів `listWorkflowRuns` і `downloadRunArtifact`. test-writer моки міняти не може.
- Скіл → правило: onion-architecture → OA-P1, OA-P2, OA-P3; security → перевірка чужого payload
- Перевірка: `scripts/check.sh server fast`, depcruise (у `full`)
- Залежить від: 1

### Крок 4. Модуль `ci`: каркас, залежність, домен
- Тип: API
- Модуль / файли: `server/package.json` + lockfile (`yaml@^2.8.1`), `server/src/modules/ci/{types,constants}.ts`, `domain/{bundle,workflow,artifact}.ts` (нові)
- Вимоги: S AC-1…AC-5, AC-23; EC-4
- Що зробити: каркас через `new-module.mjs ci --table ciInstallations`, видалити згенеровані placeholder-тест і зайвий `helpers.ts`. Чисті функції:
  - `bundle.ts`: `slugify(name, id)` → `<kebab до 40 символів або "agent"/"skill">-<перші 8 hex id>`; `agentManifestYaml(agent, skillSlugs)` через `yaml` `stringify(…, { lineWidth: 0 })`; вміст файлу скілу = `renderSkillBlock` з `_shared/skills-prompt.ts`, фільтр той самий, що в `renderSkills` (enabled, непорожній body); `buildFiles(...)` повертає повний список для коміту; `toPreview(files)` — `CiFile[]`, бандл лише з розміром.
  - `workflow.ts`: `renderWorkflow({ version, triggers, postAs })` — текстовий шаблон за таблицею «Workflow» spec. Перший рядок `# DevDigest workflow v<N>`. SHA: checkout `3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1) з `persist-credentials: false`, setup-node `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` (v7.2.0, Node 24), upload-artifact `cf430e030ddbb5b0abf93d22962f4752f3646cd9` (v7.0.2). На рівні workflow `concurrency: { group: devdigest-review-${{ github.event.pull_request.number }}, cancel-in-progress: true }`. Job: `timeout-minutes: 15`, `if: github.event.pull_request.head.repo.full_name == github.repository && github.event.pull_request.user.login != 'dependabot[bot]'`. Крок раннера: `node .devdigest/runner.mjs --post-as <postAs>` з env `OPENROUTER_API_KEY` і `GITHUB_TOKEN`. Upload: `if: always()`, ім'я `devdigest-result-${{ github.run_attempt }}`.
  - `artifact.ts`: `parseArtifact(zip)` → `{ ok, artifact } | { ok: false, reason }`. `unzipSync` (fflate) з filter: рівно один запис `devdigest-result.json`, `originalSize ≤ 1 MB`, довжина після розпакування ≤ 1 MB, далі `JSON.parse` і `CiResultArtifact`.
- Скіл → правило: onion-architecture → OA-D1, OA-L2 (`yaml` і `fflate` — чисті бібліотеки); security → zip bomb, path traversal лише через slug
- Перевірка: `scripts/check.sh server fast`
- Залежить від: 1

### Крок 5. Репозиторій, сервіс, маршрути
- Тип: API
- Модуль / файли: `server/src/modules/ci/{ports,repository,service,routes}.ts` (нові)
- Вимоги: S AC-1, AC-5…AC-12, AC-20…AC-25, NFR-1, NFR-2, NFR-3, NFR-5
- Що зробити:
  - `CiStore` (порт): `findRepo(ws, fullName)`, `listInstallations(ws, { agentId?, repo? })` зі статусом останнього `ci_runs`, `saveInstallation(…, tx)` (upsert за `(agent_id, repo)` + `workflow_version` для **всіх** інсталяцій репо), `importedRunKeys(ws, repo)`, `insertCiRun(…, tx)`, `listRuns(ws, agentId?, 100)`.
  - `insertCiRun`: вставити `agent_runs` (`source='ci'`, `pr_id`, `provider`, `model` = null, `status` `done`/`failed`, `error`, `findings_count`, `cost_usd`, `duration_ms`, `ran_at`), потім `ci_runs` з `onConflictDoNothing`; рядка немає → видалити щойно вставлений `agent_runs` у тій самій tx.
  - Статус у DTO: `failed` → `failed`; `done` + 0 знахідок → `no_findings`; інакше `succeeded`. `agent` = назва агента, а якщо його видалено — `agent_slug`.
  - `CiService` (deps: `store, uow, agents, github, readRunner, now, log`):
    - `preview` / `export`: агент або репо не знайдено → `NotFoundError`; провайдер не `openrouter` або `readRunner()` = null → `ValidationError` з причиною, до будь-якого запису. Slug = збережений в інсталяції або новий. Версія = max по репо + 1. `preview` не звертається до GitHub.
    - `open_pr`: `findOpenPr('devdigest/ci')` → `defaultBranch` → `commitFiles({ reset: !openPr })` → URL наявного або нового PR → `uow.run(saveInstallation)`. Мережа поза транзакцією. Помилку GitHub загорнути в `ExternalServiceError`: текст GitHub (до 500 символів, токени виду `ghp_…`/`github_pat_…` замінені на `***`) + рядок прав із spec.
    - `files`: `zipSync` тих самих файлів → `saveInstallation` → байти.
    - `refresh`: по черзі кожне репо з інсталяцією, кожне у своєму `try` (помилка → `errors[]`; сюди ж `container.github()` без токена). Runs (ліміт 100) мінус уже імпортовані `(id, attempt)`, мінус `headRepo` ≠ репо, мінус `skipped`/`cancelled`. Артефакт `devdigest-result-<attempt>`; поганий → один `failed` без агента. Записи агентів без інсталяції в репо пропускати. Усі рядки одного run — в одній `uow.run`. PR-номер: GitHub → артефакт → null.
    - Логи: один рядок на експорт і один на репо; лише поля NFR-5 і `err.message`.
  - `routes.ts`: лише Zod-схеми й виклики сервісу; zip → `reply.type('application/zip').send(Buffer)`; `agent_id` — uuid у query.
- Скіл → правило: onion-architecture → OA-A1…A4, OA-F1, OA-R1…R4; fastify-best-practices → схеми маршрутів; security → редагування тексту помилок
- Перевірка: `scripts/check.sh server fast`
- Залежить від: 2, 3, 4

### Крок 6. Wiring
- Тип: API
- Модуль / файли: `server/src/platform/container.ts`, `server/src/platform/config.ts`, `server/src/modules/index.ts`
- Вимоги: S AC-12
- Що зробити: `AppConfig.ciRunnerPath` = `<корінь репо>/agent-runner/dist/runner.mjs`, обчислений від `import.meta.url` (без env-змінної; тести передають поле в `config`). `container.ci`: `agents` — тонка обгортка над `agentsRepo.getById` + `linkedSkills` (мапити в доменний тип); `readRunner` — `readFile`, `null` лише на `ENOENT`. Рядки поставити перед `evals`, не біля маркера. Наприкінці — `full`.
- Скіл → правило: onion-architecture → OA-C1, OA-A2, OA-B1
- Перевірка: `scripts/check.sh server full --it` → unit, depcruise, integration зелені
- Залежить від: 5

### Крок 7. Пакет `agent-runner`
- Тип: ENGINE (див. A-9)
- Модуль / файли: `agent-runner/package.json` (`@devdigest/agent-runner`, npm, dep `yaml@^2.8.1`; dev `esbuild@^0.28.2`, `typescript@^5.9.3`, `@types/node@^22.10.0`), lockfile, `tsconfig.json`, `build.mjs`, `src/{main,run,github}.ts` (усі нові)
- Вимоги: S AC-13…AC-19, NFR-2, NFR-3, NFR-6; EC-5, EC-6, EC-10
- Що зробити:
  - `run.ts` — уся логіка з ін'єкцією `{ files, github, llm, postAs, now, log }` (тестується без мережі): manifests з `.devdigest/agents/*.yaml` за алфавітом → `parse` + `AgentManifest`; slug скілу перевірити `^[a-z0-9-]+$` до читання. Diff: викинути сегменти `diff --git`, чий шлях у таблиці spec «Excluded from review» (одна функція `isExcluded(path)` зі списком-константою; для перейменування дивитися новий шлях), потім `parseUnifiedDiff`. 0 файлів → усім `no_findings`, `verdict: null`, без моделі й постів, exit 0 навіть без ключа.
  - Кожен агент у своєму `try`: `reviewPullRequest` (скіли = вміст файлів, strategy з manifest). Title і body PR — **разом у `prDescription`**; `task` — статичний текст без title й автора. Далі `toReviewPayload(review, { title, failOn, diff })`; вердикт — з `event`.
  - Після всіх агентів пости: спершу агенти без спрацьованого gate, потім зі спрацьованим. Відхилений `APPROVE` → те саме рев'ю з `COMMENT`, вердикт лишається `approve`. Невдалий пост → запис `failed` з причиною, решта полів збережені.
  - `devdigest-result.json` писати завжди. Exit 1, якщо gate, збій рев'ю чи посту, або немає жодного manifest. У текстах помилок замінити значення ключа й токена на `***`, обрізати до 500 символів.
  - `github.ts` — звичайний `fetch` (без octokit) на `GITHUB_API_URL`: diff PR (`application/vnd.github.diff`), reviews, issue comments.
  - `main.ts` — args, env, `GITHUB_EVENT_PATH`, `OpenRouterProvider(key, { baseURL: env.OPENROUTER_BASE_URL })`. Лог: лише slug, статус, кількість знахідок.
  - `build.mjs [--outfile <path>]`: esbuild, один ESM-файл, `platform: node`, `target: node24`, без sourcemap; `alias` для `@devdigest/shared`, `@devdigest/reviewer-core`, `zod` (→ `reviewer-core/node_modules/zod`); `banner` з `createRequire` (CJS-залежності `openai` інакше падають у ESM з «Dynamic require»). Дефолт `dist/runner.mjs`.
- Скіл → правило: onion-architecture → OA-L3 (раннер споживає рушій, рушій не міняється); security → недовірений вміст лише через блоки рушія, секрети не в логах; typescript-expert → paths і `typeRoots` як у `scripts/tsconfig.cross-review.json`
- Перевірка: в `agent-runner/`: `npm run typecheck && npm run build` → є `dist/runner.mjs`; `node dist/runner.mjs` без env → зрозуміла помилка й exit 1
- Залежить від: 1

### Крок 8. Збірка раннера в dev, e2e і CI
- Тип: CONFIG
- Модуль / файли: `scripts/dev.sh`, `scripts/e2e.sh`, `.github/workflows/server-unit.yml`, `.github/workflows/e2e-web.yml`, `.gitignore`
- Вимоги: S AC-12, NFR-6; C AC-1, AC-9 (e2e)
- Що зробити: `dev.sh`, `e2e.sh`, `e2e-web.yml` — `npm ci` в `agent-runner`, якщо немає `node_modules` (після `reviewer-core`), і завжди `npm run build`. `server-unit.yml` — `agent-runner/**` у paths; у job `typecheck`: `npm ci`, `npm run typecheck`, `npm run build`; у job `unit`: `npm ci`. З `.gitignore` прибрати винятки `!agent-runner/dist…` і коментар над ними (P-2).
- Скіл → правило: — (TESTING.md, lanes)
- Перевірка: `bash -n scripts/dev.sh scripts/e2e.sh`; `git check-ignore agent-runner/dist/runner.mjs` → ігнорується
- Залежить від: 7

### Крок 9. Тексти `ci`
- Тип: I18N
- Модуль / файли: `client/messages/en/ci.json` (єдина локаль `en`)
- Вимоги: C NFR-8, AC-5, AC-8, AC-9, AC-12
- Що зробити: привести namespace до spec: майстер (4 кроки, «Coming soon», попередження про видимість промптів, підказка про merge і forks, нагадування про секрет, confirm, помилки), вкладка CI, таблиця, статуси, вердикти, помилки refresh. Видалити невживані `publishDialog`, `filters`, `autoRefresh`, `blockMerge*`, старі ключі `ciTab`. `agents.editor.tabs.ci` і `shell.nav.ci-runs` уже є.
- Скіл → правило: frontend-ui-architecture → FUA-S3
- Перевірка: `pnpm test` (у `client/`)
- Залежить від: 1

### Крок 10. Дані клієнта
- Тип: UI-DATA
- Модуль / файли: `client/src/lib/api.ts`, `client/src/lib/ci.ts` (новий), `client/src/lib/hooks/ci.ts` (новий), `ConfigTab/ConfigTab.tsx`, `ConfigTab/constants.ts`
- Вимоги: C AC-4, AC-7, AC-9, AC-10, AC-12, AC-13, AC-15, NFR-3
- Що зробити:
  - `api.ts`: винести з `apiFetch` спільну частину (запит + нормалізація помилок), додати `api.postBlob(path, body): Promise<Blob>`.
  - `lib/ci.ts`: рантайм-константи `CI_TRIGGERS`, `CI_POST_AS`, `CI_FAIL_ON_VALUES` (перенести з ConfigTab, там імпортувати `@/lib/ci`), `isGithubUrl(url)` (лише `https://github.com/`), `saveBlob(blob, name)`.
  - `hooks/ci.ts`: `ciKeys`; `useCiPreview(agentId, input, enabled)` — query з POST і ключем від input; `useExportToCi`, `useDownloadCiZip` — мутації, що інвалідять інсталяції; `useCiInstallations(agentId)`; `useCiRuns(agentId?)`; `useCiRefresh()` — **query** з `refetchOnMount: 'always'`, `retry: false`, POST `/ci/refresh`, потім інвалідація runs та інсталяцій (StrictMode не дає другого POST; кнопка = `refetch`).
- Скіл → правило: frontend-ui-architecture → FUA-D1, D2, D3, C5, P3; react-best-practices
- Перевірка: `scripts/check.sh client fast`
- Залежить від: 1

### Крок 11. Таблиця прогонів, сторінка CI Runs, навігація
- Тип: UI
- Модуль / файли: `client/src/components/ci-runs-table/{CiRunsTable.tsx,index.ts}`, `client/src/app/ci-runs/page.tsx`, `client/src/app/ci-runs/_components/CiRunsView/{CiRunsView.tsx,index.ts}` (нові); `client/src/vendor/ui/nav.ts`
- Вимоги: C AC-13, AC-14, AC-15; EC-3, EC-6; NFR-1, NFR-3, NFR-7; Q-2 spec
- Що зробити: таблиця (пропс `runs`) з колонками AC-14 — дата, вартість, тривалість через `useFormatter`, `NO_VALUE` для невідомого, причина збою текстом під статусом, посилання лише після `isGithubUrl`. Сторінка: збережені runs одразу, Refresh зі станом, список репо з помилками над таблицею, порожній стан із дизайну. `NAV`: нова **остання** група `GLOBAL` з одним пунктом `ci-runs` (`Workflow`, `/ci-runs`).
- Скіл → правило: frontend-ui-architecture → FUA-P1, P3, S1, S3; I5 (nav — конфіг, не примітив)
- Перевірка: `scripts/check.sh client fast`, `pnpm arch`
- Залежить від: 9, 10

### Крок 12. Export Wizard
- Тип: UI
- Модуль / файли: `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/_components/ExportWizard/` (нові): `ExportWizard.tsx`, `index.ts`, `_components/{TargetStep,PreviewStep,ConfigureStep,InstallStep}/`
- Вимоги: C AC-1, AC-3…AC-10; EC-1, EC-4, EC-5; NFR-2, NFR-3, NFR-7
- Що зробити: `Modal` + `ExportWizardSteps` + sr-only «Step N of 4: …» (`aria-live`) + `useFocusTrap`. Увесь стан (`step`, `repo`, `triggers`, `postAs`, `workflowDraft: string | null`) — в `ExportWizard`, кроки презентаційні. Файли й тексти — через `<pre>` / `<textarea>`, без Markdown. Редагується лише файл з `editable`. Зміна тригерів, `postAs` чи репо при `workflowDraft !== null` → `window.confirm`; відмова лишає старе значення. Нативні `radio`/`checkbox`; останній тригер зняти не можна. Install: дві кнопки (PR, zip), обидві `disabled`, поки йде запит. Успіх → лінк на PR або завантаження + нагадування про секрет. Помилка → `error.message` з API, повтор і zip.
- Скіл → правило: frontend-ui-architecture → FUA-P2, P4, P5, D5, S1, S3; react-best-practices → похідний стан без `useEffect`
- Перевірка: `scripts/check.sh client fast`
- Залежить від: 9, 10

### Крок 13. Вкладка CI
- Тип: UI
- Модуль / файли: `CiTab/{CiTab.tsx,index.ts}` (нові); `AgentEditor/AgentEditor.tsx`, `AgentEditor/constants.ts`, `client/src/app/agents/[id]/page.tsx`
- Вимоги: C AC-1, AC-2, AC-11, AC-12; EC-2, EC-7; NFR-4
- Що зробити: інсталяції (репо, `v<N>`, статус або «Waiting for first run»), порожній стан, «Add to CI» (провайдер не `openrouter` → disabled + причина), 10 останніх прогонів через `CiRunsTable`, посилання на `/ci-runs`. «Fail CI on» — радіогрупа: `useUpdateAgent` з `{ ci_fail_on }`; показане значення = те, що зберігається, поки pending, інакше `agent.ci_fail_on` (при помилці повертається само, toast уже глобальний); після успіху підказка про повторний експорт. `<CiTab key={agent.id}>`. У `page.tsx` лише додати `"ci"` у рядок `VALID_TABS`, без нових рядків.
- Скіл → правило: frontend-ui-architecture → FUA-P2, D3, P1 (ratchet)
- Перевірка: `scripts/check.sh client full --build` (build — у копії в scratchpad, якщо працює dev-сервер)
- Залежить від: 11, 12

## 8. Тест-план
| Suite | Команда | Коли | Що має покрити |
|---|---|---|---|
| server-unit | `scripts/check.sh server full` | після A, після тестів, після fix | домен, адаптер, раннер, бандл, depcruise |
| server-integration | `scripts/check.sh server full --it` | ті самі точки | маршрути, міграція, імпорт, незмінність локальних даних |
| client | `scripts/check.sh client full --build` | після C, після тестів, після fix | майстер, вкладка, сторінка, arch |
| agent-runner | `npm run typecheck && npm run build` в `agent-runner/` | після B, після fix | збірка |
| e2e web | `./scripts/e2e.sh` | один раз після тестів | новий flow + старі без змін |

## 9. Передача іншим агентам
| # | Робота | Агент | Після | Що передати |
|---|---|---|---|---|
| 1 | Server unit: `server/test/ci-domain.test.ts` (S AC-2…AC-4, AC-23, паритет `eval-ci.ts`), `server/test/github-ci.test.ts` (fetch-стаб: `reset`, не-404 не дорівнює «гілки немає», 404 workflow, артефакт) | test-writer (запуск 4) | 8, 13 | план, spec, звіти A–C |
| 2 | Server it: `server/test/ci.it.test.ts` (S AC-1, AC-5…AC-12, AC-20…AC-25, NFR-1, NFR-3…NFR-5; 404 чужого workspace; вартість у списку PR і статистика скілів без змін) | test-writer | те саме | те саме |
| 3 | Раннер: `server/test/ci-runner.test.ts` (імпорт `../../agent-runner/src/run.ts`, S AC-13…AC-19, ін'єкція в title), `server/test/ci-runner-bundle.test.ts` (`build.mjs --outfile <tmp>`, запуск проти локальних HTTP-стабів, ключа немає в артефакті й stdout) | test-writer | те саме | те саме |
| 4 | Client: `ExportWizard.test.tsx`, `CiTab.test.tsx`, `CiRunsView.test.tsx`, `ci-nav.test.tsx`. E2E `11-export-to-ci.flow.json`: вкладка CI → майстер → zip → нагадування про секрет; рядок в `e2e/README.md` як документований виняток | test-writer | те саме | те саме. Бракує ліміту кроків → e2e-flow пише головна сесія |
| 5 | Архітектурне рев'ю | architecture-reviewer | тести | діапазон, свідомий виняток OA-B1 (розд. 10) |
| 6 | `/code-review medium`, `/security-review`, обидва без lockfile, snapshot міграції й `docs/design` | головна сесія | тести | фокус: workflow-шаблон, артефакт, тексти помилок, раннер |
| 7 | Звірка з планом, один раз наприкінці | plan-verifier (`final`) | fix | план, spec, звіти |
| 8 | README `agent-runner`, API map у `server/README.md`, route map у `client/README.md`, TESTING.md, таблиця модулів (кореневий `CLAUDE.md` — головна сесія), ADR «раннер у репо користувача» | doc-writer (документація, не код) або головна сесія | plan-verifier | план, підсумок diff |
| 9 | Живий прогін на демо-репо: PR, рев'ю, Refresh, «Re-run», прогін закритого PR (Q-3 spec), порожній `memory.jsonl` у коміті | користувач / головна сесія | plan-verifier | токен `repo` + `workflow`, секрет OpenRouter |

## 10. Ризики та архітектурні обмеження
- `ci/repository.ts` сам вставляє рядки в `agent_runs`, хоча власник таблиці — `reviews` (OA-B1). Це свідомий виняток: `agent_runs` + `ci_runs` мають писатися в одній транзакції, а `modules/reviews` поза межами worktree. Імпортів між модулями немає, depcruise чистий. Альтернатива — метод у `ReviewRepository` після злиття гілок.
- Один test-writer на чотири зони — найвужче місце бюджету. Порядок: 1 → 2 → 3 → 4, e2e останнім.
- Паралельні B і C у спільному дереві: кожен перевіряє лише свої модулі, checkpoint — після обох.
- Великі PR: GitHub не віддає diff понад ліміт → запис `failed` з причиною, job червоний. Не обходимо.
- Автор PR із того ж репо може змінити workflow чи раннер у власному PR: межа довіри GitHub для тих, хто має write. Forks і Dependabot відсічені.
- Тайм-аут job може дати `cancelled`, тоді AC-20 його пропускає; видно лише в GitHub.
- Перший refresh може зробити до кількох сотень запитів послідовно. Далі дешево.
- Порожній файл у git tree API офіційно не описаний → окремий `createBlob` і жива перевірка.

## 11. Поза межами
- Прийняті обмеження першої версії (код-рев'ю, рішення користувача 2026-12-17): CR-1 PR лише з видаленими файлами проходить без рев'ю (рушій не бачить видалених файлів); CR-3 автор PR із правом запису може змінити manifest чи раннер у тому самому PR (захист: CODEOWNERS на `.devdigest/` і workflow); CR-5 diff понад ліміт GitHub (406) дає червоний job навіть для lockfile; CR-11 після 15-хвилинного тайм-ауту готові рев'ю губляться.
- Усі Non-goals обох spec.
- Виправлення запису `repos.default_branch` для решти студії (repo-intel `resync`) — окремий баг, варто завести.
- Інший дрейф двох копій shared; окремі CI-lane і `check.sh`-модуль для `agent-runner`.
- P-4 (скорочення e2e і confirm) — лише за рішенням користувача.

## 12. Відкриті питання
- Q-1. Паралельна гілка теж має **SPEC-25 і SPEC-26** (`specs/{server,client}/M7-multi-agent-review.md`, approved). Хто перенумеровує? Раджу: та гілка, що мержиться другою; на код не впливає — не блокує — користувач / spec-creator.
- Q-2. Чи повертає GitHub усі спроби run і чи зберігає номер PR після закриття (Q-3 spec) — не блокує: є номер з артефакту — жива перевірка (розд. 9, рядок 9).

## 13. Припущення
- A-1. Незібраний бандл або не-OpenRouter провайдер відхиляє вже preview (422 з причиною), а не лише експорт: користувач дізнається раніше.
- A-2. Slug завжди має суфікс з id (`security-reviewer-1a2b3c4d`): унікальний без перевірок і для двох студій. Для агента зберігається в інсталяції.
- A-3. Експорт піднімає `workflow_version` усім інсталяціям цього репо, бо workflow спільний.
- A-4. Номер спроби в назві артефакту однозначно зв'язує його з attempt.
- A-5. 404 на workflow при доступному репо = «ще не змержено», а не помилка.
- A-6. `provider` і `model` у CI-прогонів = null, тож вони не потрапляють в estimates паралельної фічі.
- A-7. Мережева помилка завантаження артефакту — помилка репо (повторимо на наступному Refresh), а не `failed`-прогін.
- A-8. Зміна репозиторію скидає правку YAML так само, як зміна Configure.
- A-9. У таблиці типів немає типу для `agent-runner`; крок 7 іде як `ENGINE`, бо це споживач рушія. Перевірка — збірка самого пакета. Погодження плану дозволяє implementer цей шлях.
- A-11. Тести називають критерій у назві (`it("AC-7 …")`), покриття рахує `scripts/ac-coverage.mjs`; plan-verifier перевіряє лише прогалини й спірні пункти.
- A-10. Ліміт 100 KB для workflow рахуємо в символах: YAML практично ASCII.

