export const skaterCriteria = [
  ['skating','Skating'], ['puck','Puck control'], ['passing','Passing'],
  ['shooting','Shooting'], ['awareness','Hockey awareness'], ['defence','Defensive play'], ['effort','Effort']
];
export const goalieCriteria = [
  ['angles','Positioning and angles'], ['movement','Footwork'], ['tracking','Puck tracking'],
  ['rebounds','Rebound control'], ['recovery','Recovery'], ['selection','Save selection'], ['handling','Puck handling']
];
export const criteriaFor = player => Array.isArray(player?.criteria) && player.criteria.length
  ? player.criteria : player?.position === 'Goalie' ? goalieCriteria : skaterCriteria;
export const attendanceOptions = ['Unmarked','Present','Absent','Excused','Injured'];
export const scoreKey = (sessionId, playerId, evaluatorId) => [sessionId,playerId,evaluatorId].join(':');
export function checkScores(player, scores, complete = false) {
  const keys = criteriaFor(player).map(([key]) => key);
  if (Object.keys(scores).some(key => !keys.includes(key))) return 'Unknown scoring criterion.';
  if (Object.values(scores).some(value => !Number.isInteger(value) || value < 1 || value > 10)) return 'Scores must be whole numbers from 1 to 10.';
  if (complete && keys.some(key => scores[key] == null)) return 'Complete every criterion before submitting.';
  return '';
}
export function pruneScoring(event, kind, id) {
  const field = {sessions:'sessionId',players:'playerId',evaluators:'evaluatorId'}[kind];
  event.evaluations = (event.evaluations || []).filter(row => row[field] !== id);
  if (kind !== 'evaluators') event.attendance = (event.attendance || []).filter(row => row[field] !== id);
}
export function upsertEvaluation(event, row) {
  const key = scoreKey(row.sessionId,row.playerId,row.evaluatorId);
  event.evaluations = [...(event.evaluations || []).filter(r => scoreKey(r.sessionId,r.playerId,r.evaluatorId) !== key), row];
}
export function attendanceFor(event, sessionId, playerId) {
  return (event.attendance || []).find(row => row.sessionId === sessionId && row.playerId === playerId)?.status || 'Unmarked';
}
export function setAttendance(event, sessionId, playerId, status) {
  event.attendance = [...(event.attendance || []).filter(row => row.sessionId !== sessionId || row.playerId !== playerId),
    {sessionId,playerId,status}];
}
