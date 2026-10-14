const key=trajectoryId=>`territorial-trajectory:dashboard:v1:${encodeURIComponent(trajectoryId)}`;

// Only local visual configuration is stored here, never analytical observations,
// calculated-indicator definitions, map geometry, or Undo/Redo history.
export function readDashboardPresentation(trajectoryId,storage){
 try{return JSON.parse((storage||globalThis.localStorage).getItem(key(trajectoryId))||'null');}catch{return null;}
}
export function writeDashboardPresentation(presentation,storage){
 try{(storage||globalThis.localStorage).setItem(key(presentation.trajectoryId),JSON.stringify(presentation));return true;}catch{return false;}
}

export function validDashboardPresentation(value,trajectoryId){
 if(!value||value.version!==1||value.trajectoryId!==trajectoryId||!Array.isArray(value.activeVisualizations)||!Array.isArray(value.kpiVisualizations))return false;
 const visuals=value.activeVisualizations,kpis=value.kpiVisualizations,all=[...visuals,...kpis];
 const types=new Set(['racingbar','racingbarv1-1','racingbarv1-2','racingbarv2-1','racingbarv2-2','racingbarv3-1','racingbarv3-2','map','line','anneau','franceGeo','communeGeo','territorialvisual']);
 return all.every(item=>item&&/^(visual|kpi)-\d+$/.test(item.id)&&typeof item.indicatorId==='string')&&
  new Set(all.map(item=>item.id)).size===all.length&&visuals.every(item=>types.has(item.type))&&
  kpis.every(item=>item.type==='kpi')&&visuals.filter(item=>item.role==='main').length<=1;
}
