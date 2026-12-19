begin;

-- A cancelled record remains the permanent financial and registration history.
-- Reopening creates a separate registration, linked to the original.
create table private.kha_registration_replacements (
  kind text not null check (kind in ('program','tryout')),
  original_id text not null,
  replacement_id text not null,
  actor_id uuid not null references auth.users(id),
  reason text not null check (char_length(btrim(reason)) between 3 and 1000),
  created_at timestamptz not null default now(),
  primary key (kind, original_id),
  unique (kind, replacement_id)
);
alter table private.kha_registration_replacements enable row level security;
revoke all on private.kha_registration_replacements from public,anon,authenticated,service_role;

-- Only the protected replacement function can create a transaction-scoped permit.
create table private.kha_tryout_replacement_permits (
  transaction_id bigint not null,
  new_id uuid not null,
  family_id uuid,
  primary key(transaction_id,new_id)
);
alter table private.kha_tryout_replacement_permits enable row level security;
revoke all on private.kha_tryout_replacement_permits from public,anon,authenticated,service_role;

create function private.kha_guard_cancelled_registration()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.program_registration_cancellations where registration_id=old.id) then
    if tg_op='DELETE' then
      if private.kha_test_purge_allowed('registrations',old.id::text) then return old; end if;
      raise exception 'Cancelled registrations must be retained';
    end if;
    if new is distinct from old then
      raise exception 'Cancelled registrations cannot be edited. Use the admin replacement action.';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.kha_guard_cancelled_registration() from public,anon,authenticated;
create trigger kha_guard_cancelled_registration before update or delete on public.registrations
for each row execute function private.kha_guard_cancelled_registration();

create function private.kha_guard_cancelled_tryout()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.registration_status='cancelled' and new is distinct from old then
    raise exception 'Cancelled tryouts cannot be edited. Use the admin replacement action.';
  end if;
  return new;
end $$;
revoke all on function private.kha_guard_cancelled_tryout() from public,anon,authenticated;
create trigger kha_guard_cancelled_tryout before update on public.tryout_submissions
for each row execute function private.kha_guard_cancelled_tryout();

-- The normal tryout snapshot trigger assigns auth.uid() as the family.
-- For a protected admin replacement only, retain the original family.
create function private.kha_apply_tryout_replacement_family()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_family uuid;
begin
  select family_id into v_family from private.kha_tryout_replacement_permits
  where transaction_id=txid_current() and new_id=new.id;
  if found then
    if auth.uid() is null or not coalesce(private.has_admin_permission('families.manage'),false)
       or not coalesce(private.has_admin_permission('tryouts.manage'),false) then
      raise exception 'Administrative permission required' using errcode='42501';
    end if;
    new.family_user_id:=v_family;
  end if;
  return new;
end $$;
revoke all on function private.kha_apply_tryout_replacement_family() from public,anon,authenticated;
create trigger zz_kha_apply_tryout_replacement_family before insert on public.tryout_submissions
for each row execute function private.kha_apply_tryout_replacement_family();

create function public.kha_replacement_preview(p_kind text,p_id text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_fee bigint; v_text text; v_count integer; v_selected integer; v_open boolean;
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('families.manage'),false) then
    raise exception 'Payment management permission required' using errcode='42501';
  end if;
  if exists(select 1 from private.kha_registration_replacements where kind=p_kind and original_id=p_id) then
    raise exception 'A replacement has already been created';
  end if;
  if p_kind='program' and p_id ~ '^[0-9]+$' then
    select p.fee,p.session_count,p.is_open,cardinality(r.selected_session_ids)
      into v_text,v_count,v_open,v_selected
      from public.registrations r join public.programs p on p.id=r.program_id
      join public.program_registration_cancellations c on c.registration_id=r.id
      where r.id=p_id::bigint;
    if not found or not coalesce(v_open,false) then raise exception 'Cancelled registration or open program not found'; end if;
    v_text:=nullif(regexp_replace(coalesce(v_text,''),'[^0-9.]','','g'),'');
    if v_text is null then raise exception 'The current program fee needs review'; end if;
    if coalesce(v_selected,0)>0 then
      if coalesce(v_count,0)<1 or v_selected>v_count then raise exception 'Selected sessions need review'; end if;
      v_fee:=round((v_text::numeric/v_count)*100)::bigint*v_selected;
    else v_fee:=round(v_text::numeric*100)::bigint;
    end if;
  elsif p_kind='tryout' and p_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if not coalesce(private.has_admin_permission('tryouts.manage'),false) then
      raise exception 'Tryout management permission required' using errcode='42501';
    end if;
    select t.fee_cents into v_fee from public.tryout_submissions s
      join public.tryout_opportunities t on t.id=s.tryout_id
      where s.id=p_id::uuid and s.registration_status='cancelled' and t.is_open and t.is_published;
    if not found then raise exception 'Cancelled registration or open tryout not found'; end if;
  else raise exception 'Invalid registration'; end if;
  return jsonb_build_object('fee_cents',v_fee);
end $$;
revoke all on function public.kha_replacement_preview(text,text) from public,anon;
grant execute on function public.kha_replacement_preview(text,text) to authenticated;

create function public.kha_create_registration_replacement(p_kind text,p_id text,p_fee bigint,p_reason text)
returns text language plpgsql security definer set search_path='' as $$
declare
  v_preview jsonb; v_new text; v_invoice uuid; v_family uuid; v_new_family uuid;
  v_program uuid; v_tryout uuid; v_first text; v_last text; v_dob date; v_email text;
  v_payload jsonb; v_columns text; v_fee bigint; v_tryout_id uuid; v_new_uuid uuid;
begin
  if char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then
    raise exception 'Enter a reason for the replacement';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(p_kind,'')||':'||coalesce(p_id,''),0));
  v_preview:=public.kha_replacement_preview(p_kind,p_id);
  if p_fee is null or (v_preview->>'fee_cents')::bigint is distinct from p_fee then
    raise exception 'The fee changed. Review it again before continuing';
  end if;
  if p_kind='program' then
    select r.family_user_id,r.program_id,r.player_first,r.player_last,r.date_of_birth,r.email,to_jsonb(r)
      into v_family,v_program,v_first,v_last,v_dob,v_email,v_payload
      from public.registrations r where r.id=p_id::bigint for update;
    if not found then raise exception 'Registration not found'; end if;
    perform 1 from public.programs where id=v_program and is_open for share;
    if not found then raise exception 'Program is closed'; end if;
    if exists(select 1 from public.registrations r where r.program_id=v_program
      and (r.family_user_id=v_family or (v_family is null and lower(btrim(r.email))=lower(btrim(v_email))))
      and lower(btrim(r.player_first))=lower(btrim(v_first))
      and lower(btrim(r.player_last))=lower(btrim(v_last)) and r.date_of_birth is not distinct from v_dob
      and not exists(select 1 from public.program_registration_cancellations c where c.registration_id=r.id)) then
      raise exception 'An uncancelled registration already exists for this player';
    end if;
    v_payload:=v_payload||jsonb_build_object('admin_approved',true,'created_at',now(),
      'account_claim_token_hash',null,'account_claim_invite_sent_at',null);
    select string_agg(format('%I',attname),',' order by attnum) into v_columns
      from pg_attribute where attrelid='public.registrations'::regclass and attnum>0
      and not attisdropped and attgenerated='' and attname not in ('id','created_at');
    execute format('insert into public.registrations (%s) select %s from jsonb_populate_record(null::public.registrations,$1) returning id::text,amount_due_cents,family_user_id',v_columns,v_columns)
      into v_new,v_fee,v_new_family using v_payload;
    if v_fee is distinct from p_fee or v_new_family is distinct from v_family then
      raise exception 'Registration details or fee changed. Review the original registration';
    end if;
    select id into v_invoice from public.invoices where registration_id=v_new::bigint;
  else
    select s.family_user_id,s.tryout_id,s.player_first,s.player_last,s.date_of_birth,s.email
      into v_family,v_tryout,v_first,v_last,v_dob,v_email from public.tryout_submissions s
      where s.id=p_id::uuid for update;
    if not found then raise exception 'Registration not found'; end if;
    if exists(select 1 from public.tryout_submissions s where s.tryout_id=v_tryout
      and s.registration_status='active'
      and (s.family_user_id=v_family or (v_family is null and lower(btrim(s.email))=lower(btrim(v_email))))
      and lower(btrim(s.player_first))=lower(btrim(v_first))
      and lower(btrim(s.player_last))=lower(btrim(v_last)) and s.date_of_birth is not distinct from v_dob) then
      raise exception 'An active registration already exists for this player';
    end if;
    v_new_uuid:=gen_random_uuid();
    insert into private.kha_tryout_replacement_permits values(txid_current(),v_new_uuid,v_family);
    insert into public.tryout_submissions(id,tryout_id,team_slug,player_first,player_last,date_of_birth,
      age_group,guardian_name,email,phone,emergency_contact,player_details,custom_answers,
      waiver_acceptances,consent,submission_request_id)
      select v_new_uuid,tryout_id,team_slug,player_first,player_last,date_of_birth,
        age_group,guardian_name,email,phone,emergency_contact,player_details,custom_answers,
        waiver_acceptances,consent,gen_random_uuid()
      from public.tryout_submissions where id=p_id::uuid
      returning fee_snapshot_cents into v_fee;
    delete from private.kha_tryout_replacement_permits where transaction_id=txid_current() and new_id=v_new_uuid;
    if v_fee is distinct from p_fee then raise exception 'The fee changed. Review it again'; end if;
    v_new:=v_new_uuid::text;
    select id into v_invoice from public.invoices where tryout_submission_id=v_new_uuid;
  end if;
  insert into private.kha_registration_replacements(kind,original_id,replacement_id,actor_id,reason)
    values(p_kind,p_id,v_new,auth.uid(),btrim(p_reason));
  insert into public.payment_audit_log(invoice_id,actor_user_id,event_type,event_details)
    values(v_invoice,auth.uid(),'registration_replacement_created',jsonb_build_object(
      'kind',p_kind,'original_id',p_id,'replacement_id',v_new,'reason',btrim(p_reason)));
  return v_new;
end $$;
revoke all on function public.kha_create_registration_replacement(text,text,bigint,text) from public,anon;
grant execute on function public.kha_create_registration_replacement(text,text,bigint,text) to authenticated;

create function public.kha_program_cancellation_states(p_ids bigint[])
returns table(registration_id text,reason text,cancelled_at timestamptz,replacement_id text)
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not (coalesce(private.has_admin_permission('registrations.view'),false)
    or coalesce(private.has_admin_permission('registrations.manage'),false)
    or coalesce(private.has_admin_permission('families.manage'),false)) then
    raise exception 'Registration management permission required' using errcode='42501';
  end if;
  return query select c.registration_id::text,c.reason,c.cancelled_at,r.replacement_id
    from public.program_registration_cancellations c left join private.kha_registration_replacements r
      on r.kind='program' and r.original_id=c.registration_id::text
    where c.registration_id=any(p_ids);
end $$;
revoke all on function public.kha_program_cancellation_states(bigint[]) from public,anon;
grant execute on function public.kha_program_cancellation_states(bigint[]) to authenticated;

create function public.kha_tryout_replacement_states(p_ids uuid[])
returns table(original_id text,replacement_id text)
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('tryouts.manage'),false) then
    raise exception 'Tryout management permission required' using errcode='42501';
  end if;
  return query select r.original_id,r.replacement_id from private.kha_registration_replacements r
    where r.kind='tryout' and r.original_id in (select x::text from unnest(p_ids) x);
end $$;
revoke all on function public.kha_tryout_replacement_states(uuid[]) from public,anon;
grant execute on function public.kha_tryout_replacement_states(uuid[]) to authenticated;
commit;
