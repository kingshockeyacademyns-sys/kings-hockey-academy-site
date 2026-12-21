begin;

alter table private.kha_message_threads
  drop constraint kha_message_threads_kind_check,
  add constraint kha_message_threads_kind_check check (kind in ('announcement','family','staff','peer')),
  add column peer_low_id uuid references auth.users(id) on delete cascade,
  add column peer_high_id uuid references auth.users(id) on delete cascade,
  add constraint kha_message_threads_peer_check check (
    (kind='peer' and peer_low_id is not null and peer_high_id is not null and peer_low_id < peer_high_id)
    or (kind<>'peer' and peer_low_id is null and peer_high_id is null)
  );

create unique index kha_message_peer_pair_key on private.kha_message_threads
  (team_slug,age_group,peer_low_id,peer_high_id) where kind='peer';

-- Both accounts must still have access to the same team and age group.
create or replace function private.kha_message_visible(p_thread uuid,p_user uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select p_user is not null and exists(select 1 from private.kha_message_threads t where t.id=p_thread and (
    (t.kind<>'peer' and private.kha_message_staff(p_user,t.team_slug,t.age_group)
      and (t.kind<>'family' or private.kha_message_family(t.family_id,t.team_slug,t.age_group)))
    or (t.kind='announcement' and private.kha_message_family(p_user,t.team_slug,t.age_group))
    or (t.kind='family' and t.family_id=p_user and private.kha_message_family(p_user,t.team_slug,t.age_group))
    or (t.kind='peer' and p_user in (t.peer_low_id,t.peer_high_id)
      and private.kha_message_family(t.peer_low_id,t.team_slug,t.age_group)
      and private.kha_message_family(t.peer_high_id,t.team_slug,t.age_group))
  ));
$$;

create function public.kha_message_peer_families(p_team text,p_age text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  if not private.kha_message_family(auth.uid(),p_team,p_age) then
    raise exception 'Family assignment required' using errcode='42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id',f.parent_id,
      'name',coalesce(nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),''),'Parent'),
      'players',f.players,'code',upper(left(md5(f.parent_id::text),8)))
      order by p.last_name,p.first_name,f.parent_id)
    from (
      select a.parent_id,string_agg(distinct c.first_name,', ' order by c.first_name) as players
      from public.team_age_group_access a
      join public.parent_children c on c.id=a.player_id and c.parent_id=a.parent_id
      where a.team_slug=p_team and a.age_group=p_age and a.player_id is not null and a.parent_id<>auth.uid()
      group by a.parent_id
    ) f left join public.parent_profiles p on p.user_id=f.parent_id
  ),'[]'::jsonb);
end;
$$;

create function public.kha_message_start_peer(p_team text,p_age text,p_recipient uuid,p_subject text,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
declare lo uuid; hi uuid; result uuid;
begin
  perform private.kha_message_check();
  if p_recipient is null or p_recipient=auth.uid()
    or not private.kha_message_family(auth.uid(),p_team,p_age)
    or not private.kha_message_family(p_recipient,p_team,p_age) then
    raise exception 'Assigned parent required' using errcode='42501';
  end if;
  if p_subject is null or char_length(btrim(p_subject)) not between 1 and 160 then
    raise exception 'Invalid subject' using errcode='22023';
  end if;
  lo:=least(auth.uid(),p_recipient); hi:=greatest(auth.uid(),p_recipient);
  perform pg_advisory_xact_lock(hashtextextended(p_team||':'||p_age||':'||lo::text||':'||hi::text,1));
  select id into result from private.kha_message_threads
    where kind='peer' and team_slug=p_team and age_group=p_age and peer_low_id=lo and peer_high_id=hi;
  if result is null then
    insert into private.kha_message_threads(kind,team_slug,age_group,peer_low_id,peer_high_id,subject,created_by)
      values('peer',p_team,p_age,lo,hi,btrim(p_subject),auth.uid()) returning id into result;
  end if;
  perform private.kha_message_insert(result,p_body);
  return result;
end;
$$;

create or replace function public.kha_message_reply(p_thread uuid,p_body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare t private.kha_message_threads;
begin
  perform private.kha_message_check();
  select * into t from private.kha_message_threads where id=p_thread;
  if not found or not private.kha_message_visible(p_thread,auth.uid())
    or (t.kind not in ('family','peer') and not private.kha_message_staff(auth.uid(),t.team_slug,t.age_group)) then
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
      (t.kind='peer' or private.kha_message_staff(auth.uid(),t.team_slug,t.age_group)) as can_reply,
      (t.kind in ('family','peer')) or private.kha_message_staff(auth.uid(),t.team_slug,t.age_group) as can_post,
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

revoke all on function private.kha_message_visible(uuid,uuid) from public,anon,authenticated;
revoke all on function public.kha_message_peer_families(text,text),
  public.kha_message_start_peer(text,text,uuid,text,text),public.kha_message_reply(uuid,text),
  public.kha_message_threads() from public,anon;
grant execute on function public.kha_message_peer_families(text,text),
  public.kha_message_start_peer(text,text,uuid,text,text),public.kha_message_reply(uuid,text),
  public.kha_message_threads() to authenticated;
commit;
