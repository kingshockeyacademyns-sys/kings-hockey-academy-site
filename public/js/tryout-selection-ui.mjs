import {playerLabel} from './tryout-jersey-model.mjs?v=1';
import {statuses,finalStatuses,selectionFor,decisionFor,selectedCount,validateTeam,validateDecision,recordDecision} from './tryout-selection-model.mjs?v=2';
import {calculateResults} from './tryout-results-model.mjs?v=3';
import {selectionSuggestions,applySuggestions} from './tryout-selection-automation.mjs?v=1';

export function createSelectionBoard(root,getEvent,update,getActor,{live=false}={}) {
  let editing=null, dirty=false, search='', position='All', eventId='', autoSettings={alternates:3,margin:0.2};
  const liveText=text=>live && typeof text==='string' ? text.replace(/Test team/g,'Team').replace(/test team/g,'team').replace(/test decision/g,'decision').replace(/Test decision/g,'Decision').replace(/Test selection report/g,'Selection report').replace(/Private test report/g,'Confidential report') : text;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=liveText(text);if(cls)n.className=cls;return n;};
  const btn=(text,action)=>{const n=el('button',text);n.type='button';n.addEventListener('click',action);return n;};
  function canLeave(){
    if(dirty && !confirm('Discard unsaved selection changes?'))return false;
    dirty=false;editing=null;return true;
  }
  function openEditor(kind,id){
    if(!canLeave())return;
    editing={kind,id};render();
    root.querySelector('[data-board-editor] input, [data-board-editor] select')?.focus();
  }
  function render(){
    root.replaceChildren();
    const event=getEvent();if(!event)return;
    if(eventId!==event.id){eventId=event.id;editing=null;dirty=false;search='';position='All';autoSettings={alternates:3,margin:0.2};}
    const board=selectionFor(event);
    const actions=el('div',undefined,'lab-actions');
    actions.append(btn('Add test team +',()=>openEditor('team',null)),btn('Print selection report',()=>{if(canLeave()){render();printReport(event);}}));
    root.append(actions);
    const teams=el('div',undefined,'lab-team-list');
    if(!board.teams.length)teams.append(el('p','Add a test team to assign selected players.'));
    for(const [teamIndex,team] of board.teams.entries()){
      const card=el('div',undefined,'lab-team-card');
      card.append(el('strong',team.name),el('p',selectedCount(event,team.id)+' / '+team.capacity+' selected'),
        btn('Edit team',()=>openEditor('team',team.id)),
        btn('Remove team',()=>{
          if(!canLeave())return;
          if(board.decisions.some(d=>d.teamId===team.id)){alert('Move or unassign this team’s players first.');render();return;}
          if(!confirm('Remove this test team?')){render();return;}
          update(e=>{e.selection.teams=e.selection.teams.filter(t=>t.id!==team.id);},'Test team removed.');
        }));
      if(teamIndex>0)card.append(btn('Move up in priority',()=>{
        if(!canLeave())return;
        update(e=>{const list=e.selection.teams;const i=list.findIndex(t=>t.id===team.id);if(i>0)[list[i-1],list[i]]=[list[i],list[i-1]];},'Team priority saved.');
      }));
      teams.append(card);
    }
    root.append(teams);
    const auto=el('section',undefined,'lab-assignment');
    auto.append(el('h3','Automatic selection suggestions'),el('p','Rank completed evaluations separately for skaters and goalies. Teams are filled in priority order. Existing decisions stay unchanged.'));
    const controlsAuto=el('div',undefined,'lab-score-controls');
    const field=(label,value,min,max,step)=>{const wrap=el('label',label),input=el('input');input.type='number';input.min=min;input.max=max;input.step=step;input.value=value;wrap.append(input);controlsAuto.append(wrap);return input;};
    const alternates=field('Alternates per category',autoSettings.alternates,0,20,1);
    const margin=field('Close-score review threshold (out of 10)',autoSettings.margin,0,10,0.1);
    const preview=el('div'), errorAuto=el('p');errorAuto.setAttribute('role','status');
    const readSettings=()=>{
      if(!alternates.value || !margin.value || !alternates.checkValidity() || !margin.checkValidity())throw new Error('Enter valid automation settings.');
      return {alternates:Number(alternates.value),margin:Number(margin.value)};
    };
    for(const input of [alternates,margin])input.addEventListener('input',()=>{preview.replaceChildren();errorAuto.textContent='';});
    const autoActions=el('div',undefined,'lab-actions');
    autoActions.append(btn('Preview suggestions',()=>{
      try {
        const settings=readSettings(), suggestions=selectionSuggestions(event,settings);
        autoSettings=settings;preview.replaceChildren();errorAuto.textContent='';
        if(!suggestions.length){errorAuto.textContent='No players without existing decisions.';return;}
        const counts=new Map();
        for(const s of suggestions){const label=s.status+(s.teamId?' · '+board.teams.find(t=>t.id===s.teamId)?.name:'');counts.set(label,(counts.get(label)||0)+1);}
        preview.append(el('p',[...counts].map(([label,n])=>label+': '+n).join(' · ')));
        const list=el('details');list.append(el('summary','Review individual suggestions'));
        for(const s of suggestions){
          const player=event.players.find(p=>p.id===s.playerId),team=board.teams.find(t=>t.id===s.teamId);
          list.append(el('p',playerLabel(player)+' · '+(s.score==null?'No score':s.score.toFixed(2))+' · '+s.status+(team?' · '+team.name:'')+' · '+s.reason));
        }
        preview.append(list,btn('Save suggestions as drafts',()=>{
          if(!canLeave() || !confirm('Save these suggestions as draft decisions? Existing decisions will be kept.'))return;
          update(e=>applySuggestions(e,settings,getActor()),'Selection suggestions saved as drafts for review.');
        }));
      } catch(err){preview.replaceChildren();errorAuto.textContent=err.message;}
    }));
    auto.append(controlsAuto,autoActions,errorAuto,preview);root.append(auto);
    const editor=el('div');editor.dataset.boardEditor='';root.append(editor);
    if(editing)renderEditor(editor,event,board);
    const controls=el('div',undefined,'lab-score-controls');
    const searchLabel=el('label','Find player'), input=el('input');input.type='search';input.value=search;searchLabel.append(input);
    const posLabel=el('label','Position'), select=el('select');
    for(const p of ['All','Skater','Forward','Defence','Goalie'])select.append(new Option(p,p));
    select.value=position;posLabel.append(select);controls.append(searchLabel,posLabel);root.append(controls);
    const columns=el('div',undefined,'lab-board');root.append(columns);
    input.addEventListener('input',()=>{search=input.value;renderCards();});
    select.addEventListener('change',()=>{position=select.value;renderCards();});
    const results=calculateResults(event);
    function renderCards(){
      columns.replaceChildren();
      for(const status of ['Unassigned',...statuses]){
        const column=el('section',undefined,'lab-board-column');
        const players=event.players.filter(p=>p.active!==false && (decisionFor(event,p.id)?.status || 'Unassigned')===status &&
          (position==='All'||p.position===position) && (p.number+' '+playerLabel(p)).toLowerCase().includes(search.trim().toLowerCase()));
        column.append(el('h3',status+' · '+players.length));
        for(const player of players){
          const decision=decisionFor(event,player.id), result=results.find(r=>r.player.id===player.id);
          const card=el('article',undefined,'lab-player-card');
          card.append(el('strong',playerLabel(player)),el('p',player.position+' · '+(result?.rank?'Rank '+result.rank:'Unranked')+
            (result?.average!=null?' · '+result.average.toFixed(2):'')));
          if(decision?.teamId)card.append(el('p',board.teams.find(t=>t.id===decision.teamId)?.name || 'Team removed'));
          if(decision)card.append(el('small',decision.approved?'Approved':'Draft decision'));
          if(result?.disagreement)card.append(el('p','Evaluator spread flagged','lab-warning'));
          card.append(btn('Review decision',()=>openEditor('decision',player.id)));
          column.append(card);
        }
        columns.append(column);
      }
    }
    renderCards();
  }
  function renderEditor(container,event,board){
    const form=el('form',undefined,'lab-board-editor');
    const error=el('p');error.setAttribute('role','alert');container.append(form);
    const label=(name,input)=>{const wrap=el('label',name);wrap.append(input);form.append(wrap);return input;};
    const actions=el('div',undefined,'lab-actions');
    function finish(change,message){
      const previous=dirty;dirty=false;const old=editing;editing=null;
      if(!update(change,message)){dirty=previous;editing=old;}
    }
    form.addEventListener('input',()=>{dirty=true;});
    form.addEventListener('change',()=>{dirty=true;});
    if(editing.kind==='team'){
      const team=board.teams.find(t=>t.id===editing.id);
      form.append(el('h3',team?'Edit test team':'Add test team'));
      const name=el('input');name.required=true;name.maxLength=80;name.value=team?.name || '';label('Team name',name);
      const capacity=el('input');capacity.type='number';capacity.min=1;capacity.max=100;capacity.required=true;capacity.value=team?.capacity || event.capacity;label('Roster capacity',capacity);
      const goalieSlots=el('input');goalieSlots.type='number';goalieSlots.min=0;goalieSlots.max=100;goalieSlots.required=true;goalieSlots.value=team?.goalieSlots ?? Math.min(2,Number(capacity.value));label('Reserved goalie slots',goalieSlots);
      form.addEventListener('submit',e=>{
        e.preventDefault();
        const value={id:team?.id || crypto.randomUUID(),name:name.value.trim(),capacity:Number(capacity.value),goalieSlots:Number(goalieSlots.value)};
        const issue=validateTeam(event,value);if(issue){error.textContent=issue;return;}
        finish(target=>{
          const selection=target.selection ||= {teams:[],decisions:[],history:[]};
          selection.teams=[...selection.teams.filter(t=>t.id!==value.id),value];
        },'Test team saved.');
      });
    } else {
      const player=event.players.find(p=>p.id===editing.id), saved=decisionFor(event,player.id);
      form.append(el('h3','Decision for '+playerLabel(player)));
      const status=el('select');for(const s of statuses)status.append(new Option(s,s));status.value=saved?.status || 'Under review';label('Status',status);
      const team=el('select');team.append(new Option('No team',''));for(const t of board.teams)team.append(new Option(t.name,t.id));team.value=saved?.teamId || '';label('Test team',team);
      const sync=()=>{team.disabled=!['Selected','Alternate'].includes(status.value);if(team.disabled)team.value='';team.required=status.value==='Selected';};
      status.addEventListener('change',sync);sync();
      const reason=el('textarea');reason.rows=4;reason.maxLength=2000;reason.required=true;reason.value=saved?.reason || '';label('Decision reason',reason);
      if(saved?.approved)form.append(el('p','Previously approved by '+saved.actor+' · '+new Date(saved.updatedAt).toLocaleString()));
      form.addEventListener('submit',e=>{
        e.preventDefault();const decision={playerId:player.id,status:status.value,teamId:team.value,reason:reason.value};
        const issue=validateDecision(event,decision);if(issue){error.textContent=issue;return;}
        finish(target=>recordDecision(target,decision,getActor(),false),'Decision saved as draft.');
      });
      if(saved && !saved.approved && finalStatuses.includes(saved.status))actions.append(btn('Approve saved decision',()=>{
        if(dirty){error.textContent='Save your changes before approving.';return;}
        const issue=validateDecision(event,saved,true);if(issue){error.textContent=issue;return;}
        if(confirm('Approve this test decision?'))finish(target=>recordDecision(target,saved,getActor(),true),'Test decision approved.');
      }));
      const history=board.history.filter(h=>h.playerId===player.id).slice().reverse();
      if(history.length){
        const details=el('details');details.append(el('summary','Decision history'));
        for(const h of history)details.append(el('p',h.action+' · '+h.status+' · '+h.actor+' · '+new Date(h.updatedAt).toLocaleString()+' · '+h.reason));
        form.append(details);
      }
    }
    const submit=el('button','Save draft');submit.type='submit';
    actions.prepend(submit);actions.append(btn('Cancel',()=>{if(canLeave())render();}));
    form.append(error,actions);
  }
  function printReport(event){
    document.querySelector('.lab-print-report')?.remove();
    const report=el('section',undefined,'lab-print-report'), board=selectionFor(event);
    report.append(el('h1','Kings Hockey Academy · Test selection report'),el('h2',event.name),
      el('p',event.age+' · '+event.season+' · Printed '+new Date().toLocaleDateString()));
    for(const status of ['Selected','Alternate','Under review','Next evaluation','Released','Unassigned']){
      const players=event.players.filter(p=>p.active!==false && (decisionFor(event,p.id)?.status || 'Unassigned')===status);
      if(!players.length)continue;
      report.append(el('h2',status));
      for(const p of players){
        const d=decisionFor(event,p.id), team=board.teams.find(t=>t.id===d?.teamId);
        const result=calculateResults(event).find(r=>r.player.id===p.id);
        report.append(el('p',playerLabel(p)+' · '+p.position+(result?.rank?' · Rank '+result.rank:'')+
          (result?.average!=null?' · '+result.average.toFixed(2):'')+(team?' · '+team.name:'')+(d?' · '+(d.approved?'Approved':'Draft'):''),
          'lab-print-player'));
        if(d)report.append(el('p',d.reason+' · '+d.actor));
      }
    }
    report.append(el('p','Private test report · Internal review only'));
    document.body.append(report);
    window.addEventListener('afterprint',()=>report.remove(),{once:true});
    window.print();
  }
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  return {render,canLeave,isDirty:()=>dirty};
}
