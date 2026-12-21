-- Isolated Tryout Centre test identities. No application role can read the mapping.
create table if not exists private.kha_lab_tryout_imports (
  event_id uuid primary key,
  owner_id uuid not null,
  created_at timestamptz not null default now()
);
create table if not exists private.kha_lab_tryout_identities (
  player_id uuid primary key default gen_random_uuid(),
  event_id uuid not null references private.kha_lab_tryout_imports(event_id) on delete cascade,
  batch_id uuid not null,
  player_number text not null,
  player_name text not null,
  original_position text not null,
  unique(event_id, player_number)
);
alter table private.kha_lab_tryout_imports enable row level security;
alter table private.kha_lab_tryout_identities enable row level security;
revoke all on private.kha_lab_tryout_imports, private.kha_lab_tryout_identities from public, anon, authenticated, service_role;

create or replace function public.kha_lab_import_players(p_event uuid, p_batch uuid, p_players jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, private as $$
declare
  item jsonb; pos text; nm text; bytes bytea; n integer; num text;
  skaters integer := 0; goalies integer := 0; result jsonb;
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_event is null or p_batch is null or jsonb_typeof(p_players) <> 'array'
     or jsonb_array_length(p_players) not between 3 and 500 then
    raise exception 'Import between 3 and 500 players';
  end if;
  for item in select value from jsonb_array_elements(p_players) loop
    nm := btrim(item->>'name'); pos := lower(btrim(item->>'position'));
    if nm is null or length(nm) not between 1 and 100 or pos is null
       or pos not in ('skater','forward','defence','defense','goalie') then
      raise exception 'Each player needs a valid name and position';
    end if;
    if pos = 'goalie' then goalies := goalies+1; else skaters := skaters+1; end if;
  end loop;
  if (skaters between 1 and 2) or (goalies between 1 and 2) then
    raise exception 'Import at least three skaters or three goalies per included category to reduce identification risk';
  end if;
  insert into private.kha_lab_tryout_imports(event_id, owner_id) values(p_event, auth.uid())
    on conflict(event_id) do nothing;
  -- Serialize imports for this event and restrict access to the creating admin.
  perform 1 from private.kha_lab_tryout_imports where event_id=p_event and owner_id=auth.uid() for update;
  if not found then raise exception 'Test workspace ownership required' using errcode='42501'; end if;
  if not exists(select 1 from private.kha_lab_tryout_identities where event_id=p_event and batch_id=p_batch) then
    for item in select value from jsonb_array_elements(p_players) loop
      loop
        -- UUID v4 supplies random bytes. Rejection sampling keeps six-digit numbers uniform.
        bytes := decode(substr(replace(gen_random_uuid()::text,'-',''),1,6),'hex');
        n := get_byte(bytes,0)*65536 + get_byte(bytes,1)*256 + get_byte(bytes,2);
        if n >= 16200000 then continue; end if;
        num := (100000 + n % 900000)::text;
        begin
          insert into private.kha_lab_tryout_identities(event_id,batch_id,player_number,player_name,original_position)
            values(p_event,p_batch,num,btrim(item->>'name'),lower(btrim(item->>'position')));
          exit;
        exception when unique_violation then null;
        end;
      end loop;
    end loop;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',player_id,'number',player_number,
    'position',case when original_position='goalie' then 'Goalie' else 'Skater' end) order by player_number),'[]'::jsonb)
    into result from private.kha_lab_tryout_identities where event_id=p_event and batch_id=p_batch;
  return result;
end $$;
revoke all on function public.kha_lab_import_players(uuid,uuid,jsonb) from public, anon;
grant execute on function public.kha_lab_import_players(uuid,uuid,jsonb) to authenticated;

create or replace function public.kha_lab_delete_imports(p_event uuid)
returns void language plpgsql security definer set search_path = pg_catalog, private as $$
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(), false) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  delete from private.kha_lab_tryout_imports where event_id=p_event and owner_id=auth.uid();
end $$;
revoke all on function public.kha_lab_delete_imports(uuid) from public, anon;
grant execute on function public.kha_lab_delete_imports(uuid) to authenticated;

create or replace function public.kha_lab_remove_player(p_event uuid, p_player uuid)
returns void language plpgsql security definer set search_path = pg_catalog, private as $$
begin
  if auth.uid() is null or not coalesce(private.kha_can_use_admin_notes(), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  delete from private.kha_lab_tryout_identities i
    using private.kha_lab_tryout_imports e
    where i.event_id=e.event_id and e.owner_id=auth.uid() and i.event_id=p_event and i.player_id=p_player;
end $$;
revoke all on function public.kha_lab_remove_player(uuid,uuid) from public, anon;
grant execute on function public.kha_lab_remove_player(uuid,uuid) to authenticated;
