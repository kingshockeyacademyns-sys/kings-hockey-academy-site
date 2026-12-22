begin;
create function public.kha_lab_jersey_handout(p_event uuid,p_players uuid[])
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(),false) then
    raise exception 'Administrator access required' using errcode='42501'; end if;
  if cardinality(p_players)>5000 then raise exception 'Too many players'; end if;
  if not exists(select 1 from private.kha_lab_tryout_imports where event_id=p_event and owner_id=auth.uid()) then
    raise exception 'Test workspace ownership required' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',i.player_id,'name',i.player_name))
    from private.kha_lab_tryout_identities i where i.event_id=p_event and i.player_id=any(p_players)),'[]'::jsonb);
end $$;
revoke all on function public.kha_lab_jersey_handout(uuid,uuid[]) from public,anon;
grant execute on function public.kha_lab_jersey_handout(uuid,uuid[]) to authenticated;
commit;
