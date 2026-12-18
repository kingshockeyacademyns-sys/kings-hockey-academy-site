begin;

create or replace function public.kha_payment_action(
  p_action text, p_kind text, p_source_id text, p_amount bigint default null,
  p_method text default null, p_date date default null, p_reference text default null,
  p_payment_id uuid default null, p_decision text default null, p_note text default null
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid:=auth.uid(); v_owner uuid; v_approved boolean; v_id uuid; v_source text;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if p_action='cancel_tryout' then
    if p_kind is distinct from 'tryout' or p_source_id is null
       or p_source_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Invalid tryout registration';
    end if;
    select family_user_id, registration_status='active' into v_owner,v_approved
      from public.tryout_submissions where id=p_source_id::uuid for update;
    if not found or v_owner is distinct from v_uid then
      raise exception 'Registration is not linked to this family' using errcode='42501';
    end if;
    if not coalesce(v_approved,false) then raise exception 'Registration is already cancelled'; end if;
    if exists(select 1 from public.tryout_payments where tryout_submission_id=p_source_id::uuid
      and status in ('reported','confirmed')) then
      raise exception 'Contact the academy to cancel a registration with a reported or confirmed payment';
    end if;
    update public.tryout_submissions set registration_status='cancelled',cancelled_at=now(),
      cancellation_reason='Cancelled by family' where id=p_source_id::uuid;
    update public.invoices set invoice_status='cancelled',updated_at=now()
      where tryout_submission_id=p_source_id::uuid returning id into v_id;
    if v_id is not null then
      insert into public.payment_audit_log(invoice_id,actor_user_id,event_type,event_details)
        values(v_id,v_uid,'tryout_registration_cancelled',
          jsonb_build_object('tryout_submission_id',p_source_id::uuid,'reason','Cancelled by family'));
    end if;
    return p_source_id::uuid;
  end if;
  if p_action in ('record','review') and not coalesce(private.has_admin_permission('families.manage'),false) then
    raise exception 'Payment management permission required' using errcode='42501';
  end if;
  if p_action='review' then
    if p_kind='program' then
      select registration_id::text into v_source from public.registration_payments where id=p_payment_id;
    elsif p_kind='tryout' then
      select tryout_submission_id::text into v_source from public.tryout_payments where id=p_payment_id;
    else raise exception 'Invalid source'; end if;
    if v_source is null then raise exception 'Payment not found'; end if;
  else v_source:=p_source_id;
  end if;
  perform private.kha_payment_due(p_kind,v_source);
  if p_kind='program' then
    select family_user_id,admin_approved into v_owner,v_approved from public.registrations where id=v_source::bigint;
  else
    select family_user_id,registration_status='active' into v_owner,v_approved from public.tryout_submissions where id=v_source::uuid;
  end if;
  if not coalesce(v_approved,false) then raise exception 'Registration is not approved'; end if;
  if p_action='report' and v_owner is distinct from v_uid then
    raise exception 'Registration is not linked to this family' using errcode='42501';
  end if;
  if p_action in ('report','record') then
    if p_amount is null or p_amount <= 0 or p_method not in ('etransfer','cash','cheque')
       or p_method is null or p_date is null or p_date > current_date
       or char_length(coalesce(p_reference,'')) > 160 or char_length(coalesce(p_note,'')) > 1000 then
      raise exception 'Invalid payment details';
    end if;
    if p_kind='program' then
      insert into public.registration_payments(registration_id,amount_cents,method,payment_date,reference,status,reported_by,created_by,verified_by,verified_at,admin_note)
      values(v_source::bigint,p_amount,p_method,p_date,nullif(p_reference,''),case when p_action='report' then 'reported' else 'confirmed' end,
        case when p_action='report' then v_uid end,v_uid,case when p_action='record' then v_uid end,
        case when p_action='record' then now() end,case when p_action='record' then nullif(p_note,'') end) returning id into v_id;
    else
      insert into public.tryout_payments(tryout_submission_id,amount_cents,method,payment_date,reference,status,reported_by,created_by,verified_by,verified_at,admin_note)
      values(v_source::uuid,p_amount,p_method,p_date,nullif(p_reference,''),case when p_action='report' then 'reported' else 'confirmed' end,
        case when p_action='report' then v_uid end,v_uid,case when p_action='record' then v_uid end,
        case when p_action='record' then now() end,case when p_action='record' then nullif(p_note,'') end) returning id into v_id;
    end if;
  elsif p_action='review' then
    if p_decision not in ('confirm','reject') or p_decision is null or char_length(coalesce(p_note,''))>1000 then
      raise exception 'Invalid review';
    end if;
    if p_kind='program' then
      update public.registration_payments set status=case when p_decision='confirm' then 'confirmed' else 'rejected' end,
        verified_by=case when p_decision='confirm' then v_uid end, verified_at=case when p_decision='confirm' then now() end,
        admin_note=nullif(p_note,'') where id=p_payment_id and status='reported' returning id into v_id;
    else
      update public.tryout_payments set status=case when p_decision='confirm' then 'confirmed' else 'rejected' end,
        verified_by=case when p_decision='confirm' then v_uid end, verified_at=case when p_decision='confirm' then now() end,
        admin_note=nullif(p_note,'') where id=p_payment_id and status='reported' returning id into v_id;
    end if;
    if v_id is null then raise exception 'Payment is no longer awaiting review'; end if;
  else raise exception 'Invalid payment action';
  end if;
  return v_id;
end $$;

commit;

