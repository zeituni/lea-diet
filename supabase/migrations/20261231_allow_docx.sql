alter table public.knowledge_documents drop constraint if exists knowledge_documents_file_type_check;
alter table public.knowledge_documents
  add constraint knowledge_documents_file_type_check
  check (file_type in ('pdf', 'xlsx', 'docx'));
