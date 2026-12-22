export const statuses = ['Under review','Next evaluation','Alternate','Selected','Released'];
export const finalStatuses = ['Alternate','Selected','Released'];
export const GOALIE_SLOTS = 2;
export const selectionFor = event => event.selection || {teams:[],decisions:[],history:[]};
export function ensureSelection(event) {
  if (!event.selection) event.selection={teams:[],decisions:[],history:[]};
  return event.selection;
}
export const decisionFor = (event,playerId) => selectionFor(event).decisions.find(d=>d.playerId===playerId);
export const selectedCount = (event,teamId,exceptPlayer='') => selectionFor(event).decisions.filter(d=>d.status==='Selected' && d.teamId===teamId &&
  d.playerId!==exceptPlayer && event.players.some(p=>p.id===d.playerId && p.active!==false)).length;
export const selectedPositionCount = (event,teamId,goalie,exceptPlayer='') => selectionFor(event).decisions.filter(d=>
  d.status==='Selected' && d.teamId===teamId && d.playerId!==exceptPlayer &&
  event.players.some(p=>p.id===d.playerId && p.active!==false && (p.position==='Goalie')===goalie)).length;
export function validateTeam(event,team) {
  if(!team.name?.trim() || !Number.isInteger(team.capacity) || team.capacity<GOALIE_SLOTS || team.capacity>100) return 'Enter a team name and a capacity from 2 to 100.';
  if(selectionFor(event).teams.some(t=>t.id!==team.id && t.name.toLowerCase()===team.name.trim().toLowerCase())) return 'A test team already uses that name.';
  if(team.id && selectedCount(event,team.id)>team.capacity) return 'Capacity is below the current selected player count.';
  return '';
}
export function validateDecision(event,decision,approve=false) {
  if(!event.players.some(p=>p.id===decision.playerId && p.active!==false)) return 'Active player not found.';
  if(!statuses.includes(decision.status) || !decision.reason?.trim()) return 'Choose a status and enter a reason.';
  if(approve && !finalStatuses.includes(decision.status)) return 'Only selected, alternate or released decisions can be approved.';
  const team=selectionFor(event).teams.find(t=>t.id===decision.teamId);
  if(decision.teamId && !team) return 'The selected test team does not exist.';
  if(decision.status==='Selected' && !team) return 'Choose a test team for a selected player.';
  if(!['Selected','Alternate'].includes(decision.status) && decision.teamId) return 'Only selected or alternate players can be assigned to a team.';
  if(decision.status==='Selected' && selectedCount(event,team.id,decision.playerId)>=team.capacity) return 'This test team is at capacity.';
  if(decision.status==='Selected') {
    const goalie=event.players.find(p=>p.id===decision.playerId).position==='Goalie';
    const limit=goalie?GOALIE_SLOTS:Math.max(0,team.capacity-GOALIE_SLOTS);
    if(selectedPositionCount(event,team.id,goalie,decision.playerId)>=limit)
      return goalie?'This team already has two selected goalies.':'The remaining roster slots are reserved for goalies.';
  }
  return '';
}
export function recordDecision(event,decision,actor,approve=false,at=new Date().toISOString()) {
  const issue=validateDecision(event,decision,approve);
  if(issue) return issue;
  const board=ensureSelection(event);
  const saved={playerId:decision.playerId,status:decision.status,teamId:decision.teamId || '',reason:decision.reason.trim(),
    approved:approve,actor,updatedAt:at};
  board.decisions=[...board.decisions.filter(d=>d.playerId!==saved.playerId),saved];
  board.history.push({...saved,action:approve?'Approved':'Saved'});
  return '';
}
export function pruneSelection(event,kind,id) {
  if(kind!=='players' || !event.selection) return;
  event.selection.decisions=event.selection.decisions.filter(d=>d.playerId!==id);
  event.selection.history=event.selection.history.filter(d=>d.playerId!==id);
}
