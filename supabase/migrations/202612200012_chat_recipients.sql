begin;
alter table private.kha_message_threads
  drop constraint kha_message_threads_kind_check,
  add constraint kha_message_threads_kind_check check (kind in ('announcement','family','staff','peer','discussion','direct')),
  add column direct_key text,
  add constraint kha_message_threads_direct_check check ((kind='direct')=(direct_key is not null));
create unique index kha_message_direct_key on private.kha_message_threads(team_slug,age_group,direct_key)
  where kind='direct';

create table private.kha_message_direct_members (
  thread_id uuid not null references private.kha_message_threads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key(thread_id,user_id)
);
alter table private.kha_message_direct_members enable row level security;
revoke all on private.kha_message_direct_members from public,anon,authenticated;

create function private.kha_message_member(p_user uuid,p_team text,p_age text) returns boolean
language sql stable security definer set search_path='' as $$
  select private.kha_message_family(p_user,p_team,p_age) or private.kha_message_staff(p_user,p_team,p_age);
$$;

create function private.kha_message_person_label(p_user uuid,p_team text,p_age text) returns text
language sql stable security definer set search_path='' as $$
  select private.kha_message_display_name(p_user) ||
    coalesce(' · Player: ' || (select string_agg(distinct c.first_name,', ' order by c.first_name)
      from public.team_age_group_access a join public.parent_children c on c.id=a.player_id and c.parent_id=a.parent_id
      where a.parent_id=p_user and a.team_slug=p_team and a.age_group=p_age),'');
$$;

create function public.kha_message_people(p_team text,p_age text) returns jsonb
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
      where m.team_slug=p_team and m.is_active and (m.age_group is null or m.age_group=p_age)) u
    where u.id<>auth.uid()),'[]'::jsonb);
end;
$$;

create function public.kha_message_start_direct(p_team text,p_age text,p_recipients uuid[],p_subject text,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
declare members uuid[]; k text; result uuid;
begin
  perform private.kha_message_check();
  if not private.kha_message_member(auth.uid(),p_team,p_age)
    or p_recipients is null or cardinality(p_recipients)=0
    or exists(select 1 from unnest(p_recipients) u where u is null or u=auth.uid()
      or not private.kha_message_member(u,p_team,p_age)) then
    raise exception 'Select current team members' using errcode='42501';
  end if;
  if p_subject is null or char_length(btrim(p_subject)) not between 1 and 160 then
    raise exception 'Invalid subject' using errcode='22023';
  end if;
  select array_agg(u order by u) into members from (select distinct unnest(p_recipients || auth.uid()) as u) s;
  k:=md5(array_to_string(members,','));
  perform pg_advisory_xact_lock(hashtextextended(p_team||':'||p_age||':'||k,2));
  select id into result from private.kha_message_threads
    where kind='direct' and team_slug=p_team and age_group=p_age and direct_key=k;
  if result is null then
    insert into private.kha_message_threads(kind,team_slug,age_group,direct_key,subject,created_by)
      values('direct',p_team,p_age,k,btrim(p_subject),auth.uid()) returning id into result;
    insert into private.kha_message_direct_members(thread_id,user_id) select result,unnest(members);
  end if;
  perform private.kha_message_insert(result,p_body);
  return result;
end;
$$;

create function public.kha_message_group_thread(p_team text,p_age text) returns uuid
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  if not private.kha_message_member(auth.uid(),p_team,p_age) then
    raise exception 'Team assignment required' using errcode='42501';
  end if;
  return (select id from private.kha_message_threads where kind='discussion'
    and team_slug=p_team and age_group=p_age order by created_at desc,id desc limit 1);
end;
$$;

create function public.kha_message_group_send(p_team text,p_age text,p_body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  perform private.kha_message_check();
  if not private.kha_message_staff(auth.uid(),p_team,p_age) then
    raise exception 'Staff assignment required' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_team||':'||p_age,3));
  result:=public.kha_message_group_thread(p_team,p_age);
  if result is null then
    return public.kha_message_start('discussion',p_team,p_age,'Team group chat',p_body,null);
  end if;
  perform private.kha_message_insert(result,p_body);
  return result;
end;
$$;

create or replace function private.kha_message_visible(p_thread uuid,p_user uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select p_user is not null and exists(select 1 from private.kha_message_threads t where t.id=p_thread and (
    (t.kind not in ('peer','direct') and private.kha_message_staff(p_user,t.team_slug,t.age_group)
      and (t.kind<>'family' or private.kha_message_family(t.family_id,t.team_slug,t.age_group)))
    or (t.kind in ('announcement','discussion') and private.kha_message_family(p_user,t.team_slug,t.age_group))
    or (t.kind='family' and t.family_id=p_user and private.kha_message_family(p_user,t.team_slug,t.age_group))
    or (t.kind='direct' and private.kha_message_member(p_user,t.team_slug,t.age_group)
      and exists(select 1 from private.kha_message_direct_members d where d.thread_id=t.id and d.user_id=p_user))
    or (t.kind='peer' and p_user in (t.peer_low_id,t.peer_high_id)
      and private.kha_message_family(t.peer_low_id,t.team_slug,t.age_group)
      and private.kha_message_family(t.peer_high_id,t.team_slug,t.age_group))
  ));
$$;

create or replace function public.kha_message_reply(p_thread uuid,p_body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare t private.kha_message_threads;
begin
  perform private.kha_message_check();
  select * into t from private.kha_message_threads where id=p_thread;
  if not found or not private.kha_message_visible(p_thread,auth.uid())
    or (t.kind not in ('family','peer','discussion','direct') and not private.kha_message_staff(auth.uid(),t.team_slug,t.age_group)) then
    raise exception 'Conversation unavailable' using errcode='42501';
  end if;
  return private.kha_message_insert(p_thread,p_body);
end;
$$;

create or replace function public.kha_message_threads() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.updated_at desc) from (
    select t.id,t.kind,t.team_slug,t.age_group,t.subject,t.updated_at,
      case when t.kind='family' and private.kha_message_staff(auth.uid(),t.team_slug,t.age_group)
        then private.kha_message_display_name(t.family_id) else null end as family_name,
      case when t.kind='family' and private.kha_message_staff(auth.uid(),t.team_slug,t.age_group)
        then (select u.email from auth.users u where u.id=t.family_id) else null end as family_email,
      case when t.kind='peer' then private.kha_message_display_name(
        case when t.peer_low_id=auth.uid() then t.peer_high_id else t.peer_low_id end) else null end as peer_name,
      case when t.kind='peer' then upper(left(md5((
        case when t.peer_low_id=auth.uid() then t.peer_high_id else t.peer_low_id end)::text),8)) else null end as peer_code,
      case when t.kind='direct' then (select coalesce(jsonb_agg(
        private.kha_message_person_label(d.user_id,t.team_slug,t.age_group)
        order by private.kha_message_person_label(d.user_id,t.team_slug,t.age_group)),'[]'::jsonb)
        from private.kha_message_direct_members d where d.thread_id=t.id and d.user_id<>auth.uid()
          and private.kha_message_member(d.user_id,t.team_slug,t.age_group)) else null end as direct_people,
      (t.kind in ('peer','discussion','direct') or private.kha_message_staff(auth.uid(),t.team_slug,t.age_group)) as can_reply,
      (t.kind in ('family','peer','discussion','direct')) or private.kha_message_staff(auth.uid(),t.team_slug,t.age_group) as can_post,
      exists(select 1 from private.kha_messages m where m.thread_id=t.id and m.hidden_at is null
        and m.author_id is distinct from auth.uid() and m.created_at>coalesce(r.read_at,'-infinity'::timestamptz)
        and m.created_at>coalesce(d.deleted_at,'-infinity'::timestamptz)) as unread
    from private.kha_message_threads t
    left join private.kha_message_reads r on r.thread_id=t.id and r.user_id=auth.uid()
    left join private.kha_message_personal_deletions d on d.thread_id=t.id and d.user_id=auth.uid()
    where private.kha_message_visible(t.id,auth.uid())
      and (d.deleted_at is null or exists(select 1 from private.kha_messages m
        where m.thread_id=t.id and m.hidden_at is null and m.created_at>d.deleted_at))
  ) x),'[]'::jsonb);
end;
$$;

revoke all on function private.kha_message_member(uuid,text,text),private.kha_message_person_label(uuid,text,text),
  private.kha_message_visible(uuid,uuid) from public,anon,authenticated;
revoke all on function public.kha_message_people(text,text),
  public.kha_message_start_direct(text,text,uuid[],text,text),public.kha_message_group_thread(text,text),
  public.kha_message_group_send(text,text,text),public.kha_message_reply(uuid,text),public.kha_message_threads() from public,anon;
grant execute on function public.kha_message_people(text,text),
  public.kha_message_start_direct(text,text,uuid[],text,text),public.kha_message_group_thread(text,text),
  public.kha_message_group_send(text,text,text),public.kha_message_reply(uuid,text),public.kha_message_threads() to authenticated;
commit;
