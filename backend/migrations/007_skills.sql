-- 6.4 Skills: a SKILL.md frontmatter becomes a `skill` node (its description is the summary),
-- and every file in the skill's folder gets a `uses` edge from it.
-- Run once in the Supabase SQL editor (after 006_markdown.sql), then re-index skills repos.
-- Without it, indexing still works: skills and `uses` edges are skipped.
alter table nodes drop constraint nodes_kind_check;
alter table nodes add constraint nodes_kind_check
  check (kind in ('file', 'class', 'function', 'route', 'chunk', 'section', 'skill'));
alter table edges drop constraint edges_kind_check;
alter table edges add constraint edges_kind_check
  check (kind in ('contains', 'imports', 'calls', 'handles', 'links', 'embeds', 'mentions', 'uses'));
