-- Show creator names to administrators only. Coaches never receive them.
begin;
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
    ) || case when admin_access and p_kind='drill' then jsonb_build_object(
      'creator_name', left(coalesce(
        nullif(btrim(u.raw_user_meta_data->>'full_name'),''),
        nullif(btrim(u.raw_user_meta_data->>'profile_full_name'),''),
        nullif(btrim(u.raw_user_meta_data->>'name'),''),
        nullif(btrim(concat_ws(' ',
          coalesce(nullif(btrim(u.raw_user_meta_data->>'first_name'),''), nullif(btrim(u.raw_user_meta_data->>'profile_first_name'),''),p.first_name),
          coalesce(nullif(btrim(u.raw_user_meta_data->>'last_name'),''), nullif(btrim(u.raw_user_meta_data->>'profile_last_name'),''),p.last_name)
        )),''), 'Unknown creator'
      ),120)
    ) else '{}'::jsonb end order by i.updated_at desc)
    from private.kha_practice_items i
    left join auth.users u on admin_access and u.id=i.created_by
    left join public.parent_profiles p on admin_access and p.user_id=i.created_by
    where i.kind=p_kind and (admin_access or (i.deleted_at is null and (
      i.created_by=auth.uid() or (i.kind='drill' and not i.archived)
    )))
  ),'[]'::jsonb);
end;
$$;
revoke all on function public.kha_list_practice_items(text) from public, anon;
grant execute on function public.kha_list_practice_items(text) to authenticated;
commit;
