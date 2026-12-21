const dayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

export function calendarDates(start,count,weekdays){
  const date=new Date(start+'T12:00:00Z');
  const days=new Set(weekdays.map(Number));
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||Number.isNaN(date.getTime())||
    date.toISOString().slice(0,10)!==start||!Number.isInteger(count)||count<1||count>1000||
    !days.size||[...days].some(d=>!Number.isInteger(d)||d<0||d>6))
    throw new Error('Enter a valid start date, session count and weekdays.');
  if(!days.has(date.getUTCDay()))throw new Error('Include the start date’s weekday in the schedule.');
  const result=[];
  while(result.length<count){
    if(days.has(date.getUTCDay()))result.push(date.toISOString().slice(0,10));
    date.setUTCDate(date.getUTCDate()+1);
  }
  return result;
}

export function calendarPlan(start,count,weekdays,startTime,endTime,location,publish){
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)||endTime<=startTime)
    throw new Error('Enter an end time later than the start time.');
  const dates=calendarDates(start,Number(count),weekdays);
  const labels=[...new Set(weekdays.map(Number))].sort((a,b)=>a-b).map(d=>dayNames[d]);
  return {dates,startTime,endTime,location:location.trim()||null,publish,
    summary:labels.join(', ')+' · '+startTime+'–'+endTime};
}

export async function saveCalendar(client,programId,plan){
  const series=crypto.randomUUID();
  const rows=plan.dates.map(date=>({program_id:programId,series_id:series,session_date:date,
    start_time:plan.startTime,end_time:plan.endTime,location:plan.location}));
  const {error}=await client.from('program_sessions').upsert(rows,{onConflict:'program_id,session_date,start_time',ignoreDuplicates:true});
  if(error)throw error;
  if(plan.publish){
    const {error:publishError}=await client.from('programs').update({
      is_schedule_approved:true,schedule_approved_at:new Date().toISOString()
    }).eq('id',programId);
    if(publishError)throw new Error('Sessions were created, but publishing failed: '+publishError.message);
  }
}

function selectedDays(form,name){return [...form.querySelectorAll('input[name="'+name+'"]:checked')].map(x=>Number(x.value));}
function selectStartDay(form,name,start){
  if(!start)return;
  const date=new Date(start+'T12:00:00Z');
  if(Number.isNaN(date.getTime()))return;
  form.querySelectorAll('input[name="'+name+'"]').forEach(x=>{x.checked=Number(x.value)===date.getUTCDay();});
}
function describe(plan){
  return plan.dates.length+' sessions · '+plan.dates[0]+' to '+plan.dates.at(-1)+' · '+plan.summary;
}
export function wizardCalendarPlan(form){
  const e=form.elements;
  return calendarPlan(e.program_start_date.value,e.session_count.value,selectedDays(form,'calendar_weekdays'),
    e.calendar_start_time.value,e.calendar_end_time.value,e.location.value,e.calendar_publish.checked);
}
export function mountCalendarWizard(form){
  if(!form)return;
  const e=form.elements,preview=form.querySelector('[data-calendar-preview]');
  let changedDays=false;
  const update=()=>{try{preview.textContent=describe(wizardCalendarPlan(form));}
    catch(error){preview.textContent=error.message;}};
  e.program_start_date.addEventListener('change',()=>{
    if(!changedDays)selectStartDay(form,'calendar_weekdays',e.program_start_date.value);
    update();
  });
  form.querySelectorAll('[name="calendar_weekdays"]').forEach(x=>x.addEventListener('change',()=>{changedDays=true;update();}));
  ['session_count','calendar_start_time','calendar_end_time'].forEach(name=>e[name].addEventListener('input',update));
  form.addEventListener('reset',()=>{changedDays=false;setTimeout(update,0);});
}

export function mountExistingCalendar(client,notify,reload){
  const dialog=document.querySelector('[data-calendar-dialog]'),form=dialog?.querySelector('form');
  if(!form)return;
  let programId=null;
  const e=form.elements,preview=form.querySelector('[data-calendar-existing-preview]');
  const plan=()=>calendarPlan(e.start_date.value,e.count.value,selectedDays(form,'weekdays'),
    e.start_time.value,e.end_time.value,e.location.value,e.publish.checked);
  const update=()=>{try{preview.textContent=describe(plan());}catch(error){preview.textContent=error.message;}};
  e.start_date.addEventListener('change',()=>{selectStartDay(form,'weekdays',e.start_date.value);update();});
  form.addEventListener('input',update);
  form.querySelector('[data-calendar-close]').addEventListener('click',()=>dialog.close());
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-create-program-calendar]');
    if(!button)return;
    button.disabled=true;
    const id=button.dataset.createProgramCalendar;
    const {data:p,error}=await client.from('programs').select('id,title,program_start_date,session_count,location').eq('id',id).single();
    const {count,error:countError}=await client.from('program_sessions').select('id',{count:'exact',head:true}).eq('program_id',id);
    button.disabled=false;
    if(error||countError){notify((error||countError).message,'error');return;}
    if(count){notify('This program already has calendar sessions. Use Manage schedule to change them.','error');return;}
    programId=id;form.reset();e.start_date.value=p.program_start_date||'';e.count.value=p.session_count||'';
    e.location.value=p.location||'';selectStartDay(form,'weekdays',e.start_date.value);
    dialog.querySelector('[data-calendar-program-name]').textContent=p.title;update();dialog.showModal();
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();let value;
    try{value=plan();}catch(error){preview.textContent=error.message;return;}
    const button=form.querySelector('[type="submit"]');button.disabled=true;
    try{await saveCalendar(client,programId,value);dialog.close();notify('Calendar sessions created.','success');await reload();}
    catch(error){preview.textContent=error.message||'Calendar could not be created.';await reload();}
    finally{button.disabled=false;}
  });
}
