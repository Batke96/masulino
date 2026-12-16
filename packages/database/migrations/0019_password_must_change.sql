alter table principals
  add column password_must_change boolean not null default false;

create function app.set_password_must_change(target uuid, required boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update principals
  set password_must_change = required
  where id = target;
$$;

revoke all on function app.set_password_must_change(uuid, boolean) from public;
grant execute on function app.set_password_must_change(uuid, boolean) to masulino_app;

create table password_resets (
  id uuid primary key default gen_random_uuid(),
  principal_id uuid not null references principals (id),
  subject text not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index password_resets_principal_idx on password_resets (principal_id, created_at);

alter table password_resets enable row level security;
alter table password_resets force row level security;

create policy password_resets_app on password_resets
  for all
  using (current_user = 'masulino_app')
  with check (current_user = 'masulino_app');

grant select, insert, update, delete on password_resets to masulino_app;
