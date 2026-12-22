import {selectionFor,decisionFor} from './tryout-selection-model.mjs?v=3';
import {calculateResults} from './tryout-results-model.mjs?v=3';
import {playerLabel} from './tryout-jersey-model.mjs?v=1';
import {finalReportScopes} from './tryout-selection-final.mjs?v=1';

export function selectionReportPages(event) {
  const board=selectionFor(event), results=new Map(calculateResults(event).map(r=>[r.player.id,r]));
  const pages=[], notes=[];
  for(const status of ['Selected','Alternate','Under review','Next evaluation','Released','Unassigned']) {
    const rows=event.players.filter(p=>p.active!==false && (decisionFor(event,p.id)?.status || 'Unassigned')===status)
      .map(p=>{
        const d=decisionFor(event,p.id), r=results.get(p.id);
        return {id:p.id,jersey:playerLabel(p),position:p.position==='Goalie'?'Goalie':'Skater',
          rank:r?.rank ?? null,score:r?.average ?? null,team:board.teams.find(t=>t.id===d?.teamId)?.name || '',
          approval:d?(d.approved?'Approved':'Draft'):'',reason:d?.reason || ''};
      }).sort((a,b)=>a.team.localeCompare(b.team) || a.position.localeCompare(b.position) ||
        (a.rank ?? Infinity)-(b.rank ?? Infinity) || a.jersey.localeCompare(b.jersey,undefined,{numeric:true}));
    const groups=new Map();
    for(const row of rows) {
      if(!groups.has(row.team))groups.set(row.team,[]);
      groups.get(row.team).push(row);
    }
    for(const [team,group] of groups)
      for(let i=0;i<group.length;i+=20)pages.push({status,team,rows:group.slice(i,i+20)});
    for(const row of rows) {
      if(!row.reason || /^Suggested from completed (skaters|goalies) rankings\.$/.test(row.reason))continue;
      const chunks=row.reason.match(/[\s\S]{1,240}/g) || [];
      chunks.forEach((text,i)=>notes.push({jersey:row.jersey,status,text,continued:i>0}));
    }
  }
  for(let i=0;i<notes.length;i+=4)pages.push({status:'Decision notes',notes:notes.slice(i,i+4)});
  return pages;
}

export function printSelectionReport(event,{live=false}={}) {
  const pages=selectionReportPages(event);
  if(!pages.length)return;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  document.querySelector('.lab-print-report')?.remove();
  const report=el('section',null,'lab-print-report lab-selection-report');
  for(const [index,page] of pages.entries()) {
    const sheet=el('article',null,'lab-selection-sheet');
    const header=el('header',null,'lab-print-header'), logo=el('img');
    logo.src='assets/kha-email-logo.png';logo.alt='Kings Hockey Academy logo';
    const brand=el('div',null,'lab-print-brand');
    brand.append(el('p','KINGS HOCKEY ACADEMY','lab-print-kicker'),el('h1','Team selection report'),
      el('p','kingshockeyacademyns@gmail.com · kingshockeyacademy.ca','lab-print-contact'));
    header.append(logo,brand);
    sheet.append(header,el('p',[event.name,event.age,event.season,'Printed '+new Date().toLocaleDateString()].filter(Boolean).join(' · '),'lab-selection-meta'),
      el('h2',[page.status,page.team,page.rows? page.rows.length+' players':''].filter(Boolean).join(' · ')));
    if(page.rows) {
      const table=el('table',null,'lab-selection-print-table'), head=el('thead'), hr=el('tr');
      for(const label of ['Jersey','Position','Rank','Score','Team','Decision'])hr.append(el('th',label));
      head.append(hr);table.append(head);
      const body=el('tbody');
      for(const row of page.rows) {
        const tr=el('tr');
        tr.append(el('th',row.jersey),el('td',row.position),el('td',row.rank?'#'+row.rank:'—'),
          el('td',row.score==null?'—':row.score.toFixed(2)),el('td',row.team || '—'),el('td',row.approval || '—'));
        body.append(tr);
      }
      table.append(body);sheet.append(table);
    } else for(const note of page.notes) {
      const block=el('div',null,'lab-selection-print-note');
      block.append(el('strong',note.jersey+' · '+note.status+(note.continued?' · Continued':'')),el('p',note.text));
      sheet.append(block);
    }
    const footer=el('footer',null,'lab-print-footer');
    footer.append(el('strong','© '+new Date().getFullYear()+' Kings Hockey Nova Scotia. All rights reserved.'),
      el('span','Kings Hockey Nova Scotia is the official rights holder of Kings Hockey Academy. The academy name and logo may not be reproduced without permission.'),
      el('span',(live?'Confidential selection report':'Private test selection report')+' · Internal review only · Page '+(index+1)+' of '+pages.length));
    sheet.append(footer);report.append(sheet);
  }
  document.body.append(report);
  window.addEventListener('afterprint',()=>report.remove(),{once:true});
  Promise.race([Promise.all([...report.querySelectorAll('img')].map(img=>img.decode().catch(()=>{}))),
    new Promise(resolve=>setTimeout(resolve,2000))]).then(()=>window.print());
}

export function finalNamedPages(event,scopeId,names) {
  const scope=finalReportScopes(event).find(s=>s.id===scopeId);
  if(!scope)throw new Error('Finalize the current selection before printing.');
  const rows=scope.players.map(p=>{
    const name=names.get(p.id)?.trim();
    if(!name)throw new Error('A player name is unavailable. Check the registration or imported roster.');
    return {name,position:p.position==='Goalie'?'Goalie':'Skater'};
  }).sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'}));
  const pages=[];
  for(let i=0;i<rows.length;i+=20)pages.push({title:scope.label,rows:rows.slice(i,i+20)});
  return pages;
}

export function printFinalSelectionReport(event,scopeId,names,{live=false}={}) {
  const pages=finalNamedPages(event,scopeId,names);
  if(!pages.length)return;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  document.querySelector('.lab-print-report')?.remove();
  const report=el('section',null,'lab-print-report lab-selection-report');
  for(const [index,page] of pages.entries()) {
    const sheet=el('article',null,'lab-selection-sheet');
    const header=el('header',null,'lab-print-header'), logo=el('img');
    logo.src='assets/kha-email-logo.png';logo.alt='Kings Hockey Academy logo';
    const brand=el('div',null,'lab-print-brand');
    brand.append(el('p','KINGS HOCKEY ACADEMY','lab-print-kicker'),el('h1','Final selection report'),
      el('p','kingshockeyacademyns@gmail.com · kingshockeyacademy.ca','lab-print-contact'));
    header.append(logo,brand);
    sheet.append(header,el('p',[event.name,event.age,event.season,'Printed '+new Date().toLocaleDateString()].filter(Boolean).join(' · '),'lab-selection-meta'),
      el('h2',page.title));
    const table=el('table',null,'lab-selection-print-table'), head=el('thead'), hr=el('tr'), body=el('tbody');
    hr.append(el('th','Player name'),el('th','Position'));head.append(hr);table.append(head);
    for(const row of page.rows){const tr=el('tr');tr.append(el('th',row.name),el('td',row.position));body.append(tr);}
    table.append(body);sheet.append(table);
    const footer=el('footer',null,'lab-print-footer');
    footer.append(el('strong','© '+new Date().getFullYear()+' Kings Hockey Nova Scotia. All rights reserved.'),
      el('span','Kings Hockey Nova Scotia is the official rights holder of Kings Hockey Academy. The academy name and logo may not be reproduced without permission.'),
      el('span',(live?'Confidential final selection report':'Private final test report')+' · Page '+(index+1)+' of '+pages.length));
    sheet.append(footer);report.append(sheet);
  }
  document.body.append(report);
  window.addEventListener('afterprint',()=>report.remove(),{once:true});
  Promise.race([Promise.all([...report.querySelectorAll('img')].map(img=>img.decode().catch(()=>{}))),
    new Promise(resolve=>setTimeout(resolve,2000))]).then(()=>window.print());
}
