#!/usr/bin/env bash
set -Eeuo pipefail
umask 027

fail() { printf '%s\n' "$*" >&2; exit 1; }

[[ $EUID -ne 0 ]] || fail "Run this as the ytstudio service user."
[[ $# -le 1 ]] || fail "Usage: bash deploy.sh [branch]"
export PATH="/opt/yt-ai-studio-node/bin:$PATH"
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
root=$(dirname -- "$repo")
shared="$root/shared"
branch=${1:-main}
app=yt-ai-studio.service
worker=yt-ai-studio-worker.service
systemctl=/usr/bin/systemctl

[[ -r "$shared/studio.env" ]] || fail "Create $shared/studio.env first (see docs/VPS_SETUP.md)."
[[ -d "$root/releases" ]] || fail "Create $root/releases first (see docs/VPS_SETUP.md)."
[[ ! -e "$root/current" || -L "$root/current" ]] || fail "$root/current must be a release symlink."
command -v node >/dev/null || fail "Install Node.js 22 or newer."
git check-ref-format "refs/heads/$branch" || fail "Invalid Git branch: $branch"

exec 9>"$root/.deploy.lock"
flock -n 9 || fail "Another deployment is already running."

port=$(node - "$shared/studio.env" <<'NODE'
if (Number(process.versions.node.split(".")[0]) < 22) {
  console.error("Install Node.js 22 or newer.");
  process.exit(1);
}
delete process.env.PORT;
process.loadEnvFile(process.argv[2]);
const port = process.env.PORT ?? "";
if (!/^[1-9]\d{3,4}$/.test(port) || Number(port) < 1024 || Number(port) > 65535) {
  console.error("Set PORT in shared/studio.env to a free port between 1024 and 65535.");
  process.exit(1);
}
if ((process.env.AUTOMATION_WORKER_SECRET?.trim().length ?? 0) < 32) {
  console.error("Set AUTOMATION_WORKER_SECRET in shared/studio.env to at least 32 characters.");
  process.exit(1);
}
console.log(port);
NODE
)

listeners=$(ss -H -ltnp "sport = :$port")
main_pid=$("$systemctl" show "$app" --property=MainPID --value)
if [[ -n "$listeners" && ( "$main_pid" == 0 || "$listeners" != *"pid=$main_pid,"* ) ]]; then
  fail "Port $port is already in use. Pick a free port in shared/studio.env."
fi

git -C "$repo" fetch --no-tags origin "refs/heads/$branch"
revision=$(git -C "$repo" rev-parse 'FETCH_HEAD^{commit}')
release=$(mktemp -d "$root/releases/${revision:0:12}.XXXXXXXX")
printf 'Building %s from origin/%s\n' "$revision" "$branch"
git -C "$repo" archive "$revision" | tar -xf - -C "$release"
ln -s "$shared/studio.env" "$release/.env"

(
  cd -- "$release"
  npm ci --include=dev --include=optional
  npm run prisma:generate
  ./node_modules/.bin/remotion browser ensure
  npm run build
  if ! ./node_modules/.bin/prisma migrate diff \
    --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code; then
    fail "Database schema check failed. See the database section in docs/VPS_SETUP.md."
  fi
)

previous=$(readlink "$root/current" || true)
worker_was_active=false
if "$systemctl" is-active --quiet "$worker"; then worker_was_active=true; fi
switched=false
link="$root/.current.$$.tmp"

activate() {
  ln -s "$1" "$link"
  mv -Tf "$link" "$root/current"
}

restore_on_failure() {
  local result=$?
  rm -f -- "$link"
  if (( result == 0 )); then return; fi
  set +e
  if [[ "$switched" == true ]]; then
    if [[ -n "$previous" ]]; then
      printf 'Restoring previous release %s\n' "$previous" >&2
      activate "$previous"
      sudo -n "$systemctl" restart "$app"
    else
      sudo -n "$systemctl" stop "$app"
      rm -f -- "$root/current"
    fi
  fi
  if [[ "$worker_was_active" == true ]]; then
    sudo -n "$systemctl" restart "$worker"
  fi
}
trap restore_on_failure EXIT

sudo -n "$systemctl" stop "$worker"
(
  cd -- "$release"
  node --env-file=.env --input-type=module <<'NODE'
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
try {
  const [renders, runs] = await Promise.all([
    prisma.renderJob.count({ where: { status: { in: ["QUEUED", "RUNNING"] } } }),
    prisma.automationJob.count({ where: { queue: "youtube-shorts", status: "RUNNING" } }),
  ]);
  if (renders || runs) {
    console.error("A render or publishing step is active. Let it finish and retry the deployment.");
    process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
NODE
)

activate "$release"
switched=true
sudo -n "$systemctl" restart "$app"

for ((attempt=1; attempt<=30; attempt++)); do
  main_pid=$("$systemctl" show "$app" --property=MainPID --value)
  listeners=$(ss -H -ltnp "sport = :$port")
  if [[ "$main_pid" != 0 && "$listeners" == *"pid=$main_pid,"* ]] \
    && "$systemctl" is-active --quiet "$app" \
    && curl --fail --silent --max-time 2 "http://127.0.0.1:$port/login" --output /dev/null; then
    sudo -n "$systemctl" restart "$worker"
    printf 'Deployed %s on 127.0.0.1:%s\n' "$revision" "$port"
    exit 0
  fi
  sleep 2
done
fail "The app did not pass its startup check. Inspect journalctl -u $app."
