#!/usr/bin/env bash
# Reliable live deploy for https://pcit.agrayianailabs.com/
# Usage:
#   scripts/deploy-live.sh            # frontend only
#   scripts/deploy-live.sh fe         # frontend only
#   scripts/deploy-live.sh be         # backend only
#   scripts/deploy-live.sh both       # backend then frontend (serialized)

set -euo pipefail

FE_HOOK="http://31.97.207.166:3000/api/deploy/bcb5d9229df3e80d259041c4e4acbdac905ac247f0c77e1d"
BE_HOOK="http://31.97.207.166:3000/api/deploy/ec7b7062ca30e6670a8943c25ffd9d8d92ef6264f992b7cb"
LIVE_URL="https://pcit.agrayianailabs.com/"
MODE="${1:-fe}"
POLL_SECONDS="${POLL_SECONDS:-20}"
MAX_POLLS="${MAX_POLLS:-36}" # ~12 minutes

current_js() {
  local html
  html=$(curl -sS --max-time 30 "$LIVE_URL" || true)
  printf '%s' "$html" | rg -o '/static/js/main\.[a-f0-9]+\.js' | head -1 || true
}

hook_healthy() {
  # Probe the panel root only — never GET the deploy webhook (that can queue a build).
  local code
  code=$(curl -sS --max-time 12 -o /tmp/pcit-hook-health.txt -w "%{http_code}" "http://31.97.207.166:3000/" || true)
  code=${code:-000}
  if [[ "$code" != "200" ]]; then
    echo "HOOK_DOWN: Easypanel control plane not responding (HTTP $code). Refusing to queue deploys." >&2
    echo "Restart Easypanel/Docker on 31.97.207.166 (Hostinger VPS), then retry." >&2
    return 1
  fi
  return 0
}

trigger() {
  local name="$1" url="$2"
  echo "==> Triggering $name deploy"
  curl -sS --max-time 45 -X POST "$url"
  echo
}

wait_for_frontend() {
  local before="$1"
  echo "==> Waiting for frontend bundle change (before=${before:-none})"
  local i js
  for i in $(seq 1 "$MAX_POLLS"); do
    sleep "$POLL_SECONDS"
    js=$(current_js)
    if [[ -n "$js" && "$js" != "$before" ]]; then
      echo "LIVE_OK t=$i js=$js"
      return 0
    fi
    echo "WAIT t=$i js=${js:-none}"
  done
  echo "TIMEOUT: frontend bundle did not change from ${before:-none}" >&2
  return 1
}

BEFORE_JS=$(current_js)
echo "Current live bundle: ${BEFORE_JS:-none}"

if ! hook_healthy; then
  exit 3
fi

case "$MODE" in
  fe|frontend)
    trigger frontend "$FE_HOOK"
    wait_for_frontend "$BEFORE_JS"
    ;;
  be|backend)
    trigger backend "$BE_HOOK"
    echo "Backend deploy triggered (no static bundle to verify)."
    ;;
  both|all)
    # Serialize to avoid host OOM / 502s from concurrent Docker builds.
    trigger backend "$BE_HOOK"
    echo "==> Pausing 90s before frontend so builds do not overlap"
    sleep 90
    BEFORE_JS=$(current_js)
    trigger frontend "$FE_HOOK"
    wait_for_frontend "$BEFORE_JS"
    ;;
  *)
    echo "Unknown mode: $MODE (use fe|be|both)" >&2
    exit 2
    ;;
esac
