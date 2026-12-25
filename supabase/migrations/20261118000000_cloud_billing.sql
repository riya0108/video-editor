-- CLIPBENCH CLOUD — Phase 4 M1.5: paid plans and credit grants (PHASE4_PLAN.md §2, approved 2026-11-18).
--
-- Replaces the free daily allowance (cloud.credit_days) with CREDIT GRANTS. A grant is a pot of credits owned by an
-- account: the one-time sign-up grant, one grant per month of an active plan (expiring at the end of that month), and
-- purchased packs (never expire). A job reserves its estimate across the user's grants in spending order — plan, then
-- admin, then sign-up, then packs — and records which grants it drew from (job_grants), so settling charges and
-- refunds release exactly those. Money safety stays in the database:
--   - each grant has CHECK (reserved + used <= credits), so no code path can overdraw it;
--   - a user's submissions are serialized by a transaction-scoped advisory lock and each grant row is locked while
--     it is drawn from, so concurrent jobs can't both spend the last credits;
--   - grants are unique per (source, ref), so a payment webhook delivered twice grants once.
-- Anonymous visitors get no credits any more: reserve_job requires an account.
--
-- Jobs reserved under M0 (credit_days) still settle/refund against credit_days; new jobs never touch it.

create table cloud.plans (
  id text primary key,
  monthly_credits integer not null check (monthly_credits > 0),
  priority integer not null default 0,
  pro boolean not null default false
);
insert into cloud.plans (id, monthly_credits, priority, pro) values
  ('creator', 300, 0, false),
  ('pro', 1000, 1, true);

-- One row per account: its current (or most recent) subscription. A webhook for an older subscription never overwrites
-- a newer one (upsert_subscription matches on provider_sub_id unless the stored one has ended).
create table cloud.subscriptions (
  user_id uuid primary key,
  plan text not null references cloud.plans (id),
  billing_interval text not null check (billing_interval in ('month', 'year')),
  status text not null check (status in ('pending', 'active', 'past_due', 'cancelled', 'expired')),
  provider text not null,
  provider_sub_id text not null unique,
  -- Plan months are counted from here: month k runs [started_at + k months, started_at + k+1 months).
  started_at timestamptz not null,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);

create table cloud.credit_grants (
  id bigserial primary key,
  user_id uuid not null,
  source text not null check (source in ('signup', 'plan', 'pack', 'admin')),
  ref text not null,
  credits integer not null check (credits >= 0),
  reserved integer not null default 0 check (reserved >= 0),
  used integer not null default 0 check (used >= 0),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  check (reserved + used <= credits),
  unique (source, ref)
);
create index credit_grants_user_idx on cloud.credit_grants (user_id);

create table cloud.job_grants (
  job_id uuid not null references cloud.jobs (id),
  grant_id bigint not null references cloud.credit_grants (id),
  ord integer not null,
  credits integer not null check (credits > 0),
  primary key (job_id, grant_id)
);

-- Payments seen from the provider (history for the account page; amounts in minor units, e.g. paise).
create table cloud.payments (
  provider text not null,
  payment_ref text not null,
  user_id uuid not null,
  kind text not null check (kind in ('subscription', 'pack')),
  item text not null,
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null,
  created_at timestamptz not null default now(),
  primary key (provider, payment_ref)
);
create index payments_user_idx on cloud.payments (user_id, created_at desc);

-- Webhook events already processed (each provider event handled once).
create table cloud.payment_events (
  provider text not null,
  event_id text not null,
  kind text not null,
  processed_at timestamptz not null default now(),
  primary key (provider, event_id)
);

alter table cloud.plans enable row level security;
alter table cloud.subscriptions enable row level security;
alter table cloud.credit_grants enable row level security;
alter table cloud.job_grants enable row level security;
alter table cloud.payments enable row level security;
alter table cloud.payment_events enable row level security;

alter table cloud.jobs add column priority integer not null default 0;
drop index cloud.jobs_queue_idx;
create index jobs_queue_idx on cloud.jobs (priority desc, created_at) where status = 'queued';

alter table cloud.ledger alter column job_id drop not null;
alter table cloud.ledger drop constraint ledger_kind_check;
alter table cloud.ledger add constraint ledger_kind_check check (kind in ('reserve', 'settle', 'refund', 'retry', 'grant'));
alter table cloud.ledger add column grant_id bigint references cloud.credit_grants (id);

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

-- Creates a grant, or raises an existing one's credits (never lowers them): an upgrade mid-month tops the month's
-- plan grant up to the new plan's allowance. Delivering the same payment twice changes nothing.
create function cloud.grant_credits(p_user uuid, p_source text, p_ref text, p_credits integer, p_expires timestamptz, p_starts timestamptz)
returns cloud.credit_grants
language plpgsql security definer set search_path = cloud, pg_temp
as $$
declare
  g cloud.credit_grants;
  before integer;
  owner uuid;
begin
  if p_credits is null or p_credits < 0 then raise exception 'invalid_grant'; end if;
  select credits, user_id into before, owner from credit_grants where source = p_source and ref = p_ref for update;
  if owner is not null and owner <> p_user then raise exception 'grant_owner_mismatch'; end if;
  insert into credit_grants (user_id, source, ref, credits, starts_at, expires_at)
  values (p_user, p_source, p_ref, p_credits, coalesce(p_starts, now()), p_expires)
  on conflict (source, ref) do update set credits = greatest(credit_grants.credits, excluded.credits)
  returning * into g;
  if g.credits > coalesce(before, 0) then
    insert into ledger (user_key, kind, credits, grant_id) values ('u:' || p_user, 'grant', g.credits - coalesce(before, 0), g.id);
  end if;
  return g;
end $$;

create function cloud.ensure_signup_grant(p_user uuid, p_credits integer) returns void
language sql security definer set search_path = cloud, pg_temp
as $$ select cloud.grant_credits(p_user, 'signup', p_user::text, p_credits, null, null); $$;

-- The plan a user is entitled to right now (null on Free). A failed renewal keeps the plan for a 3-day grace period.
create function cloud.current_plan(p_user uuid) returns cloud.plans
language sql stable security definer set search_path = cloud, pg_temp
as $$
  select p.* from subscriptions s join plans p on p.id = s.plan
   where s.user_id = p_user
     and (s.status = 'active' or (s.status in ('past_due', 'cancelled') and now() < coalesce(s.current_period_end, now()) + interval '3 days'))
     and (s.current_period_end is null or now() < s.current_period_end + interval '3 days')
$$;

-- Issues (or tops up) this plan month's grant. Idempotent: called on every webhook, every balance read and by the
-- worker's housekeeping, which is how annual plans get a fresh allowance each month.
create function cloud.sync_plan_grant(p_user uuid) returns void
language plpgsql security definer set search_path = cloud, pg_temp
as $$
declare
  s cloud.subscriptions;
  p cloud.plans;
  a interval;
  k integer;
  m_start timestamptz;
begin
  select * into p from cloud.current_plan(p_user);
  if p.id is null then return; end if;
  select * into s from subscriptions where user_id = p_user;
  if s.status <> 'active' then return; end if; -- grace keeps the plan, but no new month is issued unpaid
  a := age(now(), s.started_at);
  k := (extract(year from a) * 12 + extract(month from a))::integer;
  m_start := s.started_at + make_interval(months => k);
  if s.current_period_end is not null and m_start >= s.current_period_end then return; end if;
  perform cloud.grant_credits(p_user, 'plan', s.provider_sub_id || ':' || k, p.monthly_credits, m_start + interval '1 month', m_start);
end $$;

create function cloud.sync_all_plan_grants() returns integer
language plpgsql security definer set search_path = cloud, pg_temp
as $$
declare
  r record;
  n integer := 0;
begin
  for r in select user_id from subscriptions where status = 'active' loop
    perform cloud.sync_plan_grant(r.user_id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Subscriptions and payments (called by the payment webhook handler)
-- ---------------------------------------------------------------------------

create function cloud.upsert_subscription(
  p_user uuid, p_plan text, p_interval text, p_status text, p_provider text, p_sub_id text,
  p_started timestamptz, p_period_end timestamptz, p_cancel_at_end boolean
) returns cloud.subscriptions
language plpgsql security definer set search_path = cloud, pg_temp
as $$
declare
  s cloud.subscriptions;
begin
  insert into subscriptions as cur (user_id, plan, billing_interval, status, provider, provider_sub_id, started_at, current_period_end, cancel_at_period_end, updated_at)
  values (p_user, p_plan, p_interval, p_status, p_provider, p_sub_id, coalesce(p_started, now()), p_period_end, coalesce(p_cancel_at_end, false), now())
  on conflict (user_id) do update set
    plan = excluded.plan, billing_interval = excluded.billing_interval, status = excluded.status, provider = excluded.provider,
    provider_sub_id = excluded.provider_sub_id,
    started_at = case when cur.provider_sub_id = excluded.provider_sub_id then cur.started_at else excluded.started_at end,
    current_period_end = coalesce(excluded.current_period_end, cur.current_period_end),
    -- null = keep: provider events don't carry "cancel at period end"; only our cancel / resume requests set it.
    cancel_at_period_end = coalesce(p_cancel_at_end, cur.cancel_at_period_end), updated_at = now()
  where cur.provider_sub_id = excluded.provider_sub_id or cur.status in ('pending', 'cancelled', 'expired')
  returning * into s;
  if s.user_id is null then
    -- An event for an older subscription while a newer one is live: ignore it.
    select * into s from subscriptions where user_id = p_user;
    return s;
  end if;
  perform cloud.sync_plan_grant(p_user);
  return s;
end $$;

create function cloud.record_payment(p_provider text, p_ref text, p_user uuid, p_kind text, p_item text, p_amount integer, p_currency text) returns boolean
language plpgsql security definer set search_path = cloud, pg_temp
as $$
begin
  insert into payments (provider, payment_ref, user_id, kind, item, amount_minor, currency)
  values (p_provider, p_ref, p_user, p_kind, p_item, p_amount, p_currency) on conflict do nothing;
  return found;
end $$;

create function cloud.event_processed(p_provider text, p_event text) returns boolean
language sql stable security definer set search_path = cloud, pg_temp
as $$ select exists (select 1 from payment_events where provider = p_provider and event_id = p_event) $$;

create function cloud.mark_event_processed(p_provider text, p_event text, p_kind text) returns void
language sql security definer set search_path = cloud, pg_temp
as $$ insert into payment_events (provider, event_id, kind) values (p_provider, p_event, p_kind) on conflict do nothing $$;

-- ---------------------------------------------------------------------------
-- Jobs: reserve across grants, settle, refund
-- ---------------------------------------------------------------------------

drop function cloud.reserve_job(text, uuid, text, jsonb, integer, numeric, integer, integer, boolean, text[]);

-- Reserve credits + budget and enqueue a job — atomically. Raises one of:
--   sign_in_required | cloud_paused | invalid_estimate | too_many_active_jobs | insufficient_credits | daily_budget_reached
create function cloud.reserve_job(
  p_user_key text, p_user_id uuid, p_feature text, p_params jsonb, p_credits integer, p_usd numeric,
  p_max_active integer, p_consent boolean, p_upload_paths text[]
) returns cloud.jobs
language plpgsql security definer set search_path = cloud, pg_temp
as $$
declare
  d date := cloud.utc_today();
  v_cap numeric;
  v_active integer;
  v_priority integer;
  rem integer := p_credits;
  take integer;
  n integer := 0;
  g record;
  j cloud.jobs;
begin
  if p_user_id is null then raise exception 'sign_in_required'; end if;
  if p_credits is null or p_credits < 0 or p_usd is null or p_usd < 0 then raise exception 'invalid_estimate'; end if;
  if (select value from settings where key = 'ai_enabled') is distinct from 'true'::jsonb then raise exception 'cloud_paused'; end if;

  -- Serialize this user's submissions for the rest of the transaction.
  perform pg_advisory_xact_lock(hashtext('cloud.user:' || p_user_key));

  select count(*) into v_active from jobs where user_key = p_user_key and status in ('queued', 'running');
  if v_active >= p_max_active then raise exception 'too_many_active_jobs'; end if;

  perform cloud.sync_plan_grant(p_user_id);
  select coalesce((select priority from cloud.current_plan(p_user_id)), 0) into v_priority;

  insert into jobs (user_key, user_id, feature, params, consent, upload_paths, credit_day, est_credits, est_usd, priority)
  values (p_user_key, p_user_id, p_feature, coalesce(p_params, '{}'::jsonb), coalesce(p_consent, false), coalesce(p_upload_paths, '{}'), d, p_credits, p_usd, v_priority)
  returning * into j;

  for g in
    select id, credits - reserved - used as avail from credit_grants
     where user_id = p_user_id and starts_at <= now() and (expires_at is null or expires_at > now()) and credits - reserved - used > 0
     order by case source when 'plan' then 0 when 'admin' then 1 when 'signup' then 2 else 3 end, expires_at nulls last, id
     for update
  loop
    exit when rem <= 0;
    take := least(rem, g.avail);
    update credit_grants set reserved = reserved + take where id = g.id;
    n := n + 1;
    insert into job_grants (job_id, grant_id, ord, credits) values (j.id, g.id, n, take);
    rem := rem - take;
  end loop;
  if rem > 0 then raise exception 'insufficient_credits'; end if;

  select (value #>> '{}')::numeric into v_cap from settings where key = 'global_daily_budget_usd';
  insert into budget_days (day, cap_usd) values (d, coalesce(v_cap, 0))
    on conflict (day) do update set cap_usd = excluded.cap_usd;
  update budget_days set reserved_usd = reserved_usd + p_usd
   where day = d and reserved_usd + spent_usd + p_usd <= cap_usd;
  if not found then raise exception 'daily_budget_reached'; end if;

  insert into ledger (user_key, job_id, kind, credits, usd) values (p_user_key, j.id, 'reserve', p_credits, p_usd);
  return j;
end $$;

-- Releases a job's reservation, charging p_charge credits (0 = full refund) from its grants in spending order.
create function cloud.release_job_credits(p_job cloud.jobs, p_charge integer) returns void
language plpgsql security definer set search_path = cloud, pg_temp
as $$
declare
  a record;
  rem integer := p_charge;
  c integer;
begin
  if not exists (select 1 from job_grants where job_id = p_job.id) then
    -- Reserved under M0's daily allowance.
    update credit_days set reserved = reserved - p_job.est_credits, used = used + p_charge where user_key = p_job.user_key and day = p_job.credit_day;
    return;
  end if;
  for a in select grant_id, credits from job_grants where job_id = p_job.id order by ord loop
    c := least(rem, a.credits);
    update credit_grants set reserved = reserved - a.credits, used = used + c where id = a.grant_id;
    rem := rem - c;
  end loop;
end $$;

create or replace function cloud.claim_job(p_worker text) returns setof cloud.jobs
language sql security definer set search_path = cloud, pg_temp
as $$
  update jobs set status = 'running', locked_by = p_worker, started_at = now(), attempts = attempts + 1
   where id = (select id from jobs where status = 'queued' order by priority desc, created_at for update skip locked limit 1)
  returning *;
$$;

create or replace function cloud.settle_job(p_job uuid, p_credits integer, p_cost_usd numeric, p_result jsonb) returns cloud.jobs
language plpgsql security definer set search_path = cloud, pg_temp
as $$
declare
  j cloud.jobs;
  c integer;
begin
  select * into j from jobs where id = p_job for update;
  if not found or j.status <> 'running' then raise exception 'job_not_running'; end if;
  c := least(greatest(coalesce(p_credits, 0), 0), j.est_credits);
  perform cloud.release_job_credits(j, c);
  update budget_days set reserved_usd = greatest(0, reserved_usd - j.est_usd), spent_usd = spent_usd + greatest(coalesce(p_cost_usd, 0), 0) where day = j.credit_day;
  update jobs set status = 'succeeded', charged_credits = c, cost_usd = greatest(coalesce(p_cost_usd, 0), 0), result = p_result, error = null, finished_at = now(), locked_by = null
   where id = p_job returning * into j;
  insert into ledger (user_key, job_id, kind, credits, usd) values (j.user_key, j.id, 'settle', c, j.cost_usd);
  return j;
end $$;

create or replace function cloud.fail_job(p_job uuid, p_error text, p_cost_usd numeric, p_retry boolean) returns cloud.jobs
language plpgsql security definer set search_path = cloud, pg_temp
as $$
declare
  j cloud.jobs;
  cost numeric := greatest(coalesce(p_cost_usd, 0), 0);
begin
  select * into j from jobs where id = p_job for update;
  if not found or j.status <> 'running' then raise exception 'job_not_running'; end if;
  update budget_days set spent_usd = spent_usd + cost where day = j.credit_day;
  if p_retry and j.attempts < j.max_attempts then
    update jobs set status = 'queued', error = p_error, cost_usd = cost_usd + cost, locked_by = null where id = p_job returning * into j;
    insert into ledger (user_key, job_id, kind, credits, usd) values (j.user_key, j.id, 'retry', 0, cost);
    return j;
  end if;
  perform cloud.release_job_credits(j, 0);
  update budget_days set reserved_usd = greatest(0, reserved_usd - j.est_usd) where day = j.credit_day;
  update jobs set status = 'failed', error = p_error, cost_usd = cost_usd + cost, finished_at = now(), locked_by = null where id = p_job returning * into j;
  insert into ledger (user_key, job_id, kind, credits, usd) values (j.user_key, j.id, 'refund', j.est_credits, cost);
  return j;
end $$;

create or replace function cloud.cancel_job(p_job uuid, p_user_key text) returns boolean
language plpgsql security definer set search_path = cloud, pg_temp
as $$
declare
  j cloud.jobs;
begin
  select * into j from jobs where id = p_job and user_key = p_user_key for update;
  if not found or j.status <> 'queued' then return false; end if;
  perform cloud.release_job_credits(j, 0);
  update budget_days set reserved_usd = greatest(0, reserved_usd - j.est_usd) where day = j.credit_day;
  update jobs set status = 'cancelled', finished_at = now() where id = p_job;
  insert into ledger (user_key, job_id, kind, credits, usd) values (j.user_key, j.id, 'refund', j.est_credits, 0);
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- What the account sees
-- ---------------------------------------------------------------------------

-- Balance by source plus the plan. Anonymous visitors (null user) have nothing.
create function cloud.get_account(p_user uuid) returns jsonb
language plpgsql security definer set search_path = cloud, pg_temp
as $$
declare
  p cloud.plans;
  s cloud.subscriptions;
begin
  if p_user is null then
    return jsonb_build_object('available', 0, 'plan', null, 'bySource', '{}'::jsonb);
  end if;
  perform cloud.sync_plan_grant(p_user);
  select * into p from cloud.current_plan(p_user);
  select * into s from subscriptions where user_id = p_user;
  return jsonb_build_object(
    'available', coalesce((select sum(credits - reserved - used) from credit_grants
                            where user_id = p_user and starts_at <= now() and (expires_at is null or expires_at > now())), 0),
    'reserved', coalesce((select sum(reserved) from credit_grants where user_id = p_user), 0),
    'plan', p.id,
    'pro', coalesce(p.pro, false),
    'bySource', coalesce((
      select jsonb_object_agg(source, jsonb_build_object('available', avail, 'expiresAt', exp))
        from (select source, sum(credits - reserved - used) avail, min(expires_at) exp from credit_grants
               where user_id = p_user and starts_at <= now() and (expires_at is null or expires_at > now()) group by source) x), '{}'::jsonb),
    'subscription', case when s.user_id is null then null else jsonb_build_object(
      'plan', s.plan, 'interval', s.billing_interval, 'status', s.status, 'provider', s.provider,
      'currentPeriodEnd', s.current_period_end, 'cancelAtPeriodEnd', s.cancel_at_period_end) end,
    'payments', coalesce((select jsonb_agg(jsonb_build_object('item', item, 'kind', kind, 'amountMinor', amount_minor, 'currency', currency, 'at', created_at) order by created_at desc)
                            from (select * from payments where user_id = p_user order by created_at desc limit 24) y), '[]'::jsonb)
  );
end $$;

-- The provider subscription id for an account (for cancel / change-plan requests).
create function cloud.get_subscription(p_user uuid) returns setof cloud.subscriptions
language sql stable security definer set search_path = cloud, pg_temp
as $$ select * from subscriptions where user_id = p_user $$;

-- Admin: grant credits by hand (support refunds, goodwill).
create function cloud.admin_grant(p_user uuid, p_credits integer, p_ref text) returns cloud.credit_grants
language sql security definer set search_path = cloud, pg_temp
as $$ select cloud.grant_credits(p_user, 'admin', p_ref, p_credits, null, null) $$;

-- Only the app server's role may run these; nobody gets the tables.
revoke all on all tables in schema cloud from public, anon, authenticated;
revoke all on all functions in schema cloud from public, anon, authenticated;
grant execute on all functions in schema cloud to clipbench_server;
