begin;
create table if not exists private.kha_tryout_draft_delete_scope (
  transaction_id bigint not null, submission_id uuid not null,
  primary key(transaction_id,submission_id)
);
alter table private.kha_tryout_draft_delete_scope enable row level security;
revoke all on private.kha_tryout_draft_delete_scope from public,anon,authenticated,service_role;

create or replace function private.kha_protect_tryout_submission()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op='DELETE' then
    if private.kha_test_purge_allowed(tg_table_name,old.id::text) or exists (
      select 1 from private.kha_tryout_draft_delete_scope
      where transaction_id=txid_current() and submission_id=old.id
    ) then return old; end if;
    raise exception 'Tryout submissions must be retained';
  end if;
  if (new.tryout_id,new.family_user_id,new.fee_snapshot_cents,new.payment_due_at_snapshot,new.payment_terms_snapshot,new.sessions_snapshot)
     is distinct from
     (old.tryout_id,old.family_user_id,old.fee_snapshot_cents,old.payment_due_at_snapshot,old.payment_terms_snapshot,old.sessions_snapshot) then
    raise exception 'Registration snapshots cannot be changed';
  end if;
  return new;
end $$;

create or replace function public.kha_delete_tryout_draft(p_id uuid,p_confirmation text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_title text; v_published boolean;
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('tryouts.manage'),false) then
    raise exception 'Tryout management permission required' using errcode='42501';
  end if;
  select title,is_published into v_title,v_published from public.tryout_opportunities where id=p_id for update;
  if not found then raise exception 'Tryout not found'; end if;
  if coalesce(v_published,true) then raise exception 'Close and unpublish the tryout first'; end if;
  if p_confirmation is distinct from v_title then raise exception 'Title confirmation does not match'; end if;
  perform 1 from public.tryout_submissions where tryout_id=p_id for update;
  if exists(select 1 from public.invoices i join public.tryout_submissions s on s.id=i.tryout_submission_id where s.tryout_id=p_id)
    or exists(select 1 from public.tryout_payments p join public.tryout_submissions s on s.id=p.tryout_submission_id where s.tryout_id=p_id)
    or exists(select 1 from public.payment_refund_records r join public.tryout_submissions s on s.id=r.tryout_submission_id where s.tryout_id=p_id)
  then raise exception 'Financial records exist. Use Delete test with financial records if this is a test, or keep it archived.'; end if;
  insert into private.kha_tryout_draft_delete_scope(transaction_id,submission_id)
    select txid_current(),id from public.tryout_submissions where tryout_id=p_id;
  delete from public.tryout_submissions where tryout_id=p_id;
  delete from private.kha_tryout_draft_delete_scope where transaction_id=txid_current();
  delete from public.tryout_sessions where tryout_id=p_id;
  delete from public.tryout_opportunities where id=p_id;
end $$;
revoke all on function public.kha_delete_tryout_draft(uuid,text) from public,anon;
grant execute on function public.kha_delete_tryout_draft(uuid,text) to authenticated;
commit;
