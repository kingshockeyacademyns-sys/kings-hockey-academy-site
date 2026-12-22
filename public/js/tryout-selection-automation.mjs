import {calculateResults} from './tryout-results-model.mjs?v=3';
import {selectionFor,decisionFor,recordDecision} from './tryout-selection-model.mjs?v=2';

export function selectionSuggestions(event,{alternates=3,margin=0.2}={}) {
  if(!Number.isInteger(alternates) || alternates<0 || alternates>20 || !Number.isFinite(margin) || margin<0 || margin>10)
    throw new Error('Enter 0–20 alternates and a close-score threshold from 0 to 10.');
  const board=selectionFor(event);
  if(!board.teams.length)throw new Error('Add a team before generating suggestions.');
  const results=calculateResults(event), suggestions=[];
  for(const category of ['Skaters','Goalies']) {
    const slots=board.teams.flatMap(team=>{
      const goalies=team.goalieSlots ?? Math.min(2,team.capacity);
      const quota=category==='Goalies'?goalies:team.capacity-goalies;
      const occupied=board.decisions.filter(d=>d.status==='Selected' && d.teamId===team.id &&
        event.players.some(p=>p.id===d.playerId && p.active!==false && (p.position==='Goalie')===(category==='Goalies'))).length;
      const total=board.decisions.filter(d=>d.status==='Selected' && d.teamId===team.id &&
        event.players.some(p=>p.id===d.playerId && p.active!==false)).length;
      return Array(Math.max(0,Math.min(quota-occupied,team.capacity-total))).fill(team.id);
    });
    // Respect the shared capacity even when existing decisions exceed a position quota.
    const candidates=results.filter(r=>r.category===category && !decisionFor(event,r.player.id));
    const eligible=candidates.filter(r=>r.complete && r.average!=null && !r.disagreement)
      .sort((a,b)=>b.average-a.average || a.player.id.localeCompare(b.player.id));
    const proposed=eligible.map((r,i)=>({
      playerId:r.player.id,status:i<slots.length?'Selected':i<slots.length+alternates?'Alternate':'Released',
      teamId:i<slots.length?slots[i]:'',score:r.average,category,
      reason:'Suggested from completed '+category.toLowerCase()+' rankings.'
    }));
    const close=new Set();
    for(let i=1;i<proposed.length;i++) {
      const a=proposed[i-1],b=proposed[i];
      if((a.status!==b.status || a.teamId!==b.teamId) && a.score-b.score<=margin+1e-9) {
        let left=i-1,right=i;
        while(left>0 && proposed[left-1].score-b.score<=margin+1e-9)left--;
        while(right+1<proposed.length && a.score-proposed[right+1].score<=margin+1e-9)right++;
        for(let j=left;j<=right;j++)close.add(j);
      }
    }
    for(let i=0;i<proposed.length;i++) {
      const p=proposed[i];
      if(close.has(i))Object.assign(p,{status:'Under review',teamId:'',reason:'Close scores at a selection boundary. Admin review required.'});
      suggestions.push(p);
    }
    for(const r of candidates.filter(r=>!r.complete || r.average==null || r.disagreement))
      suggestions.push({playerId:r.player.id,status:'Under review',teamId:'',score:r.average,category,
        reason:r.disagreement?'Evaluator disagreement requires review.':'Evaluation is incomplete. Admin review required.'});
  }
  return suggestions;
}

export function applySuggestions(event,settings,actor) {
  // Recompute against the current board so stale previews cannot overwrite decisions.
  const suggestions=selectionSuggestions(event,settings);
  for(const s of suggestions) {
    if(decisionFor(event,s.playerId))continue;
    const issue=recordDecision(event,s,actor,false);
    if(issue)throw new Error(issue);
  }
  return suggestions.length;
}
