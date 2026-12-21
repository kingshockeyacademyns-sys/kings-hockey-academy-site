-- Private evaluation preview. Public registrations and schedules remain unchanged.
create table if not exists private.kha_lab_linked_players (
  tryout_id uuid not null, submission_id uuid not null,
  player_id uuid not null default gen_random_uuid(), number text not null,
  primary key(tryout_id,submission_id), unique(tryout_id,number), unique(player_id)
);
create table if not exists private.kha_lab_linked_sessions (
  tryout_id uuid not null, fingerprint text not null,
  session_id uuid not null default gen_random_uuid(),
  primary key(tryout_id,fingerprint), unique(session_id)
);
create table if not exists private.kha_lab_linked_evaluations (
  tryout_id uuid primary key, event jsonb not null, revision bigint not null default 1,
  updated_at timestamptz not null default now(), updated_by uuid
);
alter table private.kha_lab_linked_players enable row level security;
alter table private.kha_lab_linked_sessions enable row level security;
alter table private.kha_lab_linked_evaluations enable row level security;
revoke all on private.kha_lab_linked_players, private.kha_lab_linked_sessions,
  private.kha_lab_linked_evaluations from public,anon,authenticated,service_role;

create or replace function public.kha_lab_linked_list()
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(),false) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.title,
    'age',coalesce(t.age_groups[1],''),'published',t.is_published) order by t.created_at desc)
    from public.tryout_opportunities t),'[]'::jsonb);
end $$;

create or replace function public.kha_lab_linked_get(p_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
declare t public.tryout_opportunities%rowtype; rec record; n integer; bytes bytea; fp text;
  players jsonb; sessions jsonb; saved jsonb; rev bigint;
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(),false) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select * into t from public.tryout_opportunities where id=p_id;
  if not found then raise exception 'Tryout not found'; end if;
  for rec in
    with recursive chain(start_id,id,depth) as (
      select id,id,0 from public.tryout_submissions where tryout_id=p_id
      union all
      select c.start_id,r.original_id::uuid,c.depth+1 from chain c
      join private.kha_registration_replacements r on r.kind='tryout' and r.replacement_id=c.id::text
      where c.depth<32
    ) select distinct on(start_id) id as root_id from chain order by start_id,depth desc
  loop
    if not exists(select 1 from private.kha_lab_linked_players where tryout_id=p_id and submission_id=rec.root_id) then
      loop
        bytes:=decode(substr(replace(gen_random_uuid()::text,'-',''),1,6),'hex');
        n:=get_byte(bytes,0)*65536+get_byte(bytes,1)*256+get_byte(bytes,2);
        if n>=16200000 then continue; end if;
        begin
          insert into private.kha_lab_linked_players(tryout_id,submission_id,number)
            values(p_id,rec.root_id,(100000+n%900000)::text);
          exit;
        exception when unique_violation then null;
        end;
      end loop;
    end if;
  end loop;
  for rec in select * from public.tryout_sessions where tryout_id=p_id and not is_cancelled loop
    fp:=md5(jsonb_build_array(rec.session_number,rec.session_title,rec.session_date,rec.start_time,rec.end_time,rec.location)::text);
    insert into private.kha_lab_linked_sessions(tryout_id,fingerprint) values(p_id,fp)
      on conflict(tryout_id,fingerprint) do nothing;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.player_id,'number',m.number,
    'position',case when lower(btrim(coalesce(r.player_details->>'position',''))) ~ '(^g$|goal(ie|keeper|tender)|netminder)' then 'Goalie' else 'Skater' end,
    'active',coalesce(r.registration_status='active',false)) order by m.number),'[]'::jsonb)
    into players from private.kha_lab_linked_players m left join lateral (
      with recursive descendants(id,depth) as (
        select m.submission_id,0
        union all
        select x.replacement_id::uuid,d.depth+1 from descendants d
        join private.kha_registration_replacements x on x.kind='tryout' and x.original_id=d.id::text
        where d.depth<32
      )
      select r.* from descendants d join public.tryout_submissions r on r.id=d.id and r.tryout_id=m.tryout_id
      order by (r.registration_status='active') desc,d.depth desc limit 1
    ) r on true where m.tryout_id=p_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.session_id,'name',s.session_title,
    'date',s.session_date,'start',s.start_time,'end',s.end_time,'location',s.location)
    order by s.session_number),'[]'::jsonb) into sessions
    from public.tryout_sessions s join private.kha_lab_linked_sessions m on m.tryout_id=s.tryout_id
      and m.fingerprint=md5(jsonb_build_array(s.session_number,s.session_title,s.session_date,s.start_time,s.end_time,s.location)::text)
    where s.tryout_id=p_id and not s.is_cancelled;
  select event,revision into saved,rev from private.kha_lab_linked_evaluations where tryout_id=p_id;
  return jsonb_build_object('revision',coalesce(rev,0),'saved',saved,
    'source',jsonb_build_object('id',t.id,'name',t.title,'age',coalesce(t.age_groups[1],''),
      'players',players,'sessions',sessions));
end $$;

create or replace function public.kha_lab_linked_save(p_id uuid,p_event jsonb,p_revision bigint)
returns bigint language plpgsql security definer set search_path=pg_catalog,private as $$
declare rev bigint;
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(),false) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if not exists(select 1 from public.tryout_opportunities where id=p_id)
    or p_event->>'id' is distinct from p_id::text or jsonb_typeof(p_event) is distinct from 'object'
    or octet_length(p_event::text)>8000000 or p_revision is null or p_revision<0 then
    raise exception 'Invalid linked workspace';
  end if;
  if p_revision=0 then
    insert into private.kha_lab_linked_evaluations(tryout_id,event,revision,updated_by)
      values(p_id,p_event,1,auth.uid()) on conflict(tryout_id) do nothing returning revision into rev;
  else
    update private.kha_lab_linked_evaluations set event=p_event,revision=revision+1,
      updated_at=now(),updated_by=auth.uid() where tryout_id=p_id and revision=p_revision returning revision into rev;
  end if;
  if rev is null then raise exception 'Workspace changed in another session' using errcode='40001'; end if;
  return rev;
end $$;
revoke all on function public.kha_lab_linked_list(),public.kha_lab_linked_get(uuid),
  public.kha_lab_linked_save(uuid,jsonb,bigint) from public,anon;
grant execute on function public.kha_lab_linked_list(),public.kha_lab_linked_get(uuid),
  public.kha_lab_linked_save(uuid,jsonb,bigint) to authenticated;

create or replace function public.kha_lab_linked_identity(p_id uuid,p_number text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
declare result jsonb;
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(),false) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  with recursive descendants(id,depth) as (
    select submission_id,0 from private.kha_lab_linked_players where tryout_id=p_id and number=p_number
    union all
    select x.replacement_id::uuid,d.depth+1 from descendants d
    join private.kha_registration_replacements x on x.kind='tryout' and x.original_id=d.id::text
    where d.depth<32
  )
  select jsonb_build_object('name',concat_ws(' ',r.player_first,r.player_last),'status',r.registration_status)
    into result from descendants d join public.tryout_submissions r on r.id=d.id and r.tryout_id=p_id
    order by (r.registration_status='active') desc,d.depth desc limit 1;
  return result;
end $$;
revoke all on function public.kha_lab_linked_identity(uuid,text) from public,anon;
grant execute on function public.kha_lab_linked_identity(uuid,text) to authenticated;
