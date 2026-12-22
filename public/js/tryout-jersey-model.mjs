export const playerLabel = p => p?.jerseyLabel || ('#'+(p?.number || 'Unknown'));
export function suggestGroups(count) {
  const colors=['White','Black','Gold','Red','Blue','Green','Orange','Purple','Grey','Pink','Navy','Maroon'];
  return colors.slice(0,Math.min(12,Math.max(1,Math.ceil(count/20)))).map(color=>({color,capacity:20}));
}
export function applyJerseys(source, assignments) {
  const byId=new Map((assignments?.assignments || []).map(a=>[a.playerId,a]));
  return {...source,players:source.players.map(p=>{
    const a=byId.get(p.id), group=a && assignments.groups?.[a.group-1];
    return {...p,jerseyLabel:group?group.color+' #'+a.number:'Unassigned',jerseyGroup:a?.group,jerseyNumber:a?.number};
  })};
}

export function compareJerseys(a,b) {
  return (a.jerseyGroup ?? 999)-(b.jerseyGroup ?? 999) || (a.jerseyNumber ?? 999)-(b.jerseyNumber ?? 999) || a.number.localeCompare(b.number,undefined,{numeric:true});
}
