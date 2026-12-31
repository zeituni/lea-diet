-- Run this file in Supabase Dashboard → SQL Editor.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  source_path text not null unique,
  title text not null,
  category text,
  file_type text not null check (file_type in ('pdf', 'xlsx', 'docx')),
  storage_path text,
  content_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.knowledge_documents add column if not exists storage_path text;

-- Keep existing databases in sync with the supported document types.
alter table public.knowledge_documents drop constraint if exists knowledge_documents_file_type_check;
alter table public.knowledge_documents add constraint knowledge_documents_file_type_check check (file_type in ('pdf', 'xlsx', 'docx'));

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
  with raw_terms as (
    select regexp_replace(raw.token, '[^[:alnum:]א-ת]', '', 'g') as word
    from regexp_split_to_table(lower(coalesce(query_text, '')), E'\\s+') as raw(token)
  ), terms as (
    select word as term from raw_terms
    where length(word) > 1
      and word not in ('האם', 'יש', 'מה', 'איך', 'אפשר', 'של', 'עם', 'את', 'זה', 'זאת', 'גם', 'אני', 'אנחנו', 'הוא', 'היא', 'הם', 'הן', 'למה', 'כמה', 'איפה', 'מתי', 'בבקשה', 'רוצה', 'רוצים', 'מחפש', 'מחפשת', 'תן', 'תני')
    union
    -- Hebrew prepositions are attached to the following word. Keep the original
    -- token above and add a bare form for common "ל..." queries such as "לחלה".
    select substring(word from 2) as term from raw_terms
    where word ~ '^ל.+' and length(word) > 3
      and substring(word from 2) not in ('האם', 'יש', 'מה', 'איך', 'אפשר', 'של', 'עם', 'את', 'זה', 'זאת', 'גם', 'אני', 'אנחנו', 'הוא', 'היא', 'הם', 'הן', 'למה', 'כמה', 'איפה', 'מתי', 'בבקשה', 'רוצה', 'רוצים', 'מחפש', 'מחפשת', 'תן', 'תני')
  ), expanded_terms as (
    select term from terms
    union
    select regexp_replace(term, 'ה$', 'ות') as term from terms
    where term ~ 'ה$' and length(term) > 3
  ), q as (
    select to_tsquery('simple', string_agg(quote_literal(term) || ':*', ' | ')) as tsq
    from expanded_terms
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

-- Count only Groq calls that returned an HTTP response. Reservations are kept
-- in a separate table so a no-source query never changes chat_daily_usage.
create table if not exists public.chat_daily_usage (
  usage_day date primary key default (now() at time zone 'utc')::date,
  request_count integer not null default 0 check (request_count >= 0)
);
alter table public.chat_daily_usage enable row level security;

create table if not exists public.chat_quota_reservations (
  id uuid primary key default gen_random_uuid(),
  usage_day date not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_quota_reservations_day_idx on public.chat_quota_reservations(usage_day);
alter table public.chat_quota_reservations enable row level security;

create or replace function public.reserve_chat_quota(p_daily_limit integer default 80)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  quota_day date := (now() at time zone 'utc')::date;
  used_count integer;
  pending_count integer;
  reservation_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('chat_daily_quota'), quota_day - date '2000-01-01');
  delete from public.chat_quota_reservations
    where usage_day = quota_day and created_at < now() - interval '10 minutes';
  select coalesce((select u.request_count from public.chat_daily_usage u where u.usage_day = quota_day), 0)
    into used_count;
  select count(*)::integer into pending_count
    from public.chat_quota_reservations r where r.usage_day = quota_day;
  if used_count + pending_count >= greatest(1, least(coalesce(p_daily_limit, 80), 90)) then
    return null;
  end if;
  insert into public.chat_quota_reservations(usage_day) values (quota_day) returning id into reservation_id;
  return reservation_id;
end;
$$;

create or replace function public.record_chat_usage(p_reservation_id uuid)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare quota_day date;
begin
  select r.usage_day into quota_day
    from public.chat_quota_reservations r where r.id = p_reservation_id;
  if quota_day is null then return false; end if;
  perform pg_advisory_xact_lock(hashtext('chat_daily_quota'), quota_day - date '2000-01-01');
  delete from public.chat_quota_reservations where id = p_reservation_id returning usage_day into quota_day;
  if quota_day is null then return false; end if;
  insert into public.chat_daily_usage as usage (usage_day, request_count)
  values (quota_day, 1)
  on conflict (usage_day) do update set request_count = usage.request_count + 1;
  return true;
end;
$$;

create or replace function public.release_chat_quota(p_reservation_id uuid)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare quota_day date;
begin
  select r.usage_day into quota_day
    from public.chat_quota_reservations r where r.id = p_reservation_id;
  if quota_day is null then return false; end if;
  perform pg_advisory_xact_lock(hashtext('chat_daily_quota'), quota_day - date '2000-01-01');
  delete from public.chat_quota_reservations where id = p_reservation_id returning usage_day into quota_day;
  if quota_day is null then return false; end if;
  return true;
end;
$$;

create or replace function public.get_chat_quota_remaining(p_daily_limit integer default 80)
returns integer
language sql stable security definer
set search_path = public
as $$
  select greatest(
    0,
    greatest(1, least(coalesce(p_daily_limit, 80), 90))::bigint
      - coalesce((select u.request_count from public.chat_daily_usage u where u.usage_day = (now() at time zone 'utc')::date), 0)::bigint
      - (select count(*)::bigint from public.chat_quota_reservations r where r.usage_day = (now() at time zone 'utc')::date)
  )::integer;
$$;

revoke all on function public.search_knowledge(text, integer) from public, anon, authenticated;
drop function if exists public.consume_chat_quota(integer);
revoke all on function public.reserve_chat_quota(integer) from public, anon, authenticated;
revoke all on function public.record_chat_usage(uuid) from public, anon, authenticated;
revoke all on function public.release_chat_quota(uuid) from public, anon, authenticated;
revoke all on function public.get_chat_quota_remaining(integer) from public, anon, authenticated;
grant execute on function public.search_knowledge(text, integer) to service_role;
grant execute on function public.reserve_chat_quota(integer) to service_role;
grant execute on function public.record_chat_usage(uuid) to service_role;
grant execute on function public.release_chat_quota(uuid) to service_role;
grant execute on function public.get_chat_quota_remaining(integer) to service_role;
revoke all on public.knowledge_documents, public.knowledge_chunks, public.chat_daily_usage, public.chat_quota_reservations from anon, authenticated;

-- The ingestion job and server API use the service_role key. RLS is bypassed,
-- but PostgreSQL table privileges still need to be granted explicitly.
grant select, insert, update, delete on public.knowledge_documents, public.knowledge_chunks to service_role;
grant usage, select on sequence public.knowledge_chunks_id_seq to service_role;

