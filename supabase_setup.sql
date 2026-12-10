create extension if not exists pgcrypto;

create table if not exists public.users (
    id uuid primary key default gen_random_uuid(),
    username text not null unique,
    password_hash text not null,
    role text not null default 'Member',
    is_approved boolean not null default false,
    is_leader boolean not null default false,
    created_at timestamptz not null default now()
);

alter table public.users
    add column if not exists is_approved boolean not null default false,
    add column if not exists is_leader boolean not null default false;

alter table public.users enable row level security;
revoke all on public.users from public, anon, authenticated;
grant select (id, username) on public.users to anon, authenticated;
grant all on public.users to service_role;

drop policy if exists users_public_directory on public.users;
create policy users_public_directory
    on public.users for select
    to anon, authenticated
    using (true);

create unique index if not exists users_single_leader_idx
    on public.users (is_leader)
    where is_leader = true;

create unique index if not exists users_username_case_insensitive_idx
    on public.users (lower(username));

create table if not exists public.projects (
    id uuid primary key default gen_random_uuid(),
    title text not null,
    description text,
    start_date date,
    end_date date,
    created_by uuid references public.users(id),
    created_at timestamptz not null default now()
);

create table if not exists public.project_members (
    project_id uuid not null references public.projects(id) on delete cascade,
    user_id uuid not null references public.users(id) on delete cascade,
    primary key (project_id, user_id)
);
grant select on public.projects, public.project_members to anon, authenticated;
grant all on public.projects, public.project_members to service_role;

create table if not exists public.documents (
    id uuid primary key default gen_random_uuid(),
    legacy_id text unique,
    title text not null,
    external_url text,
    storage_path text,
    filename text,
    content_type text,
    document_type text not null default 'other',
    project_id text,
    created_by_id text,
    created_by_name text not null default 'Member',
    created_at timestamptz not null default now(),
    constraint documents_source_required check (
        (external_url is not null) or (storage_path is not null) or (legacy_id is not null)
    )
);

create index if not exists documents_project_created_idx
    on public.documents (project_id, created_at desc);

alter table public.documents enable row level security;
revoke all on public.documents from public, anon, authenticated;
grant all on public.documents to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'project-documents',
    'project-documents',
    false,
    52428800,
    array[
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.oasis.opendocument.text',
        'application/rtf',
        'text/plain',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.oasis.opendocument.spreadsheet',
        'text/csv',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.oasis.opendocument.presentation'
    ]
)
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
