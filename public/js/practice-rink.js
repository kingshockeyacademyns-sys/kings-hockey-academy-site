import { rinkWatermark } from './practice-watermark.js?v=1';
const ns = 'http://www.w3.org/2000/svg';
const colors = ['#222222','#287f99','#b71928','#2d6cb5','#258056','#d49924','#20364d'];
const widths = {full:1000, half:500, zone:355, quarter:500, center:500, zoneHalf:355, centerHalf:290, endCenterHalf:645};
const quarters = {'top-left':[0,0], 'top-right':[500,0], 'bottom-left':[0,250], 'bottom-right':[500,250]};
function viewBounds(d) {
  if(d.surface==='endCenterHalf') return {x:d.side==='right'?355:0,y:d.part==='bottom'?250:0,width:645,height:250};
  if(d.surface==='zoneHalf') return {x:d.side==='right'?645:0,y:d.part==='bottom'?250:0,width:355,height:250};
  if(d.surface==='centerHalf') return {x:355,y:d.part==='bottom'?250:0,width:290,height:250};
  if(d.surface==='quarter') {
    const [x,y]=quarters[d.quarter]||quarters['top-left'];
    return {x,y,width:500,height:250};
  }
  if(d.surface==='center') return {x:250,y:0,width:500,height:500};
  if(d.surface==='half'||d.surface==='zone') {
    const width=widths[d.surface];
    return {x:d.side==='right'?1000-width:0,y:0,width,height:500};
  }
  return {x:0,y:0,width:widths[d.surface],height:500};
}
// Center-ice views include some adjacent ice. Use the neutral zone when
// possible, expanding it to retain any drawings made outside the blue lines.
export function flexibleSourceBounds(input) {
  const d=normalize(input),base=viewBounds(d);
  // A drill drawn in a quarter or half may use only the end zone. Reduce
  // its reserved space when every visible object fits inside that zone.
  if(['quarter','half','endCenterHalf','zone'].includes(d.surface)) {
    const shapes=d.shapes.filter(o=>o.type!=='slotLabel');
    if(shapes.length) {
      const extents=shapes.map(o=>{
        const scale=Math.abs(Number(o.scale)||1),angle=(Number(o.rotation)||0)*Math.PI/180;
        const points=[[0,0],...(o.points||[])].map(([x,y])=>{
          const px=x*scale*(o.flipped?-1:1),py=y*scale;
          return [Number(o.x)+px*Math.cos(angle)-py*Math.sin(angle),Number(o.y)+px*Math.sin(angle)+py*Math.cos(angle)];
        });
        let pad=(o.points?.length?18:o.type==='puck'?4:o.type==='cone'?13:
          symbolsFor[o.type]?12:o.type==='net'?18:36)*scale;
        if(o.type==='text')pad=Math.max(pad,(String(o.text||'Note').length*8+8)*(Number(o.labelScale)||1)*scale);
        if(['borderH','borderV'].includes(o.type))pad=Math.max(pad,(Number(o.length)||64)*scale/2+10*scale);
        return {left:Math.max(base.x,Math.min(...points.map(p=>p[0]))-pad),
          right:Math.min(base.x+base.width,Math.max(...points.map(p=>p[0]))+pad),
          top:Math.max(base.y,Math.min(...points.map(p=>p[1]))-pad),
          bottom:Math.min(base.y+base.height,Math.max(...points.map(p=>p[1]))+pad)};
      });
      const candidates=[];
      for(const x of [0,645])for(const [y,height] of [[0,250],[250,250],[0,500]]) {
        const r={x,y,width:355,height};
        if(r.x>=base.x&&r.y>=base.y&&r.x+r.width<=base.x+base.width&&r.y+r.height<=base.y+base.height&&
          extents.every(e=>e.left>=r.x&&e.right<=r.x+r.width&&e.top>=r.y&&e.bottom<=r.y+r.height))candidates.push(r);
      }
      if(candidates.length)return candidates.sort((a,b)=>a.width*a.height-b.width*b.height)[0];
    }
  }
  if(d.surface!=='center')return base;
  let left=355,right=645;
  for(const o of d.shapes) {
    if(o.type==='slotLabel')continue;
    const s=Number(o.scale)||1,a=(Number(o.rotation)||0)*Math.PI/180;
    const points=[[0,0],...(o.points||[])];
    for(const [x,y] of points) {
      const px=x*s*(o.flipped?-1:1),py=y*s;
      const wx=o.x+px*Math.cos(a)-py*Math.sin(a),pad=30*s;
      left=Math.min(left,wx-pad);right=Math.max(right,wx+pad);
    }
  }
  left=Math.max(base.x,left);right=Math.min(base.x+base.width,right);
  return {x:left,y:base.y,width:right-left,height:base.height};
}
export const rinkLayouts={
  thirds:[['Left end',0,0,355,500,'zone'],['Center ice',250,0,500,500,'center'],['Right end',645,0,355,500,'zone']],
  five:[['Left end · top',0,0,355,250,'zoneHalf'],['Left end · bottom',0,250,355,250,'zoneHalf'],
    ['Center ice',355,0,290,500,'center'],['Right end · top',645,0,355,250,'zoneHalf'],['Right end · bottom',645,250,355,250,'zoneHalf']],
  six:[['Left end · top',0,0,355,250,'zoneHalf'],['Left end · bottom',0,250,355,250,'zoneHalf'],
    ['Center ice · top',355,0,290,250,'centerHalf'],['Center ice · bottom',355,250,290,250,'centerHalf'],
    ['Right end · top',645,0,355,250,'zoneHalf'],['Right end · bottom',645,250,355,250,'zoneHalf']],
  quarters:[['Top left',0,0,500,250],['Top right',500,0,500,250],['Bottom left',0,250,500,250],['Bottom right',500,250,500,250]],
  halves:[['Left half',0,0,500,500],['Right half',500,0,500,500]],
  leftHalf:[['Left half',0,0,500,500],['Top right',500,0,500,250],['Bottom right',500,250,500,250]],
  rightHalf:[['Top left',0,0,500,250],['Bottom left',0,250,500,250],['Right half',500,0,500,500]]
};
function intersection(a,b) {
  const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y),right=Math.min(a.x+a.width,b.x+b.width),bottom=Math.min(a.y+a.height,b.y+b.height);
  return right>x&&bottom>y?{x,y,width:right-x,height:bottom-y}:null;
}
export function nextDrillNumber(diagram) {
  return 1+Math.max(0,...(diagram?.shapes||[]).filter(o=>o.type==='slotLabel').map(o=>parseInt(o.text,10)||0));
}
export function composeRink(layout,entries,existing=null) {
  const result={version:2,surface:'full',orientation:'horizontal',shapes:existing?normalize(existing).shapes:[]};
  const flexible=Array.isArray(layout);
  if(flexible) result.zoneRects=layout.map(([,x,y,width,height])=>({x,y,width,height}));
  let number=nextDrillNumber(existing);
  for(const entry of [...entries].sort((a,b)=>a.slot-b.slot)) {
    const slot=flexible?layout[entry.slot]:rinkLayouts[layout]?.[entry.slot];if(!slot||!entry.diagram)continue;
    const source=normalize(entry.diagram);
    let [,tx,ty,tw,th]=slot;
    let b=flexible?flexibleSourceBounds(source):viewBounds(source);
    if(!flexible&&slot[5]==='centerHalf'&&source.surface==='center') b={x:355,y:ty,width:290,height:250};
    if(layout==='five'&&slot[5]==='center'&&source.surface==='center') b={x:355,y:0,width:290,height:500};
    let flipX=!!entry.flipX,flipY=!!entry.flipY;
    // Keep the rink markings and every object in the same coordinate system.
    // A quarter includes some neutral ice beyond the blue line.
    if(!flexible&&slot[5]==='zoneHalf'&&['quarter','zoneHalf'].includes(source.surface)) {
      const destinationRight=tx!==0;
      const sourceRight=source.surface==='quarter'?b.x>=500:source.side==='right';
      flipX=flipX!==(sourceRight!==destinationRight);
      flipY=flipY!==((b.y>=250)!==(ty>=250));
      if(source.surface==='quarter') {tx=destinationRight?500:0;tw=500;}
    }
    if(!flexible&&!slot[5]&&source.surface==='quarter'&&tw===500&&th===250) {
      flipX=flipX!==((b.x>=500)!==(tx>=500));
      flipY=flipY!==((b.y>=250)!==(ty>=250));
    }
    if(!flexible&&!slot[5]&&source.surface==='half'&&tw===500&&th===500) flipX=flipX!==((b.x>=500)!==(tx>=500));
    if(!flexible&&slot[5]==='centerHalf'&&source.surface==='centerHalf') flipY=flipY!==((b.y>=250)!==(ty>=250));
    if(!flexible&&slot[5]==='zone'&&source.surface==='zone') flipX=flipX!==((source.side==='right')!==(tx!==0));
    const scale=Math.min(tw/b.width,th/b.height),left=tx+(tw-b.width*scale)/2,top=ty+(th-b.height*scale)/2;
    const mapX=x=>left+(flipX?b.x+b.width-x:x-b.x)*scale;
    const mapY=y=>top+(flipY?b.y+b.height-y:y-b.y)*scale;
    for(const original of source.shapes) {
      if(original.type==='slotLabel')continue;
      const o=copy(original),s=Number(o.scale)||1,angle=(Number(o.rotation)||0)*Math.PI/180;
      const points=[[0,0],...(o.points||[])].map(([x,y])=>{
        const px=x*s*(o.flipped?-1:1),py=y*s;
        return [o.x+px*Math.cos(angle)-py*Math.sin(angle),o.y+px*Math.sin(angle)+py*Math.cos(angle)];
      });
      if(Math.max(...points.map(p=>p[0]))<b.x||Math.min(...points.map(p=>p[0]))>b.x+b.width||Math.max(...points.map(p=>p[1]))<b.y||Math.min(...points.map(p=>p[1]))>b.y+b.height)continue;
      const clip=o.clip?intersection(b,o.clip):b;if(!clip)continue;
      const x1=mapX(clip.x),x2=mapX(clip.x+clip.width),y1=mapY(clip.y),y2=mapY(clip.y+clip.height);
      o.clip={x:Math.min(x1,x2),y:Math.min(y1,y2),width:Math.abs(x2-x1),height:Math.abs(y2-y1)};
      o.id=crypto.randomUUID();o.x=mapX(o.x);o.y=mapY(o.y);o.scale=s*scale;
      const rotation=Number(o.rotation)||0;
      if(o.type==='text'||symbolsFor[o.type]) o.rotation=rotation;
      else if(flipX&&flipY) o.rotation=rotation+180;
      else if(flipX||flipY) {
        o.rotation=flipX?-rotation:180-rotation;
        if(!['text','slotLabel'].includes(o.type)&&!symbolsFor[o.type])o.flipped=!o.flipped;
      }
      result.shapes.push(o);
    }
    const badgeX=flexible?tx+tw/2:tx===0?145:tx+tw===1000?855:tx+tw/2;
    const badgeY=flexible?ty+Math.min(20,th*.12):ty===0?20:480;
    result.shapes.push({id:crypto.randomUUID(),type:'slotLabel',x:badgeX,y:badgeY,text:String(number++),color:'#222222',scale:1,rotation:0});
  }
  return result;
}
const lineTypes = ['move','forward','backward','lateral','pass','shot'];
const symbols = {f1:'F1',d1:'D1',forward:'F',defence:'D',goalie:'G',coach:'C'};
const names = {select:'Select',move:'Movement',forward:'Skate forward',backward:'Skate backward',lateral:'Lateral skating',lateralStop:'Lateral skating to stop',pass:'Pass',shot:'Shot',f1:'Forward 1',d1:'Defence 1',f:'Forward',d:'Defence',g:'Goalie',c:'Coach',cone:'Cone',puck:'Puck',net:'Net',text:'Text',highlight:'Area'};
const symbolsFor = {f1:'F1',d1:'D1',f:'F',d:'D',g:'G',c:'C'};
for(const [prefix,role] of [['f','Forward'],['d','Defence']]) {
  for(let n=1;n<=5;n++) {symbolsFor[prefix+n]=prefix.toUpperCase()+n;names[prefix+n]=role+' '+n;}
  symbolsFor[prefix+'x']='X';names[prefix+'x']=role+' X';
}
const numberedPlayer = t => /^[fd][1-5x]$/.test(t);
names.puckGroup='Puck group';
const equipment=['cone','borderH','borderV','triangle','bar','stickLeft','stickRight','tire'];
Object.assign(names,{borderH:'Border horizontal',borderV:'Border vertical',triangle:'Triangle',bar:'Bar',stickLeft:'Hockey stick left',stickRight:'Hockey stick right',tire:'Tire'});
const puckCluster=[[-6,-4],[0,-6],[6,-3],[-7,3],[0,1],[6,5],[-1,8]];
function equipmentArt(t,c) {
  const paths={borderH:'M-32 0 H32',borderV:'M0 -32 V32',triangle:'M-18 -12 L0 -3 L18 -12 M0 -3 V13 L7 20',bar:'M-20 0 H20',stickLeft:'M-17 -19 L4 13 H18',stickRight:'M17 -19 L-4 13 H-18'};
  if(t==='tire') return '<path d="M0 -17 A17 17 0 1 1 0 17 A17 17 0 1 1 0 -17 M0 -6 A6 6 0 1 0 0 6 A6 6 0 1 0 0 -6" fill="'+c+'" fill-rule="evenodd"/>';
  if(!paths[t]) return '';
  return stroke(paths[t],c,t.startsWith('stick')?4:3)+(t==='bar'?circle(-20,0,5,c)+circle(20,0,5,c):'');
}
const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const copy = v => structuredClone(v);
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const circle = (x,y,r,fill,stroke='none',sw=1)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+sw+'"/>';
let svgSequence=0;

// Older saved diagrams used a 1000 by 600 coordinate space.
function normalize(input) {
  const d=copy(input||{surface:'full',shapes:[]});
  if(!Object.hasOwn(widths,d.surface)) d.surface='full';
  if(!Object.hasOwn(quarters,d.quarter)) d.quarter='top-left';
  if(d.side!=='right') d.side='left';
  if(d.part!=='bottom') d.part='top';
  if(!Array.isArray(d.shapes)) d.shapes=[];
  if(d.version!==2) {
    const ratio=5/6;
    for(const o of d.shapes) {
      o.y=Number(o.y)*ratio;
      if(o.points) o.points=o.points.map(([x,y])=>[x,y*ratio]);
      if(o.type==='skate') o.type='move';
      else if(o.type==='forward') o.type='f';
      else if(o.type==='defence') o.type='d';
      else if(o.type==='goalie') o.type='g';
      else if(o.type==='coach') o.type='c';
      if(!colors.includes(o.color)) o.color='#222222';
    }
    d.version=2;
  }
  return d;
}

function ice(id,showWatermark) {
  const red='#c58b9d', blue='#a0adb7';
  let s='<defs><clipPath id="'+id+'"><rect x="5" y="5" width="990" height="490" rx="125"/></clipPath></defs>';
  s+='<g clip-path="url(#'+id+')"><rect width="1000" height="500" fill="#fafafa"/>';
  s+='<path d="M355 5V495 M645 5V495" stroke="'+blue+'" stroke-width="6"/><path d="M500 5V495" stroke="'+red+'" stroke-width="7"/>';
  s+=circle(500,250,76,'#fafafa',red,2);
  s+=showWatermark
    ? '<image href="'+rinkWatermark+'" x="444" y="194" width="112" height="112" opacity=".24" pointer-events="none"/>'
    : circle(500,250,5,blue);
  for(const x of [175,825]) {
    const goal=x<500?75:925;
    s+='<path d="M'+goal+' 0V500" stroke="'+red+'" stroke-width="2"/>';
    s+='<path d="'+(x<500?'M75 220 A30 30 0 0 1 75 280':'M925 220 A30 30 0 0 0 925 280')+'" fill="#d9edf5" stroke="'+red+'" stroke-width="2"/>';
    for(const y of [130,370]) {
      s+=circle(x,y,73,'none',red,2)+circle(x,y,5,red);
      s+='<path d="M'+(x-13)+' '+(y-19)+'v15h-15 M'+(x+13)+' '+(y-19)+'v15h15 M'+(x-13)+' '+(y+19)+'v-15h-15 M'+(x+13)+' '+(y+19)+'v-15h15 M'+(x-15)+' '+(y-73)+'v-14 M'+(x+15)+' '+(y-73)+'v-14 M'+(x-15)+' '+(y+73)+'v14 M'+(x+15)+' '+(y+73)+'v14" fill="none" stroke="'+red+'" stroke-width="2"/>';
    }
  }
  for(const x of [388,612]) for(const y of [130,370]) s+=circle(x,y,5,red);
  return s+'</g><rect x="5" y="5" width="990" height="490" rx="125" fill="none" stroke="#334257" stroke-width="4"/>';
}

function sampled(points) {
  const clean=[[0,0]];
  for(const p of points||[]) {
    const last=clean[clean.length-1];
    if(Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.hypot(p[0]-last[0],p[1]-last[1])>0.5) clean.push(p);
  }
  function measure(vertices) {
    const segments=[];let total=0;
    for(let i=1;i<vertices.length;i++) {
      const a=vertices[i-1],b=vertices[i],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(len>0.001){segments.push({a,b,len,start:total});total+=len;}
    }
    function position(distance) {
    let lo=0,hi=segments.length-1;
    while(lo<hi) {const mid=(lo+hi)>>1;if(distance<=segments[mid].start+segments[mid].len) hi=mid;else lo=mid+1;}
    const s=segments[lo];
      if(!s) return [0,0];
      const t=clamp((distance-s.start)/s.len,0,1);
      return [s.a[0]+(s.b[0]-s.a[0])*t,s.a[1]+(s.b[1]-s.a[1])*t];
    }
    return {total,position};
  }
  const raw=measure(clean);
  if(raw.total<1) return {total:0,at:()=>({x:0,y:0,tx:1,ty:0})};
  // Smooth hand drawn paths before placing repeated skating marks along them.
  const steps=Math.max(1,Math.ceil(raw.total/3));
  const samples=Array.from({length:steps+1},(_,i)=>raw.position(raw.total*i/steps));
  const smooth=samples.map((p,i)=>{
    if(i===0||i===steps)return p;
    const a=samples[i-1],b=samples[i+1];
    return [(a[0]+2*p[0]+b[0])/4,(a[1]+2*p[1]+b[1])/4];
  });
  const route=measure(smooth);
  function at(distance) {
    const p=route.position(distance),a=route.position(Math.max(0,distance-4)),b=route.position(Math.min(route.total,distance+4));
    const len=Math.hypot(b[0]-a[0],b[1]-a[1])||1;
    return {x:p[0],y:p[1],tx:(b[0]-a[0])/len,ty:(b[1]-a[1])/len};
  }
  return {total:route.total,at};
}

// Reduce dense pointer samples while retaining turns and the end of long paths.
function simplifyFreehand(points,tolerance) {
  if(points.length<3)return points;
  const keep=new Uint8Array(points.length),stack=[[0,points.length-1]];
  keep[0]=1;keep[points.length-1]=1;
  while(stack.length) {
    const [first,last]=stack.pop(),a=points[first],b=points[last];
    const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;
    let far=-1,max=tolerance*tolerance;
    for(let i=first+1;i<last;i++) {
      const p=points[i],t=length?clamp(((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length,0,1):0;
      const distance=(p[0]-a[0]-t*dx)**2+(p[1]-a[1]-t*dy)**2;
      if(distance>max){max=distance;far=i;}
    }
    // Preserve a reversal even when the stroke doubles back on the same line.
    if(far===-1&&length>0) {
      let peak=0,peakIndex=first;
      for(let i=first+1;i<=last;i++) {
        const p=points[i],projection=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length;
        if((peak-projection)*Math.sqrt(length)>tolerance&&peakIndex>first&&peakIndex<last) {far=peakIndex;break;}
        if(projection>peak){peak=projection;peakIndex=i;}
      }
    }
    if(far!==-1){keep[far]=1;stack.push([first,far],[far,last]);}
  }
  return points.filter((_,i)=>keep[i]);
}
const path = pts => pts.map((p,i)=>(i?'L':'M')+Number(p[0]).toFixed(1)+' '+Number(p[1]).toFixed(1)).join(' ');
const stroke = (d,c,w=2.5,extra='')=>'<path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round" '+extra+'/>';
function netArtwork() {
  return '<g fill="white" stroke="#df151b" stroke-width="1.6" stroke-linejoin="round">'+
    '<path d="M-13 -24 H0 Q13 -24 13 -11 V11 Q13 24 0 24 H-13 Z"/>'+
    '<path d="M-13 -24 Q-2 -23 -2 -12 V12 Q-2 23 -13 24 M-2 0 H13" fill="none"/></g>';
}
const netDirections = [[0,'Left'],[45,'Upper left'],[90,'Up'],[135,'Upper right'],[180,'Right'],[-135,'Lower right'],[-90,'Down'],[-45,'Lower left']];
function forwardWave(route,len) {
  const body=len-Math.min(12,len*.24);
  const cycles=Math.max(1,Math.round(body/21.5));
  const period=body/cycles, amplitude=Math.min(6.2,period*.3);
  const point=(distance,offset=0)=>{
    const p=route.at(distance);
    return (p.x-p.ty*offset).toFixed(2)+' '+(p.y+p.tx*offset).toFixed(2);
  };
  let d='M'+point(0);
  for(let i=0;i<cycles;i++) {
    const at=(fraction,offset)=>point((i+fraction)*period,offset);
    // Short rounded plateaus and steep transitions match the skating symbol.
    d+=' C'+at(0,-amplitude*.56)+' '+at(.025,-amplitude)+' '+at(.14,-amplitude);
    d+=' C'+at(.21,-amplitude)+' '+at(.29,-amplitude)+' '+at(.36,-amplitude);
    d+=' C'+at(.49,-amplitude)+' '+at(.51,amplitude)+' '+at(.64,amplitude);
    d+=' C'+at(.71,amplitude)+' '+at(.79,amplitude)+' '+at(.86,amplitude);
    d+=' C'+at(.975,amplitude)+' '+at(1,amplitude*.56)+' '+at(1,0);
  }
  return d;
}
function lineMarkup(o,c) {
  let points=o.points||[];
  if(o.mode==='straight' || ['pass','shot'].includes(o.type) && o.mode!=='freehand') points=[[0,0],points[points.length-1]||[0,0]];
  const route=sampled(points),len=route.total;
  if(len<1) return '';
  const center=[],count=Math.min(2400,Math.ceil(len/1.25));
  for(let i=0;i<=count;i++) {
    const p=route.at(len*i/count);
    center.push([p.x,p.y]);
  }
  let s='';
  if(o.type==='forward') {
    s+=stroke(forwardWave(route,len),c,2.5);
  } else if(o.type==='backward') {
    // Backward skating uses separate, offset curls. A continuous spiral makes
    // tight loops at every join and looks different from the coaching symbol.
    const repeats=len<10?0:Math.max(1,Math.round((len-6)/20.5));
    const spacing=repeats?(len-6)/repeats:0;
    for(let i=0;i<repeats;i++) {
      const p=route.at(i*spacing),angle=Math.atan2(p.ty,p.tx)*180/Math.PI;
      const scale=spacing/20.5;
      s+='<g transform="translate('+p.x+' '+p.y+') rotate('+angle+') scale('+scale+' '+Math.min(1,scale)+')">'+
        stroke('M0 0 C1 -6 8 -7 10 -1 M5 2 C7 8 14 8 16 1',c,2.4)+
        (o.puck?circle(8,-0.5,1.6,c):'')+'</g>';
    }
  } else if(o.type==='lateral') {
    for(let d=3;d<len-7;d+=12) {
      const p=route.at(d);
      s+=stroke(path([[p.x-p.ty*5,p.y+p.tx*5],[p.x+p.ty*5,p.y-p.tx*5]]),c,2.4);
    }
  } else if(o.type==='shot') {
    // The two shot lines stop before the separate, open arrowhead.
    const bodyLength=len-Math.min(13,len*.55);
    const bodySteps=Math.max(1,Math.ceil(bodyLength/1.25));
    for(const n of [-3,3]) {
      const edge=Array.from({length:bodySteps+1},(_,i)=>{
        const p=route.at(bodyLength*i/bodySteps);
        return [p.x-p.ty*n,p.y+p.tx*n];
      });
      s+=stroke(path(edge),c,2);
    }
  } else s+=stroke(path(center),c,2.5,o.type==='pass'?'stroke-dasharray="7 7"':'');
  if(o.puck && ['forward','lateral','move'].includes(o.type)) {
    for(let d=10.5;d<len-8;d+=21) {
      const p=route.at(d),offset=o.type==='forward'?-2.5:0;
      s+=circle(p.x-p.ty*offset,p.y+p.tx*offset,1.6,c);
    }
  }
  const end=route.at(len),angle=Math.atan2(end.ty,end.tx)*180/Math.PI;
  const headScale=o.type==='shot'?Math.min(1,len/24):1;
  s+='<g transform="translate('+end.x+' '+end.y+') rotate('+angle+') scale('+headScale+')">'+
    stroke('M-8 -7 L0 0 L-8 7',c,2.5)+(o.stop?stroke('M5 -10 V10 M10 -10 V10',c,2.2):'')+'</g>';
  // A wider invisible stroke makes thin lines easier to select and move.
  s+='<path d="'+path(points)+'" fill="none" stroke="transparent" stroke-width="18" pointer-events="stroke"/>';
  return s;
}
function shapeMarkup(o,vertical=false) {
  const c=colors.includes(o.color)?o.color:colors[0], t=o.type;
  if(lineTypes.includes(t)) {
    const weight=Number(o.strokeWidth)||2.5;
    return lineMarkup(o,c).replace(/stroke-width="([\d.]+)"/g,(m,n)=>Number(n)===18?m:'stroke-width="'+(Number(n)*weight/2.5).toFixed(2)+'"');
  }
  const label=symbolsFor[t]||symbols[t];
  const textRotation=vertical?' transform="rotate(-90)"':'';
  if(t==='slotLabel') return circle(0,0,15,'#222222','#d4a53e',2)+
    '<text'+textRotation+' x="0" y="5" text-anchor="middle" font-family="Arial" font-size="16" font-weight="bold" fill="white">'+esc(o.text)+'</text>';
  if(label) return circle(0,0,10,c)+
    '<text'+textRotation+' x="0" y="3.5" text-anchor="middle" font-family="Arial" font-size="'+(10*(Number(o.labelScale)||1))+'" font-weight="bold" fill="white">'+label+'</text><circle r="14" fill="transparent"/>';
  if(t==='cone') return '<g transform="scale(.55)"><path d="M0 -20 L15 15 H-15 Z" fill="#ed6535" stroke="#ae3c1e" stroke-width="2"/></g><circle r="14" fill="transparent"/>';
  if(t==='puck') return circle(0,0,2.5,c)+'<circle r="9" fill="transparent"/>';
  if(t==='puckGroup') return puckCluster.map(([x,y])=>circle(x,y,2.5,c)).join('')+'<circle r="13" fill="transparent"/>';
  if(equipment.includes(t)&&t!=='cone') {
    const border=t==='borderH'||t==='borderV',length=border?clamp(Number(o.length)||64,8,1000)/64:1;
    const stretch=t==='borderH'?length+' 1':'1 '+length;
    return '<g transform="scale('+(border?stretch:'1 1')+')">'+equipmentArt(t,c)+(border?'<path d="'+(t==='borderH'?'M-32 0 H32':'M0 -32 V32')+'" stroke="transparent" stroke-width="16" fill="none"/>':'<circle r="23" fill="transparent"/>')+'</g>';
  }
  if(t==='net') return '<g transform="scale(.55)">'+netArtwork()+'</g><circle r="17" fill="transparent"/>';
  if(t==='text') return '<text'+textRotation+' x="0" y="4" text-anchor="middle" font-family="Arial" font-size="'+(12*(Number(o.labelScale)||1))+'" font-weight="bold" fill="'+c+'">'+esc(o.text||'Note')+'</text>';
  if(t==='highlight') {const p=o.points?.[o.points.length-1]||[0,0];return '<rect x="'+Math.min(0,p[0])+'" y="'+Math.min(0,p[1])+'" width="'+Math.abs(p[0])+'" height="'+Math.abs(p[1])+'" fill="'+c+'" fill-opacity=".15" stroke="'+c+'" stroke-width="2"/>';}
  return '';
}
function shapeLayer(d,selected=new Set(),interactive=false) {
  const clipPrefix='shape-clip-'+(++svgSequence)+'-';
  return d.shapes.map((o,index)=>{
    const transform='translate('+Number(o.x)+' '+Number(o.y)+') rotate('+Number(o.rotation||0)+') scale('+Number(o.scale||1)+') scale('+(o.flipped?-1:1)+' 1)';
    const selectionRadius=o.type==='puck'?8:o.type==='puckGroup'?15:o.type==='net'?17:o.type==='slotLabel'?19:o.type==='cone'||symbolsFor[o.type]?14:equipment.includes(o.type)?27:23;
    const markup='<g '+(interactive?'data-shape="'+esc(o.id)+'"':'')+' transform="'+transform+'">'+shapeMarkup(o,d.orientation==='vertical')+
      (selected.has(o.id)?'<circle r="'+selectionRadius+'" fill="none" stroke="#b58423" stroke-width="2" stroke-dasharray="4 4" pointer-events="none"/>':'')+'</g>';
    const b=o.clip;
    if(!b||![b.x,b.y,b.width,b.height].every(Number.isFinite)||b.width<=0||b.height<=0)return markup;
    const id=clipPrefix+index;
    return '<defs><clipPath id="'+id+'"><rect x="'+b.x+'" y="'+b.y+'" width="'+b.width+'" height="'+b.height+'"/></clipPath></defs><g clip-path="url(#'+id+')">'+markup+'</g>';
  }).join('');
}
export function rinkSvg(input,selected=new Set(),interactive=false,camera=null,printWatermark=false) {
  const d=normalize(input),base=viewBounds(d),{x,y,width,height}=camera||base,id='rink-clip-'+(++svgSequence);
  const vertical=d.orientation==='vertical',w=vertical?height:width,h=vertical?width:height;
  const box=vertical?'0 0 '+w+' '+h:x+' '+y+' '+w+' '+h;
  const transform=vertical?' transform="translate('+height+' 0) rotate(90) translate('+(-x)+' '+(-y)+')"':'';
  const zones=Array.isArray(d.zoneRects)?'<g fill="none" stroke="#777" stroke-width="2" stroke-dasharray="9 7" pointer-events="none">'+
    d.zoneRects.map(b=>'<rect x="'+Number(b.x)+'" y="'+Number(b.y)+'" width="'+Number(b.width)+'" height="'+Number(b.height)+'"/>').join('')+'</g>':'';
  const fullView=d.surface==='full'&&(!camera||(camera.width>=base.width&&camera.height>=base.height));
  return '<svg xmlns="'+ns+'" width="'+w+'" height="'+h+'" viewBox="'+box+'" overflow="hidden" role="img" aria-label="Hockey rink diagram" '+(interactive?'class="rink-canvas" data-rink-view="'+d.surface+'"':'')+'><g data-rink-world=""'+transform+'>'+ice(id,printWatermark||fullView)+zones+'<g data-rink-shapes="">'+shapeLayer(d,selected,interactive)+'</g></g></svg>';
}
export function printRinkZones(input,zones) {
  const d=normalize(input),b=viewBounds(d),x=b.x,y=b.y,w=b.width,h=b.height;
  const xs=zones==='6'||zones==='5'?[.355,.645]:zones==='3'?[.355,.645]:zones==='4'?[.5]:[];
  const ys=zones==='6'||zones==='4'?[.5]:zones==='lanes'?[1/3,2/3]:[];
  const path=[...xs.map(f=>'M'+(x+w*f)+' '+y+'v'+h),...ys.map(f=>'M'+x+' '+(y+h*f)+'h'+w),
    ...(zones==='5'?['M'+x+' '+(y+h*.5)+'h'+w*.355,'M'+(x+w*.645)+' '+(y+h*.5)+'h'+w*.355]:[])].join(' ');
  const positions=zones==='5'?[[.1775,.07],[.1775,.93],[.5,.07],[.8225,.07],[.8225,.93]]:
    zones==='6'?[[.1775,.07],[.1775,.93],[.5,.07],[.5,.93],[.8225,.07],[.8225,.93]]:
    zones==='4'?[[.25,.07],[.75,.07],[.25,.93],[.75,.93]]:
    zones==='lanes'?[[.08,1/6],[.08,.5],[.08,5/6]]:[[.1775,.07],[.5,.07],[.8225,.07]];
  const labels=d.shapes.some(s=>s.type==='slotLabel')?'':positions.map(([fx,fy],i)=>
    '<g transform="translate('+(x+w*fx)+' '+(y+h*fy)+')"><circle r="12" fill="white" stroke="#555" stroke-width="1.5"/><text y="4.5" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="13" fill="#333">'+(i+1)+'</text></g>').join('');
  return '<g pointer-events="none"><path d="'+path+'" fill="none" stroke="#777" stroke-width="2" stroke-dasharray="9 7"/>'+labels+'</g>';
}

function toolIcon(t) {
  if(equipment.includes(t)&&t!=='cone') return '<svg viewBox="0 0 48 48" aria-hidden="true"><g transform="translate(24 24) scale(.62)">'+equipmentArt(t,'currentColor')+'</g></svg>';
  if(t==='lateralStop') return '<svg viewBox="0 0 90 36" aria-hidden="true"><g transform="translate(8 18)">'+
    lineMarkup({type:'lateral',points:[[0,0],[56,0]],stop:true},'currentColor')+'</g></svg>';
  if(lineTypes.includes(t)) return '<svg viewBox="0 0 76 36" aria-hidden="true">'+lineMarkup({type:t,points:[[0,0],[56,0]],color:'#222222'},'currentColor').replace(/^/,'<g transform="translate(8 20)">')+'</g></svg>';
  if(t==='net') return '<svg viewBox="0 0 32 28" aria-hidden="true"><g transform="translate(16 14) scale(.48)">'+netArtwork()+'</g></svg>';
  const players={f:['F','#287f99'],d:['D','#b71928'],g:['G','#20364d'],c:['C','#222222']};
  for(const prefix of ['f','d']) for(let n=1;n<=5;n++) players[prefix+n]=[prefix.toUpperCase()+n,prefix==='f'?'#287f99':'#b71928'];
  for(const prefix of ['f','d']) players[prefix+'x']=['X',prefix==='f'?'#287f99':'#b71928'];
  const icons={
    select:'<path d="M16 2v24 M4 14h24 M12 6l4-4 4 4 M12 22l4 4 4-4 M8 10l-4 4 4 4 M24 10l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2"/>',
    cone:'<path d="M16 2 8 24h16z" fill="#ed6535"/><path d="M6 25h20" stroke="#ed6535" stroke-width="3"/>',
    puck:'<circle cx="16" cy="14" r="3" fill="currentColor"/>',
    puckGroup:[[-6,-4],[0,-6],[6,-3],[-7,3],[0,1],[6,5],[-1,8]].map(([x,y])=>'<circle cx="'+(16+x)+'" cy="'+(13+y)+'" r="2.3" fill="currentColor"/>').join(''),
    net:'<path d="M5 24V5h22v19z M12 5v19 M20 5v19 M5 14h22" fill="none" stroke="#b71928" stroke-width="1.5"/>',
    text:'<text x="16" y="20" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="19" fill="currentColor">Aa</text>',
    highlight:'<path d="M5 3h22v22H5z M5 10l7-7 M5 18 20 3 M5 25 27 3 M12 25l15-15 M20 25l7-7" fill="none" stroke="currentColor" stroke-width="1.5"/>'
  };
  const player=players[t];
  const art=player?'<circle cx="16" cy="14" r="12" fill="'+player[1]+'"/><text x="16" y="18" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="12" fill="white">'+player[0]+'</text>':icons[t]||'';
  return '<svg viewBox="0 0 32 28" aria-hidden="true">'+art+'</svg>';
}
export function mountRink(host,initial,onChange) {
  let d=normalize(initial),tool='select',selected='',color=colors[0],mode='freehand',puck=false,stop=false;
  let selection=new Set(),zoom=1,panX=0,panY=0,snap=false,multi=false;
  function selectOnly(id=''){selected=id;selection=new Set(id?[id]:[]);}
  function cameraBounds() {
    const b=viewBounds(d),width=b.width/zoom,height=b.height/zoom;
    return {x:clamp(b.x+(b.width-width)/2+panX,b.x,b.x+b.width-width),y:clamp(b.y+(b.height-height)/2+panY,b.y,b.y+b.height-height),width,height};
  }
  function resetCamera(){zoom=1;panX=0;panY=0;}
  let undo=[],redo=[],gesture=null,netRotation=0,netScale=1.6,netAdjusting=false;
  const playerChoices={f:'f1',d:'d1'};
  let equipmentChoice='cone';
  const tools=['select','move','forward','backward','lateral','lateralStop','pass','shot','f1','d1','f','d','g','c','cone','puck','puckGroup','net','text','highlight'];
  const toolButton=t=>'<button type="button" data-tool="'+t+'" aria-label="'+names[t]+'" data-label="'+names[t]+'">'+toolIcon(t)+'</button>';
  const playerGroup=p=>'<div class="rink-player-group" data-player-group="'+p+'">'+toolButton(p+'1')+
    '<details><summary aria-label="Choose '+(p==='f'?'forward':'defence')+' number">▾</summary><div class="rink-player-options">'+
    [...[1,2,3,4,5].map(n=>p+n),p+'x'].map(toolButton).join('')+'</div></details></div>';
  const equipmentGroup=()=>'<div class="rink-player-group" data-equipment-group>'+toolButton('cone')+
    '<details><summary aria-label="Choose equipment">▾</summary><div class="rink-player-options">'+equipment.map(toolButton).join('')+'</div></details></div>';
  host.innerHTML='<div class="rink-surface" data-surface-host></div>'+
    '<div class="rink-tools" role="group" aria-label="Drawing tools">'+tools.map(t=>t==='f1'?playerGroup('f'):t==='d1'?playerGroup('d'):t==='cone'?equipmentGroup():toolButton(t)).join('')+'</div>'+
    '<div class="rink-view-controls"><label>Orientation<select data-orientation><option value="horizontal">Horizontal</option><option value="vertical">Vertical</option></select></label>'+
    '<button type="button" data-zoom="out" aria-label="Zoom out">−</button><output data-zoom-value>100%</output><button type="button" data-zoom="in" aria-label="Zoom in">+</button>'+
    '<button type="button" data-pan>Pan</button><button type="button" data-reset-view>Reset zoom</button><button type="button" data-full-view>Show full rink</button><label class="rink-snap"><input type="checkbox" data-snap> Snap to markings</label></div>'+
    '<div class="rink-edit-controls"><button type="button" data-multi aria-pressed="false">Multi-select</button><button type="button" data-action="all">Select visible</button><button type="button" data-action="duplicate">Duplicate</button>'+
    '<button type="button" data-action="rotate">Rotate 90°</button><button type="button" data-action="mirror">Mirror drill</button>'+
    '<button type="button" data-action="back">Send to back</button><button type="button" data-action="front">Bring to front</button><button type="button" data-action="delete">Delete selection</button></div>'+
    '<div class="rink-net-controls" data-net-controls hidden><div class="net-direction-group"><span>Net direction</span><div class="net-directions" role="group" aria-label="Net direction">'+
      netDirections.map(([angle,label])=>'<button type="button" data-net-direction="'+angle+'" aria-label="Net '+label+'" title="Net '+label+'"><svg viewBox="0 0 32 32" aria-hidden="true"><g transform="translate(16 16) rotate('+angle+') scale(.5)">'+netArtwork()+'</g></svg></button>').join('')+
    '</div></div><label>Turn <output data-net-angle></output><input type="range" data-net-rotation min="-180" max="180" step="1"></label>'+
    '<label>Size <output data-net-size></output><input type="range" data-net-scale min=".4" max="3" step=".1"></label></div>'+
    '<div class="rink-toolbar"><label>Rink view<select data-surface><option value="full">Full rink</option><option value="half">Half rink</option><option value="zone">End zone</option><option value="quarter">Quarter rink</option><option value="center">Center ice</option><option value="zoneHalf">Half end zone</option><option value="centerHalf">Half center ice</option><option value="endCenterHalf">End + center · half rink</option></select></label>'+
    '<label data-side-control hidden>Rink side<select data-side><option value="left">Left</option><option value="right">Right</option></select></label>'+
    '<label data-quarter-control hidden>Quarter<select data-quarter><option value="top-left">Top left</option><option value="top-right">Top right</option><option value="bottom-left">Bottom left</option><option value="bottom-right">Bottom right</option></select></label>'+
    '<label data-part-control hidden>Position<select data-part><option value="top">Top half</option><option value="bottom">Bottom half</option></select></label>'+
    '<label data-color-control>Color<select data-color>'+colors.map((c,i)=>'<option value="'+c+'">'+['Black','Teal','Red','Blue','Green','Gold','Navy'][i]+'</option>').join('')+'</select></label>'+
    '<label data-line-option>Path<select data-mode><option value="freehand">Freehand</option><option value="straight">Straight</option></select></label>'+
    '<label data-line-option>Line style<select data-variant></select></label>'+
    '<button type="button" data-undo>Undo</button><button type="button" data-redo>Redo</button></div>'+
    '<p class="rink-help" data-help></p><div class="rink-inspector" data-inspector hidden>'+
    '<label data-general-transform>Rotation<input type="number" data-rotation min="-360" max="360" step="15"></label>'+
    '<label data-general-transform>Size<input type="number" data-scale min=".4" max="3" step=".1"></label>'+
    '<label data-stroke-label>Line thickness<select data-stroke><option value="1.5">Thin</option><option value="2.5">Standard</option><option value="4">Bold</option></select></label>'+
    '<label data-label-size>Label size<select data-label-scale><option value="0.8">Small</option><option value="1">Standard</option><option value="1.4">Large</option></select></label>'+
    '<label data-text-label>Text<input data-text maxlength="60"></label><button type="button" data-remove>Remove selected</button></div>';
  const surface=host.querySelector('[data-surface-host]'),q=s=>host.querySelector(s);
  // The SVG is replaced on every render. Keep keyboard focus on its stable
  // container so shortcuts still work after selecting or moving a shape.
  surface.tabIndex=0;
  surface.setAttribute('role','region');
  surface.setAttribute('aria-label','Rink editor. Select objects and press Delete to remove them.');
  const get=id=>d.shapes.find(o=>o.id===id);
  function snapshot(){undo.push(copy(d));if(undo.length>100)undo.shift();redo=[];}
  function changed(){onChange(copy(d));}
  function render() {
    surface.dataset.rinkView=d.surface;
    surface.dataset.orientation=d.orientation||'horizontal';
    surface.innerHTML=rinkSvg(d,selection,true,cameraBounds());
    q('[data-orientation]').value=d.orientation||'horizontal';q('[data-zoom-value]').textContent=Math.round(zoom*100)+'%';
    q('[data-pan]').setAttribute('aria-pressed',String(tool==='pan'));
    q('[data-multi]').setAttribute('aria-pressed',String(multi));
    q('[data-action="all"]').disabled=!d.shapes.length;
    host.querySelectorAll('[data-action]:not([data-action="all"]):not([data-action="mirror"])').forEach(b=>b.disabled=!selection.size);
    q('[data-surface]').value=d.surface;q('[data-color]').value=color;
    q('[data-side-control]').hidden=!['half','zone','zoneHalf','endCenterHalf'].includes(d.surface);q('[data-side]').value=d.side;
    q('[data-quarter-control]').hidden=d.surface!=='quarter';q('[data-quarter]').value=d.quarter;
    q('[data-part-control]').hidden=!['zoneHalf','centerHalf','endCenterHalf'].includes(d.surface);q('[data-part]').value=d.part;
    q('[data-mode]').value=mode;
    const o=get(selected);
    const netActive=tool==='net'||o?.type==='net';
    q('[data-net-controls]').hidden=!netActive;
    q('[data-color-control]').hidden=netActive;
    host.querySelectorAll('[data-general-transform]').forEach(el=>el.hidden=o?.type==='net');
    q('[data-net-rotation]').value=netRotation;q('[data-net-scale]').value=netScale;
    q('[data-net-angle]').textContent=netRotation+'°';q('[data-net-size]').textContent=Math.round(netScale*100)+'%';
    host.querySelectorAll('[data-net-direction]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.netDirection)===netRotation)));
    host.querySelectorAll('[data-line-option]').forEach(el=>el.hidden=!(lineTypes.includes(tool)||o&&lineTypes.includes(o.type)));
    const activeType=o&&lineTypes.includes(o.type)?o.type:tool;
    const variants=[['plain','Standard'],['stop',activeType==='lateral'?'To stop':'With stop']];
    if(['forward','backward','lateral','move'].includes(activeType)) variants.push(['puck','With puck'],['puck-stop','With puck and stop']);
    q('[data-variant]').innerHTML=variants.map(([value,label])=>'<option value="'+value+'">'+label+'</option>').join('');
    q('[data-variant]').value=puck?(stop?'puck-stop':'puck'):(stop?'stop':'plain');
    const activeTool=tool==='lateral'&&stop?'lateralStop':tool;
    for(const prefix of ['f','d']) {
      const group=q('[data-player-group="'+prefix+'"]'),main=group.firstElementChild,t=playerChoices[prefix];
      main.dataset.tool=t;main.dataset.label=names[t];main.setAttribute('aria-label',names[t]);main.innerHTML=toolIcon(t);
    }
    const equipmentMain=q('[data-equipment-group]').firstElementChild;
    equipmentMain.dataset.tool=equipmentChoice;equipmentMain.dataset.label=names[equipmentChoice];
    equipmentMain.setAttribute('aria-label',names[equipmentChoice]);equipmentMain.innerHTML=toolIcon(equipmentChoice);
    host.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tool===activeTool)));
    q('[data-undo]').disabled=!undo.length;q('[data-redo]').disabled=!redo.length;
    q('[data-inspector]').hidden=!o;
    if(o) {
      q('[data-rotation]').value=o.rotation||0;q('[data-scale]').value=o.scale||1;
      q('[data-text-label]').hidden=!['text','slotLabel'].includes(o.type);q('[data-text]').value=o.text||'';
      q('[data-stroke-label]').hidden=!lineTypes.includes(o.type);q('[data-stroke]').value=String(o.strokeWidth||2.5);
      q('[data-label-size]').hidden=!(o.type==='text'||symbolsFor[o.type]);q('[data-label-scale]').value=String(o.labelScale||1);
    }
      q('[data-help]').textContent=tool==='pan'?'Drag to pan when zoomed in.':tool==='select'?'Select and drag an object. Hold Shift to select several.':
      lineTypes.includes(tool)?'Drag on the rink to draw '+names[tool].toLowerCase()+(tool==='lateral'&&stop?' to stop.':'.'):'Click or tap the rink to place '+names[tool].toLowerCase()+'.';
  }
  function paint() {
    const layer=surface.querySelector('[data-rink-shapes]');
    if(layer) layer.innerHTML=shapeLayer(d,selection,true);
  }
  function point(e) {
    const world=surface.querySelector('[data-rink-world]'),p=new DOMPoint(e.clientX,e.clientY).matrixTransform(world.getScreenCTM().inverse());
    const {x,y,width,height}=cameraBounds();
    const nearest=(v,marks)=>{const m=marks.reduce((a,b)=>Math.abs(v-a)<Math.abs(v-b)?a:b);return snap&&Math.abs(v-m)<8?m:v;};
    return [clamp(nearest(p.x,[75,175,355,500,645,825,925]),x,x+width),clamp(nearest(p.y,[130,250,370]),y,y+height)];
  }
  let freehandFrame=0;
  function addFreehandPoint(o,event,final=false) {
    const [x,y]=point(event),scale=Number(o.scale)||1,p=[(x-o.x)/scale,(y-o.y)/scale];
    const last=o.points.at(-1),distance=Math.hypot(p[0]-last[0],p[1]-last[1]);
    if(distance<(final?0.05:0.6))return;
    o.points.push(p);
    // Keep long strokes responsive without replacing their final section
    // with a straight segment once a sample limit is reached.
    if(o.points.length>1000) {
      let tolerance=0.3,reduced=o.points;
      while(reduced.length>700) {
        reduced=simplifyFreehand(o.points,tolerance);
        tolerance*=2;
      }
      o.points=reduced;
    }
  }
  function paintFreehand() {
    if(freehandFrame)return;
    freehandFrame=requestAnimationFrame(()=>{
      freehandFrame=0;
      if(gesture)paint();
    });
  }
  function action(name) {
    const members=d.shapes.filter(o=>selection.has(o.id));
    if(name==='all') {
      tool='select';
      const b=viewBounds(d);
      const visible=d.shapes.filter(o=>o.x>=b.x&&o.x<=b.x+b.width&&o.y>=b.y&&o.y<=b.y+b.height);
      selection=new Set(visible.map(o=>o.id));selected=visible.at(-1)?.id||'';render();return;
    }
    if(name!=='mirror'&&!members.length)return;
    if(name==='duplicate'&&d.shapes.length+members.length>250)return;
    tool='select';
    snapshot();
    if(name==='delete') {d.shapes=d.shapes.filter(o=>!selection.has(o.id));selectOnly();}
    else if(name==='duplicate') {
      const copies=members.map(o=>({...copy(o),id:crypto.randomUUID(),x:clamp(o.x+18,0,1000),y:clamp(o.y+18,0,500)}));
      d.shapes.push(...copies);selection=new Set(copies.map(o=>o.id));selected=copies.at(-1).id;
    } else if(name==='rotate') {
      const cx=members.reduce((n,o)=>n+o.x,0)/members.length,cy=members.reduce((n,o)=>n+o.y,0)/members.length;
      for(const o of members) {const x=o.x-cx,y=o.y-cy;o.x=clamp(cx-y,0,1000);o.y=clamp(cy+x,0,500);o.rotation=((o.rotation||0)+90)%360;}
    } else if(name==='mirror') {
      for(const o of d.shapes) {o.x=1000-o.x;o.rotation=-(o.rotation||0);if(o.clip)o.clip.x=1000-o.clip.x-o.clip.width;if(!['text','slotLabel'].includes(o.type)&&!symbolsFor[o.type])o.flipped=!o.flipped;}
      if(['half','zone','zoneHalf','endCenterHalf'].includes(d.surface)) d.side=d.side==='right'?'left':'right';
      if(d.surface==='quarter') d.quarter=d.quarter.replace(/left|right/g,s=>s==='left'?'right':'left');
      resetCamera();
    } else if(name==='front'||name==='back') {
      const rest=d.shapes.filter(o=>!selection.has(o.id));d.shapes=name==='front'?[...rest,...members]:[...members,...rest];
    }
    render();changed();
  }
  host.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.action) {action(b.dataset.action);}
    else if(b.hasAttribute('data-multi')) {multi=!multi;tool='select';render();}
    else if(b.dataset.zoom) {zoom=clamp(zoom*(b.dataset.zoom==='in'?1.5:1/1.5),1,4);panX=0;panY=0;render();}
    else if(b.hasAttribute('data-reset-view')) {resetCamera();if(tool==='pan')tool='select';render();}
    else if(b.hasAttribute('data-full-view')) {snapshot();d.surface='full';resetCamera();selectOnly();tool='select';render();changed();}
    else if(b.hasAttribute('data-pan')) {tool=tool==='pan'?'select':'pan';selectOnly();render();}
    else if(b.dataset.netDirection!==undefined) {
      netRotation=Number(b.dataset.netDirection);
      const o=get(selected);if(o?.type==='net'){snapshot();o.rotation=netRotation;changed();}
      render();
    } else if(b.dataset.tool) {
      const chosen=b.dataset.tool;
      if(equipment.includes(chosen)) {equipmentChoice=chosen;q('[data-equipment-group] details').open=false;}
      if(numberedPlayer(chosen)) {
        playerChoices[chosen[0]]=chosen;
        host.querySelector('[data-player-group="'+chosen[0]+'"] details').open=false;
      }
      tool=chosen==='lateralStop'?'lateral':chosen;selectOnly();
      if(tool==='net') netScale=1.6;
      if(tool[0]==='f'&&numberedPlayer(tool)||['f','g'].includes(tool)) color=colors[1];
      else if(tool[0]==='d'&&numberedPlayer(tool)||tool==='d') color=colors[2];
      else if(tool==='c'||lineTypes.includes(tool)||equipment.includes(tool)||['puck','puckGroup'].includes(tool)) color=colors[0];
      mode=['move','pass','shot'].includes(tool)?'straight':'freehand';puck=false;stop=chosen==='lateralStop';render();
    } else if(b.hasAttribute('data-undo') && undo.length) {redo.push(copy(d));d=undo.pop();selectOnly();resetCamera();render();changed();}
    else if(b.hasAttribute('data-redo') && redo.length) {undo.push(copy(d));d=redo.pop();selectOnly();resetCamera();render();changed();}
    else if(b.hasAttribute('data-remove') && get(selected)) {action('delete');}
  });
  host.addEventListener('input',e=>{
    const el=e.target;
    if(!el.matches('[data-net-rotation],[data-net-scale]'))return;
    netRotation=Number(q('[data-net-rotation]').value);netScale=Number(q('[data-net-scale]').value);
    const o=get(selected);
    if(o?.type==='net') {
      if(!netAdjusting){snapshot();netAdjusting=true;}
      o.rotation=netRotation;o.scale=netScale;changed();
    }
    render();
  });
  host.addEventListener('change',e=>{
    const el=e.target,o=get(selected);
    if(el.matches('[data-snap]')) {snap=el.checked;}
    else if(el.matches('[data-net-rotation],[data-net-scale]')) {netAdjusting=false;}
    else if(el.matches('[data-surface]')) {
      snapshot();d.surface=el.value;selectOnly();resetCamera();render();changed();
    } else if(el.matches('[data-orientation]')) {
      snapshot();d.orientation=el.value;resetCamera();render();changed();
    } else if(el.matches('[data-side]')) {
      snapshot();d.side=el.value;selectOnly();resetCamera();render();changed();
    } else if(el.matches('[data-quarter]')) {
      snapshot();d.quarter=el.value;selectOnly();resetCamera();render();changed();
    } else if(el.matches('[data-part]')) {
      snapshot();d.part=el.value;selectOnly();resetCamera();render();changed();
    } else if(el.matches('[data-color]')) {
      color=el.value;if(o){snapshot();o.color=color;render();changed();}
    } else if(el.matches('[data-mode],[data-variant]')) {
      mode=q('[data-mode]').value;
      const variant=q('[data-variant]').value;
      puck=variant==='puck'||variant==='puck-stop';stop=variant==='stop'||variant==='puck-stop';
      if(o && lineTypes.includes(o.type)) {snapshot();Object.assign(o,{mode,puck,stop});render();changed();}
    } else if(o && el.matches('[data-rotation],[data-scale],[data-text],[data-stroke],[data-label-scale]')) {
      snapshot();
      if(el.matches('[data-rotation]')) o.rotation=clamp(Number(el.value)||0,-360,360);
      if(el.matches('[data-scale]')) o.scale=clamp(Number(el.value)||1,.4,3);
      if(el.matches('[data-text]')) o.text=el.value.slice(0,60);
      if(el.matches('[data-stroke]')) o.strokeWidth=Number(el.value);
      if(el.matches('[data-label-scale]')) o.labelScale=Number(el.value);
      render();changed();
    }
  });
  surface.addEventListener('pointerdown',e=>{
    if(gesture||e.button!==0)return;
    surface.focus({preventScroll:true});
    if(tool==='pan') {
      const inverse=surface.querySelector('[data-rink-world]').getScreenCTM().inverse();
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(inverse);
      gesture={pan:true,inverse,start:p,panX,panY};e.preventDefault();surface.setPointerCapture(e.pointerId);return;
    }
    const [x,y]=point(e);
    if(tool==='select') {
      const id=e.target.closest('[data-shape]')?.dataset.shape||'';
      if(!id) {selectOnly();render();return;}
      if(multi||e.shiftKey||e.ctrlKey||e.metaKey) {
        if(selection.has(id)) {selection.delete(id);selected=[...selection].at(-1)||'';render();return;}
        selection.add(id);selected=id;
      } else if(!selection.has(id)) selectOnly(id);
      else selected=id;
      const o=get(selected);if(!o){render();return;}
      color=o.color||colors[0];
      if(o.type==='net') {
        netRotation=((Number(o.rotation)||0)%360+360)%360;
        if(netRotation>180) netRotation-=360;
        netScale=Number(o.scale)||1;
      }
      if(lineTypes.includes(o.type)) {mode=o.mode||'straight';puck=!!o.puck;stop=!!o.stop;}
      gesture={before:copy(d),x,y,origins:d.shapes.filter(s=>selection.has(s.id)).map(s=>({id:s.id,x:s.x,y:s.y})),move:true};
    } else {
      if(d.shapes.length>=250)return;
      gesture={before:copy(d),x,y,move:false};
      selectOnly(crypto.randomUUID());
      const isPlayer=Boolean(symbolsFor[tool]);
      const symbolSize=equipment.includes(tool)||['puck','puckGroup','text'].includes(tool)||isPlayer||lineTypes.includes(tool) ? 0.7 : 1;
      d.shapes.push({id:selected,type:tool,x,y,color:tool==='net'?'#b71928':color,rotation:tool==='net'?netRotation:0,scale:tool==='net'?netScale:symbolSize,labelScale:isPlayer?0.8:1,text:tool==='text'?'Note':'',mode,puck,stop,points:[[0,0],[0,0]]});
    }
    e.preventDefault();surface.setPointerCapture(e.pointerId);paint();
  });
  surface.addEventListener('pointermove',e=>{
    if(!gesture)return;
    if(gesture.pan) {
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(gesture.inverse);
      panX=gesture.panX+gesture.start.x-p.x;panY=gesture.panY+gesture.start.y-p.y;
      const b=viewBounds(d),c=cameraBounds();panX=c.x-(b.x+(b.width-c.width)/2);panY=c.y-(b.y+(b.height-c.height)/2);render();return;
    }
    const [x,y]=point(e),o=get(selected);if(!o)return;
    if(gesture.move) {
      const dx=clamp(x-gesture.x,-Math.min(...gesture.origins.map(s=>s.x)),1000-Math.max(...gesture.origins.map(s=>s.x)));
      const dy=clamp(y-gesture.y,-Math.min(...gesture.origins.map(s=>s.y)),500-Math.max(...gesture.origins.map(s=>s.y)));
      for(const origin of gesture.origins) {const s=get(origin.id);s.x=origin.x+dx;s.y=origin.y+dy;}
    }
    else if(tool==='borderH'||tool==='borderV') {
      const horizontal=tool==='borderH',delta=horizontal?x-gesture.x:y-gesture.y;
      if(Math.abs(delta)>3) {
        o.length=clamp(Math.abs(delta)/(Number(o.scale)||1),8,1000);
        o.x=horizontal?(gesture.x+x)/2:gesture.x;o.y=horizontal?gesture.y:(gesture.y+y)/2;
      }
    } else if(lineTypes.includes(tool) && mode==='freehand') {
      const events=e.getCoalescedEvents?.()||[];
      for(const sample of events) addFreehandPoint(o,sample);
      addFreehandPoint(o,e);
      paintFreehand();return;
    } else if(lineTypes.includes(tool)||tool==='highlight') {
      const scale=Number(o.scale)||1;o.points=[[0,0],[(x-o.x)/scale,(y-o.y)/scale]];
    }
    paint();
  });
  function finish(cancel) {
    if(!gesture)return;
    if(gesture.pan) {gesture=null;return;}
    const before=gesture.before,placing=!gesture.move;gesture=null;
    if(cancel) {d=before;if(placing) selectOnly();}
    else {
      if(placing) {tool='select';multi=false;}
      if(JSON.stringify(before)!==JSON.stringify(d)) {undo.push(before);if(undo.length>100)undo.shift();redo=[];changed();}
    }
    render();
  }
  surface.addEventListener('pointerup',e=>{
    if(gesture&&!gesture.pan&&!gesture.move&&lineTypes.includes(tool)&&mode==='freehand') {
      const o=get(selected);if(o)addFreehandPoint(o,e,true);
    }
    finish(false);
  });
  surface.addEventListener('pointercancel',()=>finish(true));
  host.addEventListener('keydown',e=>{
    if(e.target.closest('input,select,textarea,[contenteditable="true"]'))return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z') {e.preventDefault();q(e.shiftKey?'[data-redo]':'[data-undo]').click();}
    else if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&(e.key==='Delete'||e.key==='Backspace')&&selection.size&&!gesture) {
      e.preventDefault();action('delete');
    }
  });
  render();
  return {get:()=>copy(d)};
}
