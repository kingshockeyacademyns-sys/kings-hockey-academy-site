export function orientPlacement(item,rect,boundsFor) {
  const b=boundsFor(item.diagram),cx=b.x+b.width/2,cy=b.y+b.height/2;
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2,surface=item.diagram.surface;
  return {key:item.planKey,rect,flipX:['zone','zoneHalf','quarter','half','endCenterHalf'].includes(surface)&&((x<500)!==(cx<500)),
    flipY:['zoneHalf','quarter','centerHalf','endCenterHalf'].includes(surface)&&((y<250)!==(cy<250))};
}

// Each sheet has its own full rink coordinate space. Keep timeline order
// between sheets and let the existing arranger fit each set of stations.
export const STATIONS_PER_RINK = 6;
export function arrangeStationSheets(items,boundsFor) {
  const placements=[];
  for(let start=0;start<items.length;start+=STATIONS_PER_RINK) {
    const sheet=Math.floor(start/STATIONS_PER_RINK);
    placements.push(...arrangeRink(items.slice(start,start+STATIONS_PER_RINK),boundsFor)
      .map(p=>({...p,sheet})));
  }
  return placements;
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
