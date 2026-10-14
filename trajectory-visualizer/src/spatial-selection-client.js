import {effectiveAnalyticalSelection,normalizedSpatialSelection,spatialSelectionActive} from '../lib/spatial-selection.mjs';

export class SpatialSelectionClient{
 constructor(store){this.store=store;this.cache=new Map();}
 clear(){this.cache.clear();}
 async project(selection,targetLevel){
  if(!spatialSelectionActive(selection)||!targetLevel)return [];
  const normalized=normalizedSpatialSelection(selection.spatialLevel,selection.codes);
  if(normalized.spatialLevel===targetLevel)return normalized.codes;
  const id=this.store.state.currentTrajectory?.trajID,key=JSON.stringify([id,normalized,targetLevel]);
  if(!this.cache.has(key))this.cache.set(key,fetch(`/api/trajectory/${id}/spatial-selection/resolve`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...normalized,targetLevel})})
   .then(async response=>{const body=await response.json();if(!response.ok)throw new Error(body.error||response.statusText);return body.codes;})
   .catch(error=>{this.cache.delete(key);throw error;}));
  return this.cache.get(key);
 }
 async effective(visual,selection=this.store.state.crossFilters){
  return effectiveAnalyticalSelection({projectSelection:(source,target)=>this.project(source,target)},selection,visual?.spatialLevel,visual?.selectedMembers||[]);
 }
 async names(selection=this.store.state.crossFilters){
  if(!spatialSelectionActive(selection))return [];
  const id=this.store.state.currentTrajectory?.trajID,key=JSON.stringify([id,'names',selection]);
  if(!this.cache.has(key))this.cache.set(key,fetch(`/api/trajectory/${id}/spatial-selection/resolve`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...selection,targetLevel:selection.spatialLevel})})
   .then(async response=>{const body=await response.json();if(!response.ok)throw new Error(body.error||response.statusText);return body.members;})
   .catch(error=>{this.cache.delete(key);throw error;}));
  return this.cache.get(key);
 }
}
