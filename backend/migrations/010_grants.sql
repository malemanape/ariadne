-- Some Supabase projects don't grant the API roles access to tables made after the project was set up, so the
-- backend's secret key got 403 on the tables from 009_ship.sql. Run in Supabase -> SQL Editor. Safe to run again.
-- Only the backend's role: the public (anon) key stays shut out, as row level security intends.
grant select, insert, update, delete on table public.repo_cache, public.daily_usage to service_role;
grant execute on function public.take_quota(text, text, int) to service_role;

notify pgrst, 'reload schema';
