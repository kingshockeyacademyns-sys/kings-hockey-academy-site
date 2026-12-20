begin;

-- Conversations are private. All access is checked against current assignments
-- on every RPC; no client receives direct table privileges.
create table private.kha_messaging_settings (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into private.kha_messaging_settings(singleton,enabled) values(true,true);
create table private.kha_message_threads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check(kind in ('announcement','family','staff')),
  team_slug text not null check(team_slug in ('nova-scotia-kings','nova-scotia-vipers','quebec-predators','montreal-sentinels')),
  age_group text not null check(age_group in ('U9','U11','U13','U15')),
  family_id uuid references auth.users(id) on delete cascade,
  subject text not null check(char_length(btrim(subject)) between 1 and 160),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check((kind='family')=(family_id is not null))
);
create unique index kha_message_family_thread_key on private.kha_message_threads(team_slug,age_group,family_id) where kind='family';
create index kha_message_thread_scope_idx on private.kha_message_threads(team_slug,age_group,updated_at desc);
create table private.kha_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references private.kha_message_threads(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body text not null check(char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  hidden_at timestamptz
);
create index kha_messages_thread_idx on private.kha_messages(thread_id,created_at desc,id desc);
create index kha_messages_author_idx on private.kha_messages(author_id,created_at desc);
create table private.kha_message_reads (
  thread_id uuid not null references private.kha_message_threads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null,
  primary key(thread_id,user_id)
);
create table private.kha_message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references private.kha_messages(id) on delete cascade,
  reporter_id uuid references auth.users(id) on delete set null,
  reason text not null check(char_length(btrim(reason)) between 1 and 1000),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  unique(message_id,reporter_id)
);
alter table private.kha_messaging_settings enable row level security;
alter table private.kha_message_threads enable row level security;
alter table private.kha_messages enable row level security;
alter table private.kha_message_reads enable row level security;
alter table private.kha_message_reports enable row level security;
revoke all on private.kha_messaging_settings,private.kha_message_threads,private.kha_messages,
  private.kha_message_reads,private.kha_message_reports from public,anon,authenticated;

create function private.kha_message_enabled() returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select enabled from private.kha_messaging_settings where singleton),false);
$$;
create function private.kha_message_staff(p_user uuid,p_team text,p_age text) returns boolean
language sql stable security definer set search_path='' as $$
  select p_user is not null and exists(select 1 from public.team_staff_memberships m
    where m.user_id=p_user and m.is_active and m.team_slug=p_team
      and (m.age_group is null or m.age_group=p_age));
$$;
create function private.kha_message_family(p_user uuid,p_team text,p_age text) returns boolean
language sql stable security definer set search_path='' as $$
  select p_user is not null and exists(select 1 from public.team_age_group_access a
    where a.parent_id=p_user and a.player_id is not null and a.team_slug=p_team and a.age_group=p_age);
$$;
create function private.kha_message_visible(p_thread uuid,p_user uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select p_user is not null and exists(select 1 from private.kha_message_threads t where t.id=p_thread and
    ((private.kha_message_staff(p_user,t.team_slug,t.age_group) and
        (t.kind<>'family' or private.kha_message_family(t.family_id,t.team_slug,t.age_group)))
      or (t.kind='announcement' and private.kha_message_family(p_user,t.team_slug,t.age_group))
      or (t.kind='family' and t.family_id=p_user and private.kha_message_family(p_user,t.team_slug,t.age_group))));
$$;
create function private.kha_message_check() returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not private.kha_message_enabled() then
    raise exception 'Messaging unavailable' using errcode='42501';
  end if;
end;
$$;
revoke all on function private.kha_message_enabled(),private.kha_message_staff(uuid,text,text),
  private.kha_message_family(uuid,text,text),private.kha_message_visible(uuid,uuid),private.kha_message_check()
  from public,anon,authenticated;

create function public.kha_messaging_access() returns jsonb
language sql stable security definer set search_path='' as $$
  with scopes as (
    select distinct a.team_slug,a.age_group,'family'::text as role
    from public.team_age_group_access a where a.parent_id=auth.uid() and a.player_id is not null
    union
    select distinct m.team_slug,g.age_group,'staff'::text
    from public.team_staff_memberships m cross join (values ('U9'),('U11'),('U13'),('U15')) g(age_group)
    where m.user_id=auth.uid() and m.is_active and (m.age_group is null or m.age_group=g.age_group)
  )
  select jsonb_build_object('enabled',private.kha_message_enabled(),
    'is_admin',coalesce(private.kha_can_use_admin_notes(),false),
    'scopes',coalesce((select jsonb_agg(to_jsonb(s) order by s.team_slug,s.age_group,s.role) from scopes s),'[]'::jsonb));
$$;
create function public.kha_messaging_set_enabled(p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not coalesce(private.kha_can_use_admin_notes(),false) or p_enabled is null then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  update private.kha_messaging_settings set enabled=p_enabled,updated_by=auth.uid(),updated_at=now() where singleton;
end;
$$;

create function public.kha_message_families(p_team text,p_age text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  if not private.kha_message_staff(auth.uid(),p_team,p_age) then
    raise exception 'Staff assignment required' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',f.parent_id,'name',
      coalesce(nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),''),'Family '||left(f.parent_id::text,8))) order by f.parent_id)
    from (select distinct parent_id from public.team_age_group_access
      where team_slug=p_team and age_group=p_age and player_id is not null) f
    left join public.parent_profiles p on p.user_id=f.parent_id),'[]'::jsonb);
end;
$$;
create function public.kha_message_threads() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.updated_at desc) from (
    select t.id,t.kind,t.team_slug,t.age_group,t.subject,t.updated_at,
      private.kha_message_staff(auth.uid(),t.team_slug,t.age_group) as can_reply,
      (t.kind='family') or (t.kind='staff' and private.kha_message_staff(auth.uid(),t.team_slug,t.age_group))
        or private.kha_message_staff(auth.uid(),t.team_slug,t.age_group) as can_post,
      exists(select 1 from private.kha_messages m where m.thread_id=t.id and m.hidden_at is null
        and m.author_id is distinct from auth.uid() and m.created_at>coalesce(r.read_at,'-infinity'::timestamptz)) as unread
    from private.kha_message_threads t left join private.kha_message_reads r
      on r.thread_id=t.id and r.user_id=auth.uid()
    where private.kha_message_visible(t.id,auth.uid())
  ) x),'[]'::jsonb);
end;
$$;
create function public.kha_message_read(p_thread uuid,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  if not private.kha_message_visible(p_thread,auth.uid()) then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (
    select m.id,m.author_id=auth.uid() as mine,m.created_at,
      case when m.hidden_at is null then m.body else '[Message removed by an administrator]' end as body,
      coalesce(nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),''),'Participant') as author
    from private.kha_messages m left join public.parent_profiles p on p.user_id=m.author_id
    where m.thread_id=p_thread and (p_before is null or (m.created_at,m.id)<(p_before,coalesce(p_before_id,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    order by m.created_at desc,m.id desc limit 100
  ) x),'[]'::jsonb);
end;
$$;
create function public.kha_message_mark_read(p_thread uuid,p_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  if not private.kha_message_visible(p_thread,auth.uid()) then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  insert into private.kha_message_reads(thread_id,user_id,read_at) values(p_thread,auth.uid(),least(coalesce(p_at,now()),now()))
  on conflict(thread_id,user_id) do update set read_at=greatest(private.kha_message_reads.read_at,excluded.read_at);
end;
$$;
create function private.kha_message_insert(p_thread uuid,p_body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if p_body is null or char_length(btrim(p_body)) not between 1 and 4000 then raise exception 'Invalid message' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if (select count(*) from private.kha_messages where author_id=auth.uid() and created_at>now()-interval '1 minute')>=12 then
    raise exception 'Please wait before sending more messages' using errcode='P0001';
  end if;
  insert into private.kha_messages(thread_id,author_id,body) values(p_thread,auth.uid(),btrim(p_body)) returning id into result;
  update private.kha_message_threads set updated_at=now() where id=p_thread;
  return result;
end;
$$;
revoke all on function private.kha_message_insert(uuid,text) from public,anon,authenticated;

create function public.kha_message_start(p_kind text,p_team text,p_age text,p_subject text,p_body text,p_family uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; family_user uuid; staff boolean;
begin
  perform private.kha_message_check();
  staff:=private.kha_message_staff(auth.uid(),p_team,p_age);
  if p_kind is null or p_kind not in ('announcement','family','staff') or p_age is null or p_age not in ('U9','U11','U13','U15')
    or p_team is null or p_team not in ('nova-scotia-kings','nova-scotia-vipers','quebec-predators','montreal-sentinels')
    or p_subject is null or char_length(btrim(p_subject)) not between 1 and 160 then
    raise exception 'Invalid conversation details' using errcode='22023';
  end if;
  if p_kind='family' then
    family_user:=case when staff and p_family is not null then p_family else auth.uid() end;
    if family_user is null or not private.kha_message_family(family_user,p_team,p_age) then
      raise exception 'Assigned family required' using errcode='42501';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(p_team||':'||p_age||':'||family_user::text,1));
    select id into result from private.kha_message_threads where kind='family' and team_slug=p_team and age_group=p_age and family_id=family_user;
  elsif not staff then
    raise exception 'Staff assignment required' using errcode='42501';
  end if;
  if result is null then
    insert into private.kha_message_threads(kind,team_slug,age_group,family_id,subject,created_by)
      values(p_kind,p_team,p_age,family_user,btrim(p_subject),auth.uid()) returning id into result;
  end if;
  perform private.kha_message_insert(result,p_body);
  return result;
end;
$$;
create function public.kha_message_reply(p_thread uuid,p_body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare t private.kha_message_threads;
begin
  perform private.kha_message_check();
  select * into t from private.kha_message_threads where id=p_thread;
  if not found or not private.kha_message_visible(p_thread,auth.uid())
    or (t.kind<>'family' and not private.kha_message_staff(auth.uid(),t.team_slug,t.age_group)) then
    raise exception 'Conversation unavailable' using errcode='42501';
  end if;
  return private.kha_message_insert(p_thread,p_body);
end;
$$;
create function public.kha_message_report(p_message uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare thread uuid;
begin
  perform private.kha_message_check();
  select thread_id into thread from private.kha_messages where id=p_message;
  if thread is null or not private.kha_message_visible(thread,auth.uid()) then raise exception 'Message unavailable' using errcode='42501'; end if;
  insert into private.kha_message_reports(message_id,reporter_id,reason) values(p_message,auth.uid(),btrim(p_reason))
    on conflict(message_id,reporter_id) do nothing;
end;
$$;
create function public.kha_message_reports() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not coalesce(private.kha_can_use_admin_notes(),false) then raise exception 'Administrator access required' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
    select r.id,r.reason,r.created_at,r.resolved_at,m.body,m.hidden_at,t.team_slug,t.age_group,t.subject
    from private.kha_message_reports r join private.kha_messages m on m.id=r.message_id
      join private.kha_message_threads t on t.id=m.thread_id where r.resolved_at is null
  ) x),'[]'::jsonb);
end;
$$;
create function public.kha_message_resolve(p_report uuid,p_hide boolean) returns void
language plpgsql security definer set search_path='' as $$
declare msg uuid;
begin
  if not coalesce(private.kha_can_use_admin_notes(),false) then raise exception 'Administrator access required' using errcode='42501'; end if;
  select message_id into msg from private.kha_message_reports where id=p_report and resolved_at is null for update;
  if msg is null then raise exception 'Report unavailable' using errcode='22023'; end if;
  if p_hide then update private.kha_messages set hidden_at=coalesce(hidden_at,now()) where id=msg; end if;
  update private.kha_message_reports set resolved_at=now(),resolved_by=auth.uid() where id=p_report;
end;
$$;
revoke all on function public.kha_messaging_access(),public.kha_messaging_set_enabled(boolean),
  public.kha_message_families(text,text),public.kha_message_threads(),public.kha_message_read(uuid,timestamptz,uuid),
  public.kha_message_mark_read(uuid,timestamptz),public.kha_message_start(text,text,text,text,text,uuid),
  public.kha_message_reply(uuid,text),public.kha_message_report(uuid,text),public.kha_message_reports(),
  public.kha_message_resolve(uuid,boolean) from public,anon;
grant execute on function public.kha_messaging_access(),public.kha_messaging_set_enabled(boolean),
  public.kha_message_families(text,text),public.kha_message_threads(),public.kha_message_read(uuid,timestamptz,uuid),
  public.kha_message_mark_read(uuid,timestamptz),public.kha_message_start(text,text,text,text,text,uuid),
  public.kha_message_reply(uuid,text),public.kha_message_report(uuid,text),public.kha_message_reports(),
  public.kha_message_resolve(uuid,boolean) to authenticated;
commit;
