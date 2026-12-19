begin;

create table if not exists private.kha_admin_notes (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  category text not null check (category in ('General','Website','Operations','Finance','Teams','Other')),
  status text not null check (status in ('Idea','Planned','In progress','Done')),
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  archived boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table private.kha_admin_notes enable row level security;
revoke all on private.kha_admin_notes from public, anon, authenticated;

create or replace function private.kha_can_use_admin_notes()
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists (
    select 1 from private.admin_users where user_id = auth.uid()
  );
$$;
revoke all on function private.kha_can_use_admin_notes() from public, anon, authenticated;

create or replace function public.kha_list_admin_notes()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.kha_can_use_admin_notes() then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(n) order by n.updated_at desc)
    from private.kha_admin_notes n), '[]'::jsonb);
end;
$$;

create or replace function public.kha_save_admin_note(
  p_id uuid, p_title text, p_category text, p_status text, p_body text,
  p_archived boolean, p_previous_updated_at timestamptz default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not private.kha_can_use_admin_notes() then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_id is null then
    insert into private.kha_admin_notes(title,category,status,body,archived,created_by,updated_by)
    values (btrim(p_title),p_category,p_status,btrim(p_body),coalesce(p_archived,false),auth.uid(),auth.uid())
    returning id into result;
  else
    update private.kha_admin_notes set title=btrim(p_title),category=p_category,status=p_status,
      body=btrim(p_body),archived=coalesce(p_archived,false),updated_by=auth.uid(),updated_at=clock_timestamp()
    where id=p_id and (p_previous_updated_at is null or updated_at=p_previous_updated_at)
    returning id into result;
    if result is null then raise exception 'Note changed or no longer exists' using errcode='40001'; end if;
  end if;
  return result;
end;
$$;
revoke all on function public.kha_list_admin_notes() from public, anon;
revoke all on function public.kha_save_admin_note(uuid,text,text,text,text,boolean,timestamptz) from public, anon;
grant execute on function public.kha_list_admin_notes() to authenticated;
grant execute on function public.kha_save_admin_note(uuid,text,text,text,text,boolean,timestamptz) to authenticated;
commit;
