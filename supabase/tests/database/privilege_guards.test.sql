-- pgtap: all-functions
-- Client-role privilege guards (decision 0193). Every public table has RLS; no client role holds
-- TRUNCATE, TRIGGER or REFERENCES; anon executes nothing in public; role postgres's default
-- privileges in public grant nothing to authenticated or anon; and every SECURITY DEFINER function
-- in public that authenticated can execute is on the list below. A new client RPC is added to the
-- list in the same change that grants it; a revoked or dropped one leaves it. FLOW-860: no client
-- role can insert, update or delete a table or view in public but the one column grant listed, and
-- every SECURITY DEFINER function in private that authenticated can execute is on its own list (it
-- is not served by the API, but invoker functions and policies run it as the caller). Invented data only.

begin;

set local search_path = public, extensions;

select plan(20);

create temp table pg_allowed (sig text primary key);
insert into pg_allowed (sig) values
    ('accept_invite(uuid)'),
    ('answer_push_prompt(boolean)'),
    ('answer_recurring_handover(text,uuid,text,uuid,uuid,boolean,date)'),
    ('answer_recurring_match(txn_direction,uuid,uuid,boolean)'),
    ('answer_transfer_match(uuid,uuid,boolean)'),
    -- FLOW-1134 (decision 0265): utility refunds.
    ('answer_utility_refund(uuid,text,uuid,date,boolean)'),
    ('count_utility_refunds(date)'),
    ('list_utility_income(uuid,integer,date)'),
    ('list_utility_months(uuid,date)'),
    ('list_utility_payers(uuid)'),
    ('list_utility_refunds(uuid,date,boolean)'),
    ('mark_utility_refunds_seen(uuid,date)'),
    ('mcp_answer_utility_refund(text,uuid,text,uuid,date,boolean)'),
    ('mcp_mark_utility_refunds_seen(text,uuid,date)'),
    ('mcp_refile_utility_refund(text,uuid,uuid)'),
    ('mcp_set_utility_payer(text,uuid,uuid,text,text,boolean)'),
    ('refile_utility_refund(uuid,uuid)'),
    ('set_utility_payer(uuid,uuid,text,text,boolean)'),
    ('undo_utility_refile(uuid,uuid)'),
    ('unmark_utility_refunds_seen(uuid[])'),
    ('apply_starter_categories(text)'),
    ('approve_jev_booking(uuid)'),
    ('approve_review_item(uuid,uuid,uuid,boolean,uuid,uuid,boolean)'),
    ('approve_split_review(uuid,uuid)'),
    ('attach_line_document(uuid,jsonb)'),
    ('cancel_invite(uuid)'),
    ('cash_month_lines(date,text,text,integer,integer)'),
    ('cash_month_to_day(date,integer)'),
    ('cash_months(integer,date)'),
    ('cash_year_months(integer,date)'),
    ('cash_years(date)'),
    ('claim_invite_email(uuid)'),
    ('claim_push_test()'),
    ('clear_loan_split(uuid)'),
    ('collapse_split(uuid,uuid)'),
    ('company_forecast_edits_for(text)'),
    ('company_next_month_inputs(date,boolean)'),
    ('company_pnl_basis()'),
    -- FLOW-1423: the loan page's הפרטים נכונים (clear_loan_split_review per line; that one stays revoked).
    ('confirm_loan_split_review(uuid)'),
    ('loan_split_review_clearable(uuid)'),
    ('count_transfer_matches()'),
    ('create_category(text,text,uuid)'),
    ('create_category(text,text)'),
    ('create_company(text,boolean)'),
    ('create_manual_entry(text,text,bigint,date,text,uuid,uuid,boolean)'),
    ('create_manual_line(text,bigint,date,text,uuid,uuid,text,text)'),
    ('decline_invite(uuid)'),
    ('delete_category(uuid)'),
    ('delete_company(uuid,text)'),
    ('delete_loan(uuid)'),
    ('delete_project(uuid)'),
    ('delete_transaction(uuid)'),
    ('detach_line_document(uuid,text)'),
    ('disconnect_connector(connector_provider,smallint)'),
    ('dismiss_invoice_match(uuid,uuid)'),
    ('dismiss_recurring_alert(text,text)'),
    ('expected_months(integer,uuid,date)'),
    ('forecast_overrides_for(text)'),
    ('forget_line_category(uuid,uuid,uuid)'),
    ('get_account_lines(uuid,date,uuid,text,integer,integer,date,boolean)'),
    ('get_breakdown_lines(text,text,text,text,date,date,text,boolean,integer,integer,uuid)'),
    ('get_breakdown(text,date,date,text,text)'),
    ('get_pnl_statement(date,date,uuid,boolean,text)'),
    ('get_dashboard(date,date,text)'),
    ('get_member_report()'),
    ('get_member_projection_inputs()'),
    ('get_line_journal(uuid)'),
    ('get_line_journal_copies(uuid)'),
    ('get_line_journal_suggestion(uuid)'),
    ('get_notification_prefs()'),
    ('get_project_group(uuid,text,date,date)'),
    ('get_setup_suggestions(date)'),
    ('invite_member(text,text)'),
    ('jev_key_status()'),
    ('jev_suggestions(uuid[])'),
    ('link_invoice_payment(uuid,uuid)'),
    ('list_jev_bookings()'),
    ('list_my_companies()'),
    ('list_my_push_devices()'),
    ('list_team()'),
    ('list_transfer_matches(boolean)'),
    ('mark_invite_seen(uuid)'),
    ('match_lines(jsonb,integer,text,text)'),
    ('mcp_add_loan(text,text,bigint,integer,integer,date,bigint,bigint,text,uuid,text,integer,integer)'),
    ('mcp_answer_bank_account(text,smallint,text,boolean)'),
    ('mcp_answer_recurring_handover(text,text,uuid,text,uuid,uuid,boolean)'),
    ('mcp_answer_recurring_match(text,text,uuid,uuid,boolean)'),
    ('mcp_answer_transfer_match(text,uuid,uuid,boolean)'),
    ('mcp_bank_connections()'),
    ('mcp_accounts()'),
    ('mcp_accounts(boolean)'),
    ('mcp_balance_sheet(date,uuid)'),
    ('mcp_create_account(text,text,text,text)'),
    ('mcp_update_account(text,uuid,text,text,text)'),
    ('mcp_archive_account(text,uuid)'),
    ('mcp_restore_account(text,uuid)'),
    ('mcp_merge_account(text,uuid,uuid)'),
    ('mcp_line_legs(uuid)'),
    ('mcp_journal_entry_history(uuid)'),
    ('mcp_assign_expense_split(text,uuid,jsonb,uuid)'),
    ('mcp_assign_expense(text,uuid,uuid,uuid,boolean,boolean)'),
    ('mcp_assign_expenses(text,jsonb)'),
    ('mcp_attach_document(text,uuid,jsonb)'),
    ('mcp_attach_loan_payment(text,uuid,uuid,jsonb)'),
    ('mcp_create_categories(text,jsonb)'),
    ('mcp_create_category(text,text,text,uuid)'),
    ('mcp_create_category(text,text,text)'),
    ('mcp_book_line(text,date,text,text,text,jsonb,uuid,uuid)'),
    ('mcp_create_manual_entry(text,text,bigint,date,text,uuid,uuid,text,text)'),
    ('mcp_create_project_group(text,text)'),
    ('mcp_create_project(text,text,text,text,bigint)'),
    ('mcp_create_projects(text,jsonb)'),
    ('mcp_delete_category(text,uuid)'),
    ('mcp_delete_loan(text,uuid)'),
    ('mcp_delete_project(text,uuid)'),
    ('mcp_detach_loan_payment(text,uuid)'),
    ('mcp_dismiss_invoice_match(text,uuid,uuid)'),
    ('mcp_hide_category(text,uuid)'),
    ('mcp_jev_accuracy(date,date)'),
    ('mcp_jev_status()'),
    ('mcp_jev_suggestions()'),
    ('mcp_link_invoice_payment(text,uuid,uuid)'),
    ('mcp_move_category_lines(text,uuid,uuid)'),
    ('mcp_reassign_recurring_charge(text,text,uuid,text,uuid,uuid,uuid)'),
    ('mcp_remove_member(text,uuid)'),
    ('mcp_remember_supplier_category(text,uuid,uuid)'),
    ('mcp_remove_project_forecast_row(text,uuid,text,text,text)'),
    ('mcp_rename_category(text,uuid,text)'),
    ('mcp_rename_company(text,text)'),
    ('mcp_reorder_loans(text,uuid[])'),
    ('mcp_reset_forecast(text,text)'),
    ('mcp_reset_project_forecast(text,uuid,text)'),
    ('mcp_restore_project_forecast_row(text,uuid,text,text)'),
    ('mcp_review_anomalies()'),
    ('mcp_set_bank_accounts(text,smallint,text[],text)'),
    ('mcp_set_cash_basis(text,text)'),
    ('mcp_set_category_cash(text,uuid,boolean)'),
    ('mcp_set_category_group(text,uuid,text)'),
    ('mcp_set_category_parent(text,uuid,uuid)'),
    ('mcp_set_category_pnl(text,uuid,boolean)'),
    ('mcp_set_category_rehab(text,uuid,boolean)'),
    ('mcp_set_company_currency(text,text)'),
    ('mcp_set_expense_category(text,uuid,uuid)'),
    ('mcp_set_forecast_item(text,text,text,jsonb)'),
    ('mcp_set_index_rate(text,text,date,integer)'),
    ('mcp_set_invoice_paid(text,uuid,boolean)'),
    ('mcp_set_jev_mode(text,boolean,text,numeric)'),
    ('mcp_set_line_cash(text,uuid,boolean)'),
    ('mcp_set_line_pace(text,uuid,text,uuid)'),
    ('mcp_set_line_pnl(text,uuid,boolean)'),
    ('mcp_set_line_recurring(text,uuid,boolean,uuid)'),
    ('mcp_set_line_usual_amount(text,uuid,bigint,uuid)'),
    ('mcp_set_line_end_date(text,uuid,date,uuid)'),
    ('mcp_set_lines_cash(text,jsonb)'),
    ('mcp_set_lines_pnl(text,jsonb)'),
    ('mcp_set_loan_index(text,uuid,text,integer)'),
    ('mcp_set_loan_rate(text,uuid,date,integer)'),
    ('mcp_set_loan_refinance(text,uuid,uuid)'),
    ('mcp_set_loan_part_category(text,uuid[],text,uuid)'),
    ('mcp_create_journal_entry(text,date,text,text,text,jsonb)'),
    ('mcp_update_journal_entry(text,uuid,text,text,date,text,boolean,text,jsonb)'),
    ('mcp_set_journal_entry_leg_project(text,uuid,text,integer,uuid,text)'),
    ('mcp_set_category_account(text,uuid,uuid)'),
    ('mcp_create_prepaid_schedule(text,uuid,uuid,text,integer,uuid,bigint,integer,uuid,text)'),
    ('mcp_list_prepaid_schedules(text)'),
    ('mcp_get_prepaid_schedule(uuid)'),
    ('mcp_attach_prepaid_refund(text,uuid,uuid,bigint)'),
    ('mcp_update_prepaid_schedule(text,uuid,integer,uuid,uuid)'),
    ('mcp_end_prepaid_schedule(text,uuid,text,text)'),
    ('mcp_delete_prepaid_schedule(text,uuid)'),
    ('mcp_set_books_closed_through(text,date,text)'),
    -- FLOW-1383: the audit trail reads and the reversal.
    ('mcp_audit_log(text,uuid,text,text,date,date,integer,integer)'),
    ('mcp_record_history(uuid,integer,boolean,integer)'),
    ('mcp_verify_audit_trail()'),
    ('mcp_changes_after_close(integer,integer)'),
    ('mcp_reverse_journal_entry(text,uuid,date,text)'),
    -- FLOW-1385: fixed assets.
    ('mcp_create_fixed_asset(text,text,text,date,bigint,uuid,bigint,bigint,numeric,uuid,bigint,date,text,text)'),
    ('mcp_update_fixed_asset(text,uuid,jsonb)'),
    ('mcp_dispose_fixed_asset(text,uuid,date,text,bigint)'),
    ('mcp_delete_fixed_asset(text,uuid)'),
    ('mcp_list_fixed_assets(text,uuid)'),
    ('mcp_get_fixed_asset(uuid,text)'),
    -- FLOW-1386: the extended reports.
    ('mcp_trial_balance(date,date,uuid)'),
    ('mcp_general_ledger(date,date,uuid,uuid,text,integer,integer,boolean)'),
    ('mcp_journal(date,date,uuid,integer,integer)'),
    ('mcp_cash_flow_statement(date,date,uuid)'),
    ('mcp_depreciation_schedule(integer,uuid)'),
    -- FLOW-1387: bank reconciliation.
    ('mcp_start_reconciliation(text,text,date,bigint,bigint,boolean)'),
    ('mcp_clear_reconciliation_lines(text,uuid,uuid[],boolean)'),
    ('mcp_set_reconciliation(text,uuid,text,text)'),
    ('mcp_list_reconciliations(text)'),
    ('mcp_get_reconciliation(uuid,integer,integer,boolean)'),
    -- FLOW-1396: the company's name and projects for a report file.
    ('mcp_company_header(date,boolean)'),
    -- FLOW-1450: the journal export's one read.
    ('mcp_export_journal(date,date,uuid,integer)'),
    ('mcp_leave_held_change(text,uuid)'),
    ('mcp_account_balances(date)'),
    ('mcp_set_loan_category_from(text,uuid,text,date,uuid,boolean)'),
    ('mcp_set_overhead_project(text,uuid)'),
    ('mcp_set_project_forecast_edit(text,uuid,text,jsonb)'),
    ('mcp_set_project_group(text,uuid,uuid)'),
    -- FLOW-1422: the project's לא רלוונטי marks.
    ('mcp_set_project_not_relevant(text,uuid,text,boolean)'),
    -- FLOW-1423: the MCP's confirm_loan_review.
    ('mcp_confirm_loan_split_review(text,uuid)'),
    -- FLOW-1435: the MCP's set_loan_payment.
    ('mcp_set_loan_payment(text,uuid,date,bigint,text,bigint)'),
    ('mcp_set_land_account(text,uuid)'),
    ('mcp_set_member_report(text,jsonb)'),
    ('mcp_refresh_treasury_yields(text)'),
    ('mcp_set_loan_closing_paid(text,uuid,bigint)'),
    ('mcp_set_project_investment(text,uuid,jsonb)'),
    ('mcp_set_tax_bracket(text,integer)'),
    ('mcp_split_line(text,uuid,jsonb)'),
    ('mcp_sync_bank_begin(text)'),
    ('mcp_sync_bank_finish(uuid,jsonb)'),
    ('mcp_sync_status(uuid)'),
    ('mcp_undo_batch(text,text)'),
    ('mcp_undo_jev_prefill(text,uuid)'),
    ('mcp_undo(text,text,uuid)'),
    ('mcp_update_loan(text,uuid,jsonb)'),
    ('mcp_update_project(text,uuid,jsonb)'),
    ('merge_category(uuid,uuid)'),
    ('missing_bills(date)'),
    ('move_category_lines(uuid,uuid)'),
    ('my_invites()'),
    ('party_charges(uuid,date)'),
    ('payment_recurring(uuid,date)'),
    ('project_cash_month_lines(uuid,date,text,text,integer,integer)'),
    ('project_cash_months(uuid,integer,date)'),
    ('project_forecast_edits_for(uuid,text)'),
    ('project_recurring_changes(uuid,date)'),
    ('projects_cash_month(date,date,uuid)'),
    ('push_subscribe(text,text,text,text)'),
    ('push_unsubscribe(text)'),
    ('reassign_recurring_charge(text,uuid,text,uuid,uuid,uuid)'),
    ('reassign_transaction(uuid,uuid,uuid)'),
    ('receipt_match(bigint,date,text)'),
    -- FLOW-1436 (decision 0282): this month's recurring arrivals whose amount changed; flow-mcp's list_recurring_amount_changes
    -- calls it. It reads the caller's readable company (private.readable_company_id), like recurring_changes below.
    ('recurring_amount_changes(date)'),
    ('recurring_changes(date)'),
    ('recurring_party_line(text,uuid,text,date,uuid)'),
    ('recurring_schedule(date)'),
    ('recurring_this_month(date)'),
    ('remember_line_category(uuid,uuid)'),
    ('remove_member(uuid)'),
    ('remove_project_forecast_row(uuid,text,text,text)'),
    ('rename_category(uuid,text)'),
    ('rename_company(uuid,text)'),
    ('reopen_invite(uuid)'),
    ('reopen_review(uuid)'),
    ('reorder_loans(uuid[])'),
    ('reset_forecast_month(text)'),
    ('reset_project_forecast(uuid,text)'),
    ('resolve_review(uuid,text,uuid,uuid,boolean,boolean)'),
    ('leave_held_change(uuid)'),
    ('restore_category(uuid)'),
    ('restore_loan(uuid)'),
    ('restore_project_forecast_row(uuid,text,text)'),
    ('review_anomalies(uuid[])'),
    ('save_line_journal(uuid,jsonb)'),
    ('save_line_split(uuid,jsonb,boolean)'),
    ('save_loan_split(uuid,uuid,jsonb,boolean)'),
    ('set_after_overhead(boolean,uuid)'),
    ('set_cash_basis(text)'),
    ('set_category_cash(uuid,boolean)'),
    ('set_category_excluded_from_pnl(uuid,boolean)'),
    ('set_category_group(uuid,text)'),
    ('set_category_hidden(uuid,boolean)'),
    ('set_category_parent(uuid,uuid)'),
    ('set_category_rehab(uuid,boolean)'),
    ('set_company_currency(text)'),
    ('set_company_integration(boolean,text,numeric,text)'),
    ('set_forecast_item(text,text,jsonb)'),
    ('set_import_from(connector_provider,date)'),
    ('set_invoice_paid(uuid,boolean)'),
    ('set_member_role(uuid,text)'),
    ('set_mercury_accounts(smallint,text[],text)'),
    ('set_notification_prefs(boolean,boolean,boolean)'),
    ('set_overhead_project(uuid)'),
    ('set_payment_amount(uuid,bigint,uuid)'),
    ('set_payment_end(uuid,date,uuid)'),
    ('set_payment_pace(uuid,text,uuid)'),
    ('set_payment_recurring(uuid,boolean,uuid)'),
    ('set_project_forecast_edit(uuid,text,jsonb)'),
    ('set_project_group(uuid,uuid)'),
    ('set_project_not_relevant(uuid,text,boolean)'),
    ('set_land_account(uuid)'),
    ('set_member_report(jsonb)'),
    ('refresh_treasury_yields()'),
    ('set_loan_closing_paid(uuid,bigint)'),
    ('set_project_investment(uuid,jsonb)'),
    ('set_tax_bracket(integer)'),
    ('set_transaction_cash(uuid,boolean)'),
    ('set_transaction_category(uuid,uuid,boolean)'),
    ('set_transaction_pnl(uuid,boolean)'),
    ('switch_company(uuid)'),
    ('undismiss_invoice_match(uuid,uuid,timestamp with time zone)'),
    ('undismiss_recurring_alert(text,text)'),
    ('undo_category_move(uuid)'),
    ('undo_payment_recurring(uuid,boolean,date,timestamp with time zone,uuid)'),
    ('undo_jev_booking(uuid)'),
    ('undo_jev_prefill(uuid)'),
    ('undo_project_forecast(uuid,jsonb)'),
    ('undo_reassign(uuid)'),
    ('undo_reassign_recurring_charge(uuid[])'),
    ('upsert_project_group(uuid,text)'),
    ('upsert_project(uuid,text,bigint,text,text)'),
    ('weekly_summary(date)'),
    -- FLOW-957: notes and files on a line.
    ('add_transaction_file(uuid,uuid,text,text,text,bigint)'),
    ('add_transaction_note(uuid,text)'),
    ('approve_shared_whole(uuid,uuid)'),
    ('edit_transaction_note(uuid,text)'),
    ('get_transaction_thread(uuid)'),
    ('mcp_add_transaction_note(text,uuid,text)'),
    ('mcp_edit_transaction_note(text,uuid,text)'),
    ('mcp_remove_transaction_file(text,uuid)'),
    ('mcp_remove_transaction_note(text,uuid)'),
    ('remove_transaction_file(uuid)'),
    ('remove_transaction_note(uuid)'),
    ('transaction_thread_counts(uuid[])'),
    -- FLOW-854: the app writes loans, loan_rates and setup_states through these.
    ('create_loan(uuid,jsonb)'),
    ('delete_loan_rate(uuid)'),
    ('save_loan_rate(uuid,date,integer,uuid)'),
    -- FLOW-1435: the loan page's escrow changes.
    ('save_loan_payment_change(uuid,date,bigint,text,uuid)'),
    ('delete_loan_payment_change(uuid)'),
    -- FLOW-1447: the escrow answer in one call.
    ('answer_loan_escrow_change(uuid,date,bigint,text)'),
    ('save_setup_state(uuid,jsonb)'),
    ('update_loan(uuid,jsonb)');

create temp view pg_client_definers as
select p.oid::regprocedure::text as sig
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.prosecdef
  and has_function_privilege('authenticated', p.oid, 'execute');

-- RLS and table privileges.
select is(
  (select coalesce(array_agg(tablename::text order by tablename), '{}') from pg_tables
   where schemaname = 'public' and not rowsecurity),
  '{}'::text[],
  'every table in public has RLS enabled'
);
select is(
  (select coalesce(array_agg(tablename::text order by tablename), '{}') from pg_tables
   where schemaname = 'private' and not rowsecurity),
  '{}'::text[],
  'every table in private has RLS enabled'
);
select is(
  (select coalesce(array_agg(c.relname || ':' || r.role || ':' || pr.priv order by 1), '{}')
   from pg_class c
   cross join (values ('authenticated'), ('anon')) r(role)
   cross join (values ('TRUNCATE'), ('TRIGGER'), ('REFERENCES')) pr(priv)
   where c.relnamespace = 'public'::regnamespace
     and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and has_table_privilege(r.role, c.oid, pr.priv)),
  '{}'::text[],
  'no table or view in public grants TRUNCATE, TRIGGER or REFERENCES to authenticated or anon'
);
-- FLOW-860: the clients write through functions only. No client role holds a table-level INSERT,
-- UPDATE or DELETE on a table or view in public; the one column-level write left is UPDATE on
-- companies' own settings (under its RLS policy), and its columns are pinned below.
select is(
  (select coalesce(array_agg(c.relname || ':' || r.role || ':' || pr.priv
     order by c.relname, r.role, pr.priv), '{}')
   from pg_class c
   cross join (values ('authenticated'), ('anon')) r(role)
   cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) pr(priv)
   where c.relnamespace = 'public'::regnamespace
     and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and has_table_privilege(r.role, c.oid, pr.priv)),
  '{}'::text[],
  'no client role holds a table-level INSERT, UPDATE or DELETE on a table or view in public'
);
select is(
  (select coalesce(array_agg(c.relname || ':' || r.role || ':' || pr.priv
     order by c.relname, r.role, pr.priv), '{}')
   from pg_class c
   cross join (values ('authenticated'), ('anon')) r(role)
   cross join (values ('INSERT'), ('UPDATE')) pr(priv)
   where c.relnamespace = 'public'::regnamespace
     and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and has_any_column_privilege(r.role, c.oid, pr.priv)),
  array['companies:authenticated:UPDATE'],
  'the one column-level client write in public is the UPDATE on companies'
);
select is(
  (select coalesce(array_agg(cp.column_name::text order by cp.column_name::text), '{}')
   from information_schema.column_privileges cp
   where cp.table_schema = 'public' and cp.table_name = 'companies'
     and cp.grantee = 'authenticated' and cp.privilege_type = 'UPDATE'),
  array['after_overhead', 'name', 'tax_id', 'updated_at', 'vat_rate_bp', 'vat_registered'],
  'authenticated may update only these columns of companies'
);
select is(
  (select coalesce(array_agg(privilege_type::text order by privilege_type), '{}')
   from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'forecast_overrides' and grantee in ('authenticated', 'anon')),
  array['SELECT'],
  'forecast_overrides: client roles may only read; writes go through definers'
);
select is(
  (select coalesce(array_agg(c.relname::text || ':' || r.role order by 1), '{}')
   from pg_class c
   cross join (values ('authenticated'), ('anon')) r(role)
   where c.oid in ('private.jev_run_lease'::regclass, 'private.loan_deletions'::regclass)
     and (has_table_privilege(r.role, c.oid, 'SELECT') or has_table_privilege(r.role, c.oid, 'INSERT')
       or has_table_privilege(r.role, c.oid, 'UPDATE') or has_table_privilege(r.role, c.oid, 'DELETE'))),
  '{}'::text[],
  'jev_run_lease and loan_deletions grant nothing to client roles'
);

-- Functions.
select is(
  (select count(*)::integer from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')),
  0,
  'anon has no EXECUTE on any function in public'
);
select is(
  (select coalesce(array_agg(d.sig order by d.sig), '{}') from pg_client_definers d
   where d.sig not in (select sig from pg_allowed)),
  '{}'::text[],
  'every definer in public that authenticated can execute is on the allowlist'
);
-- FLOW-860: the private definers authenticated can execute, by full signature. Each resolves the
-- caller's company itself (auth.uid(), readable_company_id(), current_company_id()), runs as a
-- trigger, or (company_base_currency) takes a company id. That one reads only a company's base
-- currency; the functions in public that reach it pass the caller's company, and the private helpers
-- that pass an argument through (category_rollup_rows, category_month_parents) are not served by the API.
-- A new one, or a new overload, is added here in the change that grants it.
select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text collate "C"), '{}')
   from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and p.prosecdef
     and has_function_privilege('authenticated', p.oid, 'execute')),
  array[
    'private.active_company()',
    'private.can_read_thread_file(text)',
    'private.can_upload_thread_file(text)',
    'private.company_base_currency(uuid)',
    'private.current_company_id()',
    'private.filed_today_rows()',
    'private.forecast_gather(date,uuid,text)',
    'private.is_read_only()',
    'private.line_cash_state(uuid)',
    'private.line_pnl_state(uuid,uuid,uuid)',
    'private.line_pnl_states(uuid[])',
    'private.line_pnl_states(uuid[],uuid,uuid)',
    'private.owner_company_id()',
    'private.readable_company_id()',
    'private.review_forecast_matches(uuid[])',
    'private.review_held_changes(uuid[])',
    'private.seed_default_categories()'],
  'every definer in private that authenticated can execute is on its list, by signature'
);
select is(
  (select coalesce(array_agg(a.sig order by a.sig), '{}') from pg_allowed a
   where a.sig not in (select sig from pg_client_definers)),
  '{}'::text[],
  'every allowlisted definer exists and authenticated can execute it'
);
select is(
  (select coalesce(array_agg(f.sig order by f.sig), '{}')
   from (values
     ('public.approve_split_review(uuid)'),
     ('public.clear_loan_split_review(uuid)'),
     ('public.company_pnl(uuid, date, date, text)'),
     ('public.delete_project_group(uuid)'),
     ('public.project_cash_years(uuid, date)'),
     ('public.project_cash_year_months(uuid, integer, date)'),
     ('public.request_connector_refresh(public.connector_provider)'),
     ('public.save_split(uuid, jsonb)'),
     ('public.set_supplier_settings(uuid, boolean)')
   ) f(sig)
   where has_function_privilege('authenticated', f.sig::regprocedure, 'execute')
      or has_function_privilege('anon', f.sig::regprocedure, 'execute')),
  '{}'::text[],
  'the 9 RPCs the clients do not call are not executable by authenticated or anon'
);
select ok(
  has_function_privilege('authenticated', 'public.approve_split_review(uuid, uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.get_dashboard(date, date, text)', 'execute')
  and has_function_privilege('authenticated', 'public.get_project_group(uuid, text, date, date)', 'execute'),
  'the RPCs the app calls in their place stay executable'
);

-- Default privileges: role postgres creates every object in public.
select is(
  (select coalesce(array_agg(a.defaclobjtype::text || ':' || g.grantee::regrole::text order by 1), '{}')
   from pg_default_acl a
   cross join lateral aclexplode(a.defaclacl) g
   where a.defaclrole = 'postgres'::regrole
     and a.defaclnamespace = 'public'::regnamespace
     and g.grantee in ('authenticated'::regrole, 'anon'::regrole)),
  '{}'::text[],
  'role postgres''s default privileges in public grant nothing to authenticated or anon'
);
select is(
  (select count(*)::integer from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relowner <> 'postgres'::regrole)
  + (select count(*)::integer from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proowner <> 'postgres'::regrole),
  0,
  'postgres owns every relation and function in public, so only its default privileges apply'
);

-- Deleting a company is not a REST write.
select is(
  (select count(*)::integer from pg_policies
   where schemaname = 'public' and tablename = 'companies' and cmd = 'DELETE'),
  0,
  'companies has no delete policy'
);

do $users$
begin
  perform tests.create_supabase_user('pg_guard_owner', 'pg-guard-owner@example.com');
  perform tests.fixture_company('pg_guard_owner', 'Guard Example Co');
end
$users$;

select tests.authenticate_as('pg_guard_owner');
select is((select count(*)::integer from public.companies), 1, 'the owner reads their company');
select throws_ok(
  $$delete from public.companies$$,
  '42501',
  null,
  'the owner cannot delete their company through REST'
);
reset role;
select is(
  (select count(*)::integer from public.companies where name = 'Guard Example Co'),
  1,
  'the company is still there'
);

select * from finish();
rollback;
