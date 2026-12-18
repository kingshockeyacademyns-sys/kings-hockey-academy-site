begin;

create or replace function private.kha_single_tryout_age()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if coalesce(cardinality(new.age_groups), 0) <> 1
     or not coalesce(new.age_groups[1] in ('U9','U11','U13','U15'), false) then
    raise exception 'Choose exactly one tryout age group';
  end if;
  return new;
end $$;

drop trigger if exists kha_single_tryout_age on public.tryout_opportunities;
create trigger kha_single_tryout_age
  before insert or update of age_groups on public.tryout_opportunities
  for each row execute function private.kha_single_tryout_age();

create or replace function private.kha_snapshot_tryout()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  t public.tryout_opportunities%rowtype;
  local_today date := (now() at time zone 'America/Halifax')::date;
  cutoff_year integer;
  age_at_cutoff integer;
  calculated_group text;
begin
  select * into t from public.tryout_opportunities where id=new.tryout_id for update;
  if not found or t.team_slug is distinct from new.team_slug or not t.is_published or not t.is_open then
    raise exception 'This tryout is unavailable';
  end if;
  if coalesce(cardinality(t.age_groups),0) <> 1 then
    raise exception 'This tryout needs one age group before accepting registrations';
  end if;
  if new.date_of_birth is null or new.date_of_birth > local_today then
    raise exception 'Enter a valid date of birth';
  end if;
  cutoff_year := extract(year from local_today)::integer;
  if extract(month from local_today) < 7 or
     (extract(month from local_today)=7 and extract(day from local_today)<31) then
    cutoff_year := cutoff_year-1;
  end if;
  age_at_cutoff := cutoff_year-extract(year from new.date_of_birth)::integer
    - case when extract(month from new.date_of_birth)>7 then 1 else 0 end;
  calculated_group := case
    when age_at_cutoff < 0 then null
    when age_at_cutoff <= 6 then 'U7'
    when age_at_cutoff <= 8 then 'U9'
    when age_at_cutoff <= 10 then 'U11'
    when age_at_cutoff <= 12 then 'U13'
    when age_at_cutoff <= 14 then 'U15'
    when age_at_cutoff <= 17 then 'U18'
    when age_at_cutoff <= 20 then 'U21'
    else 'Over U21' end;
  if calculated_group is distinct from t.age_groups[1] then
    raise exception 'The date of birth does not match this tryout age group';
  end if;
  new.age_group := calculated_group;
  new.family_user_id := auth.uid();
  new.submission_request_id := coalesce(new.submission_request_id,gen_random_uuid());
  new.registration_status := 'active';
  new.cancelled_at := null;
  new.cancellation_reason := null;
  new.fee_snapshot_cents := t.fee_cents;
  new.payment_due_at_snapshot := t.payment_due_at;
  new.payment_terms_snapshot := t.payment_terms;
  new.sessions_snapshot := private.kha_tryout_schedule(t.id);
  if t.fee_cents > 0 and jsonb_array_length(new.sessions_snapshot)=0 then
    raise exception 'A paid tryout must have a schedule';
  end if;
  return new;
end $$;

commit;
