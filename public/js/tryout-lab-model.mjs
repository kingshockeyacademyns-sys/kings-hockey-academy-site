export const positions = ['Skater', 'Forward', 'Defence', 'Goalie'];
export const ages = ['U7','U9','U11','U13','U15','U18','U21','Other'];
export const blankStore = () => ({ version:1, events:[] });
export const newEvent = (values, id) => ({ id, ...values, sessions:[], players:[], evaluators:[] });
export function validate(kind, values, event, id) {
  if (kind === 'event' && (!values.name || !values.season || !ages.includes(values.age))) return 'Enter a name, season and age group.';
  if (kind === 'event' && (!Number.isInteger(values.capacity) || values.capacity < 1 || values.capacity > 100)) return 'Roster size must be between 1 and 100.';
  if (kind === 'sessions') {
    if (!values.name || !values.date || !values.start || !values.end || values.end <= values.start) return 'Enter a session name, date and an end time after the start time.';
  }
  if (kind === 'players') {
    if (!values.name || !values.number || !positions.includes(values.position)) return 'Enter a fictional name, tryout number and position.';
    if (event.players.some(p => p.id !== id && p.number.toLowerCase() === values.number.toLowerCase())) return 'That tryout number is already used in this tryout.';
  }
  if (kind === 'evaluators' && !values.name) return 'Enter an evaluator name.';
  return '';
}
export function removeItem(event, kind, id) {
  event[kind] = event[kind].filter(item => item.id !== id);
  if (kind === 'evaluators') for (const session of event.sessions) session.evaluatorIds = (session.evaluatorIds || []).filter(value => value !== id);
}
export function exampleEvent(makeId) {
  const evaluator = {id:makeId(), name:'Alex Example', role:'Independent evaluator'};
  return { ...newEvent({name:'U13 development tryout', season:'Test season', age:'U13', level:'Development', capacity:18}, makeId()),
        evaluators:[evaluator],
        players:[{id:makeId(),name:'Player A',number:'001',position:'Forward',group:'A'},{id:makeId(),name:'Player B',number:'002',position:'Defence',group:'A'},{id:makeId(),name:'Player C',number:'003',position:'Goalie',group:'B'}],
        sessions:[{id:makeId(),name:'Skills skate',date:'2027-01-10',start:'09:00',end:'10:00',location:'Test rink',activity:'Skills',evaluatorIds:[evaluator.id]},
          {id:makeId(),name:'Scrimmage',date:'2027-01-11',start:'09:00',end:'10:00',location:'Test rink',activity:'Scrimmage',evaluatorIds:[evaluator.id]}] };
}
