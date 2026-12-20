import { rinkSvg, printRinkZones } from './practice-rink.js?v=44';

const templates = [
  ['full','Full ice', 'full', null, 1],
  ['half','Half ice', 'half', null, 1],
  ['quarter','Quarter ice', 'quarter', null, 1],
  ['3','Three zones', 'full', '3', 3],
  ['4','Four zones', 'full', '4', 4],
  ['5','Five zones', 'full', '5', 5],
  ['6','Six zones', 'full', '6', 6],
  ['lanes','Three lanes', 'full', 'lanes', 3],
  ['two','Two drill sheets', 'full', null, 2],
  ['three','Three drill sheets', 'full', null, 3]
];
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function imageFromUrl(url) {
  return new Promise((resolve,reject)=>{
    const img=new Image();
    img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Could not load the sheet artwork.'));
    img.src=url;
  });
}
async function rinkImage(surface,zones) {
  const diagram={version:2,surface,side:'left',quarter:'top-left',shapes:[]};
  let svg=rinkSvg(diagram,new Set(),false,null,true);
  if(zones) svg=svg.replace('<g data-rink-shapes="">',printRinkZones(diagram,zones)+'<g data-rink-shapes="">');
  return imageFromUrl('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg));
}
function line(ctx,x,y,x2,y2) {
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.stroke();
}
function fitImage(ctx,img,x,y,w,h) {
  const ratio=Math.min(w/img.width,h/img.height),iw=img.width*ratio,ih=img.height*ratio;
  ctx.drawImage(img,x+(w-iw)/2,y+(h-ih)/2,iw,ih);
}
async function makePage(template,logo) {
  const [id,title,surface,zones,count]=template;
  const canvas=document.createElement('canvas');canvas.width=1346;canvas.height=1742;
  const ctx=canvas.getContext('2d');ctx.scale(canvas.width/612,canvas.height/792);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,612,792);
  const text=(value,x,y,size=10,bold=false,color='#29251b')=>{
    ctx.fillStyle=color;ctx.font=(bold?'bold ':'')+size+'px Arial';ctx.fillText(value,x,y);
  };
  if(logo)fitImage(ctx,logo,36,28,52,52);
  text('KINGS HOCKEY ACADEMY',98,40,10,true,'#795b1d');
  text('Blank practice sheet · '+title,98,62,17,true);
  text('kingshockeyacademyns@gmail.com · kingshockeyacademy.ca',98,77,8);
  ctx.strokeStyle='#a9822f';ctx.lineWidth=1.5;line(ctx,36,88,576,88);
  ctx.strokeStyle='#999';ctx.lineWidth=.65;
  text('Practice / drill name',36,107,9,true);line(ctx,130,110,576,110);
  text('Date',36,128,9,true);line(ctx,63,131,220,131);
  text('Age group',236,128,9,true);line(ctx,286,131,404,131);
  text('Minutes',420,128,9,true);line(ctx,463,131,576,131);
  const multiple=id==='two'||id==='three';
  if(multiple) {
    const img=await rinkImage('full',null),height=620/count;
    for(let n=0;n<count;n++) {
      const top=145+n*height;
      text('Drill '+(n+1)+'  ______________________________________',36,top+12,10,true);
      fitImage(ctx,img,36,top+20,290,height-35);
      text('Setup / coaching points',340,top+30,9,true);
      for(let y=top+46;y<top+height-8;y+=17)line(ctx,340,y,576,y);
    }
  } else {
    const img=await rinkImage(surface,zones);
    fitImage(ctx,img,36,142,540,275);
    const columns=count===1?1:2,rows=Math.ceil(count/columns),top=432,bottom=744;
    const cw=540/columns,ch=(bottom-top)/rows;
    for(let n=0;n<count;n++) {
      const x=36+(n%columns)*cw,y=top+Math.floor(n/columns)*ch;
      ctx.strokeStyle='#999';ctx.strokeRect(x,y,cw,ch);
      text(count===1?'Setup / coaching points':'Station '+(n+1),x+8,y+15,10,true);
      if(count>1)text('Drill: ______________________',x+8,y+29,8);
      for(let ly=y+(count>1?44:32);ly<y+ch-5;ly+=17)line(ctx,x+8,ly,x+cw-8,ly);
    }
  }
  text('© '+new Date().getFullYear()+' Kings Hockey Nova Scotia. All rights reserved.',36,765,8,true);
  text('Kings Hockey Academy name and logo may not be reproduced without permission.',36,777,8);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.94));
  if(!blob)throw new Error('Could not create the sheet.');
  return {bytes:new Uint8Array(await blob.arrayBuffer()),width:canvas.width,height:canvas.height};
}

// Embed each high-resolution page in a standard US Letter PDF.
export function pdfFromPages(pages) {
  const encoder=new TextEncoder(),chunks=[],offsets=[0];let size=0;
  const add=value=>{const bytes=typeof value==='string'?encoder.encode(value):value;chunks.push(bytes);size+=bytes.length;};
  const object=(n,body)=>{offsets[n]=size;add(n+' 0 obj\n');add(body);add('\nendobj\n');};
  add('%PDF-1.4\n');
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  object(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
  pages.forEach((page,i)=>{
    const n=3+i*3,paint='q\n612 0 0 792 0 0 cm\n/Im0 Do\nQ\n';
    object(n,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 '+(n+1)+' 0 R >> >> /Contents '+(n+2)+' 0 R >>');
    offsets[n+1]=size;add((n+1)+' 0 obj\n<< /Type /XObject /Subtype /Image /Width '+page.width+' /Height '+page.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+page.bytes.length+' >>\nstream\n');add(page.bytes);add('\nendstream\nendobj\n');
    object(n+2,'<< /Length '+encoder.encode(paint).length+' >>\nstream\n'+paint+'endstream');
  });
  const xref=size;add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for(let i=1;i<offsets.length;i++)add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
  add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
  return new Blob(chunks,{type:'application/pdf'});
}
export function openBlankSheets() {
  const dialog=document.createElement('dialog');dialog.className='practice-print-options';
  dialog.innerHTML='<form><h2>Blank practice sheets</h2><p>Download a Kings-branded PDF for writing and drawing by hand.</p>'+
    '<label>Sheet layout<select name="layout">'+templates.map(([id,title])=>'<option value="'+id+'">'+esc(title)+'</option>').join('')+
    '<option value="all">All layouts · one PDF</option></select></label><p data-status role="status"></p>'+
    '<div class="practice-actions"><button class="dashboard-refresh" type="submit">Download PDF</button><button type="button" data-close>Cancel</button></div></form>';
  document.body.append(dialog);
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.querySelector('form').onsubmit=async e=>{
    e.preventDefault();
    const form=e.currentTarget,button=form.querySelector('[type=submit]'),status=form.querySelector('[data-status]'),id=form.elements.layout.value;
    button.disabled=true;status.textContent='Preparing your PDF…';
    try {
      const logo=await imageFromUrl('assets/kha-email-logo.png').catch(()=>null);
      const pages=[];
      for(const template of templates.filter(t=>id==='all'||t[0]===id))pages.push(await makePage(template,logo));
      const url=URL.createObjectURL(pdfFromPages(pages)),link=document.createElement('a');
      link.href=url;link.download='Kings-blank-practice-'+id+'.pdf';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);dialog.close();
    } catch {status.textContent='Could not create the PDF. Please try again.';button.disabled=false;}
  };
  dialog.showModal();
}
