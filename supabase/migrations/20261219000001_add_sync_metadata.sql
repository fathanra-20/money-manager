alter table public.accounts
  add column sync_version bigint not null default 1,
  add column deleted_at timestamptz;

alter table public.categories
  add column sync_version bigint not null default 1,
  add column deleted_at timestamptz;

alter table public.transactions
  add column sync_version bigint not null default 1,
  add column deleted_at timestamptz,
  add column conflict_state text not null default 'none'
    check (conflict_state in ('none', 'pending', 'resolved'));

alter table public.budgets
  add column sync_version bigint not null default 1,
  add column deleted_at timestamptz;

create table public.sync_conflicts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null check (entity_type in ('account', 'category', 'transaction', 'budget')),
  entity_id uuid not null,
  local_payload jsonb not null,
  remote_payload jsonb not null,
  status text not null default 'pending'
    check (status in ('pending', 'resolved')),
  resolution text check (resolution in ('local', 'remote', 'merged')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

alter table public.sync_conflicts enable row level security;

create policy "Users manage their sync conflicts"
on public.sync_conflicts for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create index sync_conflicts_pending_idx
  on public.sync_conflicts (user_id, status, created_at desc);
