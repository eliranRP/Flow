# SUMIT is removed: Flow is for US companies, and the lines SUMIT imported stay as history

**Date:** 2026-12-02
**Status:** Accepted (owner, 2026-12-02, approving the production-readiness plan: "this bookkeeping is for US companies … remove anything related to SUMIT"; on the cards: keep the 75 SUMIT lines)
**Supersedes:** [0035](0035-sumit-api-first.md), [0036](0036-sumit-read-only.md), [0042](0042-sumit-primary-income-and-expenses.md), [0048](0048-sumit-key-envelope.md), [0049](0049-sumit-refresh.md), [0059](0059-live-sumit-only.md), [0161](0161-sumit-schema-drift.md)

## Context

SUMIT, an Israeli accounting API, was Flow's first data source ([0035](0035-sumit-api-first.md), [0042](0042-sumit-primary-income-and-expenses.md)). Mercury, the US bank, came second ([0085](0085-connector-engine.md), [0086](0086-mercury.md)) and is now where the books come from. The owner decided on 2026-12-02 that Flow is for US companies only. One company has a live SUMIT connection, and 75 lines with `source = 'sumit'`.

Keeping SUMIT costs three edge functions, a connector module, a key format, a cron job, a connect page and sheet, a setup option, e2e and pgTAP suites, and a runbook, all for a source no US company uses.

## Decision

**SUMIT can no longer be connected, synced, resealed or refreshed.** The `sumit-connect`, `sumit-sync` and `sumit-reseal` edge functions, the SUMIT connector module, `_shared/ledger.ts`, `_shared/sumit-policy.ts` and `_shared/connect-order.ts` are deleted, and the deploy no longer ships them. The app loses the SUMIT connection page and its route, the connect sheet, the SUMIT option in setup step 2 (Mercury stays), the SUMIT row on the connections page and in the Settings tally, the Unpaid page's SUMIT refresh, and the hooks, copy, stories and tests behind them.

**One migration (FLOW-1384) takes the database side.** It unschedules `flow-sumit-daily` and `flow-sumit-drain` when they are still there; deletes the SUMIT rows of `connector_refresh_requests`, `connector_connections` (the sealed key goes with its row), `party_external_refs` and `connector_skips`; drops the views `sumit_connections`, `sumit_refresh_requests` and `sumit_connection_status`; drops every SUMIT-only function (`disconnect_sumit`, `note_sumit_rejection`, `replace_sumit_connection`, `stamp_sumit_sync`, `sumit_status`, `upsert_sumit_documents`, `upsert_sumit_window`, `list_due_refresh_requests`, `note_sync_failure`, `map_budget_section`, `private.schedule_sumit_daily`, `private.schedule_drain`, `private.sumit_connection_rows` and the two view triggers); and makes `replace_connector_connection` refuse a SUMIT key (`SUMIT is no longer supported`).

**The lines SUMIT imported stay.** The 75 lines, their parts, files, notes, review rows and held changes are not touched, and every read that shows a line whatever its source still shows them (the line's source label, the invoice's SUMIT document link, a held SUMIT change in לאישור, the Unpaid list). The enum values `txn_source` `sumit` and `connector_provider` `sumit`, the CHECKs that name them, and the columns that hold SUMIT's ids (`suppliers` and `customers.sumit_external_id`, `projects.sumit_budget_section_id`, `companies.last_sumit_company_id`) stay with them. The shared connector functions keep their SUMIT branches where nothing dropped is called (`upsert_connector_lines`, `disconnect_connector`, `unpaid_overview`).

**Vault `flow_sync_url` keeps its value.** It is still the `sumit-sync` URL, and the Mercury drain, `flow-jev-tag`, the push jobs, the thread purge and the Treasury job derive their URLs from it.

## Alternatives rejected

- Deleting the 75 SUMIT lines with the connection: the owner chose to keep them as history.
- Dropping the `sumit` enum values: a line with that source would have nowhere to point, and a Postgres enum value cannot be dropped in place.
- Keeping SUMIT behind a switch: nothing in a US company's books comes from it, and the code would still need its tests, deploys and secrets.

## Consequences

- A company that had SUMIT sees only Mercury under חיבורים; its SUMIT lines stay in the books, and an open SUMIT invoice leaves Unpaid by a mark or a matched Mercury deposit, since no sync closes it.
- The `SUMIT_KEK` Edge secret and the deployed SUMIT functions are left for the owner to remove by hand (`supabase functions delete`); the deploy no longer updates them.
- The envelope formats 1 and 2, which only SUMIT keys used, stay readable in `_shared/envelope.ts` for now.

## Retirement on the hosted project

The owner approved removing what was left on the hosted project on 2026-12-02. The deploy runs `scripts/cd-retire-sumit.sh` after the Mercury functions: it deletes the `sumit-connect`, `sumit-sync` and `sumit-reseal` functions and unsets `SUMIT_KEK` where they are still there, and does nothing on later runs (FLOW-1391).
