export function orientPlacement(item,rect,boundsFor) {
  const b=boundsFor(item.diagram),cx=b.x+b.width/2,cy=b.y+b.height/2;
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2,surface=item.diagram.surface;
  return {key:item.planKey,rect,flipX:['zone','zoneHalf','quarter','half','endCenterHalf'].includes(surface)&&((x<500)!==(cx<500)),
    flipY:['zoneHalf','quarter','centerHalf','endCenterHalf'].includes(surface)&&((y<250)!==(cy<250))};
}

// Each sheet has its own full rink coordinate space. Keep timeline order
// between sheets and let the existing arranger fit each set of stations.
export const STATIONS_PER_RINK = 6;
const near=(a,b)=>Math.abs(a-b)<0.01;
export function stationCandidates(item,boundsFor) {
  const b=boundsFor(item.diagram),surface=item.diagram.surface;
  const flipX=['zone','zoneHalf','quarter','half','endCenterHalf'].includes(surface);
  const flipY=['zoneHalf','quarter','centerHalf','endCenterHalf'].includes(surface)||b.height<500;
  const candidates=[];
  for(const xFlip of (flipX?[false,true]:[false])) for(const yFlip of (flipY?[false,true]:[false])) {
    const rect={x:xFlip?1000-b.x-b.width:b.x,y:yFlip?500-b.y-b.height:b.y,width:b.width,height:b.height};
    if(rect.x<0||rect.y<0||rect.x+rect.width>1000||rect.y+rect.height>500)continue;
    if(!candidates.some(c=>near(c.rect.x,rect.x)&&near(c.rect.y,rect.y)))
      candidates.push({key:item.planKey,rect,flipX:xFlip,flipY:yFlip});
  }
  return candidates;
}
function overlaps(a,b) {
  return a.x<b.x+b.width-.01&&a.x+a.width>b.x+.01&&
    a.y<b.y+b.height-.01&&a.y+a.height>b.y+.01;
}
// Search the original rink position and its legal reflections. Keeping the
// source dimensions preserves goal lines, circles and corner references.
function fitStations(items,boundsFor) {
  const choices=items.map(item=>stationCandidates(item,boundsFor));
  const order=items.map((_,i)=>i).sort((a,b)=>choices[a].length-choices[b].length||a-b);
  const placed=[];
  function visit(index) {
    if(index===order.length)return true;
    for(const candidate of choices[order[index]]) {
      if(placed.some(p=>overlaps(p.rect,candidate.rect)))continue;
      placed.push(candidate);
      if(visit(index+1))return true;
      placed.pop();
    }
    return false;
  }
  if(!visit(0))return null;
  return items.map(item=>placed.find(p=>p.key===item.planKey));
}
export function arrangeStationSheets(items,boundsFor) {
  const rawBounds=boundsFor,boundsCache=new WeakMap();
  boundsFor=diagram=>{
    if(!boundsCache.has(diagram))boundsCache.set(diagram,rawBounds(diagram));
    return boundsCache.get(diagram);
  };
  const index=new Map(items.map((item,i)=>[item.planKey,i])),cache=new Map();
  const ordered=group=>[...group].sort((a,b)=>index.get(a.planKey)-index.get(b.planKey));
  function fit(group) {
    if(group.length>STATIONS_PER_RINK)return null;
    const sorted=ordered(group),key=sorted.map(s=>index.get(s.planKey)).join(',');
    if(!cache.has(key))cache.set(key,fitStations(sorted,boundsFor));
    return cache.get(key);
  }
  function pack(order) {
    const sheets=[];
    for(const item of order) {
      const sheet=sheets.find(s=>fit([...s,item]));
      if(sheet)sheet.push(item);else sheets.push([item]);
    }
    return sheets;
  }
  const score=sheets=>[sheets.length,sheets.filter(s=>s.length===1).length,
    sheets.reduce((n,s)=>n+s.length*s.length,0)];
  function better(a,b) {
    const x=score(a),y=score(b);
    return x[0]!==y[0]?x[0]<y[0]:x[1]!==y[1]?x[1]<y[1]:x[2]<y[2];
  }
  const constrained=(a,b)=>stationCandidates(a,boundsFor).length-stationCandidates(b,boundsFor).length||
    boundsFor(b.diagram).width*boundsFor(b.diagram).height-boundsFor(a.diagram).width*boundsFor(a.diagram).height||
    index.get(a.planKey)-index.get(b.planKey);
  const orders=[items,[...items].reverse(),[...items].sort(constrained),
    [...items].sort((a,b)=>boundsFor(b.diagram).width*boundsFor(b.diagram).height-boundsFor(a.diagram).width*boundsFor(a.diagram).height)];
  let sheets=pack(orders[0]);
  for(const order of orders.slice(1)) {const candidate=pack(order);if(better(candidate,sheets))sheets=candidate;}
  // Repartition pairs containing a single drill. This can move an earlier
  // station to another sheet when the first pass left compatible space unused.
  let improved=true;
  while(improved) {
    improved=false;
    outer:for(let i=0;i<sheets.length;i++)for(let j=i+1;j<sheets.length;j++) {
      if(sheets[i].length!==1&&sheets[j].length!==1)continue;
      const union=ordered([...sheets[i],...sheets[j]]);
      for(let mask=1;mask<(1<<union.length);mask++) {
        if(!(mask&1))continue;
        const a=union.filter((_,k)=>mask&(1<<k)),b=union.filter((_,k)=>!(mask&(1<<k)));
        if(!fit(a)||(b.length&&!fit(b)))continue;
        const next=sheets.filter((_,k)=>k!==i&&k!==j).concat([a],b.length?[b]:[]);
        if(better(next,sheets)) {sheets=next;improved=true;break outer;}
      }
    }
  }
  sheets.sort((a,b)=>index.get(ordered(a)[0].planKey)-index.get(ordered(b)[0].planKey));
  return sheets.flatMap((sheet,i)=>(fit(sheet)||[]).map(p=>({...p,sheet:i})));
}

// Suggest a non-overlapping rectangular station for every timeline drill.
// Coordinates use the same 1000 × 500 rink space as the diagram editor.
export function arrangeRink(items, boundsFor) {
  const sources=items.map((item,index)=>{
    const b=boundsFor(item.diagram);
    return {key:item.planKey,index,b,area:b.width*b.height,
      cx:b.x+b.width/2,cy:b.y+b.height/2,surface:item.diagram.surface};
  });
  const area=r=>r.width*r.height;
  const center=r=>[r.x+r.width/2,r.y+r.height/2];
  const sumArea=ss=>ss.reduce((n,s)=>n+s.area,0);
  function distance(s,r) {
    const [x,y]=center(r),dx=(x-s.cx)/1000,dy=(y-s.cy)/500;
    let best=dx*dx+dy*dy;
    if(['zone','zoneHalf','quarter','half','endCenterHalf'].includes(s.surface))
      best=Math.min(best,((x-(1000-s.cx))/1000)**2+dy*dy+.025);
    if(['zoneHalf','quarter','centerHalf','endCenterHalf'].includes(s.surface))
      best=Math.min(best,dx*dx+((y-(500-s.cy))/500)**2+.025);
    if(['zoneHalf','quarter','endCenterHalf'].includes(s.surface))
      best=Math.min(best,((x-(1000-s.cx))/1000)**2+((y-(500-s.cy))/500)**2+.05);
    return best;
  }
  function estimate(ss,r) {
    const scale=Math.sqrt(area(r)/sumArea(ss));
    let score=ss.length*.65*Math.log(Math.max(.001,scale))**2;
    if(ss.length===1) {
      const s=ss[0],aspect=Math.log((r.width/r.height)/(s.b.width/s.b.height));
      return score+.65*aspect*aspect+distance(s,r);
    }
    const aspect=r.width/r.height;
    const min=Math.min(...ss.map(s=>s.b.width/s.b.height))/ss.length;
    const max=Math.max(...ss.map(s=>s.b.width/s.b.height))*ss.length;
    if(aspect<min||aspect>max)score+=Math.log(aspect/(aspect<min?min:max))**2;
    // A source far outside this region will need to move or mirror.
    for(const s of ss) {
      const x=Math.max(r.x,Math.min(r.x+r.width,s.cx)),y=Math.max(r.y,Math.min(r.y+r.height,s.cy));
      score+=.35*distance(s,{x,y,width:0,height:0});
    }
    return score;
  }
  let nodes=0;
  function solve(ss,r) {
    if(ss.length===1)return {score:estimate(ss,r),parts:[{s:ss[0],rect:r}]};
    nodes++;
    const candidates=[];
    for(const axis of ['x','y']) {
      const horizontal=axis==='x',size=horizontal?r.width:r.height,start=horizontal?r.x:r.y;
      for(const tie of [1,-1]) {
        const sorted=[...ss].sort((a,b)=>horizontal?
          a.cx-b.cx||tie*(a.cy-b.cy)||a.index-b.index:
          a.cy-b.cy||tie*(a.cx-b.cx)||a.index-b.index);
        for(let k=1;k<sorted.length;k++) {
          const a=sorted.slice(0,k),b=sorted.slice(k);
          const ideal=start+size*sumArea(a)/sumArea(sorted);
          const cuts=new Set([Math.round(ideal),Math.round(start+size/2),
            ...(horizontal?[250,355,500,645,750]:[125,250,375])]);
          for(const cut of cuts) {
            const first=cut-start,second=size-first;
            if(first<25||second<25)continue;
            const ra=horizontal?{...r,width:first}:{...r,height:first};
            const rb=horizontal?{...r,x:cut,width:second}:{...r,y:cut,height:second};
            if(area(ra)<a.length*600||area(rb)<b.length*600)continue;
            const boundary=(horizontal?[355,645,500]:[250]).includes(cut)?-.035:0;
            candidates.push({a,b,ra,rb,rank:estimate(a,ra)+estimate(b,rb)+boundary,boundary});
          }
        }
      }
    }
    candidates.sort((a,b)=>a.rank-b.rank);
    // Explore a few promising partitions for small groups, keeping large plans fast.
    const breadth=nodes<500&&ss.length<=8?3:1;
    let best=null;
    for(const c of candidates.slice(0,breadth)) {
      const left=solve(c.a,c.ra),right=solve(c.b,c.rb);
      const score=left.score+right.score+c.boundary;
      if(!best||score<best.score)best={score,parts:[...left.parts,...right.parts]};
    }
    if(!best)throw new Error('This group is too large for the rink layout.');
    return best;
  }
  if(!sources.length)return [];
  // Keep whole end zones and center ice at their rink markings when possible.
  // The remaining drills are fitted into the open ice.
  function anchoredParts() {
    let intervals=[{x:0,width:1000}],remaining=[...sources],parts=[];
    const anchors=remaining.filter(s=>['zone','center'].includes(s.surface))
      .sort((a,b)=>(a.surface==='center'?-1:1)-(b.surface==='center'?-1:1)||a.index-b.index);
    for(const s of anchors) {
      const options=s.surface==='center'?[{x:355,width:290}]:
        s.cx<500?[{x:0,width:355},{x:645,width:355}]:[{x:645,width:355},{x:0,width:355}];
      for(const option of options) {
        const at=intervals.findIndex(r=>option.x>=r.x&&option.x+option.width<=r.x+r.width);
        if(at<0)continue;
        const old=intervals[at],end=old.x+old.width,oe=option.x+option.width;
        const pieces=[];
        if(option.x>old.x)pieces.push({x:old.x,width:option.x-old.x});
        if(oe<end)pieces.push({x:oe,width:end-oe});
        const next=[...intervals.slice(0,at),...pieces,...intervals.slice(at+1)];
        if(!next.length&&remaining.length>1)continue;
        intervals=next;remaining=remaining.filter(v=>v!==s);
        parts.push({s,rect:{...option,y:0,height:500}});break;
      }
    }
    if(!parts.length)return null;
    if(!remaining.length)return parts;
    const open=intervals.map(r=>({rect:{...r,y:0,height:500},items:[]}));
    const buckets=open.sort((a,b)=>Math.min(...remaining.map(s=>distance(s,a.rect)))-
      Math.min(...remaining.map(s=>distance(s,b.rect)))).slice(0,remaining.length);
    // Seed each open section, then balance the rest by its available area.
    for(const bucket of buckets) {
      const closest=[...remaining].sort((a,b)=>distance(a,bucket.rect)-distance(b,bucket.rect))[0];
      if(!closest)return null;
      bucket.items.push(closest);remaining=remaining.filter(s=>s!==closest);
    }
    for(const s of remaining) {
      const ranked=buckets.map(b=>({b,score:distance(s,b.rect)+
        .25*sumArea(b.items)/area(b.rect)})).sort((a,b)=>a.score-b.score);
      ranked[0].b.items.push(s);
    }
    for(const b of buckets)parts.push(...solve(b.items,b.rect).parts);
    return parts;
  }
  return (anchoredParts()||solve(sources,{x:0,y:0,width:1000,height:500}).parts).sort((a,b)=>a.s.index-b.s.index)
    .map(({s,rect})=>orientPlacement(items[s.index],rect,boundsFor));
}
