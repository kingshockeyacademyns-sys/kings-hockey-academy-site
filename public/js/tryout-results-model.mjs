import {evaluatorsForPlayer} from './tryout-evaluator-allocation.mjs?v=1';
import {checkScores, criteriaFor, attendanceFor} from './tryout-scoring-model.mjs?v=2';

export function equalWeights(sessions) {
  const base = Math.floor(100 / Math.max(1,sessions.length));
  return Object.fromEntries(sessions.map((s,i)=>[s.id, i===sessions.length-1 ? 100-base*i : base]));
}
export function weightsFor(event) {
  return event.resultWeights
    ? Object.fromEntries(event.sessions.map(s=>[s.id, Number(event.resultWeights[s.id] || 0)]))
    : equalWeights(event.sessions);
}
export function validateWeights(sessions, weights) {
  if (!sessions.length) return 'Add at least one session first.';
  const values = sessions.map(s=>weights[s.id]);
  if (values.some(v=>!Number.isInteger(v) || v<0 || v>100)) return 'Enter whole percentages from 0 to 100.';
  if (values.reduce((a,b)=>a+b,0)!==100) return 'Session weights must add up to 100%.';
  return '';
}
export function scoreAverage(scores) {
  const values=Object.values(scores);
  return values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;
}
const rounded = n => Math.round((n+Number.EPSILON)*100)/100;
export function calculateResults(event) {
  const weights=weightsFor(event);
  const validWeights=!validateWeights(event.sessions,weights);
  const sessions=event.sessions.filter(s=>weights[s.id]>0).sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start));
  const rows=event.players.filter(p=>p.active!==false).map(player=>{
    const details=sessions.map(session=>{
      const attendance=attendanceFor(event,session.id,player.id);
      const evaluators=event.evaluators.filter(e=>evaluatorsForPlayer(session,player.id).includes(e.id));
      const scores=evaluators.map(e=>{
        const record=(event.evaluations || []).find(r=>r.sessionId===session.id && r.playerId===player.id && r.evaluatorId===e.id);
        const complete=record?.status==='Submitted' && !checkScores(player,record.scores || {},true) && attendance==='Present';
        return {evaluator:e.name, complete, average:complete ? scoreAverage(record.scores) : null,
          scores:complete ? record.scores : {}, notes:complete ? record.notes : ''};
      });
      const done=scores.filter(s=>s.complete);
      const average=done.length ? done.reduce((sum,s)=>sum+s.average,0)/done.length : null;
      const spread=done.length>1 ? Math.max(...done.map(s=>s.average))-Math.min(...done.map(s=>s.average)) : 0;
      return {id:session.id,name:session.name,weight:weights[session.id],attendance,scores,average,spread,
        complete:attendance==='Present' && scores.length>0 && done.length===scores.length};
    });
    const available=details.filter(d=>d.average!==null);
    const totalWeight=available.reduce((sum,d)=>sum+d.weight,0);
    const average=validWeights && totalWeight ? available.reduce((sum,d)=>sum+d.average*d.weight,0)/totalWeight : null;
    return {player, category:player.position==='Goalie' ? 'Goalies' : 'Skaters', details,
      average:average===null ? null : rounded(average), complete:validWeights && details.length>0 && details.every(d=>d.complete),
      disagreement:details.some(d=>d.spread>=2), rank:null};
  });
  for (const category of ['Skaters','Goalies']) {
    const ranked=rows.filter(r=>r.category===category && r.complete && r.average!==null)
      .sort((a,b)=>b.average-a.average || a.player.number.localeCompare(b.player.number,undefined,{numeric:true}));
    ranked.forEach((r,i)=>{r.rank=i>0 && ranked[i-1].average===r.average ? ranked[i-1].rank : i+1;});
  }
  return rows.sort((a,b)=>a.category.localeCompare(b.category) || (a.rank ?? Infinity)-(b.rank ?? Infinity) ||
    a.player.number.localeCompare(b.player.number,undefined,{numeric:true}));
}
