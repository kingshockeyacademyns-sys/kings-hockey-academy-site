-- Permanently delete a single practice library item. Plans contain drill
-- snapshots, so deleting a library drill leaves existing plans intact.
begin;

create or replace function public.kha_delete_practice_item(
  p_id uuid, p_kind text, p_previous_updated_at timestamptz
) returns void language plpgsql security definer set search_path='' as $$
declare deleted_id uuid;
begin
  if not coalesce(private.kha_can_use_admin_notes(),false) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_id is null or p_kind is null or p_kind not in ('drill','plan')
     or p_previous_updated_at is null then
    raise exception 'Invalid item details' using errcode='22023';
  end if;
  delete from private.kha_practice_items
    where id=p_id and kind=p_kind and updated_at=p_previous_updated_at
    returning id into deleted_id;
  if deleted_id is null then
    raise exception 'Item changed or no longer exists' using errcode='40001';
  end if;
end;
$$;

revoke all on function public.kha_delete_practice_item(uuid,text,timestamptz) from public, anon;
grant execute on function public.kha_delete_practice_item(uuid,text,timestamptz) to authenticated;
commit;
