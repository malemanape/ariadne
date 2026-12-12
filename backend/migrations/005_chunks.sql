-- 6.1 Plain files: long non-code files are split into `chunk` nodes so retrieval reaches past their first part.
-- Run once in the Supabase SQL editor, then re-index. Without it, indexing skips chunks and still works.
alter table nodes drop constraint nodes_kind_check;
alter table nodes add constraint nodes_kind_check check (kind in ('file', 'class', 'function', 'route', 'chunk'));
