create table if not exists public.org_feature_flags (
  org_id text not null references public.organizations(id) on delete cascade,
  flag_key text not null,
  enabled boolean not null default true,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (org_id, flag_key)
);

alter table public.org_feature_flags enable row level security;

create index if not exists idx_org_feature_flags_org_id
  on public.org_feature_flags (org_id);
