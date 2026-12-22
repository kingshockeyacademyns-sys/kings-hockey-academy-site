import {allocationReady,applyDistribution} from './tryout-evaluator-allocation.mjs?v=1';
import {playerLabel} from './tryout-jersey-model.mjs?v=1';
import {criteriaFor, attendanceOptions, attendanceFor, setAttendance, upsertEvaluation, scoreKey} from './tryout-scoring-model.mjs?v=2';
import {scorecardPages, printScorecards} from './tryout-scorecards.mjs?v=6';
import {makeGridRows, planGridUpdates} from './tryout-grid-model.mjs?v=4';

export function createScoring(root,getEvent,update) {
  let sessionId='', evaluatorId='', eventId='', dirty=false, assignmentDirty=false;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const btn=(text,action)=>{const n=el('button',text);n.type='button';n.addEventListener('click',action);return n;};
  function canLeave() {
    if(!dirty && !assignmentDirty)return true;
    if(!confirm('Discard unsaved scoring or assignment changes?'))return false;
    dirty=false;assignmentDirty=false;render();return true;
  }
  function selectControl(label,options,value,change) {
    const wrap=el('label',label), input=el('select');
    for(const [id,name] of options)input.append(new Option(name,id));
    input.value=value;
    input.addEventListener('change',()=>{
      const next=input.value;
      if(!canLeave()){input.value=value;return;}
      change(next);render();
    });
    wrap.append(input);return wrap;
  }
  function render() {
    root.replaceChildren();
    const event=getEvent();
    if(!event)return;
    if(eventId!==event.id){eventId=event.id;sessionId='';evaluatorId='';dirty=false;assignmentDirty=false;}
    const sessions=[...event.sessions].sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start));
    if(!sessions.some(s=>s.id===sessionId))sessionId=sessions[0]?.id || '';
    if(!sessionId || !event.players.some(p=>p.active!==false)){root.append(el('p','A session and active players are required to score.'));return;}
    const session=sessions.find(s=>s.id===sessionId);
    const initialize=sessions.filter(s=>!s.playerEvaluatorIds && (s.evaluatorIds || []).length &&
      !(event.evaluations || []).some(r=>r.sessionId===s.id));
    if(initialize.length) {
      update(e=>{for(const s of e.sessions)if(initialize.some(x=>x.id===s.id))applyDistribution(e,s);},'Evaluator coverage generated.');
      return;
    }
    const evaluators=event.evaluators.filter(e=>(session.evaluatorIds || []).includes(e.id));
    if(!evaluators.some(e=>e.id===evaluatorId))evaluatorId=evaluators[0]?.id || '';
    const controls=el('div',null,'lab-grid-controls');
    controls.append(selectControl('Session',sessions.map(s=>[s.id,s.name+' · '+s.date]),sessionId,v=>{sessionId=v;evaluatorId='';}),
      selectControl('Evaluator',evaluators.map(e=>[e.id,e.name]),evaluatorId,v=>{evaluatorId=v;}));
    root.append(controls);
    const assignment=el('details',null,'lab-assignment');
    assignment.open=!evaluators.length;
    assignment.append(el('summary',evaluators.length?'Manage session evaluators':'Assign evaluators to this session'));
    if(!event.evaluators.length)assignment.append(el('p','Add evaluators under Setup → Evaluators first.'));
    else {
      const checks=event.evaluators.map(e=>{
        const label=el('label'), input=el('input');input.type='checkbox';input.checked=(session.evaluatorIds || []).includes(e.id);
        input.addEventListener('change',()=>{assignmentDirty=true;});
        label.append(input,document.createTextNode(e.name));assignment.append(label);return [e.id,input];
      });
      const actions=el('div',null,'lab-actions');
      actions.append(btn('Select all',()=>{checks.forEach(([,n])=>{n.checked=true;});assignmentDirty=true;}),
        btn('Save assignments',()=>{
          const ids=checks.filter(([,n])=>n.checked).map(([id])=>id);
          if((event.evaluations || []).some(r=>r.sessionId===sessionId && !ids.includes(r.evaluatorId)) &&
            !confirm('Removing an evaluator deletes their scores for this session. Continue?'))return;
          if(dirty && !confirm('Discard unsaved score grid changes before saving assignments?'))return;
          dirty=false;assignmentDirty=false;
          update(e=>{const s=e.sessions.find(s=>s.id===sessionId);s.evaluatorIds=ids;
            if(s.playerEvaluatorIds)for(const id of Object.keys(s.playerEvaluatorIds))s.playerEvaluatorIds[id]=s.playerEvaluatorIds[id].filter(x=>ids.includes(x));
            e.evaluations=(e.evaluations || []).filter(r=>r.sessionId!==sessionId || ids.includes(r.evaluatorId));},'Assignments saved.');
        }));
      assignment.append(actions);
    }
    root.append(assignment);
    if(!evaluators.length)return;
    const distribution=el('section',null,'lab-assignment');
    distribution.append(el('h3','Evaluator coverage'),el('p','Split jersey groups across evaluators, share observations and rotate coverage between sessions. Existing scores are retained.'));
    const ready=allocationReady(event,session);
    if(ready) {
      const counts=evaluators.map(e=>e.name+': '+event.players.filter(p=>p.active!==false && (session.playerEvaluatorIds[p.id] || []).includes(e.id)).length);
      distribution.append(el('p',counts.join(' · ')));
    } else distribution.append(el('p','Generate assignments before printing or entering scores.'));
    const distribute=(all)=>{
      if(!canLeave())return;
      if(!confirm('Generate evaluator coverage for '+(all?'all sessions':'this session')+'? Existing scores will be retained.'))return;
      update(e=>{for(const s of e.sessions)if((all || s.id===sessionId) && (s.evaluatorIds || []).length)applyDistribution(e,s);},'Evaluator coverage saved.');
    };
    const distributionActions=el('div',null,'lab-actions');
    distributionActions.append(btn(ready?'Update session coverage':'Generate session coverage',()=>distribute(false)),
      btn('Generate coverage for all sessions',()=>distribute(true)));
    distribution.append(distributionActions);root.append(distribution);
    if(!ready)return;
    const print=el('details',null,'lab-assignment');
    print.append(el('summary','Print evaluator sheets'));
    const printActions=el('div',null,'lab-actions');
    printActions.append(btn('Print selected evaluator',()=>printScorecards(scorecardPages(event,sessionId,[evaluatorId]))),
      btn('Print all evaluators',()=>printScorecards(scorecardPages(event,sessionId,evaluators.map(e=>e.id)))));
    print.append(printActions);root.append(print);
    root.append(el('h3','Evaluation grid'),el('p','Type scores from 1 to 10, or paste a block from a spreadsheet. Tab across or press Enter to move down. Entering a score marks the player Present.'));
    const rows=makeGridRows(event,sessionId,evaluatorId), original=structuredClone(rows);
    const message=el('p','', 'lab-grid-message');message.setAttribute('role','status');
    const markDirty=()=>{dirty=true;message.textContent='Unsaved changes';};
    const actionBar=el('div',null,'lab-actions lab-grid-actions');
    const attendanceInputs=[], scoreInputs=[];
    actionBar.append(btn('Mark unmarked present',()=>{
      rows.forEach((r,i)=>{if(r.attendance==='Unmarked'){r.attendance='Present';attendanceInputs[i].value='Present';markDirty();}});
    }));
    root.append(actionBar);
    for(const position of ['Skater','Goalie']) {
      const indexes=rows.map((r,i)=>({r,i})).filter(({r})=>(r.player.position==='Goalie'?'Goalie':'Skater')===position);
      if(!indexes.length)continue;
      root.append(el('h4',position+' scores'));
      const scroll=el('div',null,'lab-grid-scroll'), table=el('table',null,'lab-entry-table');
      const head=el('tr');head.append(el('th','Player #'),el('th','Attendance'),
        ...criteriaFor(indexes[0].r.player).map(([,label])=>el('th',label)),el('th','Notes'),el('th','Status'));
      const thead=el('thead');thead.append(head);table.append(thead);
      const body=el('tbody');
      for(const {r,i} of indexes) {
        const tr=el('tr'), number=el('th',playerLabel(r.player)), attendance=el('select');
        attendance.setAttribute('aria-label','Attendance for '+playerLabel(r.player));
        for(const s of attendanceOptions)attendance.append(new Option(s,s));
        attendance.value=r.attendance;attendanceInputs[i]=attendance;
        const attCell=el('td');attCell.append(attendance);tr.append(number,attCell);
        const fields=[];
        const setEnabled=()=>fields.forEach(n=>{n.disabled=!['Present','Unmarked'].includes(r.attendance);});
        attendance.addEventListener('change',()=>{
          r.attendance=attendance.value;setEnabled();markDirty();
          if(r.attendance!=='Present' && (Object.values(r.scores).some(Boolean) || r.notes.trim()))
            message.textContent='Clear scores and notes before changing attendance away from Present.';
        });
        for(const [key,label] of criteriaFor(r.player)) {
          const cell=el('td'), input=el('input');input.type='text';input.inputMode='numeric';input.maxLength=2;
          input.value=r.scores[key];input.setAttribute('aria-label',label+' for '+playerLabel(r.player));
          fields.push(input);scoreInputs.push({input,row:i,key,position});cell.append(input);tr.append(cell);
          input.addEventListener('input',()=>{
            r.scores[key]=input.value;r.remove=false;markDirty();
            if(input.value && r.attendance==='Unmarked'){r.attendance='Present';attendance.value='Present';}
          });
          input.addEventListener('keydown',e=>{
            if(e.key!=='Enter')return;
            e.preventDefault();
            const next=scoreInputs.find(n=>n.row>i && n.key===key && !n.input.disabled);
            if(next){next.input.focus();next.input.select();}
          });
          input.addEventListener('paste',e=>{
            const text=e.clipboardData?.getData('text/plain') || '';
            if(!/[\t\n\r]/.test(text))return;
            e.preventDefault();
            const matrix=text.trim().split(/\r?\n/).map(line=>line.split('\t').map(v=>v.trim()));
            const keys=criteriaFor(r.player).map(([k])=>k), start=keys.indexOf(key);
            const group=indexes.map(x=>x.i), offset=group.indexOf(i), edits=[];
            for(let y=0;y<matrix.length;y++)for(let x=0;x<matrix[y].length;x++){
              const target=group[offset+y], criterion=keys[start+x], value=matrix[y][x];
              if(target===undefined || !criterion || !['Present','Unmarked'].includes(rows[target].attendance) ||
                (value!=='' && !/^([1-9]|10)$/.test(value))){
                message.textContent='Paste only scores 1–10 within the same position table.';return;
              }
              edits.push({target,criterion,value});
            }
            for(const {target,criterion,value} of edits){
              const field=scoreInputs.find(n=>n.row===target && n.key===criterion);
              rows[target].scores[criterion]=value;rows[target].remove=false;field.input.value=value;
              if(value && rows[target].attendance==='Unmarked'){
                rows[target].attendance='Present';attendanceInputs[target].value='Present';
              }
            }
            markDirty();
          });
        }
        setEnabled();
        const noteCell=el('td'), noteRow=el('tr'), noteBody=el('td');noteRow.hidden=true;noteBody.colSpan=11;
        const note=el('textarea');note.rows=2;note.maxLength=2000;note.value=r.notes;
        note.setAttribute('aria-label','Notes for '+playerLabel(r.player));
        note.addEventListener('input',()=>{r.notes=note.value;r.remove=false;markDirty();
          if(r.notes && r.attendance==='Unmarked'){r.attendance='Present';attendance.value='Present';}});
        noteBody.append(note);
        if(r.status)noteBody.append(btn('Clear evaluation',()=>{
          if(!confirm('Clear this evaluator’s scores and notes for '+playerLabel(r.player)+' when you save?'))return;
          r.remove=true;r.notes='';note.value='';
          for(const [key] of criteriaFor(r.player))r.scores[key]='';
          fields.forEach(n=>{n.value='';});markDirty();
        }));
        noteRow.append(noteBody);
        noteCell.append(btn(r.notes?'Edit':'Add',()=>{noteRow.hidden=!noteRow.hidden;if(!noteRow.hidden)note.focus();}));
        tr.append(noteCell,el('td',r.status || '—'));body.append(tr,noteRow);
      }
      table.append(body);scroll.append(table);root.append(scroll);
    }
    function persist(submit) {
      const plan=planGridUpdates(event,sessionId,evaluatorId,rows,original,submit);
      if(plan.error){message.textContent=plan.error;return;}
      if(!plan.changes.length){message.textContent='No changes to save.';return;}
      const previous=dirty;dirty=false;
      const ok=update(e=>{
        for(const c of plan.changes) {
          if(attendanceFor(e,sessionId,c.playerId)!==c.attendance)setAttendance(e,sessionId,c.playerId,c.attendance);
          const key=scoreKey(sessionId,c.playerId,evaluatorId);
          if(c.evaluation)upsertEvaluation(e,{sessionId,playerId:c.playerId,evaluatorId,...c.evaluation,updatedAt:new Date().toISOString()});
          else e.evaluations=(e.evaluations || []).filter(r=>scoreKey(r.sessionId,r.playerId,r.evaluatorId)!==key);
        }
      },submit?'Completed evaluations submitted. Incomplete changes saved as drafts.':'Grid changes saved as drafts.');
      if(!ok)dirty=previous;
    }
    const bottom=el('div',null,'lab-actions lab-grid-actions');
    bottom.append(btn('Save changes as drafts',()=>persist(false)),btn('Submit completed scores',()=>persist(true)),message);
    root.append(bottom);
  }
  window.addEventListener('beforeunload',e=>{if(dirty || assignmentDirty){e.preventDefault();e.returnValue='';}});
  return {render,canLeave,isDirty:()=>dirty || assignmentDirty};
}
