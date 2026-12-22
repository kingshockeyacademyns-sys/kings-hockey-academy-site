import {selectionFor,decisionFor,selectedPositionCount,finalStatuses,GOALIE_SLOTS,validateDecision,recordDecision} from './tryout-selection-model.mjs?v=3';

export function pendingApprovals(event) {
  return selectionFor(event).decisions.filter(d=>!d.approved && finalStatuses.includes(d.status) &&
    event.players.some(p=>p.id===d.playerId && p.active!==false));
}

export function approveReviewedDrafts(event,actor) {
  const drafts=pendingApprovals(event);
  for(const d of drafts) {
    const issue=validateDecision(event,d,true);
    if(issue)throw new Error(issue);
  }
  for(const d of drafts) {
    const issue=recordDecision(event,d,actor,true);
    if(issue)throw new Error(issue);
  }
  return drafts.length;
}

// A changed roster, decision or score requires a fresh finalization.
export function selectionFingerprint(event) {
  const board=selectionFor(event);
  const data=[
    event.players.filter(p=>p.active!==false).map(p=>[p.id,p.position]).sort(),
    board.teams.map(t=>[t.id,t.name,t.capacity]),
    board.decisions.map(d=>[d.playerId,d.status,d.teamId,!!d.approved,d.updatedAt,d.reason]).sort(),
    (event.sessions || []).map(s=>[s.id,s.evaluatorIds,s.playerEvaluatorIds]).sort(),
    (event.attendance || []).map(a=>[a.sessionId,a.playerId,a.status]).sort(),
    (event.evaluations || []).map(r=>[r.sessionId,r.playerId,r.evaluatorId,r.status,
      Object.entries(r.scores || {}).sort(),r.notes || '']).sort(),
    Object.entries(event.resultWeights || {}).sort()
  ];
  const stable=value=>Array.isArray(value)?value.map(stable):value && typeof value==='object'
    ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])) : value;
  let hash=2166136261;
  for(const ch of JSON.stringify(stable(data)))hash=Math.imul(hash^ch.charCodeAt(0),16777619);
  return (hash>>>0).toString(16);
}

export function finalizationIssue(event) {
  const board=selectionFor(event), players=event.players.filter(p=>p.active!==false);
  if(!players.length)return 'There are no active players to finalize.';
  if(!board.teams.length || !board.decisions.some(d=>d.status==='Selected' && players.some(p=>p.id===d.playerId)))
    return 'Select players for at least one team first.';
  for(const p of players) {
    const d=decisionFor(event,p.id);
    if(!d?.approved || !finalStatuses.includes(d.status))return 'Approve a Selected, Alternate or Released decision for every active player first.';
    if(d.status==='Selected' && !board.teams.some(t=>t.id===d.teamId))return 'Every selected player needs a team.';
  }
  for(const team of board.teams) {
    const goalies=selectedPositionCount(event,team.id,true), skaters=selectedPositionCount(event,team.id,false);
    if(goalies+skaters && (goalies!==GOALIE_SLOTS || skaters>team.capacity-GOALIE_SLOTS))
      return team.name+' needs exactly two selected goalies and must stay within roster capacity.';
  }
  return '';
}

export function isSelectionFinalized(event) {
  const final=selectionFor(event).finalized;
  return !!final && final.fingerprint===selectionFingerprint(event) && !finalizationIssue(event);
}

export function finalizeSelection(event,actor,at=new Date().toISOString()) {
  const issue=finalizationIssue(event);
  if(issue)return issue;
  event.selection.finalized={fingerprint:selectionFingerprint(event),actor,at};
  return '';
}

export function finalReportScopes(event) {
  if(!isSelectionFinalized(event))return [];
  const board=selectionFor(event), active=event.players.filter(p=>p.active!==false);
  const scopes=board.teams.map(t=>({id:'team:'+t.id,label:t.name+' · Selected',
    players:active.filter(p=>{const d=decisionFor(event,p.id);return d?.status==='Selected' && d.teamId===t.id;})}));
  for(const status of ['Alternate','Released'])scopes.push({id:'status:'+status,label:status,
    players:active.filter(p=>decisionFor(event,p.id)?.status===status)});
  return scopes.filter(s=>s.players.length);
}
