-- 7.6 Interiors: a class `inherits` its base classes in the repo (the gold stairs inside a keep).
-- Run once in the Supabase SQL editor (after 007_skills.sql), then re-index.
-- Without it, indexing still works: inherits edges are skipped.
alter table edges drop constraint edges_kind_check;
alter table edges add constraint edges_kind_check
  check (kind in ('contains', 'imports', 'calls', 'handles', 'links', 'embeds', 'mentions', 'uses', 'inherits'));
