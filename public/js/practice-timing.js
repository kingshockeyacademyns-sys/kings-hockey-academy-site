export function stationTiming(group) {
  return group?.timing==='simultaneous'?'simultaneous':'sequential';
}
export function stationRounds(group) {
  return Math.min(40,Math.max(1,Math.floor(Number(group?.rounds)||1)));
}
export function stationDuration(members,timing,rounds=1) {
  const minutes=members.map(m=>Math.max(0,Number(m.item?.minutes)||0));
  return timing==='simultaneous'?Math.max(0,...minutes)*stationRounds({rounds}):minutes.reduce((a,b)=>a+b,0);
}
export function practiceTimeline(slots,groups) {
  const byKey=new Map();
  for(const group of groups) {
    const members=group.members||[];
    for(const member of members)byKey.set(member.item.planKey,group);
  }
  const seen=new Set(),entries=[];let elapsed=0;
  for(const slot of slots) {
    const group=byKey.get(slot.planKey);
    if(group) {
      if(seen.has(group))continue;
      seen.add(group);
      const timing=stationTiming(group),start=elapsed;
      const members=group.members.map(m=>{
        const duration=Math.max(0,Number(m.item.minutes)||0),from=timing==='simultaneous'?start:elapsed;
        if(timing==='sequential')elapsed+=duration;
        return {...m,item:{...m.item,range:'Minutes '+from+'–'+(from+duration)}};
      });
      const rounds=stationRounds(group);
      if(timing==='simultaneous')elapsed=start+stationDuration(members,timing,rounds);
      entries.push({...group,members,timing,rounds,minutes:elapsed-start,range:'Minutes '+start+'–'+elapsed});
    } else {
      const start=elapsed;elapsed+=Math.max(0,Number(slot.minutes)||0);
      entries.push({...slot,range:'Minutes '+start+'–'+elapsed});
    }
  }
  return {entries,minutes:elapsed};
}
