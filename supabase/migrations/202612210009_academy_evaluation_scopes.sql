begin;
create table if not exists private.kha_academy_evaluation_scopes (
  tryout_id uuid not null references public.tryout_opportunities(id) on delete cascade,
  age text not null, event jsonb not null, revision bigint not null default 1,
  updated_at timestamptz not null default now(), updated_by uuid,
  primary key(tryout_id,age)
);
alter table private.kha_academy_evaluation_scopes enable row level security;
revoke all on private.kha_academy_evaluation_scopes from public,anon,authenticated,service_role;

create or replace function public.kha_academy_evaluation_scopes_list()
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('tryouts.manage'),false) then
    raise exception 'Tryout management permission required' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',t.id,'name',t.title,'age',a.age,'team',t.team_slug,
    'published',t.is_published,'open',t.is_open
  ) order by t.team_slug,a.age,t.created_at desc)
  from public.tryout_opportunities t
  cross join lateral (select distinct unnest(case when coalesce(cardinality(t.age_groups),0)=0
    then array['']::text[] else t.age_groups end) as age) a),'[]'::jsonb);
end $$;

create or replace function public.kha_academy_evaluation_scope_get(p_id uuid,p_age text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
declare t public.tryout_opportunities%rowtype; original jsonb; source jsonb;
  ids jsonb; players jsonb; saved jsonb; rev bigint;
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('tryouts.manage'),false) then
    raise exception 'Tryout management permission required' using errcode='42501';
  end if;
  select * into t from public.tryout_opportunities where id=p_id;
  if not found or p_age is null or not (p_age=any(case when coalesce(cardinality(t.age_groups),0)=0
    then array['']::text[] else t.age_groups end)) then raise exception 'Tryout age group not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  original:=public.kha_academy_evaluations_get(p_id);
  source:=original->'source';
  -- Follow replacements to the current registration, matching the existing workspace.
  with recursive descendants as (
    select m.player_id,m.submission_id as id,0 as depth
    from private.kha_lab_linked_players m where m.tryout_id=p_id
    union all
    select d.player_id,r.replacement_id::uuid,d.depth+1 from descendants d
    join private.kha_registration_replacements r on r.kind='tryout' and r.original_id=d.id::text
    where d.depth<32
  ), chosen as (
    select distinct on(d.player_id) d.player_id,s.age_group
    from descendants d join public.tryout_submissions s on s.id=d.id and s.tryout_id=p_id
    order by d.player_id,(s.registration_status='active') desc,d.depth desc
  )
  select coalesce(jsonb_agg(player_id::text),'[]'::jsonb) into ids from chosen
  where coalesce(age_group,coalesce(t.age_groups[1],''))=p_age;
  select coalesce(jsonb_agg(p),'[]'::jsonb) into players from jsonb_array_elements(source->'players') p
    where ids ? (p->>'id');
  source:=jsonb_set(jsonb_set(source,'{players}',players),'{age}',to_jsonb(p_age));
  select event,revision into saved,rev from private.kha_academy_evaluation_scopes
    where tryout_id=p_id and age=p_age;
  return jsonb_build_object('source',source,'saved',coalesce(saved,original->'saved'),
    'legacy',saved is null,'playerIds',ids,'revision',coalesce(rev,0));
end $$;

create or replace function public.kha_academy_evaluation_scope_save(p_id uuid,p_age text,p_event jsonb,p_revision bigint)
returns bigint language plpgsql security definer set search_path=pg_catalog,private as $$
declare rev bigint;
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('tryouts.manage'),false) then
    raise exception 'Tryout management permission required' using errcode='42501';
  end if;
  perform 1 from public.tryout_opportunities t where t.id=p_id and p_age=any(
    case when coalesce(cardinality(t.age_groups),0)=0 then array['']::text[] else t.age_groups end
  ) for update;
  if not found or p_event->>'id' is distinct from p_id::text or p_event->>'age' is distinct from p_age
    or jsonb_typeof(p_event) is distinct from 'object' or octet_length(p_event::text)>8000000
    or p_revision is null or p_revision<0 then raise exception 'Invalid evaluation scope'; end if;
  if p_revision=0 then
    insert into private.kha_academy_evaluation_scopes(tryout_id,age,event,revision,updated_by)
      values(p_id,p_age,p_event,1,auth.uid()) on conflict do nothing returning revision into rev;
  else
    update private.kha_academy_evaluation_scopes set event=p_event,revision=revision+1,
      updated_at=now(),updated_by=auth.uid()
      where tryout_id=p_id and age=p_age and revision=p_revision returning revision into rev;
  end if;
  if rev is null then raise exception 'Workspace changed in another session' using errcode='40001'; end if;
  return rev;
end $$;
revoke all on function public.kha_academy_evaluation_scopes_list(),
  public.kha_academy_evaluation_scope_get(uuid,text),
  public.kha_academy_evaluation_scope_save(uuid,text,jsonb,bigint) from public,anon;
grant execute on function public.kha_academy_evaluation_scopes_list(),
  public.kha_academy_evaluation_scope_get(uuid,text),
  public.kha_academy_evaluation_scope_save(uuid,text,jsonb,bigint) to authenticated;
commit;
