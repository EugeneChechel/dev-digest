#!/usr/bin/env bash
# Module checks with compact output, for agents and humans.
#
#   scripts/check.sh <module> fast [file ...]          after each plan step
#   scripts/check.sh <module> full [--build] [--it]    once per module, at the end of a run
#
#   module: client | server | reviewer-core | mcp | e2e
#   fast:   typecheck + tests related to the changed files (vitest related).
#           Files: the arguments (paths relative to the repo root or the module),
#           or else the module's uncommitted changes (git diff HEAD + untracked).
#   full:   typecheck + the whole unit suite + the architecture check
#           (client: pnpm arch · server/reviewer-core: depcruise · mcp: npm run arch).
#   --build client: pnpm build · mcp: npm run build.
#   --it    server: integration tests (*.it.test.ts), only if `docker info` succeeds.
#
# Output: one line per check. A failed check prints its first lines of output and
# the path of the full log. Exit 0 = every check passed or was skipped, 1 = a check failed,
# 2 = usage error. Logs go to $TMPDIR/devdigest-check/, never into the tree.
set -uo pipefail

usage() { echo "usage: scripts/check.sh <client|server|reviewer-core|mcp|e2e> fast [file ...] | full [--build] [--it]" >&2; exit 2; }

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
module="${1:-}"; mode="${2:-}"
[[ $# -ge 2 ]] || usage
shift 2
case "$module" in client|server|reviewer-core|mcp|e2e) ;; *) usage ;; esac
case "$mode" in fast|full) ;; *) usage ;; esac

build=0; it=0; files=()
for a in "$@"; do
  case "$a" in
    --build) [[ $mode == full ]] || usage; build=1 ;;
    --it)    [[ $mode == full ]] || usage; it=1 ;;
    -*)      usage ;;
    *)       [[ $mode == fast ]] || usage; files+=("$a") ;;
  esac
done

dir="$repo/$module"
tmp="${TMPDIR:-/tmp}"; logs="${tmp%/}/devdigest-check"
mkdir -p "$logs"
export NO_COLOR=1 FORCE_COLOR=0 CI=1

pm=npm; [[ $module == client || $module == server ]] && pm=pnpm
vitest="$dir/node_modules/.bin/vitest"
failed=0

# dependency-cruiser refuses Node 23: put a 22/24 first on PATH for the arch checks.
arch_path() {
  local major; major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  if [[ $major != 23 ]]; then echo "$PATH"; return; fi
  local c
  for c in "$HOME"/.nvm/versions/node/v22.*/bin "$HOME"/.nvm/versions/node/v24.*/bin \
           /opt/homebrew/opt/node@22/bin /usr/local/opt/node@22/bin; do
    [[ -x "$c/node" ]] && { echo "$c:$PATH"; return; }
  done
  echo "$PATH"
}

# run <name> <filter> <command...>: filter = tsc | vitest | head | tail
run() {
  local name="$1" filter="$2"; shift 2
  local log="$logs/$module-$name.log" start=$SECONDS status
  (cd "$dir" && "$@") >"$log" 2>&1
  status=$?
  local took=$((SECONDS - start))
  if [[ $status -eq 0 ]]; then
    local extra=""
    [[ $filter == vitest ]] && extra="$(grep -E '^\s*Tests\s' "$log" | tail -1 | sed -E 's/^ *Tests +//; s/ +/ /g')"
    echo "✓ $module $name${extra:+ · $extra} (${took}s)"
    return 0
  fi
  failed=1
  echo "✗ $module $name — exit $status (${took}s) · full log: $log"
  case "$filter" in
    tsc)    { grep -E 'error TS|: error' "$log" || cat "$log"; } | head -n 30 ;;
    vitest) grep -vE '^\s*$' "$log" | grep -vE '^\s*(✓|·+$|RUN |Start at|Duration)' | head -n 60 ;;
    tail)   tail -n 30 "$log" ;;
    *)      grep -vE '^\s*$' "$log" | head -n 40 ;;
  esac | sed 's/^/  /'
  return 0
}

skip() { echo "– $module $1 skipped: $2"; }

depcruise() {
  local p; p="$(arch_path)"
  local d="$repo/server"
  local log="$logs/$module-depcruise.log" start=$SECONDS status
  (cd "$d" && PATH="$p" pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs \
      --ignore-known .dependency-cruiser-known-violations.json --output-type err) >"$log" 2>&1
  status=$?
  if [[ $status -eq 0 ]]; then echo "✓ $module depcruise (server + reviewer-core) ($((SECONDS - start))s)"; return; fi
  failed=1
  echo "✗ $module depcruise — exit $status · full log: $log"
  grep -vE '^\s*$' "$log" | head -n 40 | sed 's/^/  /'
}

typecheck() { if [[ $pm == pnpm ]]; then run typecheck tsc pnpm -s typecheck; else run typecheck tsc npm run -s typecheck; fi; }

# Changed files of the module, relative to the module dir.
changed_files() {
  if [[ ${#files[@]} -gt 0 ]]; then
    local f
    for f in "${files[@]}"; do
      f="${f#./}"; f="${f#"$repo/"}"; f="${f#"$module/"}"
      [[ -e "$dir/$f" ]] && echo "$f"
    done
    return
  fi
  { git -C "$repo" diff --name-only HEAD -- "$module"; git -C "$repo" ls-files --others --exclude-standard -- "$module"; } \
    | sed "s#^$module/##" | sort -u | while read -r f; do [[ -e "$dir/$f" ]] && echo "$f"; done
}

fast_tests() {
  [[ $module == e2e ]] && return
  local list=() f
  while IFS= read -r f; do
    [[ $f =~ \.(ts|tsx|mts)$ ]] || continue
    [[ $f == src/vendor/* && $module == client ]] && continue
    [[ $f == *.it.test.ts ]] && continue
    list+=("$f")
  done < <(changed_files)
  if [[ ${#list[@]} -eq 0 ]]; then skip "related tests" "no changed .ts/.tsx files"; return; fi
  local args=(related --run --passWithNoTests --reporter=dot)
  [[ $module == server ]] && args+=(--exclude '**/*.it.test.ts')
  run "related-tests" vitest "$vitest" "${args[@]}" "${list[@]}"
}

full_tests() {
  case "$module" in
    e2e)    return ;;
    server) run unit vitest "$vitest" run --reporter=dot --exclude '**/*.it.test.ts' ;;
    *)      run unit vitest "$vitest" run --reporter=dot --passWithNoTests ;;
  esac
}

full_arch() {
  case "$module" in
    client)               local p; p="$(arch_path)"; run arch head env PATH="$p" pnpm -s arch ;;
    server|reviewer-core) depcruise ;;
    mcp)                  local p; p="$(arch_path)"; run arch head env PATH="$p" npm run -s arch ;;
  esac
}

if [[ ! -d "$dir/node_modules" ]]; then
  echo "✗ $module: node_modules is missing — install dependencies first ($pm install in $module/)"
  exit 1
fi

typecheck
if [[ $mode == fast ]]; then
  fast_tests
else
  full_tests
  full_arch
  if [[ $build -eq 1 ]]; then
    case "$module" in
      client) run build tail pnpm -s build ;;
      mcp)    run build tail npm run -s build ;;
      *)      skip build "no build step for $module" ;;
    esac
  fi
  if [[ $it -eq 1 ]]; then
    if [[ $module != server ]]; then skip integration "only server has *.it.test.ts"
    elif docker info >/dev/null 2>&1; then run integration vitest "$vitest" run --reporter=dot .it.test
    else skip integration "docker is not available"; fi
  fi
fi
exit $failed
