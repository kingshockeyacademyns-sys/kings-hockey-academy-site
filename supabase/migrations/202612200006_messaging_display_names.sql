begin;
-- Return display names only to participants authorized for the conversation.
create function private.kha_message_display_name(p_user uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce(
    (select nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),'')
      from public.parent_profiles p where p.user_id=p_user),
    (select left(coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'),''),
      nullif(btrim(u.raw_user_meta_data->>'name'),''),
      nullif(btrim(concat_ws(' ',u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name')),'')),100)
      from auth.users u where u.id=p_user),
    'Participant');
$$;
revoke all on function private.kha_message_display_name(uuid) from public,anon,authenticated;

create or replace function public.kha_message_read(p_thread uuid,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  if not private.kha_message_visible(p_thread,auth.uid()) then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (
    select m.id,m.author_id=auth.uid() as mine,m.created_at,
      case when m.hidden_at is null then m.body else '[Message removed by an administrator]' end as body,
      private.kha_message_display_name(m.author_id) as author
    from private.kha_messages m
    where m.thread_id=p_thread and (p_before is null or (m.created_at,m.id)<(p_before,coalesce(p_before_id,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    order by m.created_at desc,m.id desc limit 100
  ) x),'[]'::jsonb);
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
      private.kha_message_staff(auth.uid(),t.team_slug,t.age_group) as can_reply,
      (t.kind='family') or private.kha_message_staff(auth.uid(),t.team_slug,t.age_group) as can_post,
      exists(select 1 from private.kha_messages m where m.thread_id=t.id and m.hidden_at is null
        and m.author_id is distinct from auth.uid() and m.created_at>coalesce(r.read_at,'-infinity'::timestamptz)) as unread
    from private.kha_message_threads t left join private.kha_message_reads r
      on r.thread_id=t.id and r.user_id=auth.uid()
    where private.kha_message_visible(t.id,auth.uid())
  ) x),'[]'::jsonb);
end;
$$;
commit;
