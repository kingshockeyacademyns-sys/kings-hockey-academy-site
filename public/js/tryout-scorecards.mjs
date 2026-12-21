import {criteriaFor} from './tryout-scoring-model.mjs';

export function scorecardPages(event, sessionId, evaluatorIds) {
  const session=event.sessions.find(s=>s.id===sessionId);
  if (!session) return [];
  const evaluators=event.evaluators.filter(e=>evaluatorIds.includes(e.id) && (session.evaluatorIds || []).includes(e.id));
  const players=[...event.players].sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true}));
  return evaluators.map(evaluator=>({
    eventName:event.name, sessionName:session.name, date:session.date, evaluatorName:evaluator.name,
    players:players.map(p=>({number:p.number,position:p.position==='Goalie'?'Goalie':'Skater',criteria:criteriaFor(p)}))
  }));
}
export function printScorecards(pages) {
  if (!pages.length) return;
  const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  document.querySelector('.lab-print-report')?.remove();
  const report=make('section',null,'lab-print-report lab-roster-print');
  for (const page of pages) {
    const sheet=make('article',null,'lab-roster-sheet');
    sheet.append(make('h1','Kings Hockey Academy · Evaluator score sheet'),
      make('p',[page.eventName,page.sessionName,page.date,'Evaluator: '+page.evaluatorName].filter(Boolean).join(' · ')),
      make('p','Enter a score from 1 to 10 in each cell.'));
    const count=Math.min(4,Math.max(1,Math.ceil(page.players.length/30)));
    const panels=make('div',null,'lab-roster-panels');
    panels.style.gridTemplateColumns='repeat('+count+', minmax(0,1fr))';
    let maxRows=1;
    for(let i=0;i<count;i++) {
      const panel=make('div'), start=Math.floor(i*page.players.length/count), end=Math.floor((i+1)*page.players.length/count);
      const group=page.players.slice(start,end);
      maxRows=Math.max(maxRows,group.length);
      for (const position of ['Skater','Goalie']) {
        const players=group.filter(p=>p.position===position);
        if (!players.length) continue;
        panel.append(make('h2',position+' scores'));
        const table=make('table',null,'lab-roster-table'), head=make('tr');
        head.append(make('th','Player #'),...players[0].criteria.map(([,label])=>make('th',label)));
        table.append(head);
        for (const player of players) {
          const row=make('tr'); row.append(make('th',player.number),...player.criteria.map(()=>make('td',' ')));
          table.append(row);
        }
        panel.append(table);
      }
      panels.append(panel);
    }
    sheet.append(panels);
    sheet.style.setProperty('--row-height',Math.min(8,130/maxRows)+'mm');
    sheet.style.setProperty('--table-font',Math.min(8,16/count)+'pt');
    report.append(sheet);
  }
  document.body.append(report);
  window.addEventListener('afterprint',()=>report.remove(),{once:true});
  window.print();
}
