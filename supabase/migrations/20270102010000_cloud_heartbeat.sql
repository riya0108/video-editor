-- CLIPBENCH CLOUD — outage alerts. The live server reports here every minute while it's running and reachable; the
-- scheduled check on GitHub (.github/workflows/uptime.yml) asks whether the last report is recent. GitHub can't check
-- the site itself: Cloudflare's bot protection turns its servers away.

create table cloud.heartbeat (
  one boolean primary key default true check (one),
  at timestamptz not null default now()
);
alter table cloud.heartbeat enable row level security;
revoke all on cloud.heartbeat from public, anon, authenticated;

create function cloud.beat() returns void
language sql security definer set search_path = cloud, pg_temp
as $$ insert into heartbeat (one, at) values (true, now()) on conflict (one) do update set at = now() $$;
revoke all on function cloud.beat() from public, anon, authenticated;
grant execute on function cloud.beat() to clipbench_server;

-- The only thing here the public API can reach. It answers yes or no, nothing more.
create function public.site_alive() returns boolean
language sql stable security definer set search_path = cloud, pg_temp
as $$ select coalesce((select at > now() - interval '4 minutes' from heartbeat), false) $$;
revoke all on function public.site_alive() from public, authenticated;
grant execute on function public.site_alive() to anon;
