// One pointer gesture commits one dashboard reorder. The marks inside a chart
// never initiate dragging; keyboard actions on the handle use the same state operation.
import {cardDropTarget} from '../lib/card-drop-target.mjs';
export function createReorderControls({card,host,zone,store,getId,selector,canDrag=()=>true}){
 const controls=document.createElement('span');controls.className='card-reorder-controls';
 const handle=document.createElement('button');handle.type='button';handle.className='card-drag-handle';handle.setAttribute('aria-label',zone==='kpi'?'Move KPI':'Move visualization');handle.title='Drag to reorder. When focused, use arrow keys to move.';
 handle.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight ArrowUp ArrowDown');
 handle.innerHTML='<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="5" cy="3" r="1.25"/><circle cx="11" cy="3" r="1.25"/><circle cx="5" cy="8" r="1.25"/><circle cx="11" cy="8" r="1.25"/><circle cx="5" cy="13" r="1.25"/><circle cx="11" cy="13" r="1.25"/></svg>';
 controls.addEventListener('focusin',event=>event.stopPropagation());
 handle.onclick=event=>{event.preventDefault();event.stopPropagation();};
 handle.ondragstart=event=>event.preventDefault();
 const clearTargets=()=>host.querySelectorAll('.card-drop-before,.card-drop-after').forEach(node=>node.classList.remove('card-drop-before','card-drop-after'));
 let drag=null;
 handle.onkeydown=event=>{
  const direction={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[event.key];
  if(!direction||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
  event.preventDefault();event.stopPropagation();if(drag||handle.disabled||!canDrag())return;
  const id=getId();if(!store.move(zone,id,direction))return;
  // KPI updates may replace their DOM nodes; return focus to the same stable ID.
  queueMicrotask(()=>[...host.querySelectorAll(selector)].find(node=>node.dataset.visualId===id)?.querySelector('.card-drag-handle')?.focus({preventScroll:true}));
 };
 const finish=commit=>{
  if(!drag)return;
  const completed=drag;drag=null;completed.events.abort();
  if(handle.hasPointerCapture(completed.pointerId))handle.releasePointerCapture(completed.pointerId);
  card.classList.remove('card-being-dragged');clearTargets();completed.preview?.remove();completed.marker?.remove();
  if(commit&&completed.target&&card.isConnected&&canDrag())store.reorder(zone,completed.id,completed.target.id,completed.target.after);
 };
 const update=event=>{
  if(!drag||event.pointerId!==drag.pointerId)return;
  if(!card.isConnected||!canDrag()){finish(false);return;}
  if(!drag.active&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5)return;
  if(!drag.active){
   drag.active=true;card.classList.add('card-being-dragged');
   drag.preview=document.createElement('div');drag.preview.className='card-drag-preview';drag.preview.setAttribute('aria-hidden','true');
   drag.preview.textContent=card.querySelector('#chart-title,.visual-instance-heading strong,.metric-label')?.textContent||'Move card';
   drag.marker=document.createElement('div');drag.marker.className='card-drop-indicator';drag.marker.setAttribute('aria-hidden','true');document.body.append(drag.preview,drag.marker);
  }
  drag.preview.style.transform=`translate(${event.clientX+14}px,${event.clientY+14}px)`;
  clearTargets();
  const nodes=[...host.querySelectorAll(selector)].filter(node=>!node.hidden);
  const cards=nodes.map(node=>{const b=node.getBoundingClientRect();return {id:node.dataset.visualId,left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};});
  const hit=document.elementFromPoint(event.clientX,event.clientY);
  drag.target=hit&&host.contains(hit)?cardDropTarget({x:event.clientX,y:event.clientY,bounds:host.getBoundingClientRect(),cards,sourceId:drag.id}):null;
  const target=drag.target;drag.marker.hidden=!target;
  if(!target)return;
  nodes.find(node=>node.dataset.visualId===target.id)?.classList.add(target.after?'card-drop-after':'card-drop-before');
  const b=target.bounds;
  Object.assign(drag.marker.style,target.horizontal?{left:`${(target.after?b.right:b.left)-2}px`,top:`${b.top}px`,width:'4px',height:`${b.height}px`}:{left:`${b.left}px`,top:`${(target.after?b.bottom:b.top)-2}px`,width:`${b.width}px`,height:'4px'});
 };
 handle.onpointerdown=event=>{
  if(event.button!==0||event.isPrimary===false||!canDrag())return;
  event.preventDefault();event.stopPropagation();finish(false);
  drag={id:getId(),pointerId:event.pointerId,x:event.clientX,y:event.clientY,target:null,active:false,events:new AbortController()};
  const options={signal:drag.events.signal,capture:true};
  document.addEventListener('pointermove',update,options);
  document.addEventListener('pointerup',e=>{if(e.pointerId===drag?.pointerId){update(e);finish(true);}},options);
  document.addEventListener('pointercancel',e=>{if(e.pointerId===drag?.pointerId)finish(false);},options);
  handle.addEventListener('lostpointercapture',()=>finish(false),options);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish(false);}},options);
  window.addEventListener('blur',()=>finish(false),options);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)finish(false);},options);
  handle.setPointerCapture(event.pointerId);
 };
 controls.append(handle);
 return {controls,destroy(){finish(false);},refresh(){const items=zone==='kpi'?store.state.kpiVisualizations:store.state.activeVisualizations,index=items.findIndex(item=>item.id===getId()),enabled=canDrag()&&index>=0;if(!enabled)finish(false);handle.disabled=!enabled||items.length<2;handle.setAttribute('aria-description',`Position ${index+1} of ${items.length}. Drag to reorder, or use arrow keys when focused. Left/up moves earlier; right/down moves later, including across pages.`);}};
}
