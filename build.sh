#!/usr/bin/env bash
# Builds the Logseq harbor images and packages the skill and extension.
#
# Builds localhost/logseq-sync, localhost/logseq-web and localhost/logseq-mcp from the logseq
# checkout (HARBOR_LOGSEQ_SRC, default: the 'logseq' folder next to this repo). Then rebuilds
# skills/logseq-harbor.zip from skills/logseq-harbor and runs the extension's build to write
# extensions/logseq-harbor-connect/logseq-harbor-connect.mcpb.
#
# HARBOR_RUNTIME (default: podman) and HARBOR_RUNTIME_ARGS select the container CLI, as in harbor.sh.
# Run harbor.sh up afterwards to start the stack.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
logseq_src="${HARBOR_LOGSEQ_SRC:-$(dirname "$root")/logseq}"
runtime="${HARBOR_RUNTIME:-podman}"
runtime_args=()
if [[ -n "${HARBOR_RUNTIME_ARGS:-}" ]]; then
  read -r -a runtime_args <<<"$HARBOR_RUNTIME_ARGS"
fi

rt() {
  "$runtime" ${runtime_args[@]+"${runtime_args[@]}"} "$@"
}

build_skill_zip() {
  local skill_dir="$root/skills/logseq-harbor"
  local zip_path="$root/skills/logseq-harbor.zip"
  local temp_path="$zip_path.tmp"
  rm -f "$temp_path"

  if command -v zip >/dev/null 2>&1; then
    (cd "$skill_dir" && find . -type f -print | sed 's|^\./||' | zip -q -X "$temp_path" -@)
  elif command -v python3 >/dev/null 2>&1; then
    python3 - "$skill_dir" "$temp_path" <<'PY'
import os, sys, zipfile
skill_dir, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
    for dirpath, _, filenames in os.walk(skill_dir):
        for name in sorted(filenames):
            full = os.path.join(dirpath, name)
            archive.write(full, os.path.relpath(full, skill_dir).replace(os.sep, "/"))
PY
  else
    echo "need zip or python3 to package the skill" >&2
    exit 1
  fi

  mv -f "$temp_path" "$zip_path"
  echo "Created $zip_path"
}

if [[ ! -d "$logseq_src" ]]; then
  echo "logseq source not found at $logseq_src (set HARBOR_LOGSEQ_SRC)" >&2
  exit 1
fi

builds=(
  "localhost/logseq-sync:latest|$root/sync"
  "localhost/logseq-web:latest|$root/web"
  "localhost/logseq-mcp:latest|$root/mcp"
)
for entry in "${builds[@]}"; do
  image="${entry%%|*}"
  context="${entry#*|}"
  rt build --network host --build-context "logseq=$logseq_src" -t "$image" "$context"
done

build_skill_zip

(
  cd "$root/extensions/logseq-harbor-connect"
  npm ci --omit=dev --no-audit --no-fund
  npx --yes @anthropic-ai/mcpb validate manifest.json
  npx --yes @anthropic-ai/mcpb pack . "$PWD/logseq-harbor-connect.mcpb"
  echo "Created $PWD/logseq-harbor-connect.mcpb"
)
