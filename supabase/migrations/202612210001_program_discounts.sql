begin;
alter table public.programs
  add column if not exists session_price_cents bigint check (session_price_cents between 0 and 10000000),
  add column if not exists full_program_price_cents bigint check (full_program_price_cents between 0 and 100000000),
  add column if not exists full_program_discount_pct numeric(5,2) not null default 0 check (full_program_discount_pct between 0 and 100),
  add column if not exists sibling_discount_enabled boolean not null default false,
  add column if not exists sibling_discount_tiers jsonb not null default '[0,10,15,20]'::jsonb
    check (jsonb_typeof(sibling_discount_tiers)='array' and jsonb_array_length(sibling_discount_tiers) between 1 and 20);
alter table public.registrations
  add column if not exists discount_code text,
  add column if not exists pricing_snapshot jsonb;

create function private.kha_validate_program_pricing() returns trigger
language plpgsql security definer set search_path='' as $$
declare base bigint; tier jsonb; pct numeric;
begin
  for tier in select value from jsonb_array_elements(new.sibling_discount_tiers) loop
    if jsonb_typeof(tier)<>'number' then raise exception 'Invalid multi-player discount'; end if;
    pct:=(tier#>>'{}')::numeric;
    if pct<0 or pct>100 then raise exception 'Invalid multi-player discount'; end if;
  end loop;
  if new.session_price_cents is not null then
    if coalesce(new.session_count,0)<1 then raise exception 'Enter the number of sessions'; end if;
    base:=new.session_price_cents*new.session_count;
    if new.full_program_price_cents is not null and new.full_program_price_cents>base then
      raise exception 'Full program price cannot exceed the individual session total';
    end if;
    new.fee:=(coalesce(new.full_program_price_cents,base-round(base*new.full_program_discount_pct/100)::bigint)::numeric/100)::numeric(14,2)::text;
  end if;
  return new;
end $$;
revoke all on function private.kha_validate_program_pricing() from public,anon,authenticated;
create trigger kha_validate_program_pricing before insert or update of session_price_cents,session_count,
  full_program_price_cents,full_program_discount_pct,sibling_discount_tiers on public.programs
  for each row execute function private.kha_validate_program_pricing();

-- Service-side family approvals supply the verified family ID. Anonymous
-- submissions must never be able to claim an arbitrary family ID.
create or replace function private.link_registration_to_family()
returns trigger language plpgsql security definer set search_path='' as $$
declare current_user_id uuid:=auth.uid();
begin
  if current_user_id is null then
    if coalesce(auth.role(),'')<>'service_role' then new.family_user_id:=null; end if;
  elsif private.has_admin_permission('registrations.manage') then
    select u.id into new.family_user_id from auth.users u where u.email_confirmed_at is not null
      and lower(btrim(u.email))=lower(btrim(new.email)) limit 1;
  else new.family_user_id:=current_user_id;
  end if;
  return new;
end $$;

create table public.program_discount_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_-]{3,40}$'),
  kind text not null check (kind in ('percent','fixed')),
  value numeric(10,2) not null check (value > 0 and (kind <> 'percent' or value <= 100)),
  program_id uuid references public.programs(id) on delete cascade,
  starts_on date, ends_on date,
  max_uses integer check (max_uses > 0),
  max_per_family integer not null default 1 check (max_per_family > 0),
  stack_with_siblings boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
alter table public.program_discount_codes enable row level security;
revoke all on public.program_discount_codes from public,anon,authenticated;
grant select,insert,update,delete on public.program_discount_codes to authenticated;
create policy program_discount_admin on public.program_discount_codes for all to authenticated
  using (public.kha_has_admin_permission('programs.manage'))
  with check (public.kha_has_admin_permission('programs.manage'));

create table private.program_discount_redemptions (
  registration_id bigint primary key references public.registrations(id) on delete cascade,
  code_id uuid not null references public.program_discount_codes(id),
  family_key text not null,
  created_at timestamptz not null default now()
);
alter table private.program_discount_redemptions enable row level security;
revoke all on private.program_discount_redemptions from public,anon,authenticated;

-- Calculate in cents. Code and household locks serialize concurrent registrations.
create function private.kha_program_price(p_program uuid,p_count integer,p_code text,p_family uuid,p_email text,p_exclude bigint,p_lock boolean,p_first text,p_last text,p_dob date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.programs%rowtype; c public.program_discount_codes%rowtype;
  base bigint; full_discount bigint:=0; sibling bigint:=0; promo bigint:=0;
  pct numeric:=0; n integer:=0; key text; code_clean text:=upper(btrim(coalesce(p_code,'')));
  fee_text text; tier jsonb; total bigint; today date:=(now() at time zone 'America/Halifax')::date;
begin
  select * into p from public.programs where id=p_program;
  if not found then raise exception 'Program not found'; end if;
  if p_count is not null and (p_count<1 or not p.single_session_available or p.session_count is null or p_count>p.session_count) then
    raise exception 'Invalid session selection';
  end if;
  fee_text:=nullif(regexp_replace(coalesce(p.fee, ''), '[^0-9.]', '', 'g'), '');
  if p.session_price_cents is null then
    if fee_text is null then return jsonb_build_object('total_cents',null); end if;
    base:=round(fee_text::numeric*100)::bigint;
    if p_count is not null then
      if coalesce(p.session_count,0)<1 then raise exception 'Session price unavailable'; end if;
      base:=round(base::numeric/p.session_count)::bigint*p_count;
    end if;
  else
    if p_count is null and coalesce(p.session_count,0)<1 then raise exception 'Session count required'; end if;
    base:=p.session_price_cents*coalesce(p_count,p.session_count);
    if p_count is null then
      full_discount:=case when p.full_program_price_cents is not null then greatest(0,base-p.full_program_price_cents)
        else round(base*p.full_program_discount_pct/100)::bigint end;
    end if;
  end if;
  key:=case when p_family is not null then 'user:'||p_family::text
    else 'email:'||lower(btrim(coalesce(p_email,''))) end;
  if p_lock and p_family is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_program::text||':'||key,0));
  end if;
  if p.sibling_discount_enabled and p_family is not null then
    select count(distinct (lower(btrim(r.player_first)),lower(btrim(r.player_last)),r.date_of_birth))::integer into n from public.registrations r
      where r.program_id=p_program and r.family_user_id=p_family and r.id is distinct from p_exclude
      and (p_first is null or (lower(btrim(r.player_first)),lower(btrim(r.player_last)),r.date_of_birth)
        is distinct from (lower(btrim(p_first)),lower(btrim(p_last)),p_dob))
      and not exists(select 1 from public.program_registration_cancellations x where x.registration_id=r.id);
    tier:=p.sibling_discount_tiers -> least(n,jsonb_array_length(p.sibling_discount_tiers)-1);
    if jsonb_typeof(tier)='number' then pct:=(tier#>>'{}')::numeric; end if;
    if pct<0 or pct>100 then raise exception 'Invalid sibling discount settings'; end if;
    sibling:=round((base-full_discount)*pct/100)::bigint;
  end if;
  if code_clean<>'' then
    if p_lock then
      select * into c from public.program_discount_codes where code=code_clean for update;
    else
      select * into c from public.program_discount_codes where code=code_clean;
    end if;
    if not found or not c.active or (c.program_id is not null and c.program_id<>p_program)
       or (c.starts_on is not null and today<c.starts_on) or (c.ends_on is not null and today>c.ends_on) then
      raise exception 'This discount code is invalid or unavailable';
    end if;
    if c.max_uses is not null and (select count(*) from private.program_discount_redemptions d where d.code_id=c.id and d.registration_id is distinct from p_exclude)>=c.max_uses then
      raise exception 'This discount code has reached its limit';
    end if;
    if (select count(*) from private.program_discount_redemptions d where d.code_id=c.id and d.family_key=key and d.registration_id is distinct from p_exclude)>=c.max_per_family then
      raise exception 'This family has reached the discount code limit';
    end if;
    if c.stack_with_siblings then
      promo:=case when c.kind='percent' then round((base-full_discount-sibling)*c.value/100)::bigint else round(c.value*100)::bigint end;
      promo:=least(promo,base-full_discount-sibling);
    else
      promo:=least(base-full_discount,case when c.kind='percent' then round((base-full_discount)*c.value/100)::bigint else round(c.value*100)::bigint end);
      if promo>sibling then sibling:=0; else promo:=0; code_clean:=''; end if;
    end if;
  end if;
  total:=greatest(0,base-full_discount-sibling-promo);
  return jsonb_build_object('base_cents',base,'full_discount_cents',full_discount,'sibling_discount_cents',sibling,
    'sibling_pct',pct,'code_discount_cents',promo,'code',code_clean,'code_id',case when code_clean<>'' then c.id else null end,
    'family_key',key,'total_cents',total);
end $$;
revoke all on function private.kha_program_price(uuid,integer,text,uuid,text,bigint,boolean,text,text,date) from public,anon,authenticated;

create function public.kha_program_price_preview(p_program uuid,p_count integer default null,p_code text default null,p_first text default null,p_last text default null,p_dob date default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.programs where id=p_program and is_open) then raise exception 'Program unavailable'; end if;
  return private.kha_program_price(p_program,p_count,p_code,auth.uid(),null,null,false,p_first,p_last,p_dob)
    - 'family_key' - 'code_id';
end $$;
revoke all on function public.kha_program_price_preview(uuid,integer,text,text,text,date) from public;
grant execute on function public.kha_program_price_preview(uuid,integer,text,text,text,date) to anon,authenticated;

create function private.kha_apply_program_pricing() returns trigger
language plpgsql security definer set search_path='' as $$
declare q jsonb;
begin
  if new.program_id is null then return new; end if;
  q:=private.kha_program_price(new.program_id,cardinality(new.selected_session_ids),new.discount_code,
    new.family_user_id,new.email,null,true,new.player_first,new.player_last,new.date_of_birth);
  new.amount_due_cents:=(q->>'total_cents')::bigint;
  new.pricing_snapshot:=q - 'family_key' - 'code_id';
  new.discount_code:=nullif(q->>'code','');
  return new;
end $$;
revoke all on function private.kha_apply_program_pricing() from public,anon,authenticated;
-- Runs after family linking and the existing price snapshot trigger.
create trigger zz_kha_apply_program_pricing before insert on public.registrations
  for each row execute function private.kha_apply_program_pricing();

-- Changing a priced registration's scope requires a reviewed replacement.
create function private.kha_guard_priced_registration() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.pricing_snapshot is not null and
    (new.program_id is distinct from old.program_id or new.selected_session_ids is distinct from old.selected_session_ids
      or new.discount_code is distinct from old.discount_code or new.pricing_snapshot is distinct from old.pricing_snapshot) then
    raise exception 'Pricing details are saved with the registration. Use the replacement process to change them.';
  end if;
  return new;
end $$;
revoke all on function private.kha_guard_priced_registration() from public,anon,authenticated;
create trigger kha_guard_priced_registration before update on public.registrations
  for each row execute function private.kha_guard_priced_registration();

create function private.kha_record_program_discount() returns trigger
language plpgsql security definer set search_path='' as $$
declare c uuid; k text;
begin
  if new.discount_code is null then return new; end if;
  select id into c from public.program_discount_codes where code=new.discount_code;
  k:=case when new.family_user_id is not null then 'user:'||new.family_user_id::text else 'email:'||lower(btrim(coalesce(new.email,''))) end;
  insert into private.program_discount_redemptions(registration_id,code_id,family_key) values(new.id,c,k);
  return new;
end $$;
revoke all on function private.kha_record_program_discount() from public,anon,authenticated;
create trigger kha_record_program_discount after insert on public.registrations
  for each row execute function private.kha_record_program_discount();
commit;
