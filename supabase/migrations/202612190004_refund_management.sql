-- Refund reporting, reference warnings and optional registration cancellation.
begin;

create table public.program_registration_cancellations (
  registration_id bigint primary key references public.registrations(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 1000),
  cancelled_by uuid not null references auth.users(id),
  cancelled_at timestamptz not null default now()
);
alter table public.program_registration_cancellations enable row level security;
revoke all on public.program_registration_cancellations from public, anon, authenticated, service_role;

create function public.kha_refund_reference_count(p_reference text)
returns bigint language plpgsql stable security definer set search_path = ''
as $$
declare v_count bigint;
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('families.manage'),false) then
    raise exception 'Payment management permission required' using errcode='42501';
  end if;
  if char_length(btrim(coalesce(p_reference,''))) not between 3 and 160 then
    raise exception 'Enter a refund reference';
  end if;
  select (select count(*) from public.payment_refund_records where lower(btrim(reference))=lower(btrim(p_reference))) +
    (select count(*) from public.tryout_refund_records where lower(btrim(reference))=lower(btrim(p_reference)))
    into v_count;
  return v_count;
end $$;
revoke all on function public.kha_refund_reference_count(text) from public, anon;
grant execute on function public.kha_refund_reference_count(text) to authenticated;

create function public.kha_program_cancellation_history(p_ids bigint[])
returns table(registration_id text, reason text, cancelled_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select c.registration_id::text,c.reason,c.cancelled_at
  from public.program_registration_cancellations c
  join public.registrations r on r.id=c.registration_id
  where auth.uid() is not null and c.registration_id=any(p_ids)
    and (coalesce(private.has_admin_permission('families.manage'),false) or r.family_user_id=auth.uid());
$$;
revoke all on function public.kha_program_cancellation_history(bigint[]) from public, anon;
grant execute on function public.kha_program_cancellation_history(bigint[]) to authenticated;

-- Serialize payment inserts with cancellation and reject new payments for
-- cancelled registrations. Existing confirmed payments remain immutable.
create function private.kha_guard_cancelled_program_payment()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.registrations where id=new.registration_id for update;
  if exists(select 1 from public.program_registration_cancellations where registration_id=new.registration_id) then
    raise exception 'This registration is cancelled';
  end if;
  return new;
end $$;
revoke all on function private.kha_guard_cancelled_program_payment() from public, anon, authenticated;
create trigger kha_guard_cancelled_program_payment before insert on public.registration_payments
  for each row execute function private.kha_guard_cancelled_program_payment();

create function public.kha_cancel_refunded_registration(p_kind text,p_source_id text,p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_paid numeric; v_refunded numeric; v_pending numeric; v_invoice uuid;
  v_payment uuid; v_uid uuid := auth.uid();
begin
  if v_uid is null or not coalesce(private.has_admin_permission('families.manage'),false) then
    raise exception 'Payment management permission required' using errcode='42501';
  end if;
  if char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then
    raise exception 'Enter a cancellation reason';
  end if;
  if p_kind='program' and p_source_id ~ '^[0-9]+$' then
    perform 1 from public.registrations where id=p_source_id::bigint and admin_approved for update;
    if not found then raise exception 'Approved registration not found'; end if;
    if exists(select 1 from public.program_registration_cancellations where registration_id=p_source_id::bigint) then
      raise exception 'Registration is already cancelled';
    end if;
    select coalesce(sum(amount_cents) filter(where status='confirmed'),0),
      coalesce(sum(amount_cents) filter(where status='reported'),0),min(id::text)::uuid
      into v_paid,v_pending,v_payment from public.registration_payments where registration_id=p_source_id::bigint;
    select coalesce(sum(amount_cents),0) into v_refunded from public.payment_refund_records where registration_id=p_source_id::bigint;
    select id into v_invoice from public.invoices where registration_id=p_source_id::bigint;
  elsif p_kind='tryout' and p_source_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if not coalesce(private.has_admin_permission('tryouts.manage'),false) then
      raise exception 'Tryout management permission required' using errcode='42501';
    end if;
    perform 1 from public.tryout_submissions where id=p_source_id::uuid and registration_status='active' for update;
    if not found then raise exception 'Active tryout registration not found'; end if;
    select coalesce(sum(amount_cents) filter(where status='confirmed'),0),
      coalesce(sum(amount_cents) filter(where status='reported'),0),min(id::text)::uuid
      into v_paid,v_pending,v_payment from public.tryout_payments where tryout_submission_id=p_source_id::uuid;
    select coalesce(sum(amount_cents),0) into v_refunded from public.payment_refund_records where tryout_submission_id=p_source_id::uuid;
    select v_refunded+coalesce(sum(amount_cents),0) into v_refunded
      from public.tryout_refund_records where tryout_submission_id=p_source_id::uuid;
    select id into v_invoice from public.invoices where tryout_submission_id=p_source_id::uuid;
  else raise exception 'Invalid registration';
  end if;
  if v_pending>0 then raise exception 'Review pending payment reports first'; end if;
  if v_refunded<>v_paid then raise exception 'Record the full remaining refund before cancelling'; end if;
  if p_kind='tryout' then
    update public.tryout_submissions set registration_status='cancelled',cancelled_at=now(),
      cancellation_reason=btrim(p_reason) where id=p_source_id::uuid;
    update public.invoices set invoice_status='cancelled',updated_at=now() where id=v_invoice;
    insert into public.payment_audit_log(invoice_id,actor_user_id,event_type,event_details)
      values(v_invoice,v_uid,'tryout_registration_cancelled',jsonb_build_object(
        'tryout_submission_id',p_source_id,'reason',btrim(p_reason)));
  else
    insert into public.program_registration_cancellations(registration_id,reason,cancelled_by)
      values(p_source_id::bigint,btrim(p_reason),v_uid);
    update public.invoices set invoice_status='cancelled',updated_at=now() where id=v_invoice;
    insert into public.payment_audit_log(invoice_id,registration_payment_id,actor_user_id,event_type,event_details)
      values(v_invoice,v_payment,v_uid,'program_registration_cancelled',
        jsonb_build_object('registration_id',p_source_id,'reason',btrim(p_reason)));
  end if;
end $$;
revoke all on function public.kha_cancel_refunded_registration(text,text,text) from public, anon;
grant execute on function public.kha_cancel_refunded_registration(text,text,text) to authenticated;

-- Record and cancel in one transaction so a failed cancellation rolls back
-- the new refund record as well.
create function public.kha_record_refund_and_cancel(
  p_kind text,p_source_id text,p_amount bigint,p_method text,p_date date,
  p_reference text,p_reason text,p_request_id uuid,p_cancel_reason text
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  v_id:=public.kha_record_refund(p_kind,p_source_id,p_amount,p_method,p_date,p_reference,p_reason,p_request_id);
  perform public.kha_cancel_refunded_registration(p_kind,p_source_id,p_cancel_reason);
  return v_id;
end $$;
revoke all on function public.kha_record_refund_and_cancel(text,text,bigint,text,date,text,text,uuid,text) from public, anon;
grant execute on function public.kha_record_refund_and_cancel(text,text,bigint,text,date,text,text,uuid,text) to authenticated;
commit;
