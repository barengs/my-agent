#!/usr/bin/env bash
set -euo pipefail

REPO_HERDR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_HERDR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
MODE="${1:-backup}"

copy_mod() {
  local src="$1"
  local dst="$2"
  mkdir -p "$dst"
  rsync -a --delete \
    --exclude='*.d.ts' \
    --exclude='jsconfig.json' \
    --exclude='*.error' \
    --exclude='.DS_Store' \
    "$src/" "$dst/"
}

case "$MODE" in
  backup)
    if [ ! -d "$APP_HERDR" ] || [ ! -r "$APP_HERDR" ]; then
      echo "Error: tidak bisa membaca direktori Herdr: $APP_HERDR" >&2
      exit 1
    fi
    mkdir -p "$REPO_HERDR/layouts" "$REPO_HERDR/themes" "$REPO_HERDR/mods"
    [ -f "$APP_HERDR/AGENTS.local.md" ] && cp "$APP_HERDR/AGENTS.local.md" "$REPO_HERDR/AGENTS.local.md"
    [ -f "$APP_HERDR/layouts/ahmad.json" ] && cp "$APP_HERDR/layouts/ahmad.json" "$REPO_HERDR/layouts/ahmad.json"
    [ -f "$APP_HERDR/themes/ahmad.json" ] && cp "$APP_HERDR/themes/ahmad.json" "$REPO_HERDR/themes/ahmad.json"
    [ -d "$APP_HERDR/mods/ahmad-harness" ] && copy_mod "$APP_HERDR/mods/ahmad-harness" "$REPO_HERDR/mods/ahmad-harness"
    [ -d "$APP_HERDR/mods/ahmad-tabs" ] && copy_mod "$APP_HERDR/mods/ahmad-tabs" "$REPO_HERDR/mods/ahmad-tabs"
    echo "OK: backup Herdr dari $APP_HERDR -> $REPO_HERDR"
    ;;
  restore|install)
    mkdir -p "$APP_HERDR/layouts" "$APP_HERDR/themes" "$APP_HERDR/mods"
    [ -f "$REPO_HERDR/AGENTS.local.md" ] && cp "$REPO_HERDR/AGENTS.local.md" "$APP_HERDR/AGENTS.local.md"
    [ -f "$REPO_HERDR/layouts/ahmad.json" ] && cp "$REPO_HERDR/layouts/ahmad.json" "$APP_HERDR/layouts/ahmad.json"
    [ -f "$REPO_HERDR/themes/ahmad.json" ] && cp "$REPO_HERDR/themes/ahmad.json" "$APP_HERDR/themes/ahmad.json"
    [ -d "$REPO_HERDR/mods/ahmad-harness" ] && copy_mod "$REPO_HERDR/mods/ahmad-harness" "$APP_HERDR/mods/ahmad-harness"
    [ -d "$REPO_HERDR/mods/ahmad-tabs" ] && copy_mod "$REPO_HERDR/mods/ahmad-tabs" "$APP_HERDR/mods/ahmad-tabs"
    echo "OK: restore Herdr dari $REPO_HERDR -> $APP_HERDR"
    ;;
  *)
    echo "Pemakaian: $0 [backup|restore]" >&2
    exit 1
    ;;
esac
