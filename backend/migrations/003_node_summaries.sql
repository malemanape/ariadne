-- Run once in Supabase -> SQL Editor, after 002_call_edges.sql.
-- Task 4a: LLM summaries, made the first time a node is opened and cached here.

alter table nodes add column summary text;
