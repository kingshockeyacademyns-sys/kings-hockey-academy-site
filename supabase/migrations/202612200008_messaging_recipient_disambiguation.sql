begin;
-- Only assigned staff can request the family directory for their team and age.
-- Email distinguishes families with identical display names.
create or replace function public.kha_message_families(p_team text,p_age text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.kha_message_check();
  if not private.kha_message_staff(auth.uid(),p_team,p_age) then
    raise exception 'Staff assignment required' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',f.parent_id,
    'name',coalesce(nullif(private.kha_message_display_name(f.parent_id),'Participant'),'Family '||left(f.parent_id::text,8)),
    'email',u.email
  ) order by private.kha_message_display_name(f.parent_id),u.email)
  from (select distinct parent_id from public.team_age_group_access
    where team_slug=p_team and age_group=p_age and player_id is not null) f
  join auth.users u on u.id=f.parent_id),'[]'::jsonb);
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
        and m.author_id is distinct from auth.uid() and m.created_at>coalesce(r.read_at,'-infinity'::timestamptz)) as unread
    from private.kha_message_threads t left join private.kha_message_reads r
      on r.thread_id=t.id and r.user_id=auth.uid()
    where private.kha_message_visible(t.id,auth.uid())
  ) x),'[]'::jsonb);
end;
$$;
revoke all on function public.kha_message_families(text,text),public.kha_message_threads() from public,anon;
grant execute on function public.kha_message_families(text,text),public.kha_message_threads() to authenticated;
commit;
