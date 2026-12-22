begin;
create or replace function public.kha_academy_jersey_assign(p_id uuid,p_age text,p_groups jsonb)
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
    where coalesce((value->>'active')::boolean,true) order by case when value->>'position'='Goalie' then 0 else 1 end,gen_random_uuid()
  loop
    if exists(select 1 from private.kha_jersey_assignments where tryout_id=p_id and age=p_age and player_id=(player->>'id')::uuid) then continue; end if;
    select n into chosen from generate_series(1,idx) n
      where (select count(*) from private.kha_jersey_assignments a where a.tryout_id=p_id and a.age=p_age and a.group_no=n)
        < (p_groups->(n-1)->>'capacity')::integer
      order by
        case when player->>'position'='Goalie' then
          (select count(*) from private.kha_jersey_assignments a
           join jsonb_array_elements(source->'players') p on p->>'id'=a.player_id::text
           where a.tryout_id=p_id and a.age=p_age and a.group_no=n
             and p->>'position'='Goalie' and coalesce((p->>'active')::boolean,true))
          else 0 end,
        (select count(*) from private.kha_jersey_assignments a where a.tryout_id=p_id and a.age=p_age and a.group_no=n),n limit 1;
    if chosen is null then raise exception 'Not enough jersey spaces. Add groups or increase capacity.'; end if;
    select n into jersey from generate_series(1,(p_groups->(chosen-1)->>'capacity')::integer) n
      where not exists(select 1 from private.kha_jersey_assignments a where a.tryout_id=p_id and a.age=p_age and a.group_no=chosen and a.number=n)
      order by gen_random_uuid() limit 1;
    insert into private.kha_jersey_assignments values(p_id,p_age,(player->>'id')::uuid,chosen,jersey);
  end loop;
  return public.kha_academy_jersey_get(p_id,p_age);
end $$;


-- Rebalance existing assignments only after the administrator confirms.
create function public.kha_academy_jersey_balance_goalies(p_id uuid,p_age text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
declare src jsonb; cfg jsonb; hi integer; lo integer; hi_count bigint; lo_count bigint;
  goalie uuid; old_number integer; target_number integer; skater uuid; moved integer:=0;
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('tryouts.manage'),false) then
    raise exception 'Tryout management permission required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  src:=public.kha_academy_evaluation_scope_get(p_id,p_age)->'source';
  select groups into cfg from private.kha_jersey_groups where tryout_id=p_id and age=p_age;
  if cfg is null then raise exception 'Assign jerseys first'; end if;
  loop
    select n,count(a.player_id) into hi,hi_count
    from generate_series(1,jsonb_array_length(cfg)) n
    left join private.kha_jersey_assignments a on a.tryout_id=p_id and a.age=p_age and a.group_no=n
      and exists(select 1 from jsonb_array_elements(src->'players') p where p->>'id'=a.player_id::text
        and p->>'position'='Goalie' and coalesce((p->>'active')::boolean,true))
    group by n order by count(a.player_id) desc,n limit 1;
    select n,count(a.player_id) into lo,lo_count
    from generate_series(1,jsonb_array_length(cfg)) n
    left join private.kha_jersey_assignments a on a.tryout_id=p_id and a.age=p_age and a.group_no=n
      and exists(select 1 from jsonb_array_elements(src->'players') p where p->>'id'=a.player_id::text
        and p->>'position'='Goalie' and coalesce((p->>'active')::boolean,true))
    group by n order by count(a.player_id),n limit 1;
    exit when hi_count-lo_count<=1;
    select a.player_id,a.number into goalie,old_number from private.kha_jersey_assignments a
      join jsonb_array_elements(src->'players') p on p->>'id'=a.player_id::text
      where a.tryout_id=p_id and a.age=p_age and a.group_no=hi and p->>'position'='Goalie'
        and coalesce((p->>'active')::boolean,true) order by gen_random_uuid() limit 1;
    select n into target_number from generate_series(1,(cfg->(lo-1)->>'capacity')::integer) n
      where not exists(select 1 from private.kha_jersey_assignments a
        where a.tryout_id=p_id and a.age=p_age and a.group_no=lo and a.number=n)
      order by gen_random_uuid() limit 1;
    skater:=null;
    if target_number is null then
      select a.player_id,a.number into skater,target_number from private.kha_jersey_assignments a
        join jsonb_array_elements(src->'players') p on p->>'id'=a.player_id::text
        where a.tryout_id=p_id and a.age=p_age and a.group_no=lo and p->>'position'<>'Goalie'
          and coalesce((p->>'active')::boolean,true) order by gen_random_uuid() limit 1;
      if skater is null then raise exception 'Group capacities prevent an even goalie distribution'; end if;
    end if;
    delete from private.kha_jersey_assignments where tryout_id=p_id and age=p_age
      and player_id in (goalie,skater);
    insert into private.kha_jersey_assignments values(p_id,p_age,goalie,lo,target_number);
    if skater is not null then
      insert into private.kha_jersey_assignments values(p_id,p_age,skater,hi,old_number);
    end if;
    moved:=moved+1;
  end loop;
  return jsonb_build_object('moved',moved);
end $$;
revoke all on function public.kha_academy_jersey_balance_goalies(uuid,text) from public,anon;
grant execute on function public.kha_academy_jersey_balance_goalies(uuid,text) to authenticated;
commit;
