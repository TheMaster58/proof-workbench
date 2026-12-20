#!/usr/bin/env bash
# Commit a pilot's results to <name>/ on the pilot-results branch, so they
# can be read with plain git. Retries when another pilot pushed to the branch meanwhile.
#   pilots/publish_results.sh NAME OUT_DIR RUN_TXT_LINE...
# Needs GH_TOKEN and GITHUB_REPOSITORY (set in Actions).
set -euo pipefail
name=$1; out=$2; shift 2
remote="https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}"
for attempt in 1 2 3 4 5; do
  rm -rf results
  if git ls-remote --exit-code --heads "$remote" pilot-results >/dev/null; then
    git clone --quiet --depth 1 --branch pilot-results "$remote" results
  else
    git init --quiet -b pilot-results results
    git -C results remote add origin "$remote"
  fi
  rm -rf "results/$name"
  mkdir -p "results/$name"
  for f in "$out"/*; do
    case "$f" in
      *-export.json) gzip -c "$f" > "results/$name/$(basename "$f").gz" ;;
      *) cp "$f" "results/$name/" ;;
    esac
  done
  printf '%s\n' "$@" > "results/$name/RUN.txt"
  git -C results config user.name "github-actions[bot]"
  git -C results config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  git -C results add -A
  git -C results commit --quiet -m "$name pilot results, run ${GITHUB_RUN_ID:-local}" || { echo "nothing to commit"; exit 0; }
  if git -C results push --quiet origin pilot-results; then
    echo "published to pilot-results/$name"
    exit 0
  fi
  echo "push rejected (attempt $attempt), retrying"
  sleep $((attempt * 5))
done
echo "could not publish results" >&2
exit 1
