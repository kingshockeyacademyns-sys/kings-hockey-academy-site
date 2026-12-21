export const academyTeams = Object.freeze({
  'nova-scotia-kings':'Nova Scotia Kings',
  'nova-scotia-vipers':'Nova Scotia Vipers',
  'quebec-predators':'Quebec Predators',
  'montreal-sentinels':'Montreal Sentinels'
});
export const academyTeamName = slug => academyTeams[slug] || String(slug || 'Unassigned team').replace(/-/g,' ');
