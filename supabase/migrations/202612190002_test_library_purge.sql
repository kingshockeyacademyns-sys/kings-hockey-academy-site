-- Master-admin cleanup of a single closed test entry.
-- Run as the database owner. Existing rows are unchanged until the RPC is called.
-- Linked financial history is erased. This does not refund real money.
begin;

create or replace function public.kha_purge_test_library_entry(
  p_kind text, p_id uuid, p_confirmation text default null, p_execute boolean default false
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_title text;
  v_open boolean;
  v_public boolean;
  v_regs bigint[] := '{}';
  v_subs uuid[] := '{}';
  v_invoices uuid[] := '{}';
  v_reg_payments uuid[] := '{}';
  v_try_payments uuid[] := '{}';
  v_refunds bigint := 0;
  v_audit bigint := 0;
  v_items bigint := 0;
  v_requests bigint := 0;
  v_result jsonb;
begin
  if auth.uid() is null or not coalesce((public.kha_my_access()->>'is_master_admin')::boolean, false) then
    raise exception 'Master admin access required' using errcode = '42501';
  end if;

  if p_kind = 'program' then
    select title, is_open, is_schedule_approved into v_title, v_open, v_public
      from public.programs where id = p_id for update;
    if not found then raise exception 'Program not found'; end if;
    if coalesce(v_open, true) or coalesce(v_public, true) then
      raise exception 'Close and archive the program first';
    end if;
    perform 1 from public.registrations where program_id = p_id for update;
    select coalesce(array_agg(id), '{}'::bigint[]) into v_regs
      from public.registrations where program_id = p_id;
  elsif p_kind = 'tryout' then
    select title, is_open, is_published into v_title, v_open, v_public
      from public.tryout_opportunities where id = p_id for update;
    if not found then raise exception 'Tryout not found'; end if;
    if coalesce(v_open, true) or coalesce(v_public, true) then
      raise exception 'Close and unpublish the tryout first';
    end if;
    perform 1 from public.tryout_submissions where tryout_id = p_id for update;
    select coalesce(array_agg(id), '{}'::uuid[]) into v_subs
      from public.tryout_submissions where tryout_id = p_id;
  else
    raise exception 'Unknown entry type';
  end if;

  select coalesce(array_agg(id), '{}'::uuid[]) into v_invoices from public.invoices
    where registration_id = any(v_regs) or tryout_submission_id = any(v_subs);
  select coalesce(array_agg(id), '{}'::uuid[]) into v_reg_payments from public.registration_payments
    where registration_id = any(v_regs);
  select coalesce(array_agg(id), '{}'::uuid[]) into v_try_payments from public.tryout_payments
    where tryout_submission_id = any(v_subs);

  -- Never remove an audit row that also refers to an unrelated financial record.
  if exists (
    select 1 from public.payment_audit_log a
    where (a.invoice_id = any(v_invoices) or a.registration_payment_id = any(v_reg_payments)
      or a.tryout_payment_id = any(v_try_payments))
      and ((a.invoice_id is not null and not (a.invoice_id = any(v_invoices)))
        or (a.registration_payment_id is not null and not (a.registration_payment_id = any(v_reg_payments)))
        or (a.tryout_payment_id is not null and not (a.tryout_payment_id = any(v_try_payments))))
  ) then raise exception 'Financial audit links another entry. Contact the database administrator.'; end if;

  select count(*) into v_audit from public.payment_audit_log
    where invoice_id = any(v_invoices) or registration_payment_id = any(v_reg_payments)
      or tryout_payment_id = any(v_try_payments);
  select count(*) into v_items from public.invoice_items where invoice_id = any(v_invoices);
  if p_kind = 'program' and to_regclass('public.registration_approval_requests') is not null then
    execute 'select count(*) from public.registration_approval_requests where program_id = $1'
      into v_requests using p_id;
  end if;
  if p_kind = 'tryout' and to_regclass('public.tryout_refund_records') is not null then
    execute 'select count(*) from public.tryout_refund_records where tryout_submission_id = any($1)'
      into v_refunds using v_subs;
  end if;

  v_result := jsonb_build_object('title', v_title, 'registrations', cardinality(v_regs)+cardinality(v_subs),
    'invoices', cardinality(v_invoices), 'payments', cardinality(v_reg_payments)+cardinality(v_try_payments),
    'invoice_items', v_items, 'audit_rows', v_audit, 'refunds', v_refunds, 'approval_requests', v_requests);
  if not coalesce(p_execute, false) then return v_result; end if;
  if p_confirmation is distinct from ('DELETE TEST ' || v_title) then
    raise exception 'Type the exact confirmation to delete';
  end if;

  delete from public.payment_audit_log where invoice_id = any(v_invoices)
    or registration_payment_id = any(v_reg_payments) or tryout_payment_id = any(v_try_payments);
  delete from public.invoice_items where invoice_id = any(v_invoices);
  delete from public.invoices where id = any(v_invoices);
  delete from public.registration_payments where id = any(v_reg_payments);
  if p_kind = 'tryout' and to_regclass('public.tryout_refund_records') is not null then
    execute 'delete from public.tryout_refund_records where tryout_submission_id = any($1)' using v_subs;
  end if;
  delete from public.tryout_payments where id = any(v_try_payments);
  if p_kind = 'program' then
    if to_regclass('public.registration_approval_requests') is not null then
      execute 'delete from public.registration_approval_requests where program_id = $1' using p_id;
    end if;
    delete from public.registrations where id = any(v_regs);
    delete from public.program_sessions where program_id = p_id;
    delete from public.programs where id = p_id;
  else
    delete from public.tryout_submissions where id = any(v_subs);
    delete from public.tryout_sessions where tryout_id = p_id;
    delete from public.tryout_opportunities where id = p_id;
  end if;
  -- Keep a minimal record of the administrative action without family details.
  insert into public.payment_audit_log(actor_user_id, event_type, event_details)
    values (auth.uid(), 'test_library_purged', (v_result - 'title') ||
      jsonb_build_object('kind', p_kind, 'entry_id', p_id));
  return v_result;
end;
$$;
revoke all on function public.kha_purge_test_library_entry(text, uuid, text, boolean) from public, anon;
grant execute on function public.kha_purge_test_library_entry(text, uuid, text, boolean) to authenticated;
commit;
