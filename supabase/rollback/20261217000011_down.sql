-- Rolls back 0011. Non-destructive: the counted data is kept in a renamed table; nothing is exposed any more.
drop view if exists public.public_counters;
drop function if exists public.analytics_summary(date, date);
drop function if exists public.record_analytics(text, text);
drop table if exists public.analytics_budget;
alter table if exists public.analytics_daily rename to analytics_daily_rolled_back;
