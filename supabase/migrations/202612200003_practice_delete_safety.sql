-- Ordinary deletion retains the item for administrators, including when an
-- account has both coach and administrator permissions.
begin;

alter table private.kha_practice_items
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users(id) on delete set null;

create or replace function public.kha_practice_access()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'is_admin', private.kha_can_use_admin_notes(),
    'is_head_coach', private.kha_is_practice_head_coach(),
    'delete_version', 3
  );
$$;

-- Include retained items in the administrator's library only.
create or replace function public.kha_list_practice_items(p_kind text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  admin_access boolean := coalesce(private.kha_can_use_admin_notes(),false);
  coach_access boolean := coalesce(private.kha_is_practice_head_coach(),false);
begin
  if auth.uid() is null or not (admin_access or coach_access) then
    raise exception 'Practice access required' using errcode='42501';
  end if;
  if p_kind is null or p_kind not in ('drill','plan') then
    raise exception 'Invalid item type' using errcode='22023';
  end if;
  return coalesce((
    select jsonb_agg((case when admin_access then to_jsonb(i)
      else to_jsonb(i) - 'deleted_at' - 'deleted_by' end) || jsonb_build_object(
      'content', case when admin_access or i.created_by=auth.uid()
        then i.content else i.content - '_versions' end,
      'can_edit', i.deleted_at is null and (admin_access or coalesce(i.created_by=auth.uid(),false))
    ) order by i.updated_at desc)
    from private.kha_practice_items i
    where i.kind=p_kind and (admin_access or (i.deleted_at is null and (
      i.created_by=auth.uid() or (i.kind='drill' and not i.archived)
    )))
  ),'[]'::jsonb);
end;
$$;

create or replace function public.kha_restore_practice_item(
  p_id uuid, p_kind text, p_previous_updated_at timestamptz
) returns void language plpgsql security definer set search_path='' as $$
declare affected_id uuid;
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(),false) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_id is null or p_kind is null or p_kind not in ('drill','plan') or p_previous_updated_at is null then
    raise exception 'Invalid item details' using errcode='22023';
  end if;
  update private.kha_practice_items
  set deleted_at=null,deleted_by=null,updated_by=auth.uid(),updated_at=clock_timestamp()
  where id=p_id and kind=p_kind and updated_at=p_previous_updated_at and deleted_at is not null
  returning id into affected_id;
  if affected_id is null then
    raise exception 'Item changed or no longer exists' using errcode='40001';
  end if;
end;
$$;

create or replace function public.kha_delete_practice_item(
  p_id uuid, p_kind text, p_previous_updated_at timestamptz
) returns void language plpgsql security definer set search_path='' as $$
declare
  affected_id uuid;
  admin_access boolean := coalesce(private.kha_can_use_admin_notes(),false);
begin
  if auth.uid() is null or not (admin_access or coalesce(private.kha_is_practice_head_coach(),false)) then
    raise exception 'Practice access required' using errcode='42501';
  end if;
  if p_id is null or p_kind is null or p_kind not in ('drill','plan') or p_previous_updated_at is null then
    raise exception 'Invalid item details' using errcode='22023';
  end if;
  update private.kha_practice_items
  set deleted_at=clock_timestamp(),deleted_by=auth.uid(),
      updated_by=auth.uid(),updated_at=clock_timestamp()
  where id=p_id and kind=p_kind and updated_at=p_previous_updated_at
    and deleted_at is null and (admin_access or created_by=auth.uid())
  returning id into affected_id;
  if affected_id is null then
    raise exception 'Item changed or access denied' using errcode='40001';
  end if;
end;
$$;

-- Permanent deletion is a separate operation, restricted to administrators
-- and to items already in the Deleted view.
create or replace function public.kha_purge_practice_item(
  p_id uuid, p_kind text, p_previous_updated_at timestamptz
) returns void language plpgsql security definer set search_path='' as $$
declare affected_id uuid;
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(),false) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_id is null or p_kind is null or p_kind not in ('drill','plan') or p_previous_updated_at is null then
    raise exception 'Invalid item details' using errcode='22023';
  end if;
  delete from private.kha_practice_items
  where id=p_id and kind=p_kind and updated_at=p_previous_updated_at and deleted_at is not null
  returning id into affected_id;
  if affected_id is null then
    raise exception 'Item changed or no longer exists' using errcode='40001';
  end if;
end;
$$;

revoke all on function public.kha_practice_access() from public, anon;
revoke all on function public.kha_list_practice_items(text) from public, anon;
revoke all on function public.kha_restore_practice_item(uuid,text,timestamptz) from public, anon;
revoke all on function public.kha_delete_practice_item(uuid,text,timestamptz) from public, anon;
revoke all on function public.kha_purge_practice_item(uuid,text,timestamptz) from public, anon;
grant execute on function public.kha_practice_access() to authenticated;
grant execute on function public.kha_list_practice_items(text) to authenticated;
grant execute on function public.kha_restore_practice_item(uuid,text,timestamptz) to authenticated;
grant execute on function public.kha_delete_practice_item(uuid,text,timestamptz) to authenticated;
grant execute on function public.kha_purge_practice_item(uuid,text,timestamptz) to authenticated;
commit;
