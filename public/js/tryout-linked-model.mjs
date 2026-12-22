import {skaterCriteria,goalieCriteria} from './tryout-scoring-model.mjs?v=2';

export function defaultCriteria() {
  return {Skater:structuredClone(skaterCriteria),Goalie:structuredClone(goalieCriteria)};
}
export function criteriaFromText(text,previous=[]) {
  const labels=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(!labels.length || labels.length>12 || labels.some(s=>s.length>40) ||
    new Set(labels.map(s=>s.toLowerCase())).size!==labels.length) throw new Error('Enter 1–12 unique criteria, up to 40 characters each.');
  return labels.map((label,i)=>[previous.find(([,s])=>s.toLowerCase()===label.toLowerCase())?.[0] || 'custom_'+crypto.randomUUID(),label]);
}
export function applyCriteria(event) {
  if(event.scoringCriteria) for(const player of event.players) {
    player.criteria=structuredClone(event.scoringCriteria[player.position==='Goalie'?'Goalie':'Skater']);
  }
  return event;
}
export function mergeLinked(source,saved) {
  const base=saved || {};
  const criteria=base.scoringCriteria || defaultCriteria();
  const evaluators=base.evaluators || [];
  const oldPlayers=new Map((base.players || []).map(p=>[p.id,p]));
  const players=source.players.map(p=>{
    const old=oldPlayers.get(p.id);oldPlayers.delete(p.id);
    const scored=(base.evaluations || []).some(r=>r.playerId===p.id);
    return {...p,position:scored && old ? old.position : p.position,
      positionReview:!!(scored && old && old.position!==p.position)};
  });
  for(const p of oldPlayers.values())players.push({...p,active:false});
  const oldSessions=new Map([...(base.sessions || []),...(base.archivedSessions || [])].map(s=>[s.id,s]));
  const sessions=source.sessions.map(s=>{
    const old=oldSessions.get(s.id);oldSessions.delete(s.id);
    return {...s,evaluatorIds:old?.evaluatorIds || evaluators.map(e=>e.id),
      ...(old?.playerEvaluatorIds ? {playerEvaluatorIds:old.playerEvaluatorIds} : {})};
  });
  const archivedSessions=[...oldSessions.values()].map(s=>({...s,archived:true}));
  const sameSessions=(base.sessions || []).length===sessions.length && sessions.every(s=>(base.sessions || []).some(o=>o.id===s.id));
  const event={...base,id:source.id,name:source.name,age:source.age,season:'Academy tryout',
    sourceTryoutId:source.id,capacity:base.capacity || 18,scoringCriteria:criteria,evaluators,players,sessions,archivedSessions};
  if(!sameSessions)delete event.resultWeights;
  return applyCriteria(event);
}
