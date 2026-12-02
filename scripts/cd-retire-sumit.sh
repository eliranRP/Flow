#!/usr/bin/env bash
# FLOW-1391: the deploy removes what FLOW-1384 left on the hosted project: the three SUMIT edge
# functions and the SUMIT_KEK secret. The owner approved it on 2026-12-02. It deletes only what is
# still there, so every later run does nothing.
set -euo pipefail

ref="${SUPABASE_PROJECT_REF:-sxqpnetmtufkzowutduq}"

functions="$(supabase functions list --project-ref "$ref")"
for fn in sumit-connect sumit-sync sumit-reseal; do
  if grep -Eq "(^|[^a-z-])${fn}([^a-z-]|$)" <<<"$functions"; then
    echo "retire-sumit: deleting the ${fn} function"
    supabase functions delete "$fn" --project-ref "$ref"
  fi
done

secrets="$(supabase secrets list --project-ref "$ref")"
if grep -Eq "(^|[^A-Z_])SUMIT_KEK([^A-Z_]|$)" <<<"$secrets"; then
  echo "retire-sumit: unsetting SUMIT_KEK"
  supabase secrets unset SUMIT_KEK --project-ref "$ref"
fi
echo "retire-sumit: nothing of SUMIT is left on the project"
