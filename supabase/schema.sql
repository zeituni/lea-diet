-- Run this file in Supabase Dashboard → SQL Editor.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  source_path text not null unique,
  title text not null,
  category text,
  file_type text not null check (file_type in ('pdf', 'xlsx')),
  storage_path text,
  content_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.knowledge_documents add column if not exists storage_path text;

create table if not exists public.knowledge_chunks (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.knowledge_documents(id) on delete cascade,
  chunk_index integer not null,
  page integer,
  content text not null,
  search_vector tsvector generated always as (to_tsvector('simple', content)) stored,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);

create index if not exists knowledge_chunks_search_idx on public.knowledge_chunks using gin(search_vector);
create index if not exists knowledge_chunks_document_idx on public.knowledge_chunks(document_id);

-- Anonymous site visitors cannot read source text or call these functions directly.
alter table public.knowledge_documents enable row level security;
alter table public.knowledge_chunks enable row level security;

create or replace function public.search_knowledge(query_text text, result_limit integer default 6)
returns table(title text, page integer, category text, content text, rank real)
language sql stable security definer
set search_path = public, extensions
as $$
  with q as (
    select websearch_to_tsquery('simple', coalesce(query_text, '')) as tsq
  )
  select d.title, c.page, d.category, c.content,
         ts_rank_cd(c.search_vector, q.tsq) as rank
  from public.knowledge_chunks c
  join public.knowledge_documents d on d.id = c.document_id
  cross join q
  where numnode(q.tsq) > 0 and c.search_vector @@ q.tsq
  order by ts_rank_cd(c.search_vector, q.tsq) desc, d.title asc, c.chunk_index asc
  limit greatest(1, least(coalesce(result_limit, 6), 8));
$$;

-- A single atomic global daily budget protects the free Groq quota.
create table if not exists public.chat_daily_usage (
  usage_day date primary key default (now() at time zone 'utc')::date,
  request_count integer not null default 0 check (request_count >= 0)
);
alter table public.chat_daily_usage enable row level security;

create or replace function public.consume_chat_quota(p_daily_limit integer default 80)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare updated_count integer;
begin
  insert into public.chat_daily_usage as usage (usage_day, request_count)
  values ((now() at time zone 'utc')::date, 1)
  on conflict (usage_day) do update
    set request_count = usage.request_count + 1
    where usage.request_count < greatest(1, least(coalesce(p_daily_limit, 80), 90))
  returning request_count into updated_count;
  return updated_count is not null;
end;
$$;

revoke all on function public.search_knowledge(text, integer) from public, anon, authenticated;
revoke all on function public.consume_chat_quota(integer) from public, anon, authenticated;
grant execute on function public.search_knowledge(text, integer) to service_role;
grant execute on function public.consume_chat_quota(integer) to service_role;
revoke all on public.knowledge_documents, public.knowledge_chunks, public.chat_daily_usage from anon, authenticated;

