#!/usr/bin/env bash
# Provisions the local experiment provider (spec `experiments`, ADR-056).
#
#   docker compose up -d
#   bash scripts/growthbook-bootstrap.sh
#
# Idempotent: waits for the API and front-end, ensures the first admin + organization,
# reuses or creates the admin API key, the default project, the `production` environment
# and the `factory` SDK connection, then writes the GROWTHBOOK_* settings to `.env`,
# registers the two secret *names* in the factory registry and recreates api + worker + web.
#
# Credential handling: the admin session token lives in a shell variable only, and the API
# key / SDK key are written to `.env` only — they are never printed, never stored in a
# definition and never sent to a log.
#
# Re-runnable: a second invocation changes nothing and exits 0.
#
# Environment:
#   GROWTHBOOK_ENABLED=0              skip (no experiment provider; nothing to bootstrap)
#   GROWTHBOOK_ADMIN_EMAIL            default `admin@factory.local`
#   GROWTHBOOK_ADMIN_PASSWORD         default `factory-growthbook-admin`
#   GROWTHBOOK_ADMIN_NAME             default `Factory Admin`
#   GROWTHBOOK_COMPANY                default `Software Factory`
#   GROWTHBOOK_PROJECT_NAME           default `factory`
#   GROWTHBOOK_PROJECT_PUBLIC_ID      default `factory`
#   GROWTHBOOK_ENVIRONMENT            default `production`
#   GROWTHBOOK_SDK_CONNECTION_NAME    default `factory`
#   GROWTHBOOK_PUBLIC_URL             default `http://localhost:3100` (browser)
#   GROWTHBOOK_API_ORIGIN             default `http://localhost:3101` (host-side API)
#
# GrowthBook needs the app and the API on unique ports of the same site, so compose
# publishes the front-end on 3100 and the API on 3101. The factory itself reaches the API
# on the compose network at `http://growthbook:3100` (GROWTHBOOK_API_HOST).

set -euo pipefail
cd "$(dirname "$0")/.."

WEB_URL="${WEB_URL:-http://localhost:3000}"
API_URL="${API_URL:-http://localhost:8080}"
API="${API_URL}/api/v1"
GB_PUBLIC="${GROWTHBOOK_PUBLIC_URL:-http://localhost:3100}"
GB_API_ORIGIN="${GROWTHBOOK_API_ORIGIN:-http://localhost:3101}"
GB_REST="${GB_API_ORIGIN}/api/v1"
# Server-side address the api/worker use inside compose (written to `.env`).
GB_API_HOST="http://growthbook:3100"

ADMIN_EMAIL="${GROWTHBOOK_ADMIN_EMAIL:-admin@factory.local}"
ADMIN_PASSWORD="${GROWTHBOOK_ADMIN_PASSWORD:-factory-growthbook-admin}"
ADMIN_NAME="${GROWTHBOOK_ADMIN_NAME:-Factory Admin}"
COMPANY="${GROWTHBOOK_COMPANY:-Software Factory}"
PROJECT_NAME="${GROWTHBOOK_PROJECT_NAME:-factory}"
PROJECT_PUBLIC_ID="${GROWTHBOOK_PROJECT_PUBLIC_ID:-factory}"
ENVIRONMENT="${GROWTHBOOK_ENVIRONMENT:-production}"
SDK_CONNECTION_NAME="${GROWTHBOOK_SDK_CONNECTION_NAME:-factory}"
ENV_FILE=".env"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
BODY="$TMP_DIR/body.json"

log() { printf '[growthbook] %s\n' "$*"; }
fail() { printf '[growthbook] FAIL: %s\n' "$*" >&2; exit 1; }

if [ "${GROWTHBOOK_ENABLED:-1}" = "0" ]; then
  log "GROWTHBOOK_ENABLED=0 — the experiment provider is off, nothing to bootstrap"
  exit 0
fi

# ---------------------------------------------------------------- .env helpers
env_get() {
  [ -f "$ENV_FILE" ] || return 0
  sed -n "s/^$1=//p" "$ENV_FILE" | head -1
}

# Sets KEY=VALUE in `.env` without echoing the value (secrets stay out of the terminal).
env_set() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp)"
  if [ -f "$ENV_FILE" ]; then
    grep -v "^${key}=" "$ENV_FILE" >"$tmp" || true
  fi
  printf '%s=%s\n' "$key" "$value" >>"$tmp"
  mv "$tmp" "$ENV_FILE"
}

# ---------------------------------------------------------------- JSON helper
# Reads JSON from stdin and prints a dotted path ("" when missing).
jget() {
  python3 -c '
import json, sys
path = sys.argv[1].split(".")
try:
    data = json.load(sys.stdin)
except Exception:
    data = None
for part in path:
    if data is None:
        break
    if isinstance(data, list):
        try:
            data = data[int(part)]
        except Exception:
            data = None
    elif isinstance(data, dict):
        data = data.get(part)
    else:
        data = None
if data is None:
    print("")
elif isinstance(data, (dict, list)):
    print(json.dumps(data))
elif isinstance(data, bool):
    print("true" if data else "false")
else:
    print(data)
' "$1"
}

# Runs one request; leaves the body in $BODY and prints the HTTP status code.
request() {
  local method="$1" url="$2"
  shift 2
  curl -sS -o "$BODY" -w '%{http_code}' -X "$method" "$@" "$url" 2>/dev/null || true
}

# ---------------------------------------------------------------- 1. health
log "waiting for GrowthBook (${GB_API_ORIGIN}/healthcheck + ${GB_PUBLIC}/)"
ready=""
for _ in $(seq 1 60); do
  api_code="$(request GET "${GB_API_ORIGIN}/healthcheck")"
  front_code="$(request GET "${GB_PUBLIC}/")"
  if [ "$api_code" = "200" ] && [ "$front_code" = "200" ]; then ready="yes"; break; fi
  sleep 2
done
[ -n "$ready" ] \
  || fail "GrowthBook is not up (API ${api_code:-none}, front-end ${front_code:-none}); start it with: docker compose up -d growthbook growthbook-db"
log "GrowthBook healthy (API + front-end)"

# ---------------------------------------------------------------- 2. session
# The session routes (`/auth/*`, `/user`, `/keys`) live at the API origin root and need
# BOTH the bearer session token and the organization header; the token stays in a variable.
login_body="$(printf '{"email":"%s","password":"%s"}' "$ADMIN_EMAIL" "$ADMIN_PASSWORD")"
token=""
code="$(request POST "${GB_API_ORIGIN}/auth/login" \
  -H 'content-type: application/json' -d "$login_body")"
if [ "$code" = "200" ]; then
  token="$(jget token <"$BODY")"
  log "signed in as ${ADMIN_EMAIL}"
else
  # No organization yet (fresh volume): register the first admin, which creates the org.
  firsttime_body="$(printf '{"email":"%s","name":"%s","password":"%s","companyname":"%s"}' \
    "$ADMIN_EMAIL" "$ADMIN_NAME" "$ADMIN_PASSWORD" "$COMPANY")"
  code="$(request POST "${GB_API_ORIGIN}/auth/firsttime" \
    -H 'content-type: application/json' -d "$firsttime_body")"
  case "$code" in
    200|201)
      token="$(jget token <"$BODY")"
      log "registered the first admin ${ADMIN_EMAIL} and the '${COMPANY}' organization" ;;
    *)
      fail "could not sign in or register at ${GB_API_ORIGIN} (HTTP ${code:-none}); set GROWTHBOOK_ADMIN_EMAIL / GROWTHBOOK_ADMIN_PASSWORD" ;;
  esac
fi
[ -n "$token" ] || fail "GrowthBook returned no session token"

session_headers=(-H "Authorization: Bearer ${token}")

code="$(request GET "${GB_API_ORIGIN}/user" "${session_headers[@]}")"
[ "$code" = "200" ] || fail "GET /user failed (HTTP ${code:-none}); the session token was rejected"
org_id="$(jget organizations.0.id <"$BODY")"
[ -n "$org_id" ] || fail "the admin has no organization; GET /user returned: $(cat "$BODY")"
log "organization ${org_id}"

# Session routes (e.g. /keys) require the organization header as well as the token.
session_headers+=(-H "X-Organization: ${org_id}")

# ---------------------------------------------------------------- 3. API key
# REST calls (`/api/v1/*`) authenticate with the admin secret as a bearer token. Unlike
# the session routes, they must NOT carry `X-Organization` — the API rejects that pair.
api_key="$(env_get GROWTHBOOK_API_KEY)"
key_ok=""
if [ -n "$api_key" ]; then
  rest_headers=(-H "Authorization: Bearer ${api_key}")
  code="$(request GET "${GB_REST}/projects" "${rest_headers[@]}")"
  if [ "$code" = "200" ]; then key_ok="yes"; fi
fi

if [ -n "$key_ok" ]; then
  log "existing GROWTHBOOK_API_KEY still resolves; reusing it"
else
  # `type: admin` only: `role`/`confirmRules` are rejected on the OSS plan.
  code="$(request POST "${GB_API_ORIGIN}/keys" "${session_headers[@]}" \
    -H 'content-type: application/json' \
    -d '{"description":"factory","type":"admin"}')"
  case "$code" in
    200|201) ;;
    *) fail "could not create an admin API key (HTTP ${code:-none})" ;;
  esac
  api_key="$(jget key.key <"$BODY")"
  [ -n "$api_key" ] || fail "the created key has no secret value"
  rest_headers=(-H "Authorization: Bearer ${api_key}")
  log "created an admin API key (stored in ${ENV_FILE}, value not printed)"
fi

# ---------------------------------------------------------------- 4. project
code="$(request GET "${GB_REST}/projects" "${rest_headers[@]}")"
[ "$code" = "200" ] || fail "GET /api/v1/projects failed (HTTP ${code:-none}); is GROWTHBOOK_API_KEY valid?"
project_id="$(jget projects.0.id <"$BODY")"
project_public_id="$(jget projects.0.publicId <"$BODY")"
project_label="$(jget projects.0.name <"$BODY")"
if [ -z "$project_id" ]; then
  code="$(request POST "${GB_REST}/projects" "${rest_headers[@]}" \
    -d "$(printf '{"name":"%s","publicId":"%s"}' "$PROJECT_NAME" "$PROJECT_PUBLIC_ID")")"
  case "$code" in
    200|201) ;;
    *) fail "could not create project '${PROJECT_NAME}' (HTTP ${code:-none}): $(cat "$BODY")" ;;
  esac
  code="$(request GET "${GB_REST}/projects" "${rest_headers[@]}")"
  project_id="$(jget projects.0.id <"$BODY")"
  project_public_id="$(jget projects.0.publicId <"$BODY")"
  project_label="$(jget projects.0.name <"$BODY")"
  [ -n "$project_id" ] || fail "project '${PROJECT_NAME}' was created but is not listed"
  log "project '${project_label}' created"
else
  log "project '${project_label}' already exists; reusing it"
fi
# `GROWTHBOOK_PROJECT` is the project's `id` (`prj_…`): the REST API rejects a publicId.
[ -n "$project_id" ] || fail "project '${PROJECT_NAME}' has no id"

# ---------------------------------------------------------------- 5. environment
code="$(request GET "${GB_REST}/environments" "${rest_headers[@]}")"
[ "$code" = "200" ] || fail "GET /api/v1/environments failed (HTTP ${code:-none})"
has_environment="$(python3 -c '
import json, sys
data = json.load(sys.stdin)
rows = data.get("environments") or []
print("yes" if any(row.get("id") == sys.argv[1] for row in rows) else "")
' "$ENVIRONMENT" <"$BODY")"
if [ -z "$has_environment" ]; then
  code="$(request POST "${GB_REST}/environments" "${rest_headers[@]}" \
    -d "$(printf '{"id":"%s","defaultState":true,"isProduction":true}' "$ENVIRONMENT")")"
  case "$code" in
    200|201) ;;
    *) fail "could not create environment '${ENVIRONMENT}' (HTTP ${code:-none}): $(cat "$BODY")" ;;
  esac
  log "environment '${ENVIRONMENT}' created"
else
  log "environment '${ENVIRONMENT}' already exists; reusing it"
fi

# ---------------------------------------------------------------- 6. SDK connection
# `language: node` is rejected by the API; the node SDK connection is `nodejs`.
code="$(request GET "${GB_REST}/sdk-connections" "${rest_headers[@]}")"
[ "$code" = "200" ] || fail "GET /api/v1/sdk-connections failed (HTTP ${code:-none})"
sdk_key="$(SDK_NAME="$SDK_CONNECTION_NAME" ENV_NAME="$ENVIRONMENT" python3 -c '
import json, os, sys
data = json.load(sys.stdin)
rows = data.get("connections") or []
name = os.environ["SDK_NAME"]
env = os.environ["ENV_NAME"]
for row in rows:
    if row.get("name") == name and row.get("environment") == env:
        print(row.get("key") or "")
        break
' <"$BODY")"

if [ -n "$sdk_key" ]; then
  log "SDK connection '${SDK_CONNECTION_NAME}' (${ENVIRONMENT}) already exists; reusing it"
else
  code="$(request POST "${GB_REST}/sdk-connections" "${rest_headers[@]}" \
    -d "$(printf '{"name":"%s","language":"nodejs","environment":"%s","projects":["%s"]}' \
      "$SDK_CONNECTION_NAME" "$ENVIRONMENT" "$project_id")")"
  case "$code" in
    200|201) ;;
    *) fail "could not create the '${SDK_CONNECTION_NAME}' SDK connection (HTTP ${code:-none}): $(cat "$BODY")" ;;
  esac
  sdk_key="$(jget sdkConnection.key <"$BODY")"
  [ -n "$sdk_key" ] || fail "the SDK connection has no client key"
  log "SDK connection '${SDK_CONNECTION_NAME}' (${ENVIRONMENT}) created"
fi

# ---------------------------------------------------------------- 7. .env
# The api/worker call the API on the compose network; the browser uses the public origin.
env_set GROWTHBOOK_API_HOST "$GB_API_HOST"
env_set GROWTHBOOK_PUBLIC_URL "$GB_PUBLIC"
env_set GROWTHBOOK_ENABLED "1"
env_set GROWTHBOOK_API_KEY "$api_key"
env_set GROWTHBOOK_SDK_KEY "$sdk_key"
env_set GROWTHBOOK_PROJECT "$project_id"
env_set GROWTHBOOK_ENVIRONMENT "$ENVIRONMENT"
env_set GROWTHBOOK_OWNER "$ADMIN_EMAIL"
log "API key stored in ${ENV_FILE}"
log "project '${project_label}' (${project_id}), environment '${ENVIRONMENT}'"

# ---------------------------------------------------------------- 8. secret names
# Metadata only: the registry stores the *name*; the value stays in the environment (ADR-026).
COOKIE_JAR="$TMP_DIR/cookies.txt"
API_ADMIN_EMAIL="${FACTORY_ADMIN_EMAIL:-admin@factory.local}"
API_ADMIN_PASSWORD="${FACTORY_ADMIN_PASSWORD:-factory-admin}"
api_login_body="$(printf '{"email":"%s","password":"%s"}' "$API_ADMIN_EMAIL" "$API_ADMIN_PASSWORD")"
code="$(curl -sS -o "$BODY" -w '%{http_code}' -c "$COOKIE_JAR" \
  -X POST -H 'content-type: application/json' -d "$api_login_body" "${API}/auth/login" 2>/dev/null || true)"
[ "$code" = "200" ] \
  || fail "factory API login failed (HTTP ${code:-none}); set FACTORY_ADMIN_EMAIL / FACTORY_ADMIN_PASSWORD"

register_secret() {
  local name="$1" description="$2" code
  code="$(curl -sS -o "$BODY" -w '%{http_code}' -b "$COOKIE_JAR" \
    -X POST -H 'content-type: application/json' \
    -d "$(printf '{"name":"%s","provider":"env","scope":"factory","description":"%s"}' "$name" "$description")" \
    "${API}/secrets" 2>/dev/null || true)"
  case "$code" in
    200|201) log "secret name ${name} registered" ;;
    409) log "secret name ${name} already registered; reusing it" ;;
    *) fail "could not register secret name ${name} (HTTP ${code:-none}): $(cat "$BODY")" ;;
  esac
}

register_secret GROWTHBOOK_API_KEY "GrowthBook admin API key"
register_secret GROWTHBOOK_SDK_KEY "GrowthBook SDK client key"

# ---------------------------------------------------------------- 9. restart
log "applying the experiment settings to api + worker + web"
docker compose up -d api worker web >/dev/null
health=""
for _ in $(seq 1 90); do
  health="$(curl -sS "${API_URL}/health" 2>/dev/null || true)"
  if printf '%s' "$health" | grep -q '"status":"ok"'; then break; fi
  sleep 2
done
printf '%s' "$health" | grep -q '"status":"ok"' \
  || fail "${API_URL}/health is not ok after the restart: ${health:-none}"

log "done — UI: ${GB_PUBLIC}/  API: ${GB_API_ORIGIN}/"
log "project '${project_public_id}' · environment '${ENVIRONMENT}' · owner ${ADMIN_EMAIL}"
log "values are in ${ENV_FILE} (keys are never printed); secrets registered as names"
