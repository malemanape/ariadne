-- Run once in Supabase -> SQL Editor, after 001_init.sql.
-- Task 3.3: function -> function `calls` edges.
-- Repos indexed before this have no call edges: delete their `repos` row and index them again.

alter table edges drop constraint edges_kind_check;
alter table edges add constraint edges_kind_check check (kind in ('contains', 'imports', 'calls'));
