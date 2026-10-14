// A visual's data depends on its own configuration and compatible shared context.
// The selected editor and other visual configurations are intentionally excluded.
export function visualRenderKey(trajectoryId,stateIndex,temporalContext,visual,crossFilters){
 const analytical=visual.type==='line'?crossFilters:null;
 return JSON.stringify([trajectoryId,stateIndex,temporalContext,visual,analytical]);
}
