-- 6.3 Markdown: headings become `section` nodes; links, images and backtick mentions become edges.
-- Run once in the Supabase SQL editor (after 005_chunks.sql), then re-index docs repos.
-- Without it, indexing still works: sections and these edges are skipped.
alter table nodes drop constraint nodes_kind_check;
alter table nodes add constraint nodes_kind_check check (kind in ('file', 'class', 'function', 'route', 'chunk', 'section'));
alter table edges drop constraint edges_kind_check;
alter table edges add constraint edges_kind_check
  check (kind in ('contains', 'imports', 'calls', 'handles', 'links', 'embeds', 'mentions'));
