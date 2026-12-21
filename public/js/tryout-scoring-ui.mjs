import {criteriaFor, attendanceOptions, checkScores, scoreKey, attendanceFor, setAttendance, upsertEvaluation} from './tryout-scoring-model.mjs';
import {scorecardPages, printScorecards} from './tryout-scorecards.mjs?v=2';

export function createScoring(root, getEvent, update) {
  let sessionId = '', evaluatorId = '', playerId = '', dirty = false, eventId = '';
  const el = (tag, text) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n; };
  const btn = (text, action) => { const n = el('button',text); n.type='button'; n.addEventListener('click',action); return n; };
  function canLeave() {
    if (!dirty) return true;
    if (!confirm('Discard unsaved scoring changes?')) return false;
    dirty = false;
    render();
    return true;
  }
  function selector(label, options, value, change) {
    const wrap = el('label',label), select = el('select');
    for (const [id,name] of options) select.append(new Option(name,id));
    select.value = value;
    select.addEventListener('change', () => {
      if (!canLeave()) { select.value = value; return; }
      change(select.value); render();
    });
    wrap.append(select); return wrap;
  }
  function render() {
    root.replaceChildren();
    const event = getEvent();
    if (!event) return;
    if (eventId !== event.id) { eventId=event.id; sessionId=''; evaluatorId=''; playerId=''; dirty=false; }
    const sessions = [...event.sessions].sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start));
    if (!sessions.some(s=>s.id===sessionId)) sessionId=sessions[0]?.id || '';
    if (!sessionId || !event.players.length) {
      root.append(el('p','Add at least one session and player in Setup to start.'));
      return;
    }
    const session = sessions.find(s=>s.id===sessionId);
    const evaluators = event.evaluators.filter(e=>(session.evaluatorIds || []).includes(e.id));
    if (!evaluators.some(e=>e.id===evaluatorId)) evaluatorId=evaluators[0]?.id || '';
    const players = [...event.players].sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true}));
    if (!players.some(p=>p.id===playerId)) playerId=players[0].id;
    const player = players.find(p=>p.id===playerId);
    root.append(el('h3','Print evaluator scorecards'),
      el('p','Choose a session and evaluator below. Print blank sheets by player number, then enter the scores here after the skate.'));
    const controls = el('div'); controls.className='lab-score-controls';
    controls.append(selector('Session',sessions.map(s=>[s.id,s.name+' · '+s.date]),sessionId,v=>{sessionId=v; evaluatorId='';}),
      selector('Player',players.map(p=>[p.id,'#'+p.number+' · '+p.position]),playerId,v=>{playerId=v;}));
    root.append(controls);
    const assignment=el('details');
    assignment.className='lab-assignment';
    assignment.open=!evaluators.length;
    assignment.append(el('summary',evaluators.length?'Manage session evaluators':'Assign evaluators to this session'));
    if (!event.evaluators.length) {
      assignment.append(el('p','Add evaluators under Setup → Evaluators first.'));
    } else {
      assignment.append(el('p','Choose who will evaluate this session, then save the assignment.'));
      const checks=event.evaluators.map(e=>{
        const label=el('label'), input=el('input'); input.type='checkbox';
        input.checked=(session.evaluatorIds || []).includes(e.id);
        label.append(input,document.createTextNode(e.name)); assignment.append(label);
        return [e.id,input];
      });
      const actions=el('div'); actions.className='lab-actions';
      actions.append(btn('Select all',()=>checks.forEach(([,input])=>{input.checked=true;})),
        btn('Save evaluator assignments',()=>{
          const ids=checks.filter(([,input])=>input.checked).map(([id])=>id);
          const removed=(event.evaluations || []).some(r=>r.sessionId===sessionId && !ids.includes(r.evaluatorId));
          if (removed && !confirm('Removing an evaluator will delete their scores for this session. Continue?')) return;
          if (!canLeave()) return;
          update(e=>{
            e.sessions.find(s=>s.id===sessionId).evaluatorIds=ids;
            e.evaluations=(e.evaluations || []).filter(r=>r.sessionId!==sessionId || ids.includes(r.evaluatorId));
          },'Evaluator assignments saved.');
        }));
      assignment.append(actions);
    }
    root.append(assignment);
    if (evaluators.length) {
      root.append(selector('Evaluator',evaluators.map(e=>[e.id,e.name]),evaluatorId,v=>{evaluatorId=v;}));
    }
    const printActions=el('div'); printActions.className='lab-actions';
    const printSelected=btn('Print selected evaluator’s scorecards',()=>printScorecards(scorecardPages(event,sessionId,[evaluatorId])));
    const printAll=btn('Print all assigned evaluators’ scorecards',()=>printScorecards(scorecardPages(event,sessionId,evaluators.map(e=>e.id))));
    printSelected.disabled=printAll.disabled=!evaluators.length;
    printActions.append(printSelected,printAll); root.append(printActions);
    root.append(el('h3','Enter evaluator results'),
      el('p','Select the session, player and evaluator above. Mark attendance, then enter the scores and notes below. Save a draft or submit the completed evaluation.'));
    const status = attendanceFor(event,sessionId,playerId);
    const attendance = el('label','Attendance'), select = el('select');
    for (const option of attendanceOptions) select.append(new Option(option,option));
    select.value=status;
    select.addEventListener('change', () => {
      const next = select.value;
      if (next !== 'Present' && (event.evaluations || []).some(r=>r.sessionId===sessionId && r.playerId===playerId)) {
        select.value=status;
        alert('Remove this player’s scores for this session before changing attendance away from Present.');
        return;
      }
      if (!canLeave()) { select.value=status; return; }
      if (!update(e=>setAttendance(e,sessionId,playerId,next),'Attendance saved.')) select.value=status;
    });
    attendance.append(select); root.append(attendance);
    const marked = players.filter(p=>attendanceFor(event,sessionId,p.id)!=='Unmarked').length;
    const scored = (event.evaluations || []).filter(r=>r.sessionId===sessionId && r.evaluatorId===evaluatorId && r.status==='Submitted').length;
    root.append(el('p',marked+' / '+players.length+' attendance marked'));
    if (!evaluators.length) {
      root.append(el('p','Save at least one evaluator assignment above to enable printing and score entry.'));
      return;
    }
    root.append(el('p',scored+' / '+players.length+' submitted evaluations for this evaluator'));
    const nav = el('div'); nav.className='lab-actions';
    const index = players.findIndex(p=>p.id===playerId);
    const prev=btn('Previous player',()=>{if(canLeave()){playerId=players[index-1].id;render();}});
    const next=btn('Next player',()=>{if(canLeave()){playerId=players[index+1].id;render();}});
    prev.disabled=index===0; next.disabled=index===players.length-1;
    nav.append(prev,next); root.append(nav);
    if (status!=='Present') { root.append(el('p','Mark this player Present to enter scores.')); return; }
    const key=scoreKey(sessionId,playerId,evaluatorId);
    const saved=(event.evaluations || []).find(r=>scoreKey(r.sessionId,r.playerId,r.evaluatorId)===key);
    root.append(el('h3',(player.position==='Goalie'?'Goalie':'Skater')+' evaluation · '+(saved?.status || 'Not started')));
    root.append(el('p','Rate each criterion from 1 (needs development) to 10 (excellent). Leave unobserved skills blank and save a draft.'));
    const form=el('form'), grid=el('div'); grid.className='lab-score-controls';
    const inputs = {};
    for (const [criterion,label] of criteriaFor(player)) {
      const wrap=el('label',label), input=el('select');
      input.append(new Option('Not scored',''));
      for(let i=1;i<=10;i++) input.append(new Option(String(i),String(i)));
      input.value=saved?.scores?.[criterion] == null ? '' : String(saved.scores[criterion]);
      inputs[criterion]=input; wrap.append(input); grid.append(wrap);
    }
    const noteLabel=el('label','Evaluator notes'), notes=el('textarea');
    notes.rows=4; notes.maxLength=2000; notes.value=saved?.notes || ''; noteLabel.append(notes);
    const error=el('p'); error.setAttribute('role','alert');
    form.append(grid,noteLabel,error);
    form.addEventListener('input',()=>{dirty=true;});
    form.addEventListener('change',()=>{dirty=true;});
    form.addEventListener('submit',e=>e.preventDefault());
    const actions=el('div'); actions.className='lab-actions';
    function persist(status) {
      const scores=Object.fromEntries(Object.entries(inputs).filter(([,v])=>v.value!=='').map(([k,v])=>[k,Number(v.value)]));
      const issue=checkScores(player,scores,status==='Submitted');
      if(issue){error.textContent=issue;return;}
      const previous=dirty; dirty=false;
      if(!update(e=>upsertEvaluation(e,{sessionId,playerId,evaluatorId,scores,notes:notes.value.trim(),status,updatedAt:new Date().toISOString()}),'Evaluation '+(status==='Submitted'?'submitted.':'draft saved.'))) dirty=previous;
    }
    actions.append(btn('Save draft',()=>persist('Draft')),btn('Submit evaluation',()=>persist('Submitted')));
    if(saved) actions.append(btn('Delete evaluation',()=>{
      if(!confirm('Delete this evaluator’s test scores and notes?')) return;
      const previous=dirty; dirty=false;
      if(!update(e=>{e.evaluations=(e.evaluations || []).filter(r=>scoreKey(r.sessionId,r.playerId,r.evaluatorId)!==key);},'Evaluation deleted.')) dirty=previous;
    }));
    form.append(actions); root.append(form);
  }
  window.addEventListener('beforeunload', e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  return {render,canLeave};
}
