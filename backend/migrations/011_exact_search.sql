-- Run in Supabase -> SQL Editor. Safe to run again. No re-index needed.
--
-- Search one repo exactly. An HNSW index finds the ~40 nearest nodes of *all* repos and only then keeps the asked
-- repo's, so with many repos a question about a small one could find nothing. Every search is within one repo (a few
-- thousand nodes at most), which nodes_repo_id_idx picks out for an exact and still fast comparison.
drop index if exists nodes_embedding_idx;

-- Fixed search_path, as Supabase's security advisor asks. `extensions`: where newer projects keep pgvector.
alter function public.match_nodes(vector, uuid, int) set search_path = public, extensions;
alter function public.take_quota(text, text, int) set search_path = public, extensions;

notify pgrst, 'reload schema';
