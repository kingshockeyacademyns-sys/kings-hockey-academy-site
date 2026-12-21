begin;
do $$
declare admin_id uuid; t uuid; snapshot jsonb; rev bigint;
begin
  select user_id into admin_id from private.admin_users limit 1;
  select id into t from public.tryout_opportunities o
    order by exists(select 1 from public.tryout_submissions s where s.tryout_id=o.id) desc,created_at desc limit 1;
  if admin_id is null or t is null then raise exception 'No admin or tryout available for smoke test'; end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.kha_lab_linked_list();
  snapshot:=public.kha_lab_linked_get(t);
  if jsonb_typeof(snapshot->'source'->'players')<>'array'
    or jsonb_typeof(snapshot->'source'->'sessions')<>'array' then raise exception 'Invalid snapshot'; end if;
  if exists(select 1 from jsonb_array_elements(snapshot->'source'->'players') p
    where p ? 'name' or p ? 'submission_id') then raise exception 'Private identity exposed'; end if;
  rev:=(snapshot->>'revision')::bigint;
  perform public.kha_lab_linked_save(t,jsonb_build_object('id',t),rev);
  if (public.kha_lab_linked_get(t)->>'revision')::bigint<>rev+1 then raise exception 'Revision failed'; end if;
  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.kha_lab_linked_list();
    raise exception 'Unauthenticated access was not rejected';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
