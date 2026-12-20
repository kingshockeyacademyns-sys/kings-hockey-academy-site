const escape = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function cardMarkup(card) {
  return '<section class="plan-print-card"><h3>'+escape(card.label)+' · '+escape(card.title)+
    (card.continued?' <small>(continued)</small>':'')+'</h3>'+
    (card.meta?'<p class="plan-print-meta">'+escape(card.meta)+'</p>':'')+
    card.parts.filter(p=>p.text).map(p=>'<div><h4>'+escape(p.label)+'</h4><p>'+escape(p.text)+'</p></div>').join('')+
    (card.writing?'<div class="plan-print-lines"><i></i><i></i><i></i></div>':'')+'</section>';
}
function splitCard(card,amount) {
  const before=[],after=[];let left=amount;
  for(const part of card.parts) {
    const take=Math.min(left,part.text.length);
    if(take)before.push({...part,text:part.text.slice(0,take)});
    if(take<part.text.length)after.push({...part,text:part.text.slice(take)});
    left-=take;
  }
  return [{...card,parts:before,writing:false},{...card,parts:after,continued:true}];
}
function bodyMarkup(block,cards) {
  return '<div class="plan-print-body"><p class="plan-print-phase">'+escape(block.phase)+'</p>'+
    '<h2>'+escape(block.title)+'</h2><p class="plan-print-meta">'+escape(block.meta)+'</p>'+
    (block.diagram||'')+'<div class="plan-print-cards'+(cards.length>1?' columns':'')+'">'+cards.map(cardMarkup).join('')+'</div></div>';
}

// Measure with the same styles and dimensions used for printing. Every page
// contains its own header, diagram and footer, including text continuations.
export async function paginatePracticePrint(blocks,header,footer) {
  const measure=document.createElement('div');measure.className='plan-print-measure';
  const page=document.createElement('div');page.className='plan-print-page';
  measure.append(page);document.body.append(measure);
  const markup=(block,cards,index,total)=>'<div class="plan-print-page">'+header+
    '<main class="plan-print-content">'+bodyMarkup(block,cards)+'</main>'+
    footer.replace('</footer>','<span class="plan-print-page-number">Page '+index+' of '+total+'</span></footer>')+'</div>';
  function fits(block,cards) {
    page.innerHTML=header+'<main class="plan-print-content">'+bodyMarkup(block,cards)+'</main>'+
      footer.replace('</footer>','<span class="plan-print-page-number">Page 999 of 999</span></footer>');
    const content=page.querySelector('.plan-print-content');
    return content.firstElementChild.getBoundingClientRect().height<=content.getBoundingClientRect().height+0.5;
  }
  try {
    await document.fonts?.ready;
    page.innerHTML=header;
    await Promise.all([...page.querySelectorAll('img')].map(img=>img.decode().catch(()=>{})));
    const pages=[];
    for(const block of blocks) {
      let cards=[],pending=[...block.cards],current=block,firstPage=null;
      const flush=()=>{
        if(!cards.length)return;
        pages.push({block:current,cards});cards=[];
        if(firstPage===null) {
          firstPage=pages.length;
          current={...block,diagram:'',meta:[block.meta,block.diagram?'Notes continued · Rink on page '+firstPage:'Notes continued'].filter(Boolean).join(' · ')};
        }
      };
      while(pending.length) {
        const card=pending[0];
        if(fits(current,[...cards,card])) {cards.push(card);pending.shift();continue;}
        if(cards.length) {flush();continue;}
        // A single station can be longer than a page. Split its text while
        // keeping its heading and the rink visible on every continuation.
        const length=card.parts.reduce((n,p)=>n+p.text.length,0);
        let low=1,high=length,best=0;
        while(low<=high) {
          const mid=Math.floor((low+high)/2),[part]=splitCard(card,mid);
          if(fits(current,[part])) {best=mid;low=mid+1;}else high=mid-1;
        }
        if(!best) { // Defensive fallback for an unusually large heading.
          cards.push(card);pending.shift();flush();continue;
        }
        const sample=card.parts.map(p=>p.text).join('');
        const boundary=sample.slice(0,best).search(/\s+\S*$/);
        if(boundary>best*.8)best=boundary+1;
        const [part,rest]=splitCard(card,best);
        cards.push(part);flush();
        if(rest.parts.length)pending[0]=rest;else pending.shift();
      }
      if(!block.cards.length)pages.push({block,cards:[]});
      flush();
    }
    return pages.map(({block,cards},i)=>markup(block,cards,i+1,pages.length)).join('');
  } finally {measure.remove();}
}
