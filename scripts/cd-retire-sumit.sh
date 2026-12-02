#!/usr/bin/env bash
# FLOW-1391: the deploy removes what FLOW-1384 left on the hosted project: the three SUMIT edge
# functions and the SUMIT_KEK secret. The owner approved it on 2026-12-02. It deletes only what is
# still there, matched by a whole cell of the CLI's table, so every later run does nothing.
set -euo pipefail

ref=sxqpnetmtufkzowutduq

# 0 when a cell of the table (columns split by |) is exactly the name.
has_cell() {
  awk -F'|' -v name="$1" '{ for (i = 1; i <= NF; i++) { cell = $i; gsub(/^[ \t]+|[ \t]+$/, "", cell); if (cell == name) found = 1 } } END { exit found ? 0 : 1 }'
}

functions="$(supabase functions list --project-ref "$ref")"
# Fail closed: a list that does not show the Mercury functions is not one to act on.
if ! has_cell mercury-sync <<<"$functions"; then
  echo "retire-sumit: the function list does not show mercury-sync; stopping" >&2
  exit 1
fi
for fn in sumit-connect sumit-sync sumit-reseal; do
  if has_cell "$fn" <<<"$functions"; then
    echo "retire-sumit: deleting the ${fn} function"
    supabase functions delete "$fn" --project-ref "$ref"
  fi
done

secrets="$(supabase secrets list --project-ref "$ref")"
if has_cell SUMIT_KEK <<<"$secrets"; then
  echo "retire-sumit: unsetting SUMIT_KEK"
  supabase secrets unset SUMIT_KEK --project-ref "$ref"
fi
echo "retire-sumit: no SUMIT function or key is left on the project"
