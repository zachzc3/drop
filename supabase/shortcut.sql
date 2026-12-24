-- For the iPhone shortcuts: let the "send" receiver add items, and nothing else, in this table.
-- Paste into the Supabase SQL Editor and press Run. Safe to run again.
revoke all on public.drops from service_role;
grant insert on public.drops to service_role;
