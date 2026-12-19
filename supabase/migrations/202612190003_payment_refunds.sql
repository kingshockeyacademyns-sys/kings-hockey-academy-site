-- Record money already returned outside the website. No funds are transferred.
begin;

create table public.payment_refund_records (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  registration_id bigint references public.registrations(id) on delete cascade,
  tryout_submission_id uuid references public.tryout_submissions(id) on delete cascade,
  amount_cents bigint not null check (amount_cents > 0),
  method text not null check (method in ('etransfer','cash','cheque')),
  refund_date date not null,
  reference text not null check (char_length(btrim(reference)) between 3 and 160),
  reason text not null check (char_length(btrim(reason)) between 3 and 1000),
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check ((registration_id is not null) <> (tryout_submission_id is not null))
);
create index on public.payment_refund_records(registration_id);
create index on public.payment_refund_records(tryout_submission_id);
alter table public.payment_refund_records enable row level security;
revoke all on public.payment_refund_records from public, anon, authenticated, service_role;

create function public.kha_record_refund(
  p_kind text, p_source_id text, p_amount bigint, p_method text,
  p_date date, p_reference text, p_reason text, p_request_id uuid
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_paid numeric;
  v_refunded numeric;
  v_legacy numeric := 0;
  v_id uuid;
  v_invoice uuid;
  v_payment uuid;
  v_existing public.payment_refund_records%rowtype;
begin
  if v_uid is null or not coalesce(private.has_admin_permission('families.manage'),false) then
    raise exception 'Payment management permission required' using errcode='42501';
  end if;
  if p_request_id is null or p_amount is null or p_amount <= 0
     or p_method is null or p_method not in ('etransfer','cash','cheque')
     or p_date is null or p_date > current_date
     or char_length(btrim(coalesce(p_reference,''))) not between 3 and 160
     or char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then
    raise exception 'Enter a valid amount, date, method, reference and reason';
  end if;
  if p_kind='program' and p_source_id ~ '^[0-9]+$' then
    perform 1 from public.registrations where id=p_source_id::bigint and admin_approved for update;
    if not found then raise exception 'Approved registration not found'; end if;
  elsif p_kind='tryout' and p_source_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    perform 1 from public.tryout_submissions where id=p_source_id::uuid and registration_status='active' for update;
    if not found then raise exception 'Active tryout registration not found'; end if;
  else
    raise exception 'Invalid registration';
  end if;
  select * into v_existing from public.payment_refund_records where request_id=p_request_id;
  if found then
    if v_existing.recorded_by=v_uid and v_existing.amount_cents=p_amount
       and v_existing.method=p_method and v_existing.refund_date=p_date
       and v_existing.reference=btrim(p_reference) and v_existing.reason=btrim(p_reason)
       and ((p_kind='program' and v_existing.registration_id::text=p_source_id)
         or (p_kind='tryout' and v_existing.tryout_submission_id::text=p_source_id)) then
      return v_existing.id;
    end if;
    raise exception 'This refund request was already used';
  end if;
  if p_kind='program' then
    select coalesce(sum(amount_cents),0), min(id::text)::uuid into v_paid,v_payment
      from public.registration_payments where registration_id=p_source_id::bigint and status='confirmed';
    select coalesce(sum(amount_cents),0) into v_refunded from public.payment_refund_records
      where registration_id=p_source_id::bigint;
    select id into v_invoice from public.invoices where registration_id=p_source_id::bigint;
  else
    select coalesce(sum(amount_cents),0), min(id::text)::uuid into v_paid,v_payment
      from public.tryout_payments where tryout_submission_id=p_source_id::uuid and status='confirmed';
    select coalesce(sum(amount_cents),0) into v_refunded from public.payment_refund_records
      where tryout_submission_id=p_source_id::uuid;
    select coalesce(sum(amount_cents),0) into v_legacy from public.tryout_refund_records
      where tryout_submission_id=p_source_id::uuid;
    select id into v_invoice from public.invoices where tryout_submission_id=p_source_id::uuid;
  end if;
  if p_amount > v_paid-v_refunded-v_legacy then
    raise exception 'Refund exceeds the confirmed amount still available to refund';
  end if;
  insert into public.payment_refund_records(request_id,registration_id,tryout_submission_id,
    amount_cents,method,refund_date,reference,reason,recorded_by)
  values(p_request_id,case when p_kind='program' then p_source_id::bigint end,
    case when p_kind='tryout' then p_source_id::uuid end,p_amount,p_method,p_date,
    btrim(p_reference),btrim(p_reason),v_uid) returning id into v_id;
  insert into public.payment_audit_log(invoice_id,registration_payment_id,tryout_payment_id,actor_user_id,event_type,event_details)
  values(v_invoice,case when p_kind='program' then v_payment end,
    case when p_kind='tryout' then v_payment end,v_uid,'refund_recorded',
    jsonb_build_object('refund_id',v_id,'amount_cents',p_amount,'method',p_method,
      'refund_date',p_date,'reference',btrim(p_reference),'reason',btrim(p_reason)));
  return v_id;
end $$;
revoke all on function public.kha_record_refund(text,text,bigint,text,date,text,text,uuid) from public, anon;
grant execute on function public.kha_record_refund(text,text,bigint,text,date,text,text,uuid) to authenticated;

create function public.kha_refund_history(p_program_ids bigint[], p_tryout_ids uuid[])
returns table(id uuid, source_type text, source_id text, amount_cents bigint,
  method text, refund_date date, reference text, reason text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select f.id, case when f.registration_id is not null then 'program' else 'tryout' end,
    coalesce(f.registration_id::text,f.tryout_submission_id::text), f.amount_cents,
    f.method,f.refund_date,f.reference,
    case when coalesce(private.has_admin_permission('families.manage'),false) then f.reason else null end,
    f.created_at
  from public.payment_refund_records f
  left join public.registrations r on r.id=f.registration_id
  left join public.tryout_submissions t on t.id=f.tryout_submission_id
  where auth.uid() is not null
    and (f.registration_id=any(p_program_ids) or f.tryout_submission_id=any(p_tryout_ids))
    and (coalesce(private.has_admin_permission('families.manage'),false)
      or r.family_user_id=auth.uid() or t.family_user_id=auth.uid())
  order by f.created_at desc;
$$;
revoke all on function public.kha_refund_history(bigint[],uuid[]) from public, anon;
grant execute on function public.kha_refund_history(bigint[],uuid[]) to authenticated;

-- Existing full-refund cancellation records only the amount not already refunded.
create or replace function public.kha_cancel_tryout_registration(p_id uuid,p_reason text,p_refund_reference text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_status text; v_paid numeric; v_pending numeric; v_refunded numeric;
  v_remaining numeric; v_invoice uuid;
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('tryouts.manage'),false) then
    raise exception 'Tryout management permission required' using errcode='42501';
  end if;
  if char_length(btrim(coalesce(p_reason,''))) not between 3 and 1000 then raise exception 'Enter a cancellation reason'; end if;
  select registration_status into v_status from public.tryout_submissions where id=p_id for update;
  if not found or v_status <> 'active' then raise exception 'Registration is not active'; end if;
  select coalesce(sum(amount_cents) filter(where status='confirmed'),0),
    coalesce(sum(amount_cents) filter(where status='reported'),0)
    into v_paid,v_pending from public.tryout_payments where tryout_submission_id=p_id;
  if v_pending>0 then raise exception 'Review pending payment reports before cancelling'; end if;
  select coalesce(sum(amount_cents),0) into v_refunded from public.payment_refund_records where tryout_submission_id=p_id;
  v_remaining := greatest(0,v_paid-v_refunded);
  select id into v_invoice from public.invoices where tryout_submission_id=p_id;
  if v_remaining>0 then
    if not coalesce(private.has_admin_permission('families.manage'),false) then
      raise exception 'Payment management permission required to record a refund' using errcode='42501';
    end if;
    if char_length(btrim(coalesce(p_refund_reference,''))) not between 3 and 160 then
      raise exception 'Enter the reference for the remaining refund already returned';
    end if;
    insert into public.tryout_refund_records(tryout_submission_id,amount_cents,reference,reason,recorded_by)
      values(p_id,v_remaining::bigint,btrim(p_refund_reference),btrim(p_reason),auth.uid());
  end if;
  update public.tryout_submissions set registration_status='cancelled',cancelled_at=now(),cancellation_reason=btrim(p_reason) where id=p_id;
  update public.invoices set invoice_status='cancelled',updated_at=now() where id=v_invoice;
  insert into public.payment_audit_log(invoice_id,actor_user_id,event_type,event_details)
    values(v_invoice,auth.uid(),'tryout_registration_cancelled',jsonb_build_object(
      'tryout_submission_id',p_id,'reason',btrim(p_reason),'refund_recorded_cents',v_remaining,
      'refund_reference',nullif(btrim(p_refund_reference),'')));
end $$;
revoke all on function public.kha_cancel_tryout_registration(uuid,text,text) from public,anon;
grant execute on function public.kha_cancel_tryout_registration(uuid,text,text) to authenticated;

-- Include new refund rows in the existing test-cleanup preview. The foreign
-- keys remove them with their selected registration during an approved purge.
do $patch$
declare v_def text; v_anchor text := 'v_result := jsonb_build_object';
begin
  select pg_get_functiondef('public.kha_purge_test_library_entry(text,uuid,text,boolean)'::regprocedure)
    into v_def;
  if strpos(v_def,v_anchor)=0 then raise exception 'Unexpected test cleanup function'; end if;
  v_def := replace(v_def,v_anchor,
    'select v_refunds + count(*) into v_refunds from public.payment_refund_records ' ||
    'where registration_id = any(v_regs) or tryout_submission_id = any(v_subs); ' || v_anchor);
  execute v_def;
end;
$patch$;

commit;
