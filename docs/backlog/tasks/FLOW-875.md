<a id="flow-875"></a>
# FLOW-875 · set_line_recurring's answer leaves out written_at
- **Type:** BUG (MCP + DB, red main) · **Status:** done (#1411) · **Source:** main's ci run on 4870a0f, 2026-12-05: flow_415_recurring.test.sql test 26.
- **Files:** a migration (`20261205110929_flow_875_mcp_recurring_written_at.sql`), `supabase/migrations.lock`, a changelog fragment.

- [x] FLOW-872 made set_payment_recurring answer written_at for the app's undo. mcp_set_line_recurring passes that answer on less the fields only the app uses; written_at now leaves it too, so the tool's answer is as before.

**Acceptance:** flow_415_recurring.test.sql fails on main (test 26) and passes with the migration.
