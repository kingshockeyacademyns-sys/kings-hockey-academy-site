import {suggestGroups} from './tryout-jersey-model.mjs?v=1';

export function renderJerseys(root,{event,config,save,handout,balance}) {
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
  const btn=(text,fn)=>{const n=el('button',text);n.type='button';n.onclick=fn;return n;};
  root.replaceChildren();
  const assigned=config?.assignments || [], groups=structuredClone(config?.groups || suggestGroups(event.players.filter(p=>p.active!==false).length));
  const count=event.players.filter(p=>p.active!==false).length;
  const assignedIds=new Set(assigned.map(a=>a.playerId));
  const remaining=event.players.filter(p=>p.active!==false && !assignedIds.has(p.id)).length;
  root.append(el('p',count+' active players · '+remaining+' awaiting jersey assignment'),
    el('p','Choose jersey colours and capacities. Numbers are assigned randomly and remain linked to each player. Existing assignments are retained.'));
  const list=el('div');root.append(list);
  function draw() {
    list.replaceChildren();
    groups.forEach((g,i)=>{
      const row=el('div');row.className='lab-item jersey-group-row';
      const colorLabel=el('label','Group '+(i+1)+' colour'), color=el('input');
      color.value=g.color;color.maxLength=30;color.disabled=assigned.some(a=>a.group===i+1);
      color.oninput=()=>g.color=color.value.trim();colorLabel.append(color);
      const capLabel=el('label','Jersey capacity'), cap=el('input');
      cap.type='number';cap.min='1';cap.max='99';cap.value=g.capacity;
      cap.oninput=()=>g.capacity=Number(cap.value);capLabel.append(cap);
      const n=assigned.filter(a=>a.group===i+1).length;
      const goalieCount=assigned.filter(a=>a.group===i+1 && event.players.some(p=>p.id===a.playerId && p.active!==false && p.position==='Goalie')).length;
      const count=el('span',n+' assigned · '+goalieCount+' goalies');count.className='jersey-assigned';
      const action=el('div');action.className='jersey-row-action';
      if(i===groups.length-1 && !n)action.append(btn('Remove group',()=>{groups.pop();draw();}));
      row.append(colorLabel,capLabel,count,action);
      list.append(row);
    });
  }
  draw();
  const actions=el('div');actions.className='lab-actions';
  const message=el('p');message.setAttribute('role','status');
  actions.append(btn('Add colour group',()=>{
    if(groups.length>=12){message.textContent='Maximum 12 groups.';return;}
    const next=suggestGroups(240).find(c=>!groups.some(g=>g.color.toLowerCase()===c.color.toLowerCase()));
    groups.push(next || {color:'Colour '+(groups.length+1),capacity:20});draw();
  }),btn('Save and assign numbers',async()=>{
    if(!groups.length || groups.some(g=>!g.color || !Number.isInteger(g.capacity) || g.capacity<1 || g.capacity>99)){
      message.textContent='Enter a colour and capacity from 1 to 99 for each group.';return;
    }
    message.textContent='Assigning jerseys…';
    const error=await save(groups);
    if(error)message.textContent=error;
  }),btn('Print player jersey handout',async()=>{
    message.textContent='Preparing private handout…';
    const result=await handout();
    message.textContent=result || '';
  }));
  if(balance)actions.append(btn('Balance goalies',async()=>{
    if(!confirm('Balance goalies across saved groups? Some jersey assignments may change. Scores stay linked to players. Reprint handouts and update any jerseys already issued.'))return;
    message.textContent='Balancing goalies…';
    const result=await balance();message.textContent=result || '';
  }));
  root.append(actions,message);
}
export function printJerseyHandout(title,rows) {
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  document.querySelector('.lab-print-report')?.remove();
  const report=el('section',null,'lab-print-report lab-roster-print'), sheet=el('article',null,'lab-roster-sheet');
  const header=el('header',null,'lab-print-header'), logo=el('img');logo.src='assets/kha-email-logo.png';logo.alt='Kings Hockey Academy';
  const brand=el('div',null,'lab-print-brand');
  brand.append(el('p','KINGS HOCKEY ACADEMY','lab-print-kicker'),el('h1','Jersey distribution'),el('p',title,'lab-print-contact'));
  header.append(logo,brand);sheet.append(header,el('p','Confidential · Staff handout. Keep player names away from evaluators.'));
  for(const color of [...new Set(rows.map(r=>r.color))]){
    sheet.append(el('h2',color));
    const table=el('table',null,'lab-roster-table'), head=el('tr');
    head.append(el('th','Jersey number'),el('th','Player name'),el('th','Issued'));table.append(head);
    for(const r of rows.filter(x=>x.color===color)){
      const tr=el('tr');tr.append(el('th',color+' #'+r.number),el('td',r.name),el('td','□'));table.append(tr);
    }
    sheet.append(table);
  }
  const footer=el('footer',null,'lab-print-footer');
  footer.append(el('strong','© '+new Date().getFullYear()+' Kings Hockey Nova Scotia. All rights reserved.'),
    el('span','Private staff handout · Return to the Kings Hockey Academy coordinator.'));
  sheet.append(footer);report.append(sheet);document.body.append(report);
  window.addEventListener('afterprint',()=>report.remove(),{once:true});
  Promise.race([logo.decode().catch(()=>{}),new Promise(resolve=>setTimeout(resolve,2000))]).then(()=>window.print());
}
