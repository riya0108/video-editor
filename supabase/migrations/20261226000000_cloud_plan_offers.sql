-- CLIPBENCH CLOUD — first-month and upgrade offers, and plans that start later (PHASE4_PLAN.md §2, 2026-12-26).
-- Additive: two new tables and the functions that use them.

-- A plan the customer has approved that starts when the current one ends: a downgrade, or a restart after cancelling.
create table cloud.next_plans (
  user_id uuid primary key,
  plan text not null references cloud.plans (id),
  billing_interval text not null check (billing_interval in ('month', 'year')),
  provider_sub_id text not null unique,
  starts_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Offers each account has had (once each).
create table cloud.offers_used (
  user_id uuid not null,
  offer text not null check (offer in ('first', 'upgrade')),
  used_at timestamptz not null default now(),
  primary key (user_id, offer)
);

alter table cloud.next_plans enable row level security;
alter table cloud.offers_used enable row level security;

create function cloud.set_next_plan(p_user uuid, p_plan text, p_interval text, p_sub_id text, p_starts timestamptz) returns void
language sql security definer set search_path = cloud, pg_temp
as $$
  insert into next_plans (user_id, plan, billing_interval, provider_sub_id, starts_at) values (p_user, p_plan, p_interval, p_sub_id, p_starts)
  on conflict (user_id) do update set plan = excluded.plan, billing_interval = excluded.billing_interval,
    provider_sub_id = excluded.provider_sub_id, starts_at = excluded.starts_at, created_at = now()
$$;

-- Matches on the subscription, so a late event for a replaced one can't clear its successor.
create function cloud.clear_next_plan(p_user uuid, p_sub_id text) returns void
language sql security definer set search_path = cloud, pg_temp
as $$ delete from next_plans where user_id = p_user and provider_sub_id = p_sub_id $$;

create function cloud.mark_offer_used(p_user uuid, p_offer text) returns void
language sql security definer set search_path = cloud, pg_temp
as $$ insert into offers_used (user_id, offer) values (p_user, p_offer) on conflict do nothing $$;

-- "New" = has never paid for a plan.
create function cloud.get_billing_state(p_user uuid) returns jsonb
language sql stable security definer set search_path = cloud, pg_temp
as $$
  select jsonb_build_object(
    'next', (select jsonb_build_object('plan', plan, 'interval', billing_interval, 'providerSubId', provider_sub_id, 'startsAt', starts_at) from next_plans where user_id = p_user),
    'firstOffer', not exists (select 1 from payments where user_id = p_user and kind = 'subscription') and not exists (select 1 from offers_used where user_id = p_user and offer = 'first'),
    'upgradeOffer', not exists (select 1 from offers_used where user_id = p_user and offer = 'upgrade'))
$$;

revoke all on cloud.next_plans, cloud.offers_used from public, anon, authenticated;
revoke all on function cloud.set_next_plan(uuid, text, text, text, timestamptz), cloud.clear_next_plan(uuid, text), cloud.mark_offer_used(uuid, text), cloud.get_billing_state(uuid) from public, anon, authenticated;
grant execute on function cloud.set_next_plan(uuid, text, text, text, timestamptz), cloud.clear_next_plan(uuid, text), cloud.mark_offer_used(uuid, text), cloud.get_billing_state(uuid) to clipbench_server;
