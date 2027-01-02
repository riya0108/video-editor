-- CLIPBENCH CLOUD — anonymous visitor statistics: daily totals only.
--
-- Nothing here can identify a visitor: no addresses, no ids, no times, no rows per person. A row says, for example,
-- "on 2 January, the pricing page was opened 14 times". Days are Indian dates, as the admin page shows them.

create table cloud.visit_counts (
  day date not null,
  kind text not null check (kind in ('visit', 'page', 'source', 'device', 'tool', 'export')),
  name text not null check (length(name) between 1 and 100),
  n bigint not null check (n > 0),
  primary key (day, kind, name)
);
alter table cloud.visit_counts enable row level security;

-- Adds a batch: [{"kind":"page","name":"/pricing","n":3}, ...]. Sources come from visitors' browsers, so a made-up
-- flood of them is folded into 'other' once a day has 300 different ones.
create function cloud.count_visits(p_counts jsonb) returns void
language sql security definer set search_path = cloud, pg_temp
as $$
  with today as (select (now() at time zone 'Asia/Kolkata')::date as day),
  incoming as (
    select t.day, c.kind, c.name, c.n,
      c.kind = 'source'
        and (select count(*) from visit_counts v where v.day = t.day and v.kind = 'source') >= 300
        and not exists (select 1 from visit_counts v where v.day = t.day and v.kind = 'source' and v.name = c.name) as fold
    from jsonb_to_recordset(p_counts) as c(kind text, name text, n bigint), today t
  )
  insert into visit_counts as v (day, kind, name, n)
  select day, kind, case when fold then 'other' else name end, sum(n) from incoming group by 1, 2, 3 order by 1, 2, 3
  on conflict (day, kind, name) do update set n = v.n + excluded.n
$$;

create function cloud.visit_stats(p_days integer) returns jsonb
language sql stable security definer set search_path = cloud, pg_temp
as $$
  with t as (select (now() at time zone 'Asia/Kolkata')::date as today),
  recent as (select v.* from visit_counts v, t where v.day > t.today - greatest(1, least(p_days, 366)))
  select jsonb_build_object(
    'today', (select today from t),
    'days', coalesce((select jsonb_agg(d order by d.day) from (
      select day, coalesce(sum(n) filter (where kind = 'visit'), 0) as visits, coalesce(sum(n) filter (where kind = 'page'), 0) as pages,
        coalesce(sum(n) filter (where kind = 'export'), 0) as exports from recent group by day) d), '[]'::jsonb),
    'totals', coalesce((select jsonb_agg(x order by x.kind, x.n desc, x.name) from (
      select kind, name, sum(n) as n from recent where kind <> 'visit' group by kind, name) x), '[]'::jsonb))
$$;

revoke all on cloud.visit_counts from public, anon, authenticated;
revoke all on function cloud.count_visits(jsonb), cloud.visit_stats(integer) from public, anon, authenticated;
grant execute on function cloud.count_visits(jsonb), cloud.visit_stats(integer) to clipbench_server;
