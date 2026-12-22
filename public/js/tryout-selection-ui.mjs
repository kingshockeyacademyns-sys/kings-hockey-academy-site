import {playerLabel} from './tryout-jersey-model.mjs?v=1';
import {statuses,finalStatuses,selectionFor,decisionFor,selectedCount,selectedPositionCount,GOALIE_SLOTS,validateTeam,validateDecision,recordDecision} from './tryout-selection-model.mjs?v=3';
import {calculateResults} from './tryout-results-model.mjs?v=3';
import {selectionSuggestions,applySuggestions} from './tryout-selection-automation.mjs?v=2';
import {printSelectionReport,printFinalSelectionReport} from './tryout-selection-report.mjs?v=2';
import {finalizationIssue,isSelectionFinalized,finalizeSelection,finalReportScopes,selectionFingerprint,pendingApprovals,approveReviewedDrafts} from './tryout-selection-final.mjs?v=2';

export function createSelectionBoard(root,getEvent,update,getActor,{live=false,getNames}={}) {
  let editing=null, dirty=false, search='', position='All', eventId='', activeStatus='', limit=25, autoSettings={alternates:3,margin:0.2};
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
    root.classList.add('lab-selection-board');
    const event=getEvent();if(!event)return;
    if(eventId!==event.id){eventId=event.id;editing=null;dirty=false;search='';position='All';activeStatus='';limit=25;autoSettings={alternates:3,margin:0.2};}
    const board=selectionFor(event);
    const overLimit=board.teams.filter(t=>selectedPositionCount(event,t.id,true)>GOALIE_SLOTS ||
      selectedPositionCount(event,t.id,false)>Math.max(0,t.capacity-GOALIE_SLOTS));
    if(overLimit.length)root.append(el('p','Review existing roster limits: '+overLimit.map(t=>t.name).join(', ')+'. Existing decisions have been kept.','lab-warning'));
    const actions=el('div',undefined,'lab-actions');
    actions.append(btn('Print anonymous working report',()=>{if(canLeave()){render();printSelectionReport(event,{live});}}));
    root.append(actions);
    const finalPanel=el('section',undefined,'lab-board-settings');
    finalPanel.append(el('h3','Final named reports'));
    const finalStatus=el('p');finalStatus.setAttribute('role','status');
    if(isSelectionFinalized(event)) {
      finalPanel.append(el('p','Selection finalized. Print each team and outcome separately using player names.'));
      const scopes=finalReportScopes(event), label=el('label','Report to print'), select=el('select');
      for(const scope of scopes)select.append(new Option(scope.label+' · '+scope.players.length,scope.id));
      label.append(select);finalPanel.append(label);
      const print=btn('Print named report',async()=>{
        if(!canLeave())return;
        const scope=scopes.find(s=>s.id===select.value), fingerprint=selectionFingerprint(event);
        if(!scope || !getNames){finalStatus.textContent='Player names are unavailable.';return;}
        print.disabled=true;finalStatus.textContent='Retrieving player names…';
        try {
          const names=await getNames(event,scope.players.map(p=>p.id));
          const current=getEvent();
          if(!current || current.id!==event.id || !isSelectionFinalized(current) || selectionFingerprint(current)!==fingerprint)
            throw new Error('Selection changed. Finalize it again before printing.');
          printFinalSelectionReport(current,scope.id,names,{live});finalStatus.textContent='';
        } catch(err){finalStatus.textContent=err.message || 'Could not retrieve player names.';}
        finally{print.disabled=false;}
      });
      const finalActions=el('div',undefined,'lab-actions');
      finalActions.append(print,btn('Reopen selection',()=>{
        if(canLeave() && confirm('Reopen the selection for editing?'))update(e=>{delete e.selection.finalized;},'Selection reopened.');
      }));
      finalPanel.append(finalActions);
    } else {
      const issue=finalizationIssue(event);
      finalPanel.append(el('p',issue || 'All decisions are ready for finalization. Names will appear on separate reports after finalization.'));
      const pending=pendingApprovals(event), finalActions=el('div',undefined,'lab-actions');
      if(pending.length)finalActions.append(btn('Approve reviewed drafts · '+pending.length,()=>{
        if(!canLeave())return;
        try {
          // Validate on a copy before asking for approval.
          approveReviewedDrafts(structuredClone(event),getActor());
          if(confirm('Have you reviewed all '+pending.length+' draft decisions? Approve them together?'))
            update(e=>approveReviewedDrafts(e,getActor()),'Reviewed drafts approved.');
        } catch(err){finalStatus.textContent=err.message;}
      }));
      finalActions.append(btn('Finalize selection',()=>{
        if(!canLeave())return;
        if(issue){finalStatus.textContent=issue;return;}
        if(confirm('Finalize these selections for named reports? Team rosters and family notifications will remain unchanged.'))
          update(e=>finalizeSelection(e,getActor()),'Selection finalized for named reports.');
      }));
      finalPanel.append(finalActions);
      const label=el('label','Report to print'), select=el('select');
      select.append(new Option('Available after finalization',''));
      for(const team of board.teams)if(board.decisions.some(d=>d.status==='Selected' && d.teamId===team.id))
        select.append(new Option(team.name+' · Selected','team:'+team.id));
      for(const status of ['Alternate','Released'])if(board.decisions.some(d=>d.status===status))
        select.append(new Option(status,'status:'+status));
      select.disabled=true;label.append(select);
      const print=btn('Print named report',()=>{});print.disabled=true;
      finalPanel.append(label,print,el('p','Named reports become available after approval and finalization.'));
    }
    finalPanel.append(finalStatus);root.append(finalPanel);
    const teamSettings=el('details',undefined,'lab-board-settings');
    teamSettings.append(el('summary','Teams & roster settings · '+board.teams.length),
      btn('Add team +',()=>openEditor('team',null)));
    const teams=el('div',undefined,'lab-team-list');
    if(!board.teams.length)teams.append(el('p','Add a test team to assign selected players.'));
    for(const [teamIndex,team] of board.teams.entries()){
      const card=el('div',undefined,'lab-team-card');
      const goalies=selectedPositionCount(event,team.id,true), skaters=selectedPositionCount(event,team.id,false);
      card.append(el('strong',team.name),el('p',selectedCount(event,team.id)+' / '+team.capacity+' selected · '+goalies+' / '+GOALIE_SLOTS+' goalies'),
        btn('Edit team',()=>openEditor('team',team.id)),
        btn('Remove team',()=>{
          if(!canLeave())return;
          if(board.decisions.some(d=>d.teamId===team.id)){alert('Move or unassign this team’s players first.');render();return;}
          if(!confirm('Remove this test team?')){render();return;}
          update(e=>{e.selection.teams=e.selection.teams.filter(t=>t.id!==team.id);},'Test team removed.');
        }));
      if(goalies>GOALIE_SLOTS || skaters>Math.max(0,team.capacity-GOALIE_SLOTS))
        card.append(el('p','Existing selections exceed the position limits. Review this roster.','lab-warning'));
      if(teamIndex>0)card.append(btn('Move up in priority',()=>{
        if(!canLeave())return;
        update(e=>{const list=e.selection.teams;const i=list.findIndex(t=>t.id===team.id);if(i>0)[list[i-1],list[i]]=[list[i],list[i-1]];},'Team priority saved.');
      }));
      teams.append(card);
    }
    teamSettings.append(teams);root.append(teamSettings);
    const auto=el('details',undefined,'lab-board-settings');
    auto.append(el('summary','Automatic selection suggestions'),el('p','Rank completed evaluations separately for skaters and goalies. Teams are filled in priority order. Existing decisions stay unchanged.'));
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
    const tabs=el('div',undefined,'lab-status-tabs');tabs.setAttribute('aria-label','Player status');
    const list=el('div',undefined,'lab-selection-list');root.append(tabs,list);
    const results=new Map(calculateResults(event).map(r=>[r.player.id,r]));
    const allStatuses=['Unassigned',...statuses];
    const matches=p=>p.active!==false && (position==='All' || (position==='Skater'?p.position!=='Goalie':p.position===position)) &&
      (p.number+' '+playerLabel(p)).toLowerCase().includes(search.trim().toLowerCase());
    const statusOf=p=>decisionFor(event,p.id)?.status || 'Unassigned';
    if(!activeStatus)activeStatus=['Selected','Under review','Unassigned','Next evaluation','Alternate','Released']
      .find(status=>event.players.some(p=>p.active!==false && statusOf(p)===status)) || 'Unassigned';
    function refreshFilter(){
      limit=25;
      const matching=event.players.filter(matches);
      if(!matching.some(p=>statusOf(p)===activeStatus)) {
        const next=allStatuses.find(s=>matching.some(p=>statusOf(p)===s));
        if(next)activeStatus=next;
      }
      renderList();
    }
    input.addEventListener('input',()=>{search=input.value;refreshFilter();});
    select.addEventListener('change',()=>{position=select.value;refreshFilter();});
    function renderList(){
      tabs.replaceChildren();list.replaceChildren();
      const matching=event.players.filter(matches);
      for(const status of allStatuses){
        const count=matching.filter(p=>statusOf(p)===status).length;
        const tab=btn(status+' · '+count,()=>{activeStatus=status;limit=25;renderList();});
        tab.setAttribute('aria-pressed',String(activeStatus===status));tabs.append(tab);
      }
      const players=matching.filter(p=>statusOf(p)===activeStatus).sort((a,b)=>
        (results.get(a.id)?.rank ?? Infinity)-(results.get(b.id)?.rank ?? Infinity) ||
        playerLabel(a).localeCompare(playerLabel(b),undefined,{numeric:true}));
      if(!players.length){list.append(el('p','No players in this status match your filters.'));return;}
      const table=el('table',undefined,'lab-selection-table'), head=el('thead'), tr=el('tr');
      for(const name of ['Jersey','Position','Rank','Score','Team','Decision',''])tr.append(el('th',name));
      head.append(tr);table.append(head);
      const body=el('tbody');
      for(const player of players.slice(0,limit)){
        const decision=decisionFor(event,player.id), result=results.get(player.id), row=el('tr');
        const jersey=el('th',playerLabel(player));jersey.scope='row';row.append(jersey,
          el('td',player.position==='Goalie'?'Goalie':'Skater'),el('td',result?.rank?'#'+result.rank:'—'),
          el('td',result?.average!=null?result.average.toFixed(2):'—'),
          el('td',board.teams.find(t=>t.id===decision?.teamId)?.name || '—'),
          el('td',(decision?.approved?'Approved':decision?'Draft':'—')+(result?.disagreement?' · Flagged':'')));
        const action=el('td'), review=btn('Review',()=>openEditor('decision',player.id));
        review.setAttribute('aria-label','Review decision for '+playerLabel(player));action.append(review);row.append(action);body.append(row);
      }
      table.append(body);
      const scroll=el('div',undefined,'lab-selection-scroll');scroll.append(table);list.append(scroll);
      list.append(el('p','Showing '+Math.min(limit,players.length)+' of '+players.length+' players','lab-selection-count'));
      if(limit<players.length)list.append(btn('Show more',()=>{limit+=25;renderList();}));
    }
    renderList();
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
      const capacity=el('input');capacity.type='number';capacity.min=GOALIE_SLOTS;capacity.max=100;capacity.required=true;capacity.value=team?.capacity || event.capacity;label('Roster capacity',capacity);
      form.append(el('p','Every team reserves two roster spots for goalies.'));
      form.addEventListener('submit',e=>{
        e.preventDefault();
        const value={id:team?.id || crypto.randomUUID(),name:name.value.trim(),capacity:Number(capacity.value),goalieSlots:GOALIE_SLOTS};
        const issue=validateTeam(event,value);if(issue){error.textContent=issue;return;}
        finish(target=>{
          const selection=target.selection ||= {teams:[],decisions:[],history:[]};
          const index=selection.teams.findIndex(t=>t.id===value.id);
          if(index<0)selection.teams.push(value);
          else selection.teams[index]=value;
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
        activeStatus=decision.status;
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
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  return {render,canLeave,isDirty:()=>dirty};
}
