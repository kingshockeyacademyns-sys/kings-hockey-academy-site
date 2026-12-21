import {defaultCriteria,criteriaFromText} from './tryout-linked-model.mjs';
export function renderCriteriaSettings(root,event,save) {
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
  root.replaceChildren();
  const current=event.scoringCriteria || defaultCriteria(), locked=(event.evaluations || []).length>0;
  root.append(el('p','Set the criteria for skaters and goalies, one per line. Scores use a 1–10 scale.'));
  if(locked)root.append(el('p','Criteria are locked once evaluations exist to keep previous scores comparable.'));
  const form=el('form'), fields={};
  for(const type of ['Skater','Goalie']) {
    const label=el('label',type+' criteria'), input=el('textarea');input.rows=5;input.value=current[type].map(([,s])=>s).join('\n');
    input.disabled=locked;fields[type]=input;label.append(input);form.append(label);
  }
  const error=el('p');error.setAttribute('role','alert');
  const button=el('button','Save criteria');button.type='submit';button.disabled=locked;
  form.append(error,button);
  form.addEventListener('submit',e=>{
    e.preventDefault();
    try {
      const next=Object.fromEntries(['Skater','Goalie'].map(type=>[type,criteriaFromText(fields[type].value,current[type])]));
      save(next);
    } catch(err){error.textContent=err.message;}
  });
  root.append(form);
}
