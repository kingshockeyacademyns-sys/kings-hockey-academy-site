begin;
create table private.kha_jersey_groups (
  tryout_id uuid not null references public.tryout_opportunities(id) on delete cascade,
  age text not null, groups jsonb not null, primary key(tryout_id,age)
);
create table private.kha_jersey_assignments (
  tryout_id uuid not null references public.tryout_opportunities(id) on delete cascade,
  age text not null, player_id uuid not null, group_no integer not null, number integer not null,
  primary key(tryout_id,age,player_id), unique(tryout_id,age,group_no,number)
);
alter table private.kha_jersey_groups enable row level security;
alter table private.kha_jersey_assignments enable row level security;
revoke all on private.kha_jersey_groups,private.kha_jersey_assignments from public,anon,authenticated,service_role;

create function public.kha_academy_jersey_get(p_id uuid,p_age text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('tryouts.manage'),false) then
    raise exception 'Tryout management permission required' using errcode='42501'; end if;
  return jsonb_build_object('groups',(select groups from private.kha_jersey_groups where tryout_id=p_id and age=p_age),
    'assignments',coalesce((select jsonb_agg(jsonb_build_object('playerId',player_id,'group',group_no,'number',number))
      from private.kha_jersey_assignments where tryout_id=p_id and age=p_age),'[]'::jsonb));
end $$;

create function public.kha_academy_jersey_assign(p_id uuid,p_age text,p_groups jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
declare g jsonb; old_groups jsonb; idx integer:=0; capacity integer; color text;
  colors text[]:='{}'; player jsonb; chosen integer; jersey integer; source jsonb;
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('tryouts.manage'),false) then
    raise exception 'Tryout management permission required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  if jsonb_typeof(p_groups) is distinct from 'array' or jsonb_array_length(p_groups) not between 1 and 12 then
    raise exception 'Choose 1 to 12 jersey groups'; end if;
  source:=public.kha_academy_evaluation_scope_get(p_id,p_age)->'source';
  select groups into old_groups from private.kha_jersey_groups where tryout_id=p_id and age=p_age;
  for g in select value from jsonb_array_elements(p_groups) loop
    idx:=idx+1; color:=btrim(g->>'color'); capacity:=(g->>'capacity')::integer;
    if color is null or char_length(color) not between 1 and 30 or capacity is null or capacity not between 1 and 99
      or lower(color)=any(colors) then raise exception 'Use unique colours and capacities from 1 to 99'; end if;
    colors:=array_append(colors,lower(color));
    if exists(select 1 from private.kha_jersey_assignments where tryout_id=p_id and age=p_age and group_no=idx) then
      if color is distinct from (old_groups->(idx-1)->>'color') then
        raise exception 'A group with assigned jerseys cannot change colour'; end if;
      if exists(select 1 from private.kha_jersey_assignments where tryout_id=p_id and age=p_age and group_no=idx and number>capacity) then
        raise exception 'Capacity cannot exclude an assigned number'; end if;
    end if;
  end loop;
  if exists(select 1 from private.kha_jersey_assignments where tryout_id=p_id and age=p_age and group_no>idx) then
    raise exception 'Groups with assigned jerseys cannot be removed'; end if;
  insert into private.kha_jersey_groups(tryout_id,age,groups) values(p_id,p_age,p_groups)
    on conflict(tryout_id,age) do update set groups=excluded.groups;
  for player in select value from jsonb_array_elements(source->'players')
    where coalesce((value->>'active')::boolean,true) order by gen_random_uuid()
  loop
    if exists(select 1 from private.kha_jersey_assignments where tryout_id=p_id and age=p_age and player_id=(player->>'id')::uuid) then continue; end if;
    select n into chosen from generate_series(1,idx) n
      where (select count(*) from private.kha_jersey_assignments a where a.tryout_id=p_id and a.age=p_age and a.group_no=n)
        < (p_groups->(n-1)->>'capacity')::integer
      order by (select count(*) from private.kha_jersey_assignments a where a.tryout_id=p_id and a.age=p_age and a.group_no=n),n limit 1;
    if chosen is null then raise exception 'Not enough jersey spaces. Add groups or increase capacity.'; end if;
    select n into jersey from generate_series(1,(p_groups->(chosen-1)->>'capacity')::integer) n
      where not exists(select 1 from private.kha_jersey_assignments a where a.tryout_id=p_id and a.age=p_age and a.group_no=chosen and a.number=n)
      order by gen_random_uuid() limit 1;
    insert into private.kha_jersey_assignments values(p_id,p_age,(player->>'id')::uuid,chosen,jersey);
  end loop;
  return public.kha_academy_jersey_get(p_id,p_age);
end $$;

create function public.kha_academy_jersey_handout(p_id uuid,p_age text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
declare result jsonb; r record; identity jsonb;
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('tryouts.manage'),false) then
    raise exception 'Tryout management permission required' using errcode='42501'; end if;
  result:='[]'::jsonb;
  for r in select a.group_no,a.number,m.number as identity_number,g.groups from private.kha_jersey_assignments a
    join private.kha_lab_linked_players m on m.tryout_id=a.tryout_id and m.player_id=a.player_id
    join private.kha_jersey_groups g on g.tryout_id=a.tryout_id and g.age=a.age
    where a.tryout_id=p_id and a.age=p_age order by a.group_no,a.number
  loop
    identity:=public.kha_academy_evaluations_identity(p_id,r.identity_number);
    if identity->>'status'='active' then
      result:=result||jsonb_build_array(jsonb_build_object('group',r.group_no,'color',r.groups->(r.group_no-1)->>'color',
        'number',r.number,'name',identity->>'name'));
    end if;
  end loop;
  return result;
end $$;
revoke all on function public.kha_academy_jersey_get(uuid,text),public.kha_academy_jersey_assign(uuid,text,jsonb),
  public.kha_academy_jersey_handout(uuid,text) from public,anon;
grant execute on function public.kha_academy_jersey_get(uuid,text),public.kha_academy_jersey_assign(uuid,text,jsonb),
  public.kha_academy_jersey_handout(uuid,text) to authenticated;
commit;
