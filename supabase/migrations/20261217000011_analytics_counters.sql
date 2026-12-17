-- 0011 — Privacy-preserving aggregate analytics and the real public counters for Stable.
-- NOT applied to production. Depends on 0001 (users) and 0010 (public_content). Rollback: supabase/rollback/20261217000011_down.sql.
--
-- What is stored: ONE integer per (day, metric, subject). Nothing about who, from where, with what device or when within the day.
--   metrics: visits (a browsing session, counted once by the client), page_views (subject = a fixed route category),
--            content_views (subject = id of a PUBLISHED public item).
-- What is never stored or read: IP address, user agent, cookies/ids, geolocation, referrer, user id, timestamps below the day.
-- Abuse bound: the counters are approximate by design (any anonymous caller can ping); a global cap per minute limits how far
-- a script can inflate them. They are NOT an audit trail and must not be used to judge individuals.
-- Reads: the public gets totals only (view public_counters); report readers get daily rows via analytics_summary().

create table if not exists public.analytics_daily (
  day date not null,
  metric text not null check (metric in ('visits', 'page_views', 'content_views')),
  subject text not null default '' check (subject ~ '^[A-Za-z0-9_-]{0,64}$'),
  views bigint not null default 0 check (views >= 0),
  primary key (day, metric, subject),
  check ((metric = 'visits' and subject = '') or (metric <> 'visits' and subject <> ''))
);
create table if not exists public.analytics_budget (minute timestamptz primary key, n integer not null default 0);
alter table public.analytics_daily enable row level security;
alter table public.analytics_budget enable row level security;
revoke all on public.analytics_daily, public.analytics_budget from public, anon, authenticated;   -- no policies: only the functions below touch them

create or replace function public.record_analytics(p_metric text, p_subject text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  m timestamptz := date_trunc('minute', now());
  used integer;
  subj text := coalesce(p_subject, '');
begin
  if p_metric not in ('visits', 'page_views', 'content_views') then raise exception 'unknown metric' using errcode = '22023'; end if;
  if p_metric = 'visits' and subj <> '' then raise exception 'visits take no subject' using errcode = '22023'; end if;
  if p_metric = 'page_views' and subj not in ('home', 'news', 'events', 'podcast', 'gallery', 'about', 'links', 'other') then
    raise exception 'unknown route category' using errcode = '22023';
  end if;
  if p_metric = 'content_views' then
    if subj !~ '^[A-Za-z0-9_-]{1,64}$' or not exists (select 1 from public.public_content c where c.id = subj) then
      raise exception 'not a published item' using errcode = '22023';
    end if;
  end if;

  insert into public.analytics_budget (minute, n) values (m, 1)
    on conflict (minute) do update set n = public.analytics_budget.n + 1 returning n into used;
  if used > 600 then return; end if;                                    -- silently drop beyond the cap (no oracle for scripts)
  if random() < 0.01 then delete from public.analytics_budget where minute < now() - interval '1 day'; end if;

  insert into public.analytics_daily (day, metric, subject, views) values ((now() at time zone 'utc')::date, p_metric, subj, 1)
    on conflict (day, metric, subject) do update set views = public.analytics_daily.views + 1;
end $$;
revoke all on function public.record_analytics(text, text) from public;
grant execute on function public.record_analytics(text, text) to anon, authenticated;

-- daily rows for report readers; bounded range
create or replace function public.analytics_summary(p_from date, p_to date)
returns table (day date, metric text, subject text, views bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission('reports.view') then raise exception 'reports.view required' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'range must be 1..366 days' using errcode = '22023'; end if;
  return query select a.day, a.metric, a.subject, a.views from public.analytics_daily a where a.day between p_from and p_to order by a.day, a.metric, a.subject;
end $$;
revoke all on function public.analytics_summary(date, date) from public, anon;
grant execute on function public.analytics_summary(date, date) to authenticated;

-- public totals: numbers only, no per-subject or per-day breakdown
create or replace view public.public_counters with (security_invoker = false) as
  select
    coalesce((select sum(views) from public.analytics_daily where metric = 'visits'), 0)::bigint as visits,
    coalesce((select sum(views) from public.analytics_daily where metric = 'page_views'), 0)::bigint as page_views,
    coalesce((select sum(views) from public.analytics_daily where metric = 'content_views'), 0)::bigint as content_views,
    (select count(*) from public.users where status = 'active')::bigint as members;
revoke all on public.public_counters from public;
grant select on public.public_counters to anon, authenticated;
