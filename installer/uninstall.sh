#!/bin/bash
# ============================================================================
# OpenInventory — uninstaller (Linux)
#
#   ./installer/uninstall.sh            interactive: stops containers, removes
#                                       the locally built image and generated
#                                       files (.env, override). KEEPS your data.
#   ./installer/uninstall.sh --purge    also DELETES the data directory
#   ./installer/uninstall.sh --yes      no prompts (unattended)
#   ./installer/uninstall.sh --yes --purge
#
# Exit codes: 0 success · 1 error · 4 refused (bad path / declined)
# ============================================================================
set -u -o pipefail

ASSUME_YES=0
PURGE=0
DATA_DIR=""
for arg in "$@"; do
  case "$arg" in
    --yes|-y) ASSUME_YES=1 ;;
    --purge)  PURGE=1 ;;
    --data-dir=*) DATA_DIR="${arg#*=}" ;;
    --help|-h)
      cat <<'EOF'
OpenInventory uninstaller (Linux)

  --yes, -y        unattended (skips the confirmation prompt)
  --purge          ALSO delete the data directory (all inventory data, backups)
  --data-dir=PATH  data directory to purge (default: ./data, or the one from
                   your generated docker-compose.installer.yml)

Your .env is removed either way. The git checkout is left alone.
EOF
      exit 0 ;;
    *) echo "Unknown option: $arg (see --help)"; exit 4 ;;
  esac
done

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_ROOT="$(CDPATH= cd -- "${SCRIPT_DIR}/.." && pwd)"
PROJECT_NAME="openinventory"

confirm() {
  local q="$1"
  if [ "$ASSUME_YES" = "1" ]; then return 0; fi
  printf '%s [y/N] ' "$q" > /dev/tty
  IFS= read -r REPLY < /dev/tty || REPLY=""
  case "$REPLY" in y|Y|yes|YES) return 0 ;; *) return 1 ;; esac
}

echo "OpenInventory uninstaller"
echo "Source/project: ${SOURCE_ROOT}"

# locate the data dir from the generated override if not given
if [ -z "$DATA_DIR" ] && [ -f "${SOURCE_ROOT}/docker-compose.installer.yml" ]; then
  DATA_DIR="$(sed -n 's/^[[:space:]]*- "\(.*\):\/data"$/\1/p' "${SOURCE_ROOT}/docker-compose.installer.yml" | tail -n 1)"
fi
[ -z "$DATA_DIR" ] && DATA_DIR="${SOURCE_ROOT}/data"

have() { command -v "$1" > /dev/null 2>&1; }

echo ""
if [ "$PURGE" = "1" ]; then
  echo "This will:"
  echo "  1. Stop and remove the OpenInventory containers"
  echo "  2. Remove the locally built image (openinventory-openinventory)"
  echo "  3. Delete the generated override and .env"
  echo "  4. PERMANENTLY DELETE the data directory:"
  echo "       ${DATA_DIR}"
  echo "     (all inventory data, including backups)"
  echo ""
  confirm 'Proceed?' || { echo "Aborted — nothing was removed."; exit 4; }
else
  echo "This will stop and remove the OpenInventory containers, remove the locally"
  echo "built image, and delete the generated override and .env."
  echo ""
  echo "Your DATA (${DATA_DIR}) will be KEPT. Use --purge to delete it."
  echo ""
  confirm 'Proceed?' || { echo "Aborted — nothing was removed."; exit 4; }
fi

# 1. bring the stack down (and drop the locally built image)
cd "$SOURCE_ROOT" || exit 1
if have docker && [ -f ./docker-compose.yml ]; then
  echo "Stopping containers…"
  if [ -f docker-compose.installer.yml ]; then
    docker compose -f docker-compose.yml -f docker-compose.installer.yml --project-name "$PROJECT_NAME" down --rmi local 2>&1 | sed 's/^/  /'
  else
    docker compose -f docker-compose.yml --project-name "$PROJECT_NAME" down --rmi local 2>&1 | sed 's/^/  /'
  fi
else
  echo "Docker not available — skipping container removal (if you used the named"
  echo "volume from the base compose file, it is NOT removed; data is safe)."
fi

# 2. generated files
rm -f ./docker-compose.installer.yml ./.env
echo "Removed generated files: docker-compose.installer.yml, .env (backups of .env, if any, were kept)"

# 3. data purge ( guarded )
if [ "$PURGE" = "1" ]; then
  case "$DATA_DIR" in
    "/"|""|"$HOME"|/workspace|/home)
      echo "Refusing to delete '${DATA_DIR}' — path looks unsafe. Delete it manually if you really mean to."
      exit 4 ;;
  esac
  if [ -d "$DATA_DIR" ]; then
    if [ ! -f "${DATA_DIR}/openinventory.db" ] && [ ! -d "${DATA_DIR}/backups" ]; then
      echo "WARNING: ${DATA_DIR} does not look like an OpenInventory data directory"
      echo "(no openinventory.db, no backups/). Refusing to delete it."
      exit 4
    fi
    echo "Deleting ${DATA_DIR} …"
    rm -rf -- "$DATA_DIR" || { echo "Failed to delete ${DATA_DIR}"; exit 1; }
    echo "Data directory deleted."
  else
    echo "Data directory '${DATA_DIR}' does not exist — nothing to delete."
  fi
fi

echo ""
if [ "$PURGE" = "1" ]; then
  echo "OpenInventory was removed completely, including all data."
else
  echo "OpenInventory was removed. Your data is still in: ${DATA_DIR}"
  echo "Delete it manually (or re-run with --purge) to reclaim the space."
fi
exit 0
