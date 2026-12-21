begin;

-- Seed the shared evaluation workspace when a tryout is created. Existing
-- evaluations and their scores are left intact.
create or replace function private.kha_seed_academy_evaluation(p_id uuid)
returns void
language plpgsql security definer set search_path=pg_catalog,private as $$
declare t public.tryout_opportunities%rowtype;
begin
  select * into t from public.tryout_opportunities where id=p_id;
  if not found then return; end if;
  insert into private.kha_lab_linked_evaluations(tryout_id,event,revision,updated_by)
  values(t.id,jsonb_build_object(
    'id',t.id,'sourceTryoutId',t.id,'name',t.title,
    'age',coalesce(t.age_groups[1],''),'season','Academy tryout','capacity',18,
    'players','[]'::jsonb,'sessions','[]'::jsonb,'archivedSessions','[]'::jsonb,
    'evaluators','[]'::jsonb,'evaluations','[]'::jsonb,'attendance','[]'::jsonb,
    'scoringCriteria',jsonb_build_object(
      'Skater','[["skating","Skating"],["puck","Puck control"],["passing","Passing"],["shooting","Shooting"],["awareness","Hockey awareness"],["defence","Defensive play"],["effort","Effort"]]'::jsonb,
      'Goalie','[["angles","Positioning and angles"],["movement","Footwork"],["tracking","Puck tracking"],["rebounds","Rebound control"],["recovery","Recovery"],["selection","Save selection"],["handling","Puck handling"]]'::jsonb
    )
  ),1,auth.uid())
  on conflict(tryout_id) do nothing;
end $$;

create or replace function private.kha_create_academy_evaluation()
returns trigger
language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.kha_seed_academy_evaluation(new.id);
  return new;
end $$;

revoke all on function private.kha_seed_academy_evaluation(uuid),
  private.kha_create_academy_evaluation() from public,anon,authenticated,service_role;
drop trigger if exists kha_create_academy_evaluation on public.tryout_opportunities;
create trigger kha_create_academy_evaluation
  after insert on public.tryout_opportunities
  for each row execute function private.kha_create_academy_evaluation();

-- Cover existing registrations that have not yet had a workspace opened.
select private.kha_seed_academy_evaluation(t.id)
from public.tryout_opportunities t
where not exists (
  select 1 from private.kha_lab_linked_evaluations e where e.tryout_id=t.id
);
commit;
