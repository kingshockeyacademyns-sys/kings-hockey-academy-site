import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const origins = new Set([
  ...(Deno.env.get('SITE_ORIGINS') || '').split(','), Deno.env.get('SITE_ORIGIN') || '',
  'https://kingshockeyacademy.ca', 'https://www.kingshockeyacademy.ca',
  'https://kingshockeyacademyns-sys.github.io'
].map(s => s.trim().replace(/\/$/, '').toLowerCase()).filter(Boolean));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const methods = new Set(['etransfer','cash','cheque']);

Deno.serve(async request => {
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Access-Control-Allow-Origin': origins.has(origin.toLowerCase()) ? origin : 'null',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json',
    'Vary': 'Origin'
  };
  const reply = (body: unknown, status=200) => new Response(JSON.stringify(body), {status,headers});
  if (!origins.has(origin.toLowerCase())) return reply({error:'Origin not allowed.'},403);
  if (request.method==='OPTIONS') return reply({ok:true});
  if (request.method!=='POST') return reply({error:'Method not allowed.'},405);
  const url=Deno.env.get('SUPABASE_URL'), anon=Deno.env.get('SUPABASE_ANON_KEY'), key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const token=(request.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'');
  if (!url || !anon || !key || !token) return reply({error:'Sign in to continue.'},401);
  const caller=createClient(url,anon,{global:{headers:{Authorization:'Bearer '+token}},auth:{persistSession:false}});
  const {data:auth,error:authError}=await caller.auth.getUser(token);
  if (authError || !auth.user) return reply({error:'Your session has expired.'},401);
  const uid=auth.user.id;
  const service=createClient(url,key,{auth:{persistSession:false}});
  const admin=async()=>{
    const {data,error}=await caller.rpc('kha_has_admin_permission',{p_permission:'families.manage'});
    return !error && data===true;
  };
  const checked=async (query: any) => {const {data,error}=await query;if(error)throw error;return data||[];};
  try {
    const body=await request.json();
    const action=String(body.action||'');
    if (action==='parent_list' || action==='admin_list') {
      const isAdmin=action==='admin_list';
      if (isAdmin && !await admin()) return reply({error:'Payment management permission required.'},403);
      let programs=service.from('registrations')
        .select('id,program_id,program_type,player_first,player_last,email,guardian_first,guardian_last,guardian_name,family_user_id,admin_approved,selected_session_ids,amount_due_cents,created_at,program:programs(title,season,fee,session_count)')
        .eq('admin_approved',true).not('program_id','is',null).order('created_at',{ascending:false});
      let tryouts=service.from('tryout_submissions')
        .select('id,tryout_id,player_first,player_last,date_of_birth,age_group,guardian_name,email,family_user_id,fee_snapshot_cents,payment_due_at_snapshot,sessions_snapshot,registration_status,created_at,tryout:tryout_opportunities(title,team_name)')
        .order('created_at',{ascending:false});
      if (isAdmin) tryouts=tryouts.gt('fee_snapshot_cents',0);
      if (!isAdmin) {programs=programs.eq('family_user_id',uid);tryouts=tryouts.eq('family_user_id',uid);}
      const [pr,tr]=await Promise.all([checked(programs),checked(tryouts)]);
      const [pp,tp,pi,ti,refunds]=await Promise.all([
        pr.length?checked(service.from('registration_payments').select('*').in('registration_id',pr.map((r:any)=>r.id))):[],
        tr.length?checked(service.from('tryout_payments').select('*').in('tryout_submission_id',tr.map((r:any)=>r.id))):[],
        pr.length?checked(service.from('invoices').select('id,invoice_number,registration_id,invoice_status,due_at').in('registration_id',pr.map((r:any)=>r.id))):[],
        tr.length?checked(service.from('invoices').select('id,invoice_number,tryout_submission_id,invoice_status,due_at').in('tryout_submission_id',tr.map((r:any)=>r.id))):[],
        tr.length?checked(service.from('tryout_refund_records').select('tryout_submission_id,amount_cents,reference,recorded_at').in('tryout_submission_id',tr.map((r:any)=>r.id))):[]
      ]);
      const summarize=(r:any,kind:string,payments:any[],invoice:any)=>{
        const due=kind==='program'?r.amount_due_cents:r.fee_snapshot_cents;
        const confirmed=payments.filter(p=>p.status==='confirmed').reduce((a,p)=>a+Number(p.amount_cents),0);
        const reported=payments.filter(p=>p.status==='reported').reduce((a,p)=>a+Number(p.amount_cents),0);
        const balance=due===null?null:Math.max(0,Number(due)-confirmed);
        return {...r,source_type:kind,source_id:String(r.id),amount_due_cents:due,confirmed_cents:confirmed,
          reported_cents:reported,balance_cents:r.registration_status==='cancelled'?0:balance,available_to_report_cents:r.registration_status==='cancelled'||balance===null?0:Math.max(0,balance-reported),
          payment_status:r.registration_status==='cancelled'?'cancelled':due===null?'amount_to_confirm':balance===0?'paid':confirmed>0?'partial':'unpaid',
          invoice:invoice||null,refund:kind==='tryout'?refunds.find((f:any)=>f.tryout_submission_id===r.id)||null:null,
          payments:payments.sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))};
      };
      return reply({registrations:[
        ...pr.map((r:any)=>summarize(r,'program',pp.filter((p:any)=>String(p.registration_id)===String(r.id)),pi.find((i:any)=>String(i.registration_id)===String(r.id)))),
        ...tr.map((r:any)=>summarize(r,'tryout',tp.filter((p:any)=>p.tryout_submission_id===r.id),ti.find((i:any)=>i.tryout_submission_id===r.id)))
      ]});
    }
    if (action==='invoice') {
      if (!uuid.test(String(body.invoice_id||''))) return reply({error:'Invalid invoice.'},400);
      const {data:invoice,error}=await service.from('invoices').select('*,invoice_items(*)').eq('id',body.invoice_id).maybeSingle();
      if (error) throw error;
      if (!invoice) return reply({error:'Invoice not found.'},404);
      let owner:any=null;
      if (invoice.registration_id!==null) {
        const {data,error}=await service.from('registrations').select('family_user_id').eq('id',invoice.registration_id).maybeSingle();
        if(error)throw error;owner=data?.family_user_id;
      } else {
        const {data,error}=await service.from('tryout_submissions').select('family_user_id').eq('id',invoice.tryout_submission_id).maybeSingle();
        if(error)throw error;owner=data?.family_user_id;
      }
      if(owner!==uid&&!await admin())return reply({error:'Invoice not available.'},404);
      return reply({invoice});
    }
    if (action==='issue_invoice') {
      if (!await admin()) return reply({error:'Payment management permission required.'},403);
      const id=String(body.registration_id||'');
      if(!/^\d+$/.test(id))return reply({error:'Invalid registration.'},400);
      const {data,error}=await caller.rpc('kha_issue_program_invoice',{p_id:id});
      if(error)throw error;return reply({ok:true,id:data});
    }
    const actionMap:Record<string,string>={report_payment:'report',record_payment:'record',review_report:'review'};
    if (!actionMap[action]) return reply({error:'This action is unavailable. Fee changes require an audited adjustment.'},400);
    const kind=String(body.source_type||'program');
    const id=String(body.source_id??body.registration_id??'');
    if(!['program','tryout'].includes(kind) || (action!=='review_report' && (kind==='program'?!/^\d+$/.test(id):!uuid.test(id))))
      return reply({error:'Invalid registration source.'},400);
    if(action==='review_report'&&!uuid.test(String(body.payment_id||'')))return reply({error:'Invalid payment.'},400);
    if(action!=='review_report'&&(!Number.isSafeInteger(body.amount_cents)||body.amount_cents<1||!methods.has(body.method)))
      return reply({error:'Enter a valid amount and payment method.'},400);
    const {data,error}=await caller.rpc('kha_payment_action',{
      p_action:actionMap[action],p_kind:kind,p_source_id:id||null,
      p_amount:body.amount_cents??null,p_method:body.method??null,p_date:body.payment_date??null,
      p_reference:body.reference||null,p_payment_id:body.payment_id||null,p_decision:body.decision||null,p_note:body.admin_note||null
    });
    if(error)throw error;
    return reply({ok:true,id:data});
  } catch(error) {
    const err=error as {message?:string;code?:string};
    console.error('Payment request failed',err.code||'unknown');
    return reply({error:err.message||'Payment request failed.'},err.code==='42501'?403:409);
  }
});
