import {evaluatorsForPlayer} from './tryout-evaluator-allocation.mjs?v=1';
import {playerLabel,compareJerseys} from './tryout-jersey-model.mjs?v=1';
import {criteriaFor} from './tryout-scoring-model.mjs?v=2';

export function scorecardPages(event, sessionId, evaluatorIds) {
  const session=event.sessions.find(s=>s.id===sessionId);
  if (!session) return [];
  const evaluators=event.evaluators.filter(e=>evaluatorIds.includes(e.id) && (session.evaluatorIds || []).includes(e.id));
  const players=event.players.filter(p=>p.active!==false).sort(compareJerseys);
  return evaluators.map(evaluator=>({
    eventName:event.name, sessionName:session.name, date:session.date, evaluatorName:evaluator.name,
    players:players.filter(p=>evaluatorsForPlayer(session,p.id).includes(evaluator.id)).map(p=>({number:playerLabel(p),position:p.position==='Goalie'?'Goalie':'Skater',criteria:criteriaFor(p)}))
  })).filter(page=>page.players.length);
}
export function printScorecards(pages) {
  if (!pages.length) return;
  const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  document.querySelector('.lab-print-report')?.remove();
  const report=make('section',null,'lab-print-report lab-roster-print');
  for (const page of pages) {
    const sheet=make('article',null,'lab-roster-sheet');
    const header=make('header',null,'lab-print-header'), logo=make('img');
    logo.src='assets/kha-email-logo.png'; logo.alt='Kings Hockey Academy logo';
    const brand=make('div',null,'lab-print-brand');
    brand.append(make('p','KINGS HOCKEY ACADEMY','lab-print-kicker'),
      make('h1','Evaluator score sheet'),
      make('p','kingshockeyacademyns@gmail.com · kingshockeyacademy.ca','lab-print-contact'));
    header.append(logo,brand);
    sheet.append(header,
      make('p',[page.eventName,page.sessionName,page.date,'Evaluator: '+page.evaluatorName].filter(Boolean).join(' · '),'lab-print-details'),
      make('p','Enter a score from 1 to 10 in each cell. 1 = needs development · 10 = excellent.'));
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
        head.append(make('th','Jersey'),...players[0].criteria.map(([,label])=>make('th',label)));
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
    const footer=make('footer',null,'lab-print-footer');
    footer.append(make('strong','© '+new Date().getFullYear()+' Kings Hockey Nova Scotia. All rights reserved.'),
      make('span','Kings Hockey Nova Scotia is the official rights holder of Kings Hockey Academy. The academy name and logo may not be reproduced without permission.'),
      make('span','Private evaluator sheet · Return completed sheets to the Kings Hockey Academy coordinator.'));
    sheet.append(footer);
    sheet.style.setProperty('--row-height',Math.min(8,115/maxRows)+'mm');
    sheet.style.setProperty('--table-font',Math.min(8,16/count)+'pt');
    report.append(sheet);
  }
  document.body.append(report);
  window.addEventListener('afterprint',()=>report.remove(),{once:true});
  const images=[...report.querySelectorAll('img')];
  Promise.race([Promise.all(images.map(img=>img.decode().catch(()=>{}))),new Promise(resolve=>setTimeout(resolve,2000))])
    .then(()=>window.print());
}
