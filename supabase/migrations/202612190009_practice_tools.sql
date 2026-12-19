begin;

create table private.kha_practice_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('drill','plan')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  content jsonb not null check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 500000),
  archived boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table private.kha_practice_items enable row level security;
revoke all on private.kha_practice_items from public, anon, authenticated;

create function public.kha_list_practice_items(p_kind text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.kha_can_use_admin_notes() then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_kind not in ('drill','plan') or p_kind is null then raise exception 'Invalid item type'; end if;
  return coalesce((select jsonb_agg(to_jsonb(i) order by i.updated_at desc)
    from private.kha_practice_items i where i.kind=p_kind), '[]'::jsonb);
end;
$$;

create function public.kha_save_practice_item(
  p_id uuid, p_kind text, p_title text, p_content jsonb, p_archived boolean,
  p_previous_updated_at timestamptz default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not private.kha_can_use_admin_notes() then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_kind not in ('drill','plan') or p_kind is null then raise exception 'Invalid item type'; end if;
  if p_id is null then
    insert into private.kha_practice_items(kind,title,content,archived,created_by,updated_by)
    values(p_kind,btrim(p_title),p_content,coalesce(p_archived,false),auth.uid(),auth.uid())
    returning id into result;
  else
    update private.kha_practice_items set title=btrim(p_title),content=p_content,
      archived=coalesce(p_archived,false),updated_by=auth.uid(),updated_at=clock_timestamp()
    where id=p_id and kind=p_kind and updated_at=p_previous_updated_at returning id into result;
    if result is null then raise exception 'Item changed or no longer exists' using errcode='40001'; end if;
  end if;
  return result;
end;
$$;
revoke all on function public.kha_list_practice_items(text) from public, anon;
revoke all on function public.kha_save_practice_item(uuid,text,text,jsonb,boolean,timestamptz) from public, anon;
grant execute on function public.kha_list_practice_items(text) to authenticated;
grant execute on function public.kha_save_practice_item(uuid,text,text,jsonb,boolean,timestamptz) to authenticated;
commit;
