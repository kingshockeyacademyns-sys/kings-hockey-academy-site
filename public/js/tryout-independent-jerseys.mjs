import {suggestGroups} from './tryout-jersey-model.mjs?v=1';

function randomBelow(n) {
  const a=new Uint32Array(1), limit=Math.floor(4294967296/n)*n;
  do { crypto.getRandomValues(a); } while(a[0]>=limit);
  return a[0]%n;
}
function shuffle(values) {
  const a=[...values];
  for(let i=a.length-1;i>0;i--){const j=randomBelow(i+1);[a[i],a[j]]=[a[j],a[i]];}
  return a;
}
export function independentJerseyConfig(event) {
  return {groups:event.jerseyGroups || suggestGroups(event.players.filter(p=>p.active!==false).length)
    .map(g=>({...g,capacity:Math.max(g.capacity,Math.ceil(event.players.length/12))})),
    assignments:event.jerseyAssignments || []};
}
export function decorateIndependentJerseys(event) {
  const assignments=new Map((event.jerseyAssignments || []).map(a=>[a.playerId,a]));
  for(const p of event.players) {
    const a=assignments.get(p.id), group=a && event.jerseyGroups?.[a.group-1];
    p.jerseyLabel=group?group.color+' #'+a.number:'Unassigned';
    p.jerseyGroup=a?.group;p.jerseyNumber=a?.number;
  }
  return event;
}
export function assignIndependentJerseys(event,groups) {
  if(!groups.length || groups.length>12 || groups.some(g=>!g.color?.trim() || g.color.length>30 ||
    !Number.isInteger(g.capacity) || g.capacity<1 || g.capacity>99) ||
    new Set(groups.map(g=>g.color.trim().toLowerCase())).size!==groups.length)
    throw new Error('Use unique colours and capacities from 1 to 99.');
  const assignments=structuredClone(event.jerseyAssignments || []);
  for(const a of assignments) {
    if(!groups[a.group-1] || a.number>groups[a.group-1].capacity ||
      groups[a.group-1].color.trim()!==event.jerseyGroups?.[a.group-1]?.color)
      throw new Error('Groups with assigned jerseys must keep their colour and assigned numbers.');
  }
  const assigned=new Set(assignments.map(a=>a.playerId));
  const pending=event.players.filter(p=>p.active!==false && !assigned.has(p.id));
  const missing=[...shuffle(pending.filter(p=>p.position==='Goalie')),...shuffle(pending.filter(p=>p.position!=='Goalie'))];
  const goalies=new Set(event.players.filter(p=>p.active!==false && p.position==='Goalie').map(p=>p.id));
  for(const p of missing) {
    const available=groups.map((g,i)=>({group:i+1,capacity:g.capacity,
      used:assignments.filter(a=>a.group===i+1)})).filter(g=>g.used.length<g.capacity)
          .sort((a,b)=>(p.position==='Goalie' ? a.used.filter(x=>goalies.has(x.playerId)).length-b.used.filter(x=>goalies.has(x.playerId)).length : 0) ||
        a.used.length-b.used.length || a.group-b.group);
    if(!available.length)throw new Error('Add jersey capacity for all active players.');
    const g=available[0], used=new Set(g.used.map(a=>a.number));
    const numbers=Array.from({length:g.capacity},(_,i)=>i+1).filter(n=>!used.has(n));
    assignments.push({playerId:p.id,group:g.group,number:numbers[randomBelow(numbers.length)]});
  }
  event.jerseyGroups=groups.map(g=>({color:g.color.trim(),capacity:g.capacity}));
  event.jerseyAssignments=assignments;
  return decorateIndependentJerseys(event);
}

export function balanceIndependentGoalies(event) {
  if(!event.jerseyGroups?.length)throw new Error('Assign jerseys first.');
  const assignments=structuredClone(event.jerseyAssignments || []);
  const players=new Map(event.players.filter(p=>p.active!==false).map(p=>[p.id,p]));
  const isGoalie=a=>players.get(a.playerId)?.position==='Goalie';
  const groups=event.jerseyGroups;
  let moved=0;
  for(;;) {
    const counts=groups.map((g,i)=>({group:i+1,count:assignments.filter(a=>a.group===i+1 && isGoalie(a)).length}));
    const high=[...counts].sort((a,b)=>b.count-a.count || a.group-b.group)[0];
    const low=[...counts].sort((a,b)=>a.count-b.count || a.group-b.group)[0];
    if(high.count-low.count<=1)break;
    const goalie=shuffle(assignments.filter(a=>a.group===high.group && isGoalie(a)))[0];
    const used=assignments.filter(a=>a.group===low.group);
    const free=Array.from({length:groups[low.group-1].capacity},(_,i)=>i+1).filter(n=>!used.some(a=>a.number===n));
    const oldNumber=goalie.number;
    if(free.length) {goalie.group=low.group;goalie.number=free[randomBelow(free.length)];}
    else {
      const skater=shuffle(used.filter(a=>players.has(a.playerId) && !isGoalie(a)))[0];
      if(!skater)throw new Error('Group capacities prevent an even goalie distribution.');
      goalie.group=low.group;goalie.number=skater.number;skater.group=high.group;skater.number=oldNumber;
    }
    moved++;
  }
  event.jerseyAssignments=assignments;
  decorateIndependentJerseys(event);
  return moved;
}
