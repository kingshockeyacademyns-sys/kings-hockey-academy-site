const ns = 'http://www.w3.org/2000/svg';
const colors = ['#20364d','#c33d39','#2d6cb5','#258056','#d49924','#222222'];
const widths = { full:1000, half:500, zone:340 };
const labels = { forward:'F', defence:'D', goalie:'G', coach:'C' };
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[c]));
const copy = value => structuredClone(value);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const circle = (x,y,r,stroke,fill='none',sw=3) => '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" stroke="'+stroke+'" fill="'+fill+'" stroke-width="'+sw+'"/>';

// All surfaces use the same rink coordinates. Smaller surfaces show the left end.
function ice() {
  const red = '#c54d49', blue = '#5483bd';
  let s = '<rect x="12" y="12" width="976" height="576" rx="95" fill="#f5fbff" stroke="#57748c" stroke-width="5"/>';
  s += '<path d="M333 14V586 M667 14V586" stroke="'+blue+'" stroke-width="9"/><path d="M500 14V586" stroke="'+red+'" stroke-width="7" stroke-dasharray="14 7"/>';
  s += circle(500,300,62,blue) + circle(500,300,5,blue,blue);
  for (const x of [150,850]) {
    s += '<path d="M'+(x<500?80:920)+' 65V535" stroke="'+red+'" stroke-width="3"/>';
    for (const y of [175,425]) {
      s += circle(x,y,51,red) + circle(x,y,5,red,red);
      s += '<path d="M'+(x-12)+' '+(y-9)+'v18 M'+(x+12)+' '+(y-9)+'v18" stroke="'+red+'" stroke-width="3"/>';
    }
    s += '<path d="'+(x<500?'M80 270 A38 38 0 0 1 80 330':'M920 270 A38 38 0 0 0 920 330')+'" fill="#b9dbef" stroke="'+red+'" stroke-width="3"/>';
  }
  for (const x of [365,635]) for (const y of [175,425]) s += circle(x,y,5,red,red);
  return s;
}
function shapeMarkup(o) {
  const color = colors.includes(o.color) ? o.color : colors[0];
  const t = o.type;
  if (labels[t]) return circle(0,0,19,color,'#fff',4) +
    '<text x="0" y="7" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="22" fill="'+color+'">'+labels[t]+'</text>';
  if (t === 'cone') return '<path d="M0 -22 L20 18 H-20 Z" fill="'+color+'" stroke="#fff" stroke-width="3"/>';
  if (t === 'puck') return '<ellipse rx="13" ry="8" fill="'+color+'" stroke="#fff" stroke-width="2"/>';
  if (t === 'net') return '<rect x="-23" y="-15" width="46" height="30" rx="4" fill="#fff" stroke="'+color+'" stroke-width="5"/><path d="M-12 -15v30 M0 -15v30 M12 -15v30 M-23 0h46" stroke="'+color+'" stroke-width="2"/>';
  if (t === 'text') return '<text x="0" y="6" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="22" fill="'+color+'">'+escape(o.text || 'Note')+'</text>';
  const pts = Array.isArray(o.points) ? o.points : [];
  const last = pts[pts.length-1] || [0,0];
  if (t === 'highlight') return '<rect x="'+Math.min(0,last[0])+'" y="'+Math.min(0,last[1])+'" width="'+Math.abs(last[0])+'" height="'+Math.abs(last[1])+'" rx="8" fill="'+color+'" fill-opacity=".18" stroke="'+color+'" stroke-width="4"/>';
  if (['skate','pass','shot'].includes(t)) {
    const points = pts.map(p => Number(p[0])+','+Number(p[1])).join(' ');
    return '<polyline points="'+points+'" fill="none" stroke="'+color+'" stroke-width="'+(t==='shot'?7:5)+'" stroke-linecap="round" stroke-linejoin="round" '+(t==='pass'?'stroke-dasharray="13 9"':'')+' marker-end="url(#rink-arrow)"/>';
  }
  return '';
}
export function rinkSvg(diagram, selected = '', interactive = false) {
  const width = widths[diagram.surface] || widths.full;
  const shapes = (diagram.shapes || []).map(o => {
    const transform = 'translate('+Number(o.x)+' '+Number(o.y)+') rotate('+Number(o.rotation||0)+') scale('+Number(o.scale||1)+')';
    return '<g '+(interactive?'data-shape="'+escape(o.id)+'"':'')+' transform="'+transform+'">'+shapeMarkup(o)+
      (selected===o.id?'<circle r="29" fill="none" stroke="#d49924" stroke-width="3" stroke-dasharray="5 4" pointer-events="none"/>':'')+'</g>';
  }).join('');
  return '<svg xmlns="'+ns+'" viewBox="0 0 '+width+' 600" role="img" aria-label="Hockey rink diagram" '+(interactive?'class="rink-canvas" tabindex="0"':'')+'>'+
    '<defs><marker id="rink-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>'+ice()+shapes+'</svg>';
}
export function mountRink(host, initial, onChange) {
  let diagram = copy(initial || {surface:'full',shapes:[]}), tool='select', selected='', color=colors[0];
  let undo=[], redo=[], gesture=null;
  const tools = [['select','Select'],['forward','Forward'],['defence','Defence'],['goalie','Goalie'],['coach','Coach'],['cone','Cone'],['puck','Puck'],['net','Net'],['text','Text'],['skate','Skate path'],['pass','Pass'],['shot','Shot'],['highlight','Highlight']];
  host.innerHTML = '<div class="rink-tools" aria-label="Drawing tools">'+tools.map(([id,label])=>'<button type="button" data-tool="'+id+'">'+label+'</button>').join('')+'</div>'+
    '<div class="rink-toolbar"><label>Surface <select data-surface><option value="full">Full rink</option><option value="half">Half rink</option><option value="zone">Zone</option></select></label>'+
    '<label>Color <select data-color>'+colors.map((c,i)=>'<option value="'+c+'">'+['Navy','Red','Blue','Green','Gold','Black'][i]+'</option>').join('')+'</select></label>'+
    '<button type="button" data-undo>Undo</button><button type="button" data-redo>Redo</button></div>'+
    '<p class="rink-help" data-rink-help></p><div class="rink-surface" data-surface-host></div>'+
    '<div class="rink-inspector" data-inspector hidden><label>Rotation <input type="number" data-rotation min="-360" max="360" step="15"></label>'+
    '<label>Size <input type="number" data-scale min="0.4" max="3" step="0.1"></label>'+
    '<label data-text-label>Text <input data-shape-text maxlength="60"></label><button type="button" data-remove>Remove selected</button></div>';
  const surface = host.querySelector('[data-surface-host]');
  const inspector = host.querySelector('[data-inspector]');
  const get = id => diagram.shapes.find(o=>o.id===id);
  const snapshot = () => { undo.push(copy(diagram)); if (undo.length>100) undo.shift(); redo=[]; };
  function render() {
    surface.innerHTML = rinkSvg(diagram,selected,true);
    host.querySelector('[data-surface]').value=diagram.surface;
    host.querySelector('[data-color]').value=color;
    host.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tool===tool)));
    host.querySelector('[data-undo]').disabled=!undo.length;
    host.querySelector('[data-redo]').disabled=!redo.length;
    const o=get(selected);
    inspector.hidden=!o;
    if(o) {
      host.querySelector('[data-rotation]').value=o.rotation||0;
      host.querySelector('[data-scale]').value=o.scale||1;
      host.querySelector('[data-text-label]').hidden=o.type!=='text';
      host.querySelector('[data-shape-text]').value=o.text||'';
    }
    host.querySelector('[data-rink-help]').textContent=tool==='select'?'Select and drag an object to move it. Use the controls below to adjust it.':
      ['skate','pass','shot','highlight'].includes(tool)?'Drag on the rink to draw.':'Tap or click the rink to place the selected item.';
  }
  // Keep the SVG element itself stable during a pointer gesture.
  function paint() {
    const svg=surface.querySelector('svg');
    if(svg) {
      const parsed=new DOMParser().parseFromString(rinkSvg(diagram,selected,true),'image/svg+xml').documentElement;
      svg.innerHTML=parsed.innerHTML;
      svg.setAttribute('viewBox',parsed.getAttribute('viewBox'));
    }
  }
  function point(e) {
    const svg=surface.querySelector('svg');
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    return [clamp(p.x,0,widths[diagram.surface]||1000),clamp(p.y,0,600)];
  }
  host.addEventListener('click', e=>{
    const b=e.target.closest('button');
    if(!b) return;
    if(b.dataset.tool) {tool=b.dataset.tool; selected=''; render();}
    else if(b.hasAttribute('data-undo') && undo.length) {redo.push(copy(diagram));diagram=undo.pop();selected='';render();onChange(copy(diagram));}
    else if(b.hasAttribute('data-redo') && redo.length) {undo.push(copy(diagram));diagram=redo.pop();selected='';render();onChange(copy(diagram));}
    else if(b.hasAttribute('data-remove') && get(selected)) {snapshot();diagram.shapes=diagram.shapes.filter(o=>o.id!==selected);selected='';render();onChange(copy(diagram));}
  });
  host.addEventListener('change', e=>{
    const el=e.target, o=get(selected);
    if(el.matches('[data-surface]')) {
      snapshot();
      const ratio=widths[el.value]/widths[diagram.surface];
      diagram.shapes.forEach(s=>{s.x*=ratio; if(s.points) s.points=s.points.map(([x,y])=>[x*ratio,y]);});
      diagram.surface=el.value; render();onChange(copy(diagram));
    } else if(el.matches('[data-color]')) {
      color=el.value;
      if(o) {snapshot();o.color=color;render();onChange(copy(diagram));}
    } else if(o && el.matches('[data-rotation],[data-scale],[data-shape-text]')) {
      snapshot();
      if(el.matches('[data-rotation]')) o.rotation=clamp(Number(el.value)||0,-360,360);
      if(el.matches('[data-scale]')) o.scale=clamp(Number(el.value)||1,.4,3);
      if(el.matches('[data-shape-text]')) o.text=el.value.slice(0,60);
      render();onChange(copy(diagram));
    }
  });
  surface.addEventListener('pointerdown',e=>{
    if(gesture || e.button!==0) return;
    const [x,y]=point(e);
    if(tool==='select') {
      const id=e.target.closest('[data-shape]')?.dataset.shape;
      selected=id||'';
      if(!get(selected)) {render();return;}
      const o=get(selected);
      gesture={before:copy(diagram),x,y,ox:o.x,oy:o.y,move:true};
    } else {
      if(diagram.shapes.length>=250) return;
      const id=crypto.randomUUID();
      gesture={before:copy(diagram),x,y,move:false};
      diagram.shapes.push({id,type:tool,x,y,color,rotation:0,scale:1,text:tool==='text'?'Note':'',points:[[0,0],[0,0]]});
      selected=id;
    }
    e.preventDefault();surface.setPointerCapture(e.pointerId);paint();
  });
  surface.addEventListener('pointermove',e=>{
    if(!gesture) return;
    const [x,y]=point(e),o=get(selected);
    if(!o) return;
    if(gesture.move) {o.x=clamp(gesture.ox+x-gesture.x,0,widths[diagram.surface]);o.y=clamp(gesture.oy+y-gesture.y,0,600);}
    else if(tool==='skate') {
      if(o.points.length<200) o.points.push([x-o.x,y-o.y]);
    } else if(['pass','shot','highlight'].includes(tool)) o.points=[[0,0],[x-o.x,y-o.y]];
    paint();
  });
  function finish(cancel) {
    if(!gesture) return;
    const before=gesture.before;
    gesture=null;
    if(cancel) diagram=before;
    else if(JSON.stringify(before)!==JSON.stringify(diagram)) {
      undo.push(before);if(undo.length>100)undo.shift();redo=[];onChange(copy(diagram));
    }
    render();
  }
  surface.addEventListener('pointerup',()=>finish(false));
  surface.addEventListener('pointercancel',()=>finish(true));
  host.addEventListener('keydown',e=>{
    if(e.target.matches('input,select,textarea')) return;
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z') {
      e.preventDefault();host.querySelector(e.shiftKey?'[data-redo]':'[data-undo]').click();
    } else if((e.key==='Delete'||e.key==='Backspace') && get(selected)) {e.preventDefault();host.querySelector('[data-remove]').click();}
  });
  render();
  return { get:()=>copy(diagram) };
}
