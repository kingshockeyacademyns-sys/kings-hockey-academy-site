export function parseRosterCsv(text) {
  text=text.replace(/^\uFEFF/,'');
  const first=text.split(/\r?\n/,1)[0] || '';
  const separator=first.includes(';') && !first.includes(',') ? ';' : ',';
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){
      if(quoted && text[i+1]==='"'){cell+='"';i++;}
      else if(quoted || !cell)quoted=!quoted;
      else throw new Error('Invalid quote in CSV.');
    }else if(c===separator && !quoted){row.push(cell.trim());cell='';}
    else if((c==='\n'||c==='\r') && !quoted){
      if(c==='\r' && text[i+1]==='\n')i++;
      row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell='';
    }else cell+=c;
  }
  if(quoted)throw new Error('A quoted CSV field was not closed.');
  row.push(cell.trim());if(row.some(Boolean))rows.push(row);
  if(rows.length<2)throw new Error('The CSV needs a header and player rows.');
  const headers=rows.shift().map(v=>v.toLowerCase().replace(/[\s-]+/g,'_'));
  const name=headers.findIndex(h=>['name','player','player_name','full_name'].includes(h));
  const firstName=headers.indexOf('first_name'), lastName=headers.indexOf('last_name');
  const position=headers.findIndex(h=>['position','pos'].includes(h));
  if((name<0 && (firstName<0 || lastName<0)) || position<0)throw new Error('Use name and position columns, or first_name, last_name and position.');
  if(rows.length>500)throw new Error('Import up to 500 players at a time.');
  const aliases={s:'Skater',skater:'Skater',f:'Forward',forward:'Forward',c:'Forward',centre:'Forward',center:'Forward',
    lw:'Forward',rw:'Forward','left wing':'Forward','right wing':'Forward',wing:'Forward',d:'Defence',
    defence:'Defence',defense:'Defence',defenceman:'Defence',defenseman:'Defence',g:'Goalie',goalie:'Goalie',goaltender:'Goalie'};
  const ageIndex=headers.findIndex(h=>['age_group','age'].includes(h));
  const teamIndex=headers.indexOf('team');
  const entries=rows.map((r,i)=>{
    const nm=(name>=0 ? r[name] : [r[firstName],r[lastName]].filter(Boolean).join(' '))?.trim();
    const rawPosition=(r[position] || '').trim().toLowerCase();
    const pos=rawPosition ? aliases[rawPosition] : 'Skater';
    if(!nm || nm.length>100 || !pos)throw new Error('Check name and position on row '+(i+2)+'.');
    return {player:{name:nm,position:pos},age:ageIndex<0 ? '' : (r[ageIndex] || '').trim().toUpperCase(),
      team:teamIndex<0 ? '' : (r[teamIndex] || '').trim(),unspecified:!rawPosition};
  });
  if(entries.length<3)throw new Error('Include at least 3 players per import to reduce identification risk.');
  return {entries,players:entries.map(e=>e.player),ages:[...new Set(entries.map(e=>e.age).filter(Boolean))],
    teams:[...new Set(entries.map(e=>e.team).filter(Boolean))],unspecified:entries.filter(e=>e.unspecified).length};
}
export const parsePlayerCsv = text => parseRosterCsv(text).players;
export function randomTestNumber(used) {
  const bytes=new Uint32Array(1);
  for(;;){
    crypto.getRandomValues(bytes);
    const n=bytes[0];
    if(n>=4294800000)continue;
    const number=String(100000+n%900000);
    if(!used.has(number)){used.add(number);return number;}
  }
}
