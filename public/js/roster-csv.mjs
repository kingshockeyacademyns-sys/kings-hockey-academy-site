const teamNames = {
  'nova-scotia-kings':'Nova Scotia Kings', 'nova-scotia-vipers':'Nova Scotia Vipers',
  'quebec-predators':'Quebec Predators', 'montreal-sentinels':'Montreal Sentinels'
};
export const rosterTeamName = slug => teamNames[slug] || slug || '';
export function csvCell(value) {
  let text=String(value ?? '');
  // Prevent spreadsheet applications from interpreting user-supplied text as formulas.
  if(/^[\s\u0000-\u001f]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text))text="'"+text;
  return '"'+text.replace(/"/g,'""')+'"';
}
export function rosterCsv(rows) {
  const header=['Team','Age group','Player','Jersey number','Position','Leadership'];
  const sorted=[...rows].sort((a,b)=>rosterTeamName(a.team_slug).localeCompare(rosterTeamName(b.team_slug)) ||
    String(a.age_group || '').localeCompare(String(b.age_group || '')) ||
    String(a.player || '').localeCompare(String(b.player || '')));
  const values=sorted.map(r=>[rosterTeamName(r.team_slug),r.age_group,r.player,r.jersey_number,r.position,
    ({captain:'Captain',alternate_captain:'Alternate Captain'})[r.leadership_role] || '']);
  return '\uFEFF'+[header,...values].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
