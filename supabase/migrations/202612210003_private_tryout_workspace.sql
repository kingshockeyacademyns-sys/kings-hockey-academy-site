-- Private, per-administrator Tryout Centre workspace.
create table if not exists private.kha_lab_workspaces (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null,
  revision bigint not null default 1,
  updated_at timestamptz not null default now()
);
alter table private.kha_lab_workspaces enable row level security;
revoke all on private.kha_lab_workspaces from public, anon, authenticated, service_role;

create or replace function public.kha_lab_workspace_get()
returns jsonb language plpgsql security definer set search_path = pg_catalog, private as $$
declare result jsonb;
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(),false) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  select jsonb_build_object('payload',payload,'revision',revision) into result
    from private.kha_lab_workspaces where owner_id=auth.uid();
  return coalesce(result,'{"payload":null,"revision":0}'::jsonb);
end $$;
create or replace function public.kha_lab_workspace_save(p_payload jsonb, p_revision bigint)
returns bigint language plpgsql security definer set search_path = pg_catalog, private as $$
declare next_revision bigint;
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(),false) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object'
     or p_payload->>'version' is distinct from '1'
     or jsonb_typeof(p_payload->'events') is distinct from 'array'
     or octet_length(p_payload::text)>8000000 or p_revision is null or p_revision<0 then
    raise exception 'Invalid workspace';
  end if;
  if p_revision=0 then
    insert into private.kha_lab_workspaces(owner_id,payload,revision) values(auth.uid(),p_payload,1)
      on conflict(owner_id) do nothing returning revision into next_revision;
  else
    update private.kha_lab_workspaces set payload=p_payload,revision=revision+1,updated_at=now()
      where owner_id=auth.uid() and revision=p_revision returning revision into next_revision;
  end if;
  if next_revision is null then raise exception 'Workspace changed in another session' using errcode='40001'; end if;
  return next_revision;
end $$;
revoke all on function public.kha_lab_workspace_get() from public, anon;
revoke all on function public.kha_lab_workspace_save(jsonb,bigint) from public, anon;
grant execute on function public.kha_lab_workspace_get() to authenticated;
grant execute on function public.kha_lab_workspace_save(jsonb,bigint) to authenticated;
