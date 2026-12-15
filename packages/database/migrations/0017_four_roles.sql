-- Masulino migration 0017
-- Four staff roles: tenant_owner, it, lead, employee.
-- Drop duplicate grants before renaming, or the unique indexes reject the update.

delete from grants as stale
using grants as kept
where stale.role_key = 'tenant_administrator'
  and kept.role_key = 'it'
  and kept.membership_id = stale.membership_id
  and kept.location_id is null
  and stale.location_id is null;

update grants set role_key = 'it' where role_key = 'tenant_administrator';

delete from grants as stale
using grants as kept
where stale.role_key in ('location_manager', 'shift_lead')
  and kept.role_key = 'lead'
  and kept.membership_id = stale.membership_id
  and kept.location_id is not distinct from stale.location_id;

delete from grants as stale
using grants as kept
where stale.role_key = 'shift_lead'
  and kept.role_key = 'location_manager'
  and kept.membership_id = stale.membership_id
  and kept.location_id is not distinct from stale.location_id;

update grants set role_key = 'lead' where role_key in ('location_manager', 'shift_lead');

delete from grants as stale
using grants as kept
where stale.role_key = 'reception'
  and kept.role_key = 'employee'
  and kept.membership_id = stale.membership_id
  and kept.location_id is not distinct from stale.location_id;

update grants set role_key = 'employee' where role_key = 'reception';

delete from staff_invitations as stale
using staff_invitations as kept
where stale.role_key = 'tenant_administrator'
  and kept.role_key = 'it'
  and kept.tenant_id = stale.tenant_id
  and lower(kept.email) = lower(stale.email)
  and kept.location_id is null
  and stale.location_id is null
  and stale.accepted_at is null
  and stale.revoked_at is null
  and kept.accepted_at is null
  and kept.revoked_at is null;

update staff_invitations set role_key = 'it' where role_key = 'tenant_administrator';

delete from staff_invitations as stale
using staff_invitations as kept
where stale.role_key in ('location_manager', 'shift_lead')
  and kept.role_key = 'lead'
  and kept.tenant_id = stale.tenant_id
  and lower(kept.email) = lower(stale.email)
  and kept.location_id is not distinct from stale.location_id
  and stale.accepted_at is null
  and stale.revoked_at is null
  and kept.accepted_at is null
  and kept.revoked_at is null;

delete from staff_invitations as stale
using staff_invitations as kept
where stale.role_key = 'shift_lead'
  and kept.role_key = 'location_manager'
  and kept.tenant_id = stale.tenant_id
  and lower(kept.email) = lower(stale.email)
  and kept.location_id is not distinct from stale.location_id
  and stale.accepted_at is null
  and stale.revoked_at is null
  and kept.accepted_at is null
  and kept.revoked_at is null;

update staff_invitations set role_key = 'lead' where role_key in ('location_manager', 'shift_lead');

delete from staff_invitations as stale
using staff_invitations as kept
where stale.role_key = 'reception'
  and kept.role_key = 'employee'
  and kept.tenant_id = stale.tenant_id
  and lower(kept.email) = lower(stale.email)
  and kept.location_id is not distinct from stale.location_id
  and stale.accepted_at is null
  and stale.revoked_at is null
  and kept.accepted_at is null
  and kept.revoked_at is null;

update staff_invitations set role_key = 'employee' where role_key = 'reception';

do $$
declare
  constraint_name text;
begin
  if to_regclass('public.checklists') is null then
    return;
  end if;

  select con.conname into constraint_name
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  where rel.relname = 'checklists'
    and con.contype = 'c'
    and pg_get_constraintdef(con.oid) ilike '%assignee_role_key in%';
  if constraint_name is not null then
    execute format('alter table checklists drop constraint %I', constraint_name);
  end if;

  update checklists set assignee_role_key = 'it' where assignee_role_key = 'tenant_administrator';
  update checklists set assignee_role_key = 'lead' where assignee_role_key in ('location_manager', 'shift_lead');
  update checklists set assignee_role_key = 'employee' where assignee_role_key = 'reception';

  alter table checklists
    add constraint checklists_assignee_role_key_known
    check (
      assignee_role_key is null
      or assignee_role_key in ('tenant_owner', 'it', 'lead', 'employee')
    );
end $$;
