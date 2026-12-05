-- FLOW-872: two follow-ups of FLOW-865.
-- 1. A repeated yes on a handover keeps the time the first yes cleared the new charge's end date, so taking the yes
--    back leaves an end date the owner cleared between the two answers cleared.
-- 2. undo_payment_recurring, the app's undo of a switch in one call: it puts the switch back and the end date the
--    switch cleared, unless the owner's word on the end date is newer; turning the switch back on keeps an end date.
-- Invented data only, @example.com. End dates follow today, so they have always passed.

begin;

select plan(16);

do $users$
begin
  perform tests.create_supabase_user('u872_owner', 'u872-owner@example.com');
  perform tests.create_supabase_user('u872_viewer', 'u872-viewer@example.com');
  perform tests.create_supabase_user('u872_outsider', 'u872-outsider@example.com');
end
$users$;

create temp table u872 (label text primary key, id uuid);
grant all on u872 to authenticated, service_role;
insert into u872 (label, id) values
  ('co', tests.fixture_company('u872_owner', 'Example Undo LLC')),
  ('other_co', tests.fixture_company('u872_outsider', 'Example Outside Undo LLC'));
create or replace function pg_temp.id(p_label text)
returns uuid language sql as $$ select id from pg_temp.u872 where label = p_label; $$;
grant execute on function pg_temp.id(text) to authenticated, service_role;
insert into u872 (label, id) values
  ('maple', tests.fixture_project(pg_temp.id('co'), 'Maple House')),
  ('other_project', tests.fixture_project(pg_temp.id('other_co'), 'Outside House')),
  ('utilities', tests.fixture_category(pg_temp.id('co'), 'Utilities'));
insert into public.company_members (company_id, user_id, role)
values (pg_temp.id('co'), tests.get_supabase_uid('u872_viewer'), 'viewer');
insert into public.suppliers (company_id, name)
select pg_temp.id('co'), n from unnest(array['Northgate Servicing', 'Summit Loan Care', 'Willow Power']) n;
insert into u872 (label, id)
select lower(split_part(s.name, ' ', 1)), s.id from public.suppliers s where s.company_id = pg_temp.id('co');
insert into u872 (label, id) values
  ('northgate_09', tests.fixture_line(pg_temp.id('co'), 'u872:northgate_09', 250000, 'expense', pg_temp.id('maple'),
    pg_temp.id('utilities'), current_date - 60)),
  ('summit_10', tests.fixture_line(pg_temp.id('co'), 'u872:summit_10', 249000, 'expense', pg_temp.id('maple'),
    pg_temp.id('utilities'), current_date - 20)),
  ('willow_10', tests.fixture_line(pg_temp.id('co'), 'u872:willow_10', 90000, 'expense', pg_temp.id('maple'),
    pg_temp.id('utilities'), current_date - 20));
update public.transactions t set supplier_id = pg_temp.id(split_part(l.label, '_', 1))
from u872 l where t.id = l.id and l.label in ('northgate_09', 'summit_10', 'willow_10');

create or replace function pg_temp.charge(p_party text)
returns jsonb
language sql
security definer
as $$
  select jsonb_build_object('recurring', o.recurring, 'ends_on', o.ends_on) from public.recurring_overrides o
  where o.company_id = pg_temp.id('co') and o.party_id = pg_temp.id(p_party) and o.project_id = pg_temp.id('maple');
$$;
grant execute on function pg_temp.charge(text) to authenticated, service_role;

create or replace function pg_temp.answer(p_same boolean)
returns jsonb
language sql
as $$
  select public.answer_recurring_handover('expense', pg_temp.id('northgate'), 'ILS', pg_temp.id('maple'),
    pg_temp.id('summit'), p_same);
$$;
grant execute on function pg_temp.answer(boolean) to authenticated, service_role;

-- 1-4. The new charge has an end date that has passed. Yes clears it; the owner clears the end date again; a second
-- yes; taking the yes back leaves it cleared, the owner's word.
insert into public.recurring_overrides (company_id, direction, party_id, currency, project_id, recurring, ends_on)
values (pg_temp.id('co'), 'expense', pg_temp.id('summit'), 'ILS', pg_temp.id('maple'), false, current_date - 40);
select tests.authenticate_as('u872_owner');
select pg_temp.answer(true);
select is(pg_temp.charge('summit'), jsonb_build_object('recurring', true, 'ends_on', null),
  'a yes makes the new charge recurring and clears its passed end date');
select public.set_payment_end(pg_temp.id('summit_10'), null);
select pg_temp.answer(true);
select pg_temp.answer(null);
select is(pg_temp.charge('summit') ->> 'ends_on', null,
  'an end date the owner cleared between two yeses stays cleared when the yes is taken back');
reset role;
-- The same without the owner's word: the end date comes back.
update public.recurring_overrides o set recurring = false, ends_on = current_date - 40, ends_on_set_at = null
where o.company_id = pg_temp.id('co') and o.party_id = pg_temp.id('summit');
delete from public.recurring_handovers h where h.company_id = pg_temp.id('co');
select tests.authenticate_as('u872_owner');
select pg_temp.answer(true);
select pg_temp.answer(true);
select pg_temp.answer(null);
select is(pg_temp.charge('summit'), jsonb_build_object('recurring', false, 'ends_on', current_date - 40),
  'with no word from the owner, taking two yeses back puts the end date back');
reset role;
select is((select count(*)::integer from public.recurring_handovers h
  where h.company_id = pg_temp.id('co') and h.same is not null), 0, 'and the answer is gone');

-- 5-8. undo_payment_recurring: the switch, then its undo; the end date the switch cleared comes back.
insert into public.recurring_overrides (company_id, direction, party_id, currency, project_id, recurring, ends_on)
values (pg_temp.id('co'), 'expense', pg_temp.id('willow'), 'ILS', pg_temp.id('maple'), false, current_date - 40);
create temp table u872_w (label text primary key, r jsonb);
grant all on u872_w to authenticated, service_role;
select tests.authenticate_as('u872_owner');
insert into u872_w values ('on1', public.set_payment_recurring(pg_temp.id('willow_10'), true));
select is((select r ->> 'prior_ends_on' from u872_w where label = 'on1')::date, current_date - 40,
  'the switch says which end date it cleared');
select isnt((select r ->> 'written_at' from u872_w where label = 'on1'), null, 'and when it wrote');
select public.undo_payment_recurring(pg_temp.id('willow_10'), false, current_date - 40,
  (select (r ->> 'written_at')::timestamptz from u872_w where label = 'on1'));
select is(pg_temp.charge('willow'), jsonb_build_object('recurring', false, 'ends_on', current_date - 40),
  'the undo puts back the switch and the end date it cleared, in one call');

-- The owner cleared the end date after the switch: the undo leaves it cleared.
insert into u872_w values ('on2', public.set_payment_recurring(pg_temp.id('willow_10'), true));
select public.set_payment_end(pg_temp.id('willow_10'), null);
select public.undo_payment_recurring(pg_temp.id('willow_10'), false, current_date - 40,
  (select (r ->> 'written_at')::timestamptz from u872_w where label = 'on2'));
select is(pg_temp.charge('willow'), jsonb_build_object('recurring', false, 'ends_on', null),
  'an end date the owner cleared after the switch stays cleared');

-- 9-10. The owner wrote another end date after the switch: the undo keeps theirs.
select public.set_payment_end(pg_temp.id('willow_10'), current_date - 40);
insert into u872_w values ('on3', public.set_payment_recurring(pg_temp.id('willow_10'), true));
select public.set_payment_end(pg_temp.id('willow_10'), current_date + 90);
select public.undo_payment_recurring(pg_temp.id('willow_10'), false, current_date - 40,
  (select (r ->> 'written_at')::timestamptz from u872_w where label = 'on3'));
select is(pg_temp.charge('willow'), jsonb_build_object('recurring', false, 'ends_on', current_date + 90),
  'an end date the owner wrote after the switch stays');
-- Turning the switch back on (the undo of a "not recurring") keeps an end date that has passed.
select public.set_payment_end(pg_temp.id('willow_10'), current_date - 40);
select public.undo_payment_recurring(pg_temp.id('willow_10'), true, null, null);
select is(pg_temp.charge('willow'), jsonb_build_object('recurring', true, 'ends_on', current_date - 40),
  'an undo that turns the switch on keeps the end date');

-- 11-16. Who may call it, and another company's line and project.
select is(public.undo_payment_recurring(pg_temp.id('willow_10'), false, null, null) ->> 'override_project_id',
  pg_temp.id('maple')::text, 'the owner gets their own charge back');
select throws_ok(format('select public.undo_payment_recurring(%L, false, %L, null)', pg_temp.id('willow_10'), current_date - 40),
  'validation', 'an end date with no time of the write is refused');
select throws_ok(format('select public.undo_payment_recurring(%L, true, null, null, %L)', pg_temp.id('willow_10'),
  pg_temp.id('other_project')), 'validation', 'another company''s project is refused');
select tests.authenticate_as('u872_viewer');
select throws_ok(format('select public.undo_payment_recurring(%L, false, null, null)', pg_temp.id('willow_10')),
  '42501', 'forbidden', 'a viewer is refused');
select tests.authenticate_as('u872_outsider');
select throws_ok(format('select public.undo_payment_recurring(%L, true, null, null)', pg_temp.id('willow_10')),
  'transaction not found', 'another company''s line is not found');
reset role;
select is(pg_temp.charge('willow') ->> 'recurring', 'false', 'and its charge is unchanged');

select * from finish();

rollback;
