begin;

-- Team staff assignments may cover a specific age group or all age groups.
create or replace function private.kha_message_staff(p_user uuid,p_team text,p_age text) returns boolean
language sql stable security definer set search_path='' as $$
  select p_user is not null and exists(select 1 from public.team_staff_memberships m
    where m.user_id=p_user and m.is_active and m.team_slug=p_team
      and (m.age_group is null or lower(m.age_group)='all' or m.age_group=p_age));
$$;

-- Return one scope per team and age group, with staff taking priority over family.
create or replace function public.kha_messaging_access() returns jsonb
language sql stable security definer set search_path='' as $$
  with scopes as (
    select a.team_slug,a.age_group,1 as priority,'family'::text as role
      from public.team_age_group_access a where a.parent_id=auth.uid() and a.player_id is not null
    union all
    select m.team_slug,g.age_group,2,'staff'::text
      from public.team_staff_memberships m cross join (values ('U9'),('U11'),('U13'),('U15')) g(age_group)
      where m.user_id=auth.uid() and m.is_active
        and (m.age_group is null or lower(m.age_group)='all' or m.age_group=g.age_group)
  ), preferred as (
    select distinct on (team_slug,age_group) team_slug,age_group,role
      from scopes order by team_slug,age_group,priority desc
  )
  select jsonb_build_object('enabled',private.kha_message_enabled(),
    'is_admin',coalesce(private.kha_can_use_admin_notes(),false),
    'scopes',coalesce((select jsonb_agg(to_jsonb(s) order by s.team_slug,s.age_group) from preferred s),'[]'::jsonb));
$$;

create or replace function public.kha_message_people(p_team text,p_age text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  if not private.kha_message_member(auth.uid(),p_team,p_age) then
    raise exception 'Team assignment required' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'label',
    private.kha_message_person_label(u.id,p_team,p_age),
    'role',case when private.kha_message_staff(u.id,p_team,p_age) then 'Staff' else 'Parent' end)
    order by private.kha_message_person_label(u.id,p_team,p_age))
    from (select a.parent_id as id from public.team_age_group_access a
      where a.team_slug=p_team and a.age_group=p_age and a.player_id is not null
      union select m.user_id from public.team_staff_memberships m
      where m.team_slug=p_team and m.is_active
        and (m.age_group is null or lower(m.age_group)='all' or m.age_group=p_age)) u
    where u.id<>auth.uid()),'[]'::jsonb);
end;
$$;

revoke all on function private.kha_message_staff(uuid,text,text) from public,anon,authenticated;
revoke all on function public.kha_messaging_access(),public.kha_message_people(text,text) from public,anon;
grant execute on function public.kha_messaging_access(),public.kha_message_people(text,text) to authenticated;
commit;
