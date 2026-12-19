begin;

create function public.kha_admin_payment_page(
  p_page integer default 1, p_size integer default 10,
  p_search text default '', p_filter text default 'all'
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  result jsonb;
  page_size integer:=greatest(1,least(coalesce(p_size,10),50));
  requested integer:=greatest(1,coalesce(p_page,1));
begin
  if auth.uid() is null or not coalesce(private.has_admin_permission('families.manage'),false) then
    raise exception 'Payment management permission required' using errcode='42501';
  end if;
  if p_filter is null or p_filter not in ('all','review','outstanding','paid') then
    raise exception 'Invalid payment filter';
  end if;
  if length(coalesce(p_search,''))>200 then raise exception 'Search is too long'; end if;
  with sources as materialized (
    select 'program'::text kind,r.id::text sid,r.family_user_id,r.email,r.guardian_name,
      r.player_first,r.player_last,r.created_at,r.amount_due_cents due,
      (c.registration_id is not null) cancelled,
      jsonb_build_object('id',r.id,'program_id',r.program_id,'program_type',r.program_type,
        'player_first',r.player_first,'player_last',r.player_last,'email',r.email,
        'guardian_name',r.guardian_name,'family_user_id',r.family_user_id,
        'selected_session_ids',r.selected_session_ids,'created_at',r.created_at,
        'program',jsonb_build_object('title',p.title,'season',p.season,'fee',p.fee,'session_count',p.session_count)) payload
    from public.registrations r join public.programs p on p.id=r.program_id
    left join public.program_registration_cancellations c on c.registration_id=r.id
    where r.admin_approved
    union all
    select 'tryout',s.id::text,s.family_user_id,s.email,s.guardian_name,s.player_first,s.player_last,
      s.created_at,s.fee_snapshot_cents,s.registration_status='cancelled',
      jsonb_build_object('id',s.id,'tryout_id',s.tryout_id,'player_first',s.player_first,
        'player_last',s.player_last,'date_of_birth',s.date_of_birth,'age_group',s.age_group,
        'guardian_name',s.guardian_name,'email',s.email,'family_user_id',s.family_user_id,
        'fee_snapshot_cents',s.fee_snapshot_cents,'payment_due_at_snapshot',s.payment_due_at_snapshot,
        'sessions_snapshot',s.sessions_snapshot,'registration_status',s.registration_status,
        'created_at',s.created_at,'tryout',jsonb_build_object('title',t.title,'team_name',t.team_name))
    from public.tryout_submissions s join public.tryout_opportunities t on t.id=s.tryout_id
    where s.fee_snapshot_cents>0
  ), enriched as materialized (
    select s.*,
      coalesce(s.family_user_id::text,'email:'||nullif(lower(btrim(s.email)),''),s.kind||'-'||s.sid) family_key,
      coalesce(pay.confirmed,0) confirmed,coalesce(pay.reported,0) reported,
      coalesce(pay.report_count,0) report_count,coalesce(legacy.total,0)+coalesce(ref.total,0) refunded
    from sources s
    left join lateral (
      select sum(amount_cents) filter(where status='confirmed') confirmed,
        sum(amount_cents) filter(where status='reported') reported,
        count(*) filter(where status='reported') report_count
      from public.registration_payments p
      where p.registration_id=case when s.kind='program' then s.sid::bigint end
      having s.kind='program'
      union all
      select sum(amount_cents) filter(where status='confirmed'),
        sum(amount_cents) filter(where status='reported'),
        count(*) filter(where status='reported')
      from public.tryout_payments p where p.tryout_submission_id=case when s.kind='tryout' then s.sid::uuid end
      having s.kind='tryout'
    ) pay on true
    left join lateral (
      select sum(f.amount_cents) total
      from public.payment_refund_records f where
        f.registration_id=case when s.kind='program' then s.sid::bigint end or
        f.tryout_submission_id=case when s.kind='tryout' then s.sid::uuid end
    ) ref on true
    left join lateral (
      select sum(f.amount_cents) total
      from public.tryout_refund_records f where f.tryout_submission_id=case when s.kind='tryout' then s.sid::uuid end
    ) legacy on true
  ), rows as materialized (
    select e.*,
      case when cancelled then 0 when due is null then null else greatest(0,due-confirmed) end balance,
      case when cancelled then 'cancelled' when due is null then 'amount_to_confirm'
        when confirmed>=due then 'paid' when confirmed>0 then 'partial' else 'unpaid' end status
    from enriched e
  ), families as materialized (
    select family_key, min(coalesce(nullif(guardian_name,''),email,'Unlinked family')) name,
      coalesce(sum(balance),0) balance,coalesce(sum(reported) filter(where not cancelled),0) pending,
      count(*) filter(where not cancelled) active,
      bool_and(status='paid') filter(where not cancelled) all_paid,
      bool_or(concat_ws(' ',guardian_name,email,player_first,player_last,
        payload->>'program_type',payload->'program'->>'title',payload->'tryout'->>'title')
        ilike '%'||replace(replace(replace(btrim(coalesce(p_search,'')),'\','\\'),'%','\%'),'_','\_')||'%' escape '\') matched
    from rows group by family_key
  ), filtered as materialized (
    select * from families where matched and (p_filter='all' or
      (p_filter='review' and pending>0) or (p_filter='outstanding' and balance>0) or
      (p_filter='paid' and active>0 and all_paid))
  ), bounds as (
    select count(*) n,greatest(1,ceil(count(*)::numeric/page_size)::integer) pages from filtered
  ), page as (
    select f.*,row_number() over(order by (pending>0) desc,balance desc,lower(name),family_key) rn
    from filtered f
  ), selected as (
    select p.* from page p cross join bounds b
    where p.rn>(least(requested,b.pages)-1)::bigint*page_size
      and p.rn<=least(requested,b.pages)::bigint*page_size
  ), details as (
    select r.*,p.rn,
      coalesce(pay.history,'[]'::jsonb) payments,coalesce(ref.history,'[]'::jsonb) refunds,
      legacy.refund,inv.invoice
    from selected p join rows r on r.family_key=p.family_key
    left join lateral (
      select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id) history
      from public.registration_payments x where x.registration_id=case when r.kind='program' then r.sid::bigint end
    ) pp on true
    left join lateral (
      select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id) history
      from public.tryout_payments x where x.tryout_submission_id=case when r.kind='tryout' then r.sid::uuid end
    ) tp on true
    left join lateral (select case when r.kind='program' then pp.history else tp.history end history) pay on true
    left join lateral (
      select jsonb_agg(to_jsonb(f)||jsonb_build_object('source_type',r.kind,'source_id',r.sid)
        order by f.created_at desc,f.id) history from public.payment_refund_records f
      where f.registration_id=case when r.kind='program' then r.sid::bigint end
        or f.tryout_submission_id=case when r.kind='tryout' then r.sid::uuid end
    ) ref on true
    left join lateral (
      select to_jsonb(f) refund from public.tryout_refund_records f
      where f.tryout_submission_id=case when r.kind='tryout' then r.sid::uuid end
      order by f.recorded_at desc limit 1
    ) legacy on true
    left join lateral (
      select jsonb_build_object('id',i.id,'invoice_number',i.invoice_number,
        'invoice_status',i.invoice_status,'due_at',i.due_at) invoice
      from public.invoices i where i.registration_id=case when r.kind='program' then r.sid::bigint end
        or i.tryout_submission_id=case when r.kind='tryout' then r.sid::uuid end
    ) inv on true
  )
  select jsonb_build_object(
    'page',least(requested,b.pages),'pages',b.pages,'family_count',b.n,'page_size',page_size,
    'counts',(select jsonb_build_object('all',count(*),'review',count(*) filter(where pending>0),
      'outstanding',count(*) filter(where balance>0),'paid',count(*) filter(where active>0 and all_paid)) from families),
    'totals',(select jsonb_build_object(
      'amount_due_cents',coalesce(sum(due) filter(where not cancelled),0),
      'confirmed_cents',coalesce(sum(confirmed),0),'refunded_cents',coalesce(sum(refunded),0),
      'balance_cents',coalesce(sum(balance),0),
      'reports',coalesce(sum(report_count),0)) from rows),
    'registrations',coalesce((select jsonb_agg(
      r.payload||jsonb_build_object('source_type',r.kind,'source_id',r.sid,'amount_due_cents',r.due,
        'confirmed_cents',r.confirmed,'reported_cents',r.reported,'balance_cents',r.balance,
        'available_to_report_cents',case when r.cancelled or r.balance is null then 0 else greatest(0,r.balance-r.reported) end,
        'payment_status',r.status,'payments',r.payments,'refunds',r.refunds,'refund',r.refund,
        'invoice',r.invoice,'refunds_available',true)
      order by r.rn,r.created_at desc,r.kind,r.sid)
      from details r),'[]'::jsonb)
  ) into result from bounds b;
  return result;
end $$;
revoke all on function public.kha_admin_payment_page(integer,integer,text,text) from public,anon;
grant execute on function public.kha_admin_payment_page(integer,integer,text,text) to authenticated;
commit;
