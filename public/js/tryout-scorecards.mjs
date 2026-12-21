import {criteriaFor} from './tryout-scoring-model.mjs';

export function scorecardPages(event, sessionId, evaluatorIds) {
  const session = event.sessions.find(s=>s.id===sessionId);
  if (!session) return [];
  const evaluators = event.evaluators.filter(e=>evaluatorIds.includes(e.id) && (session.evaluatorIds || []).includes(e.id));
  const players = [...event.players].sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true}));
  return evaluators.flatMap(evaluator=>players.map(player=>({
    eventName:event.name, age:event.age, sessionName:session.name, date:session.date,
    start:session.start, end:session.end, location:session.location, evaluatorName:evaluator.name,
    number:player.number, position:player.position==='Goalie'?'Goalie':'Skater', criteria:criteriaFor(player)
  })));
}
export function printScorecards(pages) {
  if (!pages.length) return;
  const make=(tag,text,cls)=>{const n=document.createElement(tag); if(text!=null)n.textContent=text; if(cls)n.className=cls; return n;};
  document.querySelector('.lab-print-report')?.remove();
  const report=make('section',null,'lab-print-report');
  for (const page of pages) {
    const sheet=make('article',null,'lab-scorecard-page');
    sheet.append(make('p','KINGS HOCKEY ACADEMY · PRIVATE TEST SCORECARD','lab-print-kicker'),
      make('h1','Player #'+page.number+' · '+page.position),
      make('h2',page.eventName),
      make('p',[page.sessionName,page.date,page.start+'–'+page.end,page.location].filter(Boolean).join(' · ')),
      make('p','Evaluator: '+page.evaluatorName),
      make('p','Attendance:  □ Present     □ Absent     □ Excused     □ Injured'),
      make('p','Circle one score per criterion. 1 = needs development · 10 = excellent. Leave unobserved criteria blank.'));
    const table=make('table',null,'lab-scorecard-table');
    const head=make('tr'); head.append(make('th','Criterion'),make('th','Score (circle one)')); table.append(head);
    for (const [,label] of page.criteria) {
      const row=make('tr'); row.append(make('td',label),make('td','1    2    3    4    5    6    7    8    9    10')); table.append(row);
    }
    sheet.append(table,make('h3','Evaluator notes'));
    for(let i=0;i<5;i++) sheet.append(make('div',' ','lab-scorecard-line'));
    sheet.append(make('p','Private test · Enter results in Tryout Centre → Attendance & scoring.'));
    report.append(sheet);
  }
  document.body.append(report);
  window.addEventListener('afterprint',()=>report.remove(),{once:true});
  window.print();
}
