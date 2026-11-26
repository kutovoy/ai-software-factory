#!/usr/bin/env bash
# Provisions the local flag provider (spec `experiments`, ADR-057).
#
#   docker compose up -d
#   bash scripts/flipt-bootstrap.sh
#
# Idempotent: waits for health, ensures the `factory` namespace, writes the FLIPT_* settings
# to `.env`, registers the token *name* in the factory secret registry and recreates
# api + worker + web. The token value is written to `.env` only — never printed.
#
# Environment:
#   FLIPT_ENABLED=0             skip (no flag provider; nothing to bootstrap)
#   FLIPT_PUBLIC_URL            default `http://localhost:3102` (browser)
#   FLIPT_API_URL               default `http://flipt:8080` (compose network)
#   FLIPT_NAMESPACE             default `factory`
#   FLIPT_ENVIRONMENT           default `production`
#   FLIPT_API_TOKEN             default `factory-flipt-local-token`
#   FLIPT_OIDC_CLIENT_SECRET    default `factory-flipt-local-secret`

set -euo pipefail
cd "$(dirname "$0")/.."

API_URL="${API_URL:-http://localhost:8080}"
API="${API_URL}/api/v1"
PUBLIC="${FLIPT_PUBLIC_URL:-http://localhost:3102}"
NAMESPACE="${FLIPT_NAMESPACE:-factory}"
ENVIRONMENT="${FLIPT_ENVIRONMENT:-production}"
TOKEN="${FLIPT_API_TOKEN:-factory-flipt-local-token}"
INTERNAL="${FLIPT_API_URL:-http://flipt:8080}"
ENV_FILE=".env"

log() { printf '[flipt] %s\n' "$*"; }
fail() { printf '[flipt] FAIL: %s\n' "$*" >&2; exit 1; }

if [ "${FLIPT_ENABLED:-1}" = "0" ]; then
  log "FLIPT_ENABLED=0 — the flag provider is off, nothing to bootstrap"
  exit 0
fi

env_get() {
  [ -f "$ENV_FILE" ] || return 0
  sed -n "s/^$1=//p" "$ENV_FILE" | head -1
}

env_set() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp)"
  if [ -f "$ENV_FILE" ]; then
    grep -v "^${key}=" "$ENV_FILE" >"$tmp" || true
  fi
  printf '%s=%s\n' "$key" "$value" >>"$tmp"
  mv "$tmp" "$ENV_FILE"
}

auth_header="Authorization: Bearer ${TOKEN}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
BODY="$TMP_DIR/body.json"

# ---------------------------------------------------------------- 1. health
log "waiting for Flipt at ${PUBLIC}/health"
healthy=""
for _ in $(seq 1 60); do
  if curl -fsS "${PUBLIC}/health" >/dev/null 2>&1; then healthy="yes"; break; fi
  sleep 2
done
[ -n "$healthy" ] || fail "Flipt is not healthy at ${PUBLIC}/health (docker compose up -d flipt)"
log "Flipt is healthy"

# ---------------------------------------------------------------- 2. namespace
code="$(curl -sS -o "$BODY" -w '%{http_code}' -H "$auth_header" \
  "${PUBLIC}/api/v1/namespaces/${NAMESPACE}" || true)"
case "$code" in
  200) log "namespace '${NAMESPACE}' already exists" ;;
  404)
    code="$(curl -sS -o "$BODY" -w '%{http_code}' -H "$auth_header" \
      -H 'content-type: application/json' -X POST \
      -d "$(printf '{"key":"%s","name":"Factory","description":"Flags created by the software factory"}' "$NAMESPACE")" \
      "${PUBLIC}/api/v1/namespaces" || true)"
    case "$code" in
      200|201|409) log "namespace '${NAMESPACE}' ready" ;;
      *) fail "could not create namespace '${NAMESPACE}' (HTTP ${code:-none}): $(cat "$BODY")" ;;
    esac
    ;;
  *)
    fail "GET namespace '${NAMESPACE}' failed (HTTP ${code:-none}); is FLIPT_API_TOKEN correct?"
    ;;
esac

# ---------------------------------------------------------------- 3. .env
env_set FLIPT_API_URL "$INTERNAL"
env_set FLIPT_PUBLIC_URL "$PUBLIC"
env_set FLIPT_ENABLED "1"
env_set FLIPT_NAMESPACE "$NAMESPACE"
env_set FLIPT_ENVIRONMENT "$ENVIRONMENT"
env_set FLIPT_API_TOKEN "$TOKEN"
log "settings written to ${ENV_FILE} (token is never printed)"

# ---------------------------------------------------------------- 4. secret name
COOKIE_JAR="$TMP_DIR/cookies.txt"
API_ADMIN_EMAIL="${FACTORY_ADMIN_EMAIL:-admin@factory.local}"
API_ADMIN_PASSWORD="${FACTORY_ADMIN_PASSWORD:-factory-admin}"
login_body="$(printf '{"email":"%s","password":"%s"}' "$API_ADMIN_EMAIL" "$API_ADMIN_PASSWORD")"
code="$(curl -sS -o "$BODY" -w '%{http_code}' -c "$COOKIE_JAR" \
  -X POST -H 'content-type: application/json' -d "$login_body" "${API}/auth/login" 2>/dev/null || true)"
[ "$code" = "200" ] \
  || fail "factory API login failed (HTTP ${code:-none}); set FACTORY_ADMIN_EMAIL / FACTORY_ADMIN_PASSWORD"

code="$(curl -sS -o "$BODY" -w '%{http_code}' -b "$COOKIE_JAR" \
  -X POST -H 'content-type: application/json' \
  -d '{"name":"FLIPT_API_TOKEN","provider":"env","scope":"factory","description":"Flipt static service token"}' \
  "${API}/secrets" 2>/dev/null || true)"
case "$code" in
  200|201) log "secret name FLIPT_API_TOKEN registered" ;;
  409) log "secret name FLIPT_API_TOKEN already registered" ;;
  *) fail "could not register FLIPT_API_TOKEN (HTTP ${code:-none}): $(cat "$BODY")" ;;
esac

# ---------------------------------------------------------------- 5. restart
log "applying the flag settings to api + worker + web"
docker compose up -d api worker web >/dev/null
health=""
for _ in $(seq 1 90); do
  health="$(curl -sS "${API_URL}/health" 2>/dev/null || true)"
  if printf '%s' "$health" | grep -q '"status":"ok"'; then break; fi
  sleep 2
done
printf '%s' "$health" | grep -q '"status":"ok"' \
  || fail "${API_URL}/health is not ok after the restart: ${health:-none}"

log "done — UI: ${PUBLIC}/ (sign in with Keycloak) · namespace ${NAMESPACE} · environment ${ENVIRONMENT}"
