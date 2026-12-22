import {playerLabel} from './tryout-jersey-model.mjs?v=1';
import {equalWeights,weightsFor,validateWeights,calculateResults} from './tryout-results-model.mjs?v=2';
import {criteriaFor} from './tryout-scoring-model.mjs?v=2';

export function createResults(root,getEvent,update) {
  let dirty=false, category='All', filter='All', eventId='';
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const btn=(text,action)=>{const n=el('button',text);n.type='button';n.addEventListener('click',action);return n;};
  const fmt=n=>n==null ? '—' : n.toFixed(2);
  function canLeave() {
    if(!dirty)return true;
    if(!confirm('Discard unsaved session weights?'))return false;
    dirty=false; render(); return true;
  }
  function render() {
    root.replaceChildren();
    const event=getEvent();
    if(!event)return;
    if(eventId!==event.id){eventId=event.id;dirty=false;category='All';filter='All';}
    root.append(el('p','Only submitted, complete scorecards from assigned evaluators count. Skaters and goalies are ranked separately.'));
    if(!event.sessions.length || !event.players.length){root.append(el('p','Add sessions and players in Setup to review results.'));return;}
    const weights=weightsFor(event);
    const details=el('details'); details.className='lab-weight-panel'; details.open=!!validateWeights(event.sessions,weights);
    details.append(el('summary','Session weights'));
    details.append(el('p','Weights must total 100%. A 0% session is excluded from results.'));
    const weightIssue=validateWeights(event.sessions,weights);
    if(weightIssue)details.append(el('p',weightIssue+' Update the weights after changing sessions.','lab-warning'));
    const form=el('form'), grid=el('div',undefined,'lab-score-controls'), inputs={};
    for(const session of event.sessions){
      const label=el('label',session.name+' (%)'), input=el('input');
      input.type='number';input.min=0;input.max=100;input.step=1;input.required=true;input.value=weights[session.id];
      inputs[session.id]=input;label.append(input);grid.append(label);
    }
    const total=el('p'), error=el('p');error.setAttribute('role','alert');
    const read=()=>Object.fromEntries(Object.entries(inputs).map(([id,input])=>[id,input.value==='' ? NaN : Number(input.value)]));
    const refresh=()=>{total.textContent='Total: '+Object.values(read()).reduce((a,b)=>a+b,0)+'%';};
    form.addEventListener('input',()=>{dirty=true;refresh();});
    const actions=el('div',undefined,'lab-actions');
    actions.append(btn('Equal weights',()=>{
      const equal=equalWeights(event.sessions);
      for(const [id,input] of Object.entries(inputs))input.value=equal[id];
      dirty=true;refresh();
    }));
    const submit=el('button','Save weights');submit.type='submit';actions.append(submit);
    form.append(grid,total,error,actions);
    form.addEventListener('submit',e=>{
      e.preventDefault();const values=read(), issue=validateWeights(event.sessions,values);
      if(issue){error.textContent=issue;return;}
      const previous=dirty;dirty=false;
      if(!update(target=>{target.resultWeights=values;},'Session weights saved.'))dirty=previous;
    });
    refresh();details.append(form);root.append(details);
    const rows=calculateResults(event);
    const summary=el('div',undefined,'lab-stats');
    const ranked=rows.filter(r=>r.rank!==null).length, flagged=rows.filter(r=>r.disagreement).length;
    for(const text of [ranked+' ranked', (rows.length-ranked)+' incomplete', flagged+' disagreement flags'])summary.append(el('span',text));
    root.append(summary);
    root.append(el('p','Incomplete players remain unranked. A provisional score uses available submitted sessions. A spread of 2 or more points between evaluators in one session is flagged for review.'));
    const controls=el('div',undefined,'lab-score-controls');
    const list=el('div');list.className='lab-results-list';
    function select(label,options,value,change){
      const wrap=el('label',label), input=el('select');
      for(const option of options)input.append(new Option(option,option));
      input.value=value;input.addEventListener('change',()=>{change(input.value);renderList();});
      wrap.append(input);return wrap;
    }
    controls.append(select('Player category',['All','Skaters','Goalies'],category,v=>{category=v;}),
      select('Review filter',['All','Ranked','Incomplete','Disagreement'],filter,v=>{filter=v;}));
    root.append(controls,list);
    function renderList(){
      list.replaceChildren();
      const shown=rows.filter(r=>(category==='All'||r.category===category) &&
        (filter==='All'||(filter==='Ranked'&&r.rank!==null)||(filter==='Incomplete'&&r.rank===null)||(filter==='Disagreement'&&r.disagreement)));
      if(!shown.length){list.append(el('p','No players match these filters.'));return;}
      for(const row of shown){
        const card=el('details');card.className='lab-result-card';
        const title=el('summary',playerLabel(row.player)+' · '+row.category+' · '+(row.rank===null?'Unranked':'Rank '+row.rank)+' · '+fmt(row.average)+(row.rank===null&&row.average!==null?' provisional':'')+(row.disagreement?' · Review spread':''));
        card.append(title);
        for(const session of row.details){
          const section=el('section',undefined,'lab-result-session');
          section.append(el('h3',session.name+' · '+session.weight+'%'),el('p',session.attendance+' · Session average '+fmt(session.average)+(session.complete?'':' · Incomplete')));
          if(session.spread>=2)section.append(el('p','Evaluator spread: '+fmt(session.spread)+' points. Review recommended.','lab-warning'));
          if(!session.scores.length)section.append(el('p','No evaluators assigned.'));
          for(const score of session.scores){
            section.append(el('p',score.evaluator+' · '+(score.complete?fmt(score.average):'Missing submitted score')));
            if(score.complete)section.append(el('small',criteriaFor(row.player).map(([key,label])=>label+' '+score.scores[key]).join(' · ')));
            if(score.complete && score.notes)section.append(el('p','Notes: '+score.notes));
          }
          card.append(section);
        }
        list.append(card);
      }
    }
    renderList();
  }
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  return {render,canLeave,isDirty:()=>dirty};
}
