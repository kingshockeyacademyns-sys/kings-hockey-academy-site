-- Permanent deletion is restricted to closed library entries without financial history.
-- Run as a database migration. No existing records are changed by this migration.
begin;

create or replace function public.kha_delete_library_test(
  p_kind text, p_id uuid, p_confirmation text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_open boolean;
  v_published boolean;
begin
  if p_kind = 'program' then
    if not coalesce(public.kha_has_admin_permission('programs.manage'), false) then
      raise exception 'Program management permission required';
    end if;
    select title, is_open into v_title, v_open
      from public.programs where id = p_id for update;
    if not found then raise exception 'Program not found'; end if;
    if v_open then raise exception 'Close and archive the program first'; end if;
    if p_confirmation is distinct from v_title then raise exception 'Title confirmation does not match'; end if;
    if exists (select 1 from public.invoices i join public.registrations r on r.id = i.registration_id where r.program_id = p_id)
      or exists (select 1 from public.registration_payments p join public.registrations r on r.id = p.registration_id where r.program_id = p_id) then
      raise exception 'Financial records exist. Archive this program to preserve its history.';
    end if;
    delete from public.registrations where program_id = p_id;
    delete from public.program_sessions where program_id = p_id;
    delete from public.programs where id = p_id;
  elsif p_kind = 'tryout' then
    if not coalesce(public.kha_has_admin_permission('tryouts.manage'), false) then
      raise exception 'Tryout management permission required';
    end if;
    select title, is_open, is_published into v_title, v_open, v_published
      from public.tryout_opportunities where id = p_id for update;
    if not found then raise exception 'Tryout not found'; end if;
    if v_open or v_published then raise exception 'Close and unpublish the tryout first'; end if;
    if p_confirmation is distinct from v_title then raise exception 'Title confirmation does not match'; end if;
    if exists (select 1 from public.invoices i join public.tryout_submissions s on s.id = i.tryout_submission_id where s.tryout_id = p_id)
      or exists (select 1 from public.tryout_payments p join public.tryout_submissions s on s.id = p.tryout_submission_id where s.tryout_id = p_id) then
      raise exception 'Financial records exist. Archive this tryout to preserve its history.';
    end if;
    delete from public.tryout_submissions where tryout_id = p_id;
    delete from public.tryout_sessions where tryout_id = p_id;
    delete from public.tryout_opportunities where id = p_id;
  else
    raise exception 'Unknown library entry type';
  end if;
end;
$$;
revoke all on function public.kha_delete_library_test(text, uuid, text) from public, anon;
grant execute on function public.kha_delete_library_test(text, uuid, text) to authenticated;
commit;
