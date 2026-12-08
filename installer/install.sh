#!/bin/bash
# ============================================================================
# OpenInventory — one-click installer (Linux)
# Build from source. NO container registry, NO prebuilt images are pulled.
#
#   Interactive:   ./installer/install.sh
#   Unattended:    ./installer/install.sh --yes [--port=8420] [--bind=127.0.0.1] \
#                     [--admin-email=a@b.c] [--admin-pass=...] [--no-demo]
#   Upgrade:       re-run the same command — existing data is never wiped.
#
# Exit codes:
#   0  success
#   1  unexpected error during build/start
#   2  missing or declined dependencies
#   3  port conflict (explicit --port already in use, or no free port found)
#   4  configuration problem (bad flags, missing/invalid source)
#   5  LAN binding requested but not confirmed
#   6  health check failed (/api/health never returned HTTP 200)
#   7  demo-data seed failed (application itself was left running)
# ============================================================================
set -u -o pipefail

VERSION="1.0.0"
TOTAL_STEPS=7
PROJECT_NAME="openinventory"
HEALTH_TIMEOUT_S=150
MIN_FREE_KB=1572864   # 1.5 GB

# ---------- defaults (overridable via flags) ----------
ASSUME_YES=0
PORT=""
BIND=""
ADMIN_EMAIL=""
ADMIN_PASS=""
DATA_DIR="./data"
TZ_VALUE=""
SOURCE_DIR=""
SOURCE_URL=""
SOURCE_ARCHIVE=""
LOAD_DEMO=1
CONFIGURE_SHOPIFY="ask"   # ask | yes | no
SHOPIFY_SHOP=""
SHOPIFY_CLIENT_ID=""
SHOPIFY_CLIENT_SECRET=""
NO_OPEN=0
LOG=""
CURRENT_STEP="startup"
MODE="fresh"

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if : > "${SCRIPT_DIR}/install.log" 2>/dev/null; then
  LOG="${SCRIPT_DIR}/install.log"
else
  LOG=""   # read-only checkout — console only
fi
trap 'log ""; log "Interrupted. Your data (if any) was left untouched. Re-run to continue."; exit 1' INT TERM

usage() {
  cat <<'EOF'
OpenInventory installer (Linux)

Usage: ./installer/install.sh [options]

  --yes, -y             unattended: accept defaults and pre-authorize installing
                        missing dependencies (never used silently — see README)
  --port=N              port to listen on (default 8410; auto-detects conflicts)
  --bind=ADDR           bind address (default 127.0.0.1; LAN needs confirmation)
  --admin-email=EMAIL   admin email for the future accounts feature
  --admin-pass=PASS     admin password (random if left blank; shown once)
  --data-dir=PATH       data directory (default ./data)
  --tz=TZ               timezone, e.g. America/New_York (auto-detected)
  --source-dir=PATH     use an existing checkout as the source (default: auto)
  --source-url=GIT_URL  git clone the source (depth 1)
  --source-archive=TAR  unpack a source archive (.tar/.tar.gz/.tgz)
  --no-demo             do not load the DEMO- data set
  --shopify             configure Shopify now (prompts for credentials)
  --no-shopify          skip Shopify; configure later in Settings
  --shopify-shop=NAME   myshopify.com domain (implies --shopify)
  --shopify-client-id=ID
  --shopify-client-secret=SECRET
  --no-open             do not auto-open the browser at the end
  --help, -h            this help
  --version             print installer version

Re-running this installer upgrades in place: data is preserved, images rebuild.
EOF
}

for arg in "$@"; do
  case "$arg" in
    --yes|-y) ASSUME_YES=1 ;;
    --port=*) PORT="${arg#*=}" ;;
    --bind=*) BIND="${arg#*=}" ;;
    --admin-email=*) ADMIN_EMAIL="${arg#*=}" ;;
    --admin-pass=*) ADMIN_PASS="${arg#*=}" ;;
    --data-dir=*) DATA_DIR="${arg#*=}" ;;
    --tz=*) TZ_VALUE="${arg#*=}" ;;
    --source-dir=*) SOURCE_DIR="${arg#*=}" ;;
    --source-url=*) SOURCE_URL="${arg#*=}" ;;
    --source-archive=*) SOURCE_ARCHIVE="${arg#*=}" ;;
    --no-demo) LOAD_DEMO=0 ;;
    --shopify) CONFIGURE_SHOPIFY="yes" ;;
    --no-shopify) CONFIGURE_SHOPIFY="no" ;;
    --shopify-shop=*) SHOPIFY_SHOP="${arg#*=}"; CONFIGURE_SHOPIFY="yes" ;;
    --shopify-client-id=*) SHOPIFY_CLIENT_ID="${arg#*=}" ;;
    --shopify-client-secret=*) SHOPIFY_CLIENT_SECRET="${arg#*=}" ;;
    --no-open) NO_OPEN=1 ;;
    --help|-h) usage; exit 0 ;;
    --version) echo "openinventory-installer ${VERSION}"; exit 0 ;;
    *) echo "Unknown option: $arg (see --help)"; exit 4 ;;
  esac
done

# ---------------------------------------------------------------------------
# logging helpers (everything fatal lands in the log; console shows high level)
# ---------------------------------------------------------------------------
log() {  # console + log
  if [ -n "$LOG" ]; then printf '%s\n' "$*" | tee -a "$LOG"; else printf '%s\n' "$*"; fi
}
step() {  # step banner
  CURRENT_STEP="$1"
  log ""
  log "[$1/${TOTAL_STEPS}] ${2}"
}
log_only() { if [ -n "$LOG" ]; then printf '%s\n' "$*" >> "$LOG"; fi; }
run_logged() {  # run a command, full output to the log only (console shows steps/errors)
  log_only "+ $*"
  if [ -n "$LOG" ]; then "$@" >> "$LOG" 2>&1; else "$@"; fi
  return $?
}
fail() {  # fail <exit-code> <message> [print-log-tail]
  code="$1"; msg="$2"; tail_n="${3:-25}"
  log ""
  log "ERROR (step ${CURRENT_STEP}/${TOTAL_STEPS}): ${msg}"
  if [ -n "$LOG" ] && [ -s "$LOG" ]; then
    log ""
    log "--- last ${tail_n} line(s) of ${LOG} ---"
    tail -n "$tail_n" "$LOG"
    log "--- end of log tail ---"
    log ""
    log "Full log: ${LOG}"
  fi
  log "Your data (if any) was left untouched. Fix the problem above and re-run this installer — it is safe to re-run."
  exit "$code"
}

have() { command -v "$1" > /dev/null 2>&1; }

prompt() {  # prompt <default> <question...> -> prints chosen value to stdout
  local default="$1"
  if [ "$ASSUME_YES" = "1" ]; then printf '%s' "$default"; return 0; fi
  printf '%s' "$2" > /dev/tty
  IFS= read -r REPLY < /dev/tty || REPLY="$default"
  [ -z "$REPLY" ] && REPLY="$default"
  printf '%s' "$REPLY"
}

confirm() {  # confirm <question> [default-no|default-yes]
  local q="$1" d="${2:-no}"
  if [ "$ASSUME_YES" = "1" ]; then [ "$d" = "yes" ]; return $?; fi
  local hint="[y/N]"; [ "$d" = "yes" ] && hint="[Y/n]"
  printf '%s %s ' "$q" "$hint" > /dev/tty
  IFS= read -r REPLY < /dev/tty || REPLY=""
  case "$REPLY" in
    y|Y|yes|YES) return 0 ;;
    *) [ "$d" = "yes" ] && [ -z "$REPLY" ] && return 0; return 1 ;;
  esac
}

port_free() {  # port_free <port> -> 0 if free
  if have python3; then
    python3 - "$1" <<'PY'
import socket, sys
s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
try:
    s.bind(("127.0.0.1", int(sys.argv[1]))); s.close(); sys.exit(0)
except OSError:
    sys.exit(1)
PY
    return $?
  fi
  if have ss; then ! ss -ltn 2>/dev/null | grep -q ":$1 "; return $?; fi
  return 0   # cannot check — let docker report a bind error instead
}

find_free_port() {  # echoes first free port in a preferred range
  p=8410
  while [ "$p" -le 8420 ]; do port_free "$p" && { printf '%s' "$p"; return 0; }; p=$((p+1)); done
  return 1
}

detect_tz() {
  if [ -n "$TZ_VALUE" ]; then printf '%s' "$TZ_VALUE"; return 0; fi
  if [ -n "${TZ:-}" ]; then printf '%s' "$TZ"; return 0; fi
  if have timedatectl; then
    tz="$(timedatectl show -p Timezone --value 2>/dev/null)"
    [ -n "$tz" ] && { printf '%s' "$tz"; return 0; }
  fi
  if [ -f /etc/timezone ]; then
    tz="$(cat /etc/timezone)"; [ -n "$tz" ] && { printf '%s' "$tz"; return 0; }
  fi
  if [ -L /etc/localtime ]; then
    tz="$(readlink /etc/localtime)"
    case "$tz" in */zoneinfo/*) printf '%s' "${tz##*/zoneinfo/}"; return 0 ;; esac
  fi
  printf 'Etc/UTC'
}

detect_ip() {
  ipaddr=""
  if have ip; then
    ipaddr="$(ip -4 addr show scope global 2>/dev/null | awk '/inet / { sub(/\/.*/, "", $2); print $2; exit }')"
    [ -n "$ipaddr" ] && { printf '%s' "$ipaddr"; return 0; }
  fi
  if have hostname; then
    ipaddr="$(hostname -I 2>/dev/null | awk '{print $1}')"
    [ -n "$ipaddr" ] && { printf '%s' "$ipaddr"; return 0; }
    ipaddr="$(hostname -i 2>/dev/null)"
    [ -n "$ipaddr" ] && { printf '%s' "$ipaddr"; return 0; }
  fi
  printf '0.0.0.0'
}

random_password() {
  if have openssl; then
    openssl rand -base64 32 2>/dev/null | tr -dc 'A-Za-z0-9' | head -c 20
  elif [ -r /dev/urandom ]; then
    od -An -N32 -tx1 /dev/urandom | tr -dc 'A-Za-z0-9' | head -c 20
  else
    printf 'OI%s%s' "$(date +%s)" "$$"
  fi
}

lookup_env() {  # lookup_env <file> <key> -> echoes value or empty
  sed -n "s/^$2=//p" "$1" 2>/dev/null | tail -n 1
}

# [1/7] Check dependencies
# ===========================================================================
STEP1_MISSING=""

step "1" "Check dependencies"

# docker engine
if have docker; then
  if run_logged docker info; then
    log "  docker engine: OK"
  elif [ "$(id -u)" != "0" ] && docker info 2>&1 | grep -qi 'permission denied'; then
    STEP1_MISSING="${STEP1_MISSING} docker-socket-permission"
    log "  docker engine: PERMISSION DENIED"
  else
    STEP1_MISSING="${STEP1_MISSING} docker-daemon-down"
    log "  docker engine: NOT RUNNING"
  fi
else
  STEP1_MISSING="${STEP1_MISSING} docker"
  log "  docker engine: MISSING"
fi

# docker compose plugin (v2)
if docker compose version > /dev/null 2>&1; then
  log "  docker compose plugin: OK ($(docker compose version --short 2>/dev/null))"
else
  STEP1_MISSING="${STEP1_MISSING} docker-compose-plugin"
  log "  docker compose plugin: MISSING"
fi

# port availability (informational here; final decision in step 2)
if port_free 8410; then
  log "  port 8410: free"
else
  log "  port 8410: IN USE (will auto-detect a free port, or honour --port)"
fi

# disk space on this filesystem
FREE_KB=$(df -Pk . 2>/dev/null | awk 'NR==2 {print $4}')
if [ -n "$FREE_KB" ] && [ "$FREE_KB" -lt "$MIN_FREE_KB" ]; then
  log "  disk space: only $((FREE_KB/1024)) MB free — need at least $((MIN_FREE_KB/1024)) MB"
  STEP1_MISSING="${STEP1_MISSING} disk-space"
else
  log "  disk space: $(( ${FREE_KB:-0} / 1024 )) MB free — OK"
fi

# health-poll tool for step 6
if have curl || have python3; then
  log "  health-check tool: $(have curl && echo curl || echo python3) — OK"
else
  STEP1_MISSING="${STEP1_MISSING} curl-or-python3"
  log "  health-check tool: neither curl nor python3 found — MISSING"
fi

# optional tools only needed for non-default source paths
if [ -n "$SOURCE_URL" ] && ! have git; then STEP1_MISSING="${STEP1_MISSING} git"; fi
if [ -n "$SOURCE_ARCHIVE" ] && ! have tar; then STEP1_MISSING="${STEP1_MISSING} tar"; fi

if [ -n "$STEP1_MISSING" ]; then
  log ""
  log "Missing or broken prerequisites:${STEP1_MISSING}"
  # offer to install what we can
  OFFERABLE=""
  case "$STEP1_MISSING" in *docker*) OFFERABLE=1 ;; *curl*) OFFERABLE=1 ;; *git*) OFFERABLE=1 ;; *tar*) OFFERABLE=1 ;; esac
  case "$STEP1_MISSING" in
    *disk-space*|*docker-socket-permission*|*docker-daemon-down*)
      log "These cannot be installed automatically:"
      case "$STEP1_MISSING" in
        *disk-space*) log "  - Free up at least $((MIN_FREE_KB/1024)) MB on this filesystem and re-run." ;;
        *docker-socket-permission*) log "  - Run: sudo usermod -aG docker \$USER  — then log out and back in (or re-run with sudo)." ;;
        *docker-daemon-down*) log "  - Start the Docker daemon (e.g. 'sudo systemctl start docker') and re-run." ;;
      esac
      fail 2 "Prerequisites not met." 10 ;;
  esac
  if [ -n "$OFFERABLE" ]; then
    INSTALL_CMD=""
    if have apt-get; then
      INSTALL_CMD="sudo apt-get update && sudo apt-get install -y ca-certificates curl git tar"
      have docker || INSTALL_CMD="$INSTALL_CMD && (sudo apt-get install -y docker.io docker-compose-v2 || curl -fsSL https://get.docker.com | sudo sh)"
    elif have dnf; then
      INSTALL_CMD="sudo dnf install -y curl git tar"
      have docker || INSTALL_CMD="$INSTALL_CMD && sudo dnf install -y docker docker-compose-plugin && sudo systemctl enable --now docker"
    elif have pacman; then
      INSTALL_CMD="sudo pacman -S --needed --noconfirm curl git tar"
      have docker || INSTALL_CMD="$INSTALL_CMD && sudo pacman -S --needed --noconfirm docker docker-compose && sudo systemctl enable --now docker"
    fi
    if [ -n "$INSTALL_CMD" ]; then
      if [ "$ASSUME_YES" = "1" ] || confirm "Install missing packages now? They will be installed with sudo: ${INSTALL_CMD}" no; then
        log "Installing dependencies…"
        if ! eval "$INSTALL_CMD" >> "${LOG:-/dev/null}" 2>&1; then
          fail 2 "Dependency installation failed. See the log for details." 30
        fi
        have docker || fail 2 "Docker is still not available after installation." 15
        docker compose version > /dev/null 2>&1 || fail 2 "The docker compose plugin is still missing after installation. Install it manually (e.g. 'apt-get install docker-compose-v2') and re-run." 15
        docker info > /dev/null 2>&1 || fail 2 "The docker daemon is not reachable yet. Start it (e.g. 'sudo systemctl start docker') and re-run." 15
      else
        fail 2 "Dependency installation declined. Install the missing tools manually and re-run." 10
      fi
    else
      fail 2 "Could not determine your package manager to install missing dependencies. Install them manually and re-run." 10
    fi
  fi
fi
log "Dependencies OK."

# ===========================================================================
# [2/7] First-run configuration
# ===========================================================================
step "2" "First-run configuration"

# Upgrade detection against the in-place checkout (the common case)
INPLACE_ROOT="$(CDPATH= cd -- "${SCRIPT_DIR}/.." && pwd)"
if [ -f "${INPLACE_ROOT}/.env" ] || [ -f "${INPLACE_ROOT}/data/openinventory.db" ] || [ -f "${INPLACE_ROOT}/docker-compose.installer.yml" ]; then
  MODE="upgrade"
  log "  Existing installation detected — this run will UPGRADE in place. Your data is preserved."
fi

# ---- port ----
if [ -n "$PORT" ]; then
  case "$PORT" in
    ''|*[!0-9]*) fail 4 "--port must be a number, got '${PORT}'" 5 ;;
  esac
  if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then fail 4 "--port out of range: ${PORT}" 5; fi
  if ! port_free "$PORT"; then
    fail 3 "Port ${PORT} is already in use. Choose another with --port=N." 10
  fi
else
  if port_free 8410; then
    PORT=8410
    log "  Port: 8410 (default, free)"
  else
    log "  Port 8410 is already in use — auto-detecting a free port…"
    PORT="$(find_free_port)" || fail 3 "No free port found in the 8410–8420 range." 10
    log "  Port: using ${PORT} instead of 8410"
  fi
fi

# ---- bind address ----
if [ -z "$BIND" ]; then
  if [ "$ASSUME_YES" = "1" ]; then
    BIND="127.0.0.1"
  else
    BIND="$(prompt "127.0.0.1" "Bind address [127.0.0.1] (use 0.0.0.0 to serve your whole LAN — not recommended without auth): ")"
  fi
fi
case "$BIND" in
  127.*|localhost|::1) : ;;   # loopback — fine
  *)
    log ""
    log "  ⚠  WARNING: binding to '${BIND}' exposes OpenInventory to everyone who can"
    log "  ⚠  reach this machine on the network. OpenInventory v0.4.0 has NO login screen."
    log "  ⚠  Anyone on the network will be able to view and edit your inventory."
    if [ "$ASSUME_YES" = "1" ] && [ -n "${BIND}" ]; then
      log "  --yes with explicit --bind: proceeding (you asked for it)."
    else
      printf '  Type yes to bind to %s anyway: ' "$BIND" > /dev/tty
      IFS= read -r CONFIRM < /dev/tty || CONFIRM=""
      if [ "$CONFIRM" != "yes" ]; then
        fail 5 "LAN binding not confirmed — staying on 127.0.0.1 (re-run and press Enter for the default)." 10
      fi
    fi ;;
esac

# ---- admin credentials ----
EXISTING_PASS=""
if [ "$MODE" = "upgrade" ] && [ -f "${INPLACE_ROOT}/.env" ]; then
  EXISTING_PASS="$(lookup_env "${INPLACE_ROOT}/.env" OI_ADMIN_PASSWORD)"
fi
if [ -n "$ADMIN_PASS" ]; then
  PASS_GENERATED=0
elif [ -n "$EXISTING_PASS" ]; then
  ADMIN_PASS="$EXISTING_PASS"
  PASS_GENERATED=0
  log "  Admin password: keeping the one from your existing .env (not re-displayed)."
else
  if [ "$ASSUME_YES" = "1" ]; then
    ADMIN_PASS="$(random_password)"
  else
    printf 'Admin password [leave blank to generate a random one]: ' > /dev/tty
    IFS= read -r ADMIN_PASS < /dev/tty || ADMIN_PASS=""
    [ -z "$ADMIN_PASS" ] && ADMIN_PASS="$(random_password)"
  fi
  PASS_GENERATED=1
fi
if [ -z "$ADMIN_EMAIL" ]; then
  ADMIN_EMAIL="$(prompt "admin@localhost" 'Admin email [admin@localhost]: ')"
fi
case "$ADMIN_EMAIL" in *@*) : ;; *) fail 4 "Admin email must contain @ (got '${ADMIN_EMAIL}')" 5 ;; esac

# ---- data directory ----
case "$DATA_DIR" in
  /*) DATA_ABS="$DATA_DIR" ;;
  *)  DATA_ABS="${INPLACE_ROOT}/${DATA_DIR}" ;;
esac
DATA_ABS="$(CDPATH= cd -- "$(dirname -- "$DATA_ABS")" 2>/dev/null && pwd)/$(basename -- "$DATA_ABS")" \
  || fail 4 "Data directory path is not usable: ${DATA_DIR}" 5
# normalize doubled slashes from basename join
case "$DATA_ABS" in //*) DATA_ABS="/${DATA_ABS#//}" ;; esac
if [ ! -d "$(dirname -- "$DATA_ABS")" ]; then fail 4 "Parent directory of ${DATA_ABS} does not exist." 5; fi
if [ -e "$DATA_ABS" ] && [ ! -w "$DATA_ABS" ]; then fail 4 "Data directory ${DATA_ABS} is not writable." 5; fi
log "  Data directory: ${DATA_ABS}"

# ---- timezone ----
TZ_VALUE="$(detect_tz)"
log "  Timezone: ${TZ_VALUE}"

# ---- shopify ----
if [ "$CONFIGURE_SHOPIFY" = "ask" ]; then
  if [ "$ASSUME_YES" = "1" ]; then
    CONFIGURE_SHOPIFY="no"
  else
    if confirm 'Configure your Shopify connection now? (you can also do this later in Settings)' no; then
      CONFIGURE_SHOPIFY="yes"
    else
      CONFIGURE_SHOPIFY="no"
    fi
  fi
fi
if [ "$CONFIGURE_SHOPIFY" = "yes" ]; then
  [ -z "$SHOPIFY_SHOP" ] && SHOPIFY_SHOP="$(prompt '' 'Shopify shop (e.g. your-store.myshopify.com): ')"
  [ -z "$SHOPIFY_CLIENT_ID" ] && SHOPIFY_CLIENT_ID="$(prompt '' 'Shopify Client ID: ')"
  if [ -z "$SHOPIFY_CLIENT_SECRET" ]; then
    if [ "$ASSUME_YES" = "1" ]; then
      fail 4 "--shopify requires --shopify-client-secret in unattended mode." 5
    fi
    printf 'Shopify Client Secret (input hidden): ' > /dev/tty
    IFS= read -rs SHOPIFY_CLIENT_SECRET < /dev/tty || SHOPIFY_CLIENT_SECRET=""
    printf '\n' > /dev/tty
  fi
  if [ -z "$SHOPIFY_SHOP" ] || [ -z "$SHOPIFY_CLIENT_ID" ]; then
    log "  Shop or Client ID left blank — saving empty values; configure later in Settings."
  fi
fi

# ---- demo data ----
if [ "$LOAD_DEMO" = "1" ]; then
  DEMO_WORD="yes (DEMO- prefixed demo set: 5 vendors, ~40 products, 2 warehouses, PO history)"
else
  DEMO_WORD="no"
fi
log ""
log "  ── Review your choices ─────────────────────────────"
log "  Port:            ${PORT}"
log "  Bind address:    ${BIND}"
log "  Admin email:     ${ADMIN_EMAIL}"
if [ "$PASS_GENERATED" = "1" ]; then
  log "  Admin password:  (will be generated randomly and shown ONCE below)"
else
  log "  Admin password:  (set)"
fi
log "  Data directory:  ${DATA_ABS}"
log "  Timezone:        ${TZ_VALUE}"
log "  Shopify:         $([ "$CONFIGURE_SHOPIFY" = 'yes' ] && echo "configure now (${SHOPIFY_SHOP:-not set})" || echo 'skip — configure later in Settings')"
log "  Demo data:       ${DEMO_WORD}"
log "  ─────────────────────────────────────────────────────"

if [ "$ASSUME_YES" != "1" ]; then
  confirm 'Proceed with these settings?' yes || fail 4 "Aborted by user." 5
fi

# ===========================================================================
# [3/7] Obtain source (build from source only — no container registry)
# ===========================================================================
step "3" "Obtain source"

SOURCE_ROOT=""
if [ -n "$SOURCE_DIR" ]; then
  SOURCE_ROOT="$SOURCE_DIR"
  log "  Using source from --source-dir: ${SOURCE_ROOT}"
elif [ -f "${INPLACE_ROOT}/Dockerfile" ] && [ -f "${INPLACE_ROOT}/docker-compose.yml" ] && [ -f "${INPLACE_ROOT}/backend/app/main.py" ]; then
  SOURCE_ROOT="$INPLACE_ROOT"
  log "  Using the checkout this installer ships in: ${SOURCE_ROOT}"
elif [ -n "$SOURCE_URL" ]; then
  SOURCE_ROOT="./openinventory"
  if [ -e "$SOURCE_ROOT" ]; then fail 4 "Target '${SOURCE_ROOT}' already exists — move it away or pass --source-dir=PATH." 5; fi
  if ! have git; then fail 2 "git is required for --source-url. Install git and re-run." 10; fi
  log "  Cloning ${SOURCE_URL} (depth 1)…"
  run_logged git clone --depth 1 "$SOURCE_URL" "$SOURCE_ROOT" || fail 1 "git clone failed — check the URL and your network." 25
elif [ -n "$SOURCE_ARCHIVE" ]; then
  SOURCE_ROOT="./openinventory"
  if [ ! -f "$SOURCE_ARCHIVE" ]; then fail 4 "Source archive not found: ${SOURCE_ARCHIVE}" 5; fi
  if ! have tar; then fail 2 "tar is required to unpack ${SOURCE_ARCHIVE}. Install tar and re-run." 10; fi
  if [ -e "$SOURCE_ROOT" ]; then fail 4 "Target '${SOURCE_ROOT}' already exists — move it away or pass --source-dir=PATH." 5; fi
  mkdir -p "$SOURCE_ROOT" || fail 4 "Cannot create ${SOURCE_ROOT}" 5
  log "  Unpacking ${SOURCE_ARCHIVE}…"
  run_logged tar -xf "$SOURCE_ARCHIVE" -C "$SOURCE_ROOT" || fail 4 "Could not unpack ${SOURCE_ARCHIVE} — expected a .tar/.tar.gz/.tgz source archive." 10
else
  cat >&2 <<'MSG'
No source available.

This installer builds OpenInventory from source. It was either copied without
its repository, or no public git remote is configured yet.

  • Download a source archive of OpenInventory and re-run with:
      ./install.sh --source-archive=/path/to/openinventory.tar.gz
  • Or clone a published repository with:
      ./install.sh --source-url=https://<your-host>/openinventory.git
  • Or point at an existing checkout with:
      ./install.sh --source-dir=/path/to/openinventory
MSG
  fail 4 "No source configured." 5
fi

# Flatten single-folder archives (e.g. repo-1.2.3/… from GitHub tarballs)
if [ -n "$SOURCE_ARCHIVE" ] && [ ! -f "$SOURCE_ROOT/docker-compose.yml" ]; then
  lone_dir="$(find "$SOURCE_ROOT" -mindepth 2 -maxdepth 2 -name docker-compose.yml 2>/dev/null | head -n 1)"
  if [ -n "$lone_dir" ]; then
    nested="$(dirname -- "$lone_dir")"
    tmpd="${SOURCE_ROOT}.flat.$$"
    log "  Flattening nested source folder '$nested'…"
    if ! mv "$nested" "$tmpd"; then
      fail 4 "Cannot move '$nested' — archive layout not recognized." 10
    fi
    if ! rmdir "$SOURCE_ROOT" 2>/dev/null; then
      mv "$tmpd" "$nested" 2>/dev/null
      fail 4 "Archive contains more than a single top-level folder — extract it yourself and pass --source-dir=PATH." 10
    fi
    if ! mv "$tmpd" "$SOURCE_ROOT"; then
      mv "$tmpd" "$nested" 2>/dev/null
      fail 4 "Flatten failed — archive left untouched." 10
    fi
  fi
fi

# validate source layout
if ! [ -f "${SOURCE_ROOT}/Dockerfile" ] || ! [ -f "${SOURCE_ROOT}/docker-compose.yml" ] || ! [ -f "${SOURCE_ROOT}/backend/app/main.py" ]; then
  fail 4 "'${SOURCE_ROOT}' does not look like the OpenInventory source (need Dockerfile, docker-compose.yml, backend/app/main.py)." 10
fi
SOURCE_ROOT="$(CDPATH= cd -- "$SOURCE_ROOT" && pwd)"
if [ -n "$LOG" ]; then echo "" >> "$LOG"; echo "=== install.sh run $(date -u +%Y-%m-%dT%H:%M:%SZ) (mode: ${MODE}) ===" >> "$LOG"; fi
log "  Source: ${SOURCE_ROOT}"

# ===========================================================================
# [4/7] Start the containers (build from source, nothing pulled from a registry)
# ===========================================================================
step "4" "Build and start containers"

cd "$SOURCE_ROOT" || fail 4 "Cannot cd into ${SOURCE_ROOT}" 5

# --- data directory ---
mkdir -p "${DATA_ABS}" || fail 4 "Cannot create data directory ${DATA_ABS}" 5

# --- write .env (never silently overwrite an existing one) ---
if [ -f ".env" ]; then
  backup=".env.bak-$(date +%Y%m%d-%H%M%S)"
  cp -p ".env" "$backup" || fail 4 "Failed to back up existing .env to ${backup}" 5
  log "  Existing .env backed up to ${backup}"
fi
{
  echo "# Generated by installer/install.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ). Do not commit."
  echo "TZ=${TZ_VALUE}"
  echo "OI_ADMIN_EMAIL=${ADMIN_EMAIL}"
  echo "OI_ADMIN_PASSWORD=${ADMIN_PASS}"
  echo "SMTP_HOST="
  echo "SMTP_PORT=587"
  echo "SMTP_USER="
  echo "SMTP_PASSWORD="
  echo "SMTP_FROM="
  echo "SMTP_FROM_NAME=OpenInventory"
  echo "SHOPIFY_SHOP=${SHOPIFY_SHOP}"
  echo "SHOPIFY_CLIENT_ID=${SHOPIFY_CLIENT_ID}"
  echo "SHOPIFY_CLIENT_SECRET=${SHOPIFY_CLIENT_SECRET}"
} > .env || fail 4 "Failed to write ${SOURCE_ROOT}/.env" 5
chmod 600 .env 2>/dev/null || true
log "  Wrote .env (permissions $(stat -c %a .env 2>/dev/null || echo 600))"
log "  NOTE: SMTP and Shopify settings can be entered later in Settings → Email / Shopify."

# --- compose override: port binding + bind-mounted data dir ---
cat > docker-compose.installer.yml <<YAML
# Generated by installer/install.sh — local overrides, not for committing
services:
  openinventory:
    ports:
      - "${BIND}:${PORT}:8410"
    volumes:
      - "${DATA_ABS}:/data"
YAML
log "  Wrote docker-compose.installer.yml (port ${BIND}:${PORT} → container 8410, data → ${DATA_ABS})"

# --- build & start ---
log "  Building from source (this can take a few minutes)…"
if ! run_logged docker compose -f docker-compose.yml -f docker-compose.installer.yml --project-name "$PROJECT_NAME" up -d --build; then
  fail 1 "docker compose build/start failed. See the log tail above — your data directory was not touched." 40
fi
log "  Containers started."

# ===========================================================================
# [5/7] Seed DEMO data only (never real inventory)
# ===========================================================================
step "5" "Seed demo data"

if [ "$LOAD_DEMO" = "1" ]; then
  log "  Loading the DEMO- set (5 vendors, ~40 products, 2 warehouses, DEMO purchase-order history)…"
  log_only "+ docker compose -f docker-compose.yml -f docker-compose.installer.yml --project-name $PROJECT_NAME exec -T openinventory python -m app.seed_demo"
  if ! run_logged docker compose -f docker-compose.yml -f docker-compose.installer.yml --project-name "$PROJECT_NAME" exec -T openinventory python -m app.seed_demo; then
    fail 7 "Demo seed failed — the app container is running, but demo data could not be loaded. Real data is untouched. You can retry: docker compose -f docker-compose.yml -f docker-compose.installer.yml --project-name ${PROJECT_NAME} exec -T openinventory python -m app.seed_demo" 30
  fi
  log "  Demo data loaded (idempotent — re-runs do nothing)."
else
  log "  Skipped (--no-demo). Your instance starts empty."
fi

# ===========================================================================
# [6/7] Health gate
# ===========================================================================
step "6" "Health check"

BASE="http://127.0.0.1:${PORT}"
i=0
last_code=""
until [ "$i" -ge "$((HEALTH_TIMEOUT_S / 2))" ]; do
  if have curl; then
    last_code="$(curl -fsS --max-time 5 -o /dev/null -w '%{http_code}' "${BASE}/api/health" 2>/dev/null)"
  else
    last_code="$(python3 -c "import urllib.request,sys
try:
    print(urllib.request.urlopen('${BASE}/api/health', timeout=5).getcode())
except Exception:
    print('')" 2>/dev/null)"
  fi
  if [ "$last_code" = "200" ]; then break; fi
  i=$((i+1))
  sleep 2
done
if [ "$last_code" != "200" ]; then
  log ""
  log "Health check never returned HTTP 200 (last: '${last_code:-<none>}'). Recent container logs:"
  run_logged docker compose -f docker-compose.yml -f docker-compose.installer.yml --project-name "$PROJECT_NAME" logs --tail 50 openinventory
  [ -n "$LOG" ] && tail -n 50 "$LOG"
  fail 6 "OpenInventory did not become healthy within ${HEALTH_TIMEOUT_S}s." 55
fi
log "  ${BASE}/api/health → HTTP 200."

# ===========================================================================
# [7/7] Summary
# ===========================================================================
step "7" "Done"

if [ "$BIND" = "127.0.0.1" ] || [ "$BIND" = "localhost" ]; then
  URL="http://localhost:${PORT}"
elif [ "$BIND" = "0.0.0.0" ]; then
  LAN_IP="$(detect_ip)"; URL="http://${LAN_IP:-0.0.0.0}:${PORT}"
  log "  Bound to LAN — reachable at ${URL} (and http://localhost:${PORT} on this machine)"
else
  URL="http://${BIND}:${PORT}"
fi

cat <<CARD

  ╭──────────────────────────────────────────────────────╮
  │            OpenInventory is ready                    │
  ╰──────────────────────────────────────────────────────╯

  URL:            ${URL}
  Admin email:    ${ADMIN_EMAIL}
$( [ "$PASS_GENERATED" = "1" ] && printf '  Admin password: %s   ← shown ONCE, save it now\n' "$ADMIN_PASS" || printf '  Admin password: (unchanged)\n' )  Data:           ${DATA_ABS}  (on disk at: ${DATA_ABS}/openinventory.db)
  Compose files:  docker-compose.yml + docker-compose.installer.yml (project: ${PROJECT_NAME})
  Mode:           $( [ "$MODE" = upgrade ] && echo 'upgraded in place — your data was preserved' || echo 'fresh install' )

  Notes
  • OpenInventory v0.4.0 has no login screen. The bind address above decides
    who can reach it. Keep 127.0.0.1 unless you know what you are doing.
  • SMTP + Shopify settings: open http://localhost:${PORT} → Settings in the sidebar.
  • Update:     git pull (or re-download a source archive), then re-run this installer —
                your ./data directory is never wiped.
  • Demo purge: docker compose -f docker-compose.yml -f docker-compose.installer.yml exec -T openinventory python -m app.seed_demo --purge
  • Uninstall:  ./installer/uninstall.sh          (keeps your data)
                ./installer/uninstall.sh --purge  (deletes containers, image AND data)
  • Install log: ${LOG:-<console only — checkout is read-only>}

CARD

if [ "$NO_OPEN" != "1" ]; then
  if { [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ] || [ "${XDG_SESSION_TYPE:-}" = "x11" ]; } && have xdg-open; then
    log "Opening ${URL} in your browser…"
    xdg-open "$URL" >> "$LOG" 2>&1 &
  elif have open; then
    open "$URL" >> "$LOG" 2>&1 &
  else
    log "(No desktop browser detected — open ${URL} manually.)"
  fi
fi
exit 0
