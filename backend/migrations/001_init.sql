-- Run once in Supabase -> SQL Editor.
-- vector(768) must match app/embeddings.py::EMBEDDING_DIM.

create extension if not exists vector;

create table repos (
  id uuid primary key default gen_random_uuid(),
  url text not null unique,
  owner text not null,
  name text not null,
  status text not null default 'pending' check (status in ('pending', 'indexing', 'ready', 'failed')),
  error text,
  created_at timestamptz not null default now()
);

create table nodes (
  id uuid primary key default gen_random_uuid(),  -- the backend sends its own uuid4
  repo_id uuid not null references repos (id) on delete cascade,
  kind text not null check (kind in ('file', 'class', 'function')),
  name text not null,
  path text not null,
  start_line int not null,
  end_line int not null,
  code text not null,
  imports text[] not null default '{}',
  embedding vector(768)
);
create index nodes_repo_id_idx on nodes (repo_id);
create index nodes_embedding_idx on nodes using hnsw (embedding vector_cosine_ops);

create table edges (
  id bigint generated always as identity primary key,
  repo_id uuid not null references repos (id) on delete cascade,
  source_id uuid not null references nodes (id) on delete cascade,
  target_id uuid not null references nodes (id) on delete cascade,
  kind text not null check (kind in ('contains', 'imports')),
  unique (source_id, target_id, kind)
);
create index edges_repo_id_idx on edges (repo_id);

-- RLS on with no policies: only the service_role/secret key (the backend) can touch these tables.
alter table repos enable row level security;
alter table nodes enable row level security;
alter table edges enable row level security;

create function match_nodes(query_embedding vector(768), match_repo_id uuid, match_count int default 8)
returns table (
  id uuid, kind text, name text, path text,
  start_line int, end_line int, code text, similarity float
)
language sql stable
as $$
  select n.id, n.kind, n.name, n.path, n.start_line, n.end_line, n.code,
         1 - (n.embedding <=> query_embedding) as similarity
  from nodes n
  where n.repo_id = match_repo_id and n.embedding is not null
  order by n.embedding <=> query_embedding
  limit match_count;
$$;
