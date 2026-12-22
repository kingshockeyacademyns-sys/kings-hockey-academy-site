import {evaluatorsForPlayer} from './tryout-evaluator-allocation.mjs?v=1';
import {compareJerseys} from './tryout-jersey-model.mjs?v=1';
import {attendanceFor, criteriaFor, checkScores, scoreKey} from './tryout-scoring-model.mjs?v=2';

export function makeGridRows(event,sessionId,evaluatorId) {
  const session=event.sessions?.find(s=>s.id===sessionId) || {evaluatorIds:[evaluatorId]};
  return event.players.filter(p=>p.active!==false && evaluatorsForPlayer(session,p.id).includes(evaluatorId)).sort(compareJerseys).map(player=>{
    const saved=(event.evaluations || []).find(r=>scoreKey(r.sessionId,r.playerId,r.evaluatorId)===scoreKey(sessionId,player.id,evaluatorId));
    return {player,attendance:attendanceFor(event,sessionId,player.id),
      scores:Object.fromEntries(criteriaFor(player).map(([key])=>[key,saved?.scores?.[key] == null?'':String(saved.scores[key])])),
      notes:saved?.notes || '',status:saved?.status || '',remove:false};
  });
}
export function planGridUpdates(event,sessionId,evaluatorId,rows,original,submit) {
  const changes=[];
  for (let i=0;i<rows.length;i++) {
    const row=rows[i], old=original[i], player=row.player;
    const scores={};
    for(const [key] of criteriaFor(player)) {
      const raw=String(row.scores[key] ?? '').trim();
      if(raw!=='') {
        if(!/^([1-9]|10)$/.test(raw)) return {error:'Player #'+player.number+': scores must be 1 to 10.'};
        scores[key]=Number(raw);
      }
    }
    const changed=row.attendance!==old.attendance || row.notes!==old.notes || row.remove ||
      JSON.stringify(row.scores)!==JSON.stringify(old.scores);
    const complete=!checkScores(player,scores,true) && row.attendance==='Present';
    if(!changed && !(submit && complete && old.status!=='Submitted')) continue;
    if(row.attendance!=='Present' && (Object.keys(scores).length || row.notes.trim()))
      return {error:'Player #'+player.number+': mark Present before entering scores.'};
    const hasOther=(event.evaluations || []).some(r=>r.sessionId===sessionId && r.playerId===player.id &&
      r.evaluatorId!==evaluatorId);
    if(row.attendance!=='Present' && hasOther)
      return {error:'Player #'+player.number+' has scores from another evaluator. Attendance must remain Present.'};
    const hasScores=Object.keys(scores).length>0 || !!row.notes.trim();
    changes.push({playerId:player.id,attendance:row.attendance,
      evaluation:row.remove || !hasScores ? null : {scores,notes:row.notes.trim(),status:submit && complete?'Submitted':'Draft'}});
  }
  return {changes};
}
