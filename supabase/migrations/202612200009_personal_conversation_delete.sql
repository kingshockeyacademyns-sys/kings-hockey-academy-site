begin;

-- A personal cutoff leaves the shared conversation and other accounts untouched.
create table private.kha_message_personal_deletions (
  thread_id uuid not null references private.kha_message_threads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  deleted_at timestamptz not null,
  primary key(thread_id,user_id)
);
alter table private.kha_message_personal_deletions enable row level security;
revoke all on private.kha_message_personal_deletions from public,anon,authenticated;

create function public.kha_message_delete_for_me(p_thread uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  if not private.kha_message_visible(p_thread,auth.uid()) then
    raise exception 'Conversation unavailable' using errcode='42501';
  end if;
  insert into private.kha_message_personal_deletions(thread_id,user_id,deleted_at)
    values(p_thread,auth.uid(),clock_timestamp())
  on conflict(thread_id,user_id) do update
    set deleted_at=greatest(private.kha_message_personal_deletions.deleted_at,excluded.deleted_at);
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
      private.kha_message_staff(auth.uid(),t.team_slug,t.age_group) as can_reply,
      (t.kind='family') or private.kha_message_staff(auth.uid(),t.team_slug,t.age_group) as can_post,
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

create or replace function public.kha_message_read(p_thread uuid,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  if not private.kha_message_visible(p_thread,auth.uid()) then
    raise exception 'Conversation unavailable' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (
    select m.id,m.author_id=auth.uid() as mine,m.created_at,
      case when m.hidden_at is null then m.body else '[Message removed by an administrator]' end as body,
      private.kha_message_display_name(m.author_id) as author
    from private.kha_messages m
    where m.thread_id=p_thread
      and m.created_at>coalesce((select d.deleted_at from private.kha_message_personal_deletions d
        where d.thread_id=p_thread and d.user_id=auth.uid()),'-infinity'::timestamptz)
      and (p_before is null or (m.created_at,m.id)<(p_before,coalesce(p_before_id,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    order by m.created_at desc,m.id desc limit 100
  ) x),'[]'::jsonb);
end;
$$;
revoke all on function public.kha_message_delete_for_me(uuid),public.kha_message_threads(),
  public.kha_message_read(uuid,timestamptz,uuid) from public,anon;
grant execute on function public.kha_message_delete_for_me(uuid),public.kha_message_threads(),
  public.kha_message_read(uuid,timestamptz,uuid) to authenticated;
commit;
