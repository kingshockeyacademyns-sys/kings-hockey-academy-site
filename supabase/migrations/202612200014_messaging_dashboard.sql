begin;

create table private.kha_message_scope_settings (
  team_slug text not null, age_group text not null, paused boolean not null default false,
  primary key(team_slug,age_group)
);
create table private.kha_message_admin_activity (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null, team_slug text, age_group text, created_at timestamptz not null default now()
);
alter table private.kha_message_threads add column locked_at timestamptz;
alter table private.kha_message_scope_settings enable row level security;
alter table private.kha_message_admin_activity enable row level security;
revoke all on private.kha_message_scope_settings,private.kha_message_admin_activity from public,anon,authenticated;

create function private.kha_message_admin_check() returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(),false) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
end;
$$;
create function private.kha_message_valid_scope(p_team text,p_age text) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(p_team in ('nova-scotia-kings','nova-scotia-vipers','quebec-predators','montreal-sentinels')
    and p_age in ('U9','U11','U13','U15'),false);
$$;
create function private.kha_message_admin_log(p_action text,p_team text,p_age text) returns void
language sql security definer set search_path='' as $$
  insert into private.kha_message_admin_activity(actor_id,action,team_slug,age_group)
    values(auth.uid(),p_action,p_team,p_age);
$$;

-- Enforce pauses and group locks for every sending route.
create function private.kha_message_send_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare t private.kha_message_threads;
begin
  select * into t from private.kha_message_threads where id=new.thread_id;
  if not private.kha_message_enabled() or exists(select 1 from private.kha_message_scope_settings
    where team_slug=t.team_slug and age_group=t.age_group and paused) then
    raise exception 'Messaging is paused for this team and age group' using errcode='42501';
  end if;
  if t.locked_at is not null then raise exception 'This group chat is locked' using errcode='42501'; end if;
  return new;
end;
$$;
create trigger kha_message_send_guard before insert on private.kha_messages
  for each row execute function private.kha_message_send_guard();

create or replace function public.kha_messaging_set_enabled(p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform private.kha_message_admin_check();
  if p_enabled is null then raise exception 'Invalid setting'; end if;
  update private.kha_messaging_settings set enabled=p_enabled,updated_by=auth.uid(),updated_at=now() where singleton;
  perform private.kha_message_admin_log(case when p_enabled then 'Messaging enabled' else 'Messaging paused' end,null,null);
end;
$$;
create or replace function public.kha_message_resolve(p_report uuid,p_hide boolean) returns void
language plpgsql security definer set search_path='' as $$
declare msg uuid; team text; age text;
begin
  perform private.kha_message_admin_check();
  select r.message_id,t.team_slug,t.age_group into msg,team,age
    from private.kha_message_reports r join private.kha_messages m on m.id=r.message_id
    join private.kha_message_threads t on t.id=m.thread_id where r.id=p_report and r.resolved_at is null
    for update of r;
  if msg is null then raise exception 'Report unavailable' using errcode='22023'; end if;
  if p_hide then update private.kha_messages set hidden_at=coalesce(hidden_at,now()) where id=msg; end if;
  update private.kha_message_reports set resolved_at=now(),resolved_by=auth.uid() where id=p_report;
  perform private.kha_message_admin_log(case when p_hide then 'Message hidden' else 'Report resolved' end,team,age);
end;
$$;
create function public.kha_message_admin_scope_pause(p_team text,p_age text,p_paused boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform private.kha_message_admin_check();
  if not private.kha_message_valid_scope(p_team,coalesce(p_age,'U9')) or p_paused is null then raise exception 'Invalid scope'; end if;
  insert into private.kha_message_scope_settings(team_slug,age_group,paused)
    select p_team,g,p_paused from unnest(case when p_age is null then array['U9','U11','U13','U15'] else array[p_age] end) g
    on conflict(team_slug,age_group) do update set paused=excluded.paused;
  perform private.kha_message_admin_log(case when p_paused then 'Team messaging paused' else 'Team messaging resumed' end,p_team,p_age);
end;
$$;
create function public.kha_message_admin_lock(p_thread uuid,p_locked boolean) returns void
language plpgsql security definer set search_path='' as $$
declare team text; age text;
begin
  perform private.kha_message_admin_check();
  if p_locked is null then raise exception 'Invalid setting'; end if;
  update private.kha_message_threads set locked_at=case when p_locked then now() else null end
    where id=p_thread and kind='discussion' returning team_slug,age_group into team,age;
  if not found then raise exception 'Group chat unavailable'; end if;
  perform private.kha_message_admin_log(case when p_locked then 'Group chat locked' else 'Group chat unlocked' end,team,age);
end;
$$;
create function public.kha_message_admin_announce(p_team text,p_age text,p_subject text,p_body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  perform private.kha_message_admin_check();
  if not private.kha_message_valid_scope(p_team,p_age) or p_subject is null
    or char_length(btrim(p_subject)) not between 1 and 160 or p_body is null
    or char_length(btrim(p_body)) not between 1 and 4000 then raise exception 'Invalid announcement'; end if;
  insert into private.kha_message_threads(kind,team_slug,age_group,subject,created_by)
    values('announcement',p_team,p_age,btrim(p_subject),auth.uid()) returning id into result;
  insert into private.kha_messages(thread_id,author_id,body) values(result,auth.uid(),btrim(p_body));
  perform private.kha_message_admin_log('Team announcement sent',p_team,p_age);
  return result;
end;
$$;
create function public.kha_message_admin_announce_many(p_teams text[],p_ages text[],p_subject text,p_body text) returns integer
language plpgsql security definer set search_path='' as $$
declare team text; age text; sent integer:=0;
begin
  perform private.kha_message_admin_check();
  if coalesce(cardinality(p_teams),0) not between 1 and 4 or coalesce(cardinality(p_ages),0) not between 1 and 4 then
    raise exception 'Choose at least one team and age group';
  end if;
  for team in select distinct unnest(p_teams) loop
    for age in select distinct unnest(p_ages) loop
      perform public.kha_message_admin_announce(team,age,p_subject,p_body);
      sent:=sent+1;
    end loop;
  end loop;
  return sent;
end;
$$;
create function public.kha_message_admin_dashboard(p_team text default null,p_age text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_admin_check();
  return jsonb_build_object(
    'enabled',private.kha_message_enabled(),
    'group_count',(select count(*) from private.kha_message_threads where kind='discussion'
      and (p_team is null or team_slug=p_team) and (p_age is null or age_group=p_age)),
    'announcement_count',(select count(*) from private.kha_message_threads where kind='announcement'
      and (p_team is null or team_slug=p_team) and (p_age is null or age_group=p_age)),
    'report_count',(select count(*) from private.kha_message_reports r join private.kha_messages m on m.id=r.message_id
      join private.kha_message_threads t on t.id=m.thread_id where r.resolved_at is null
      and (p_team is null or t.team_slug=p_team) and (p_age is null or t.age_group=p_age)),
    'groups',coalesce((select jsonb_agg(to_jsonb(x) order by x.updated_at desc) from (
      select id,subject,kind,team_slug,age_group,updated_at,locked_at from private.kha_message_threads
      where kind in ('discussion','announcement') and (p_team is null or team_slug=p_team)
        and (p_age is null or age_group=p_age) order by updated_at desc limit 200
    ) x),'[]'::jsonb),
    'paused',coalesce((select jsonb_agg(to_jsonb(s)) from private.kha_message_scope_settings s
      where s.paused and (p_team is null or s.team_slug=p_team) and (p_age is null or s.age_group=p_age)),'[]'::jsonb),
    'activity',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
      select a.action,a.team_slug,a.age_group,a.created_at,private.kha_message_display_name(a.actor_id) as actor
      from private.kha_message_admin_activity a where (p_team is null or a.team_slug=p_team)
        and (p_age is null or a.age_group=p_age) order by a.created_at desc limit 100
    ) x),'[]'::jsonb));
end;
$$;
create function public.kha_message_admin_group_read(p_thread uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_admin_check();
  if not exists(select 1 from private.kha_message_threads where id=p_thread and kind in ('discussion','announcement')) then
    raise exception 'Group conversation unavailable' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at) from (
    select m.created_at,private.kha_message_display_name(m.author_id) as author,
      case when m.hidden_at is null then m.body else '[Message removed]' end as body
    from private.kha_messages m where m.thread_id=p_thread order by m.created_at desc,m.id desc limit 100
  ) x),'[]'::jsonb);
end;
$$;

-- Keep existing inbox behavior while exposing the group lock to participants.
alter function public.kha_message_threads() rename to kha_message_threads_base;
revoke all on function public.kha_message_threads_base() from public,anon,authenticated;
create function public.kha_message_threads() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare items jsonb;
begin
  items:=public.kha_message_threads_base();
  return coalesce((select jsonb_agg(x.value || jsonb_build_object('locked',t.locked_at is not null,
    'can_post',coalesce((x.value->>'can_post')::boolean,false) and t.locked_at is null) order by x.n)
    from jsonb_array_elements(items) with ordinality x(value,n)
    join private.kha_message_threads t on t.id=(x.value->>'id')::uuid), '[]'::jsonb);
end;
$$;

revoke all on function private.kha_message_admin_check(),private.kha_message_valid_scope(text,text),
  private.kha_message_admin_log(text,text,text),private.kha_message_send_guard() from public,anon,authenticated;
revoke all on function public.kha_message_admin_scope_pause(text,text,boolean),public.kha_message_admin_lock(uuid,boolean),
  public.kha_message_admin_announce(text,text,text,text),public.kha_message_admin_announce_many(text[],text[],text,text),public.kha_message_admin_dashboard(text,text),
  public.kha_message_admin_group_read(uuid),public.kha_message_threads() from public,anon;
grant execute on function public.kha_message_admin_scope_pause(text,text,boolean),public.kha_message_admin_lock(uuid,boolean),
  public.kha_message_admin_announce(text,text,text,text),public.kha_message_admin_announce_many(text[],text[],text,text),public.kha_message_admin_dashboard(text,text),
  public.kha_message_admin_group_read(uuid),public.kha_message_threads() to authenticated;
commit;
