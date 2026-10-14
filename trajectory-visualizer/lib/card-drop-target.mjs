// Resolve a slot from visible bounds, including gutters, without changing state.
export function cardDropTarget({x,y,bounds,cards,sourceId}){
 if(x<bounds.left||x>bounds.right||y<bounds.top||y>bounds.bottom)return null;
 const visible=cards.filter(card=>card.width>0&&card.height>0);
 if(!visible.length)return null;
 const distance=card=>Math.max(card.top-y,0,y-card.bottom);
 const nearest=visible.reduce((a,b)=>distance(b)<distance(a)?b:a);
 const row=visible.filter(card=>Math.abs(card.top-nearest.top)<Math.min(card.height,nearest.height)/2).sort((a,b)=>a.left-b.left);
 const candidates=row.filter(card=>card.id!==sourceId);
 if(!candidates.length)return null;
 const horizontal=row.length>1;
 const target=candidates.find(card=>horizontal?x<=card.left+card.width/2:y<=card.top+card.height/2)||candidates.at(-1);
 const after=horizontal?x>target.left+target.width/2:y>target.top+target.height/2;
 return {id:target.id,after,horizontal,bounds:target};
}
