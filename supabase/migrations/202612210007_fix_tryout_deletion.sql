begin;

-- Remove only unpublished tryouts without financial history.
create or replace function public.kha_delete_tryout_draft(
  p_id uuid, p_confirmation text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_title text; v_published boolean;
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('tryouts.manage'), false) then
    raise exception 'Tryout management permission required' using errcode='42501';
  end if;
  select title, is_published into v_title, v_published
    from public.tryout_opportunities where id=p_id for update;
  if not found then raise exception 'Tryout not found'; end if;
  if coalesce(v_published,true) then raise exception 'Close and unpublish the tryout first'; end if;
  if p_confirmation is distinct from v_title then raise exception 'Title confirmation does not match'; end if;
  perform 1 from public.tryout_submissions where tryout_id=p_id for update;
  if exists(select 1 from public.invoices i join public.tryout_submissions s on s.id=i.tryout_submission_id where s.tryout_id=p_id)
    or exists(select 1 from public.tryout_payments p join public.tryout_submissions s on s.id=p.tryout_submission_id where s.tryout_id=p_id)
    or exists(select 1 from public.payment_refund_records r join public.tryout_submissions s on s.id=r.tryout_submission_id where s.tryout_id=p_id)
  then
    raise exception 'Financial records exist. Use Delete test with financial records if this is a test, or keep it archived.';
  end if;
  delete from public.tryout_submissions where tryout_id=p_id;
  delete from public.tryout_sessions where tryout_id=p_id;
  delete from public.tryout_opportunities where id=p_id;
end $$;

-- Linked academy workspaces belong to the deleted tryout.
create or replace function private.kha_remove_deleted_tryout_workspace()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.kha_lab_linked_evaluations where tryout_id=old.id;
  delete from private.kha_lab_linked_players where tryout_id=old.id;
  delete from private.kha_lab_linked_sessions where tryout_id=old.id;
  return old;
end $$;
revoke all on function private.kha_remove_deleted_tryout_workspace() from public,anon,authenticated,service_role;
drop trigger if exists kha_remove_deleted_tryout_workspace on public.tryout_opportunities;
create trigger kha_remove_deleted_tryout_workspace after delete on public.tryout_opportunities
  for each row execute function private.kha_remove_deleted_tryout_workspace();
revoke all on function public.kha_delete_tryout_draft(uuid,text) from public,anon;
grant execute on function public.kha_delete_tryout_draft(uuid,text) to authenticated;
commit;
