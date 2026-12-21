import {randomTestNumber} from './tryout-csv.mjs';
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
    if (!values.number || !positions.includes(values.position)) return 'A generated number and valid position are required.';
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
  const used = new Set();
  const players = ['Skater','Skater','Goalie'].map(position=>({id:makeId(),number:randomTestNumber(used),position}));
  return { ...newEvent({name:'U13 development tryout', season:'Test season', age:'U13', level:'Development', capacity:18}, makeId()),
        evaluators:[evaluator],
        players,
        sessions:[{id:makeId(),name:'Skills skate',date:'2027-01-10',start:'09:00',end:'10:00',location:'Test rink',activity:'Skills',evaluatorIds:[evaluator.id]},
          {id:makeId(),name:'Scrimmage',date:'2027-01-11',start:'09:00',end:'10:00',location:'Test rink',activity:'Scrimmage',evaluatorIds:[evaluator.id]}] };
}

export function isUntouchedExample(event) {
  const scored=event.name==='U13 development tryout · scored example';
  if(!scored && event.name!=='U13 development tryout') return false;
  const allowed=['id','name','season','age','level','capacity','sessions','players','evaluators','attendance','evaluations'];
  if(Object.keys(event).some(k=>!allowed.includes(k)) || event.season!=='Test season' ||
    event.age!=='U13' || event.level!=='Development' || event.capacity!==18 ||
    event.players?.length!==3 || event.sessions?.length!==2 || event.evaluators?.length!==(scored?2:1) ||
    event.players.some(p=>p.privateImport || !/^\d{6}$/.test(p.number)) ||
    event.players.map(p=>p.position).join(',')!=='Skater,Skater,Goalie' ||
    event.evaluators[0].name!=='Alex Example' || (scored && event.evaluators[1].name!=='Jordan Example')) return false;
  if(event.sessions.some((s,i)=>s.name!==['Skills skate','Scrimmage'][i] ||
    s.date!==['2027-01-10','2027-01-11'][i] || s.start!=='09:00' || s.end!=='10:00' ||
    s.location!=='Test rink' || s.activity!==['Skills','Scrimmage'][i] ||
    (s.evaluatorIds || []).join(',')!==event.evaluators.map(e=>e.id).join(','))) return false;
  if(!scored) return !(event.attendance || []).length && !(event.evaluations || []).length;
  if((event.attendance || []).length!==6 || (event.evaluations || []).length!==11) return false;
  if(event.attendance.some(r=>r.status!=='Present' || !event.sessions.some(s=>s.id===r.sessionId) ||
    !event.players.some(p=>p.id===r.playerId))) return false;
  return event.evaluations.every(r=>{
    const si=event.sessions.findIndex(s=>s.id===r.sessionId), pi=event.players.findIndex(p=>p.id===r.playerId),
      ei=event.evaluators.findIndex(e=>e.id===r.evaluatorId);
    const value=Math.min(10,6+pi+(si===1?1:0)+(pi===0?ei*2:ei));
    return si>=0 && pi>=0 && ei>=0 && !(pi===1 && si===1 && ei===1) &&
      r.status==='Submitted' && r.notes==='Fictional example evaluation.' &&
      Object.values(r.scores || {}).length===7 && Object.values(r.scores).every(v=>v===value);
  });
}
