import {compareJerseys} from './tryout-jersey-model.mjs?v=1';

export function evaluatorsForPlayer(session,playerId) {
  return session.playerEvaluatorIds
    ? (session.playerEvaluatorIds[playerId] || [])
    : (session.evaluatorIds || []);
}

export function allocationReady(event,session) {
  return !!session.playerEvaluatorIds && event.players.filter(p=>p.active!==false)
    .every(p=>evaluatorsForPlayer(session,p.id).some(id=>(session.evaluatorIds || []).includes(id)));
}

export function distributeEvaluators(event,session) {
  const ids=[...new Set(session.evaluatorIds || [])].filter(id=>event.evaluators.some(e=>e.id===id));
  if(!ids.length)return {};
  const sessions=[...event.sessions].sort((a,b)=>
    ((a.date || '')+(a.start || '')).localeCompare((b.date || '')+(b.start || '')) || a.id.localeCompare(b.id));
  const round=Math.max(0,sessions.findIndex(s=>s.id===session.id));
  const players=event.players.filter(p=>p.active!==false).sort(compareJerseys);
  const result={};
  const counts=Array(ids.length).fill(0);
  for(let i=0;i<players.length;i++) {
    const p=players[i];
    // Jersey groups are contiguous. Equal groups stay together when their sizes match.
    const primary=(Math.floor(i*ids.length/players.length)+round)%ids.length;
    const index=counts[primary]++, assigned=[ids[primary]];
    if(ids.length>=3 || (ids.length===2 && (index+round)%4===0))
      assigned.push(ids[(primary+1+(round%Math.max(1,ids.length-1)))%ids.length]);
    // Retain every recorded score under its original evaluator.
    for(const r of event.evaluations || [])
      if(r.sessionId===session.id && r.playerId===p.id && ids.includes(r.evaluatorId) && !assigned.includes(r.evaluatorId))
        assigned.push(r.evaluatorId);
    result[p.id]=assigned;
  }
  return result;
}

export function applyDistribution(event,session) {
  const proposed=distributeEvaluators(event,session);
  const valid=new Set(session.evaluatorIds || []);
  const previous=session.playerEvaluatorIds;
  const hasScores=(event.evaluations || []).some(r=>r.sessionId===session.id);
  if(previous && hasScores) {
    for(const id of Object.keys(proposed)) {
      const retained=(previous[id] || []).filter(e=>valid.has(e));
      if(retained.length)proposed[id]=retained;
    }
  }
  session.playerEvaluatorIds=proposed;
}
