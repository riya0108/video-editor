-- CLIPBENCH CLOUD — which post or ad brings visitors, sign-ups and payments. Still daily totals only: a row says, for
-- example, "on 11 January, 3 people who came from 'reel-1' signed up on a computer", and nothing about who they were.
-- Names look like "computer/reel-1"; "computer/none" is everyone who didn't come through a campaign link.

alter table cloud.visit_counts drop constraint visit_counts_kind_check;
alter table cloud.visit_counts add constraint visit_counts_kind_check
  check (kind in ('visit', 'page', 'source', 'device', 'tool', 'export', 'campaign', 'signup', 'paid'));

-- As before, plus: campaign names also come from visitors' browsers, so past 300 different ones a day they become
-- "computer/other" or "phone/other".
create or replace function cloud.count_visits(p_counts jsonb) returns void
language sql security definer set search_path = cloud, pg_temp
as $$
  with today as (select (now() at time zone 'Asia/Kolkata')::date as day),
  incoming as (
    select t.day, c.kind, c.name, c.n,
      c.kind in ('source', 'campaign', 'signup', 'paid') and c.name not in ('computer/none', 'phone/none')
        and (select count(*) from visit_counts v where v.day = t.day and v.kind = c.kind) >= 300
        and not exists (select 1 from visit_counts v where v.day = t.day and v.kind = c.kind and v.name = c.name) as fold
    from jsonb_to_recordset(p_counts) as c(kind text, name text, n bigint), today t
  )
  insert into visit_counts as v (day, kind, name, n)
  select day, kind, case when not fold then name when kind = 'source' then 'other' else split_part(name, '/', 1) || '/other' end, sum(n)
    from incoming group by 1, 2, 3 order by 1, 2, 3
  on conflict (day, kind, name) do update set n = v.n + excluded.n
$$;
