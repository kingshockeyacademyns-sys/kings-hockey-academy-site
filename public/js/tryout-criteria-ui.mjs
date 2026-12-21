import {defaultCriteria} from './tryout-linked-model.mjs';

export function renderCriteriaSettings(root,event,save) {
  const el=(tag,text,cls)=>{
    const n=document.createElement(tag);
    if(text!=null)n.textContent=text;
    if(cls)n.className=cls;
    return n;
  };
  const action=(text,fn,disabled=false)=>{
    const b=el('button',text);b.type='button';b.disabled=disabled;b.onclick=fn;return b;
  };
  const defaults=defaultCriteria();
  const current=structuredClone(event.scoringCriteria || defaults);
  const locked=(event.evaluations || []).length>0;
  const form=el('form',null,'criteria-editor');
  const error=el('p','', 'criteria-error');error.setAttribute('role','alert');
  const changed=()=>{error.textContent='';root.dispatchEvent(new Event('input',{bubbles:true}));};
  root.replaceChildren(el('p','Manage the criteria for each player type. Each criterion is scored from 1 to 10.'));
  if(locked)root.append(el('p','Criteria are locked because evaluations already exist. This keeps existing scores comparable.','lab-warning'));
  const columns=el('div',null,'criteria-columns');
  const cards={};
  function draw(type,focusIndex) {
    const card=cards[type];card.list.replaceChildren();
    card.count.textContent=current[type].length+' / 12 criteria';
    card.add.disabled=locked || current[type].length>=12;
    current[type].forEach(([id,label],index)=>{
      const row=el('div',null,'criteria-row');
      const number=el('span',String(index+1),'criteria-number');
      const input=el('input');input.type='text';input.value=label;input.maxLength=40;input.disabled=locked;
      input.placeholder='Criterion name';input.setAttribute('aria-label',type+' criterion '+(index+1));
      input.oninput=()=>{current[type][index][1]=input.value;};
      const tools=el('div',null,'criteria-row-actions');
      const move=(offset)=>{
        const to=index+offset;
        if(to<0 || to>=current[type].length)return;
        [current[type][index],current[type][to]]=[current[type][to],current[type][index]];
        draw(type,to);changed();
      };
      const up=action('↑',()=>move(-1),locked || index===0);up.setAttribute('aria-label','Move criterion up');
      const down=action('↓',()=>move(1),locked || index===current[type].length-1);down.setAttribute('aria-label','Move criterion down');
      const remove=action('Remove',()=>{current[type].splice(index,1);draw(type);changed();},locked || current[type].length<=1);
      tools.append(up,down,remove);row.append(number,input,tools);card.list.append(row);
      if(index===focusIndex && !locked)input.focus();
    });
  }
  for(const type of ['Skater','Goalie']) {
    const card=el('section',null,'criteria-card');
    const head=el('div',null,'criteria-card-heading');
    const count=el('small','','criteria-count');
    head.append(el('h3',type+' criteria'),count);
    const list=el('div',null,'criteria-list');
    const add=action('+ Add criterion',()=>{
      if(current[type].length>=12)return;
      current[type].push(['custom_'+crypto.randomUUID(),'']);draw(type,current[type].length-1);changed();
    },locked);
    const reset=action('Restore defaults',()=>{
      if(!confirm('Restore the default '+type.toLowerCase()+' criteria?'))return;
      current[type]=structuredClone(defaults[type]);draw(type);changed();
    },locked);
    const actions=el('div',null,'criteria-card-actions');actions.append(add,reset);
    card.append(head,list,actions);columns.append(card);cards[type]={list,count,add};
    draw(type);
  }
  const submit=el('button','Save criteria');submit.type='submit';submit.disabled=locked;
  form.append(columns,error,submit);root.append(form);
  form.onsubmit=e=>{
    e.preventDefault();
    if(locked)return;
    const next=structuredClone(current);
    for(const type of ['Skater','Goalie']){
      const labels=next[type].map(pair=>pair[1].trim());
      if(labels.some(s=>!s || s.length>40) || new Set(labels.map(s=>s.toLowerCase())).size!==labels.length){
        error.textContent=type+' criteria must have unique, non-empty names of up to 40 characters.';return;
      }
      next[type].forEach((pair,i)=>{pair[1]=labels[i];});
    }
    save(next);
  };
}
