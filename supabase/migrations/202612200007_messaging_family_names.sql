begin;
create or replace function public.kha_message_families(p_team text,p_age text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  if not private.kha_message_staff(auth.uid(),p_team,p_age) then
    raise exception 'Staff assignment required' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',f.parent_id,'name',
    coalesce(nullif(private.kha_message_display_name(f.parent_id),'Participant'),'Family '||left(f.parent_id::text,8)))
    order by private.kha_message_display_name(f.parent_id))
    from (select distinct parent_id from public.team_age_group_access
      where team_slug=p_team and age_group=p_age and player_id is not null) f),'[]'::jsonb);
end;
$$;
revoke all on function public.kha_message_families(text,text) from public,anon;
grant execute on function public.kha_message_families(text,text) to authenticated;
commit;
