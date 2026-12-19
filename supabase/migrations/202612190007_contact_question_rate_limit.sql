begin;

create table if not exists public.question_rate_limits (
  bucket text primary key,
  window_start timestamptz not null,
  attempts integer not null check (attempts > 0)
);
alter table public.question_rate_limits enable row level security;
revoke all on public.question_rate_limits from public, anon, authenticated;

create or replace function public.check_question_rate_limit(p_ip_hash text, p_email_hash text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / 900) * 900);
  v_bucket text;
  v_count integer;
  v_allowed boolean := true;
begin
  if p_ip_hash !~ '^[a-f0-9]{64}$' or p_email_hash !~ '^[a-f0-9]{64}$'
     or p_ip_hash is null or p_email_hash is null then
    return false;
  end if;
  -- Always acquire buckets in the same order across concurrent requests.
  foreach v_bucket in array array['global', 'ip:' || p_ip_hash, 'email:' || p_email_hash] loop
    insert into public.question_rate_limits as q (bucket, window_start, attempts)
    values (v_bucket, v_start, 1)
    on conflict (bucket) do update set
      window_start = excluded.window_start,
      attempts = case when q.window_start = excluded.window_start then least(q.attempts + 1, 1000000) else 1 end
    returning attempts into v_count;
    if v_count > (case when v_bucket = 'global' then 100 when v_bucket like 'ip:%' then 8 else 4 end) then
      v_allowed := false;
    end if;
  end loop;
  delete from public.question_rate_limits where window_start < now() - interval '1 day';
  return v_allowed;
end;
$$;
revoke all on function public.check_question_rate_limit(text, text) from public, anon, authenticated;
grant execute on function public.check_question_rate_limit(text, text) to service_role;
commit;
