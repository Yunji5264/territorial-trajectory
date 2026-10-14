const LOWER_THAN_DEPARTEMENT=new Set(['arrondissement_departemental','canton','commune','arrondissement_communal','iris','epci','ept','grand_quartier']);

export function normalizeScopeDisplayLevel(value='country'){
 const level=String(value??'country').trim().toLowerCase();
 return !level||level==='france'?'country':level;
}

export function scopeDisplayPlan(actualScopeLevel,supportedLevels=[]){
 const supported=new Set(supportedLevels);
 const canUse=level=>!supported.size||supported.has(level);
 let steps;
 if(actualScopeLevel==='country')steps=['country'];
 else if(actualScopeLevel==='region')steps=['country','region'];
 else if(actualScopeLevel==='departement')steps=['country','region','departement'];
 else if(LOWER_THAN_DEPARTEMENT.has(actualScopeLevel))steps=['country','region','departement',actualScopeLevel];
 else steps=['country',actualScopeLevel];
 steps=[...new Set(steps.filter(canUse))];
 if(!steps.length)steps=[actualScopeLevel];
 const defaultLevel=LOWER_THAN_DEPARTEMENT.has(actualScopeLevel)&&steps.includes('departement')?'departement':steps[0];
 return {steps,defaultIndex:Math.max(0,steps.indexOf(defaultLevel))};
}

export function createScopeDisplayState(actualScopeLevel,actualScopeMemberIds=[],supportedLevels=[]){
 const plan=scopeDisplayPlan(actualScopeLevel,supportedLevels);
 return {actualScopeLevel,actualScopeMemberIds:[...actualScopeMemberIds],steps:plan.steps,defaultIndex:plan.defaultIndex,displayIndex:plan.defaultIndex,displayScopeLevel:plan.steps[plan.defaultIndex]};
}

export function moveScopeDisplay(state,direction){
 const offset=direction==='in'?1:direction==='out'?-1:0;
 const displayIndex=Math.max(0,Math.min(state.steps.length-1,state.displayIndex+offset));
 return {...state,displayIndex,displayScopeLevel:state.steps[displayIndex]};
}

export function resetScopeDisplay(state){
 return {...state,displayIndex:state.defaultIndex,displayScopeLevel:state.steps[state.defaultIndex]};
}

export function scopeDisplayControls(state){
 return {canZoomOut:state.displayIndex>0,canZoomIn:state.displayIndex<state.steps.length-1,atDefault:state.displayIndex===state.defaultIndex};
}

export function validateScopeContext(context,expectedDisplayLevel=context?.displayScopeLevel){
 if(!context||context.type!=='ScopeContext')throw new Error('Invalid spatial context response');
 if(context.displayScopeLevel!==expectedDisplayLevel)throw new Error(`Spatial context returned ${context.displayScopeLevel||'no display level'} instead of ${expectedDisplayLevel}`);
 const layers=new Map((context.layers||[]).map(layer=>[layer.id,layer]));
 const regions=layers.get('regions')?.features||[],departements=layers.get('departements')?.features||[],scope=layers.get('scope')?.features||[];
 if(expectedDisplayLevel==='country'){
  if(regions.length<2)throw new Error('France context requires the Region topology collection');
  if(context.frame?.layer!=='regions'||!(context.frame?.codes?.length>1))throw new Error('France viewport must be framed by the Region topology collection');
  if(context.actualScopeLevel==='departement'&&!departements.length)throw new Error('France context for a Département scope requires the Département overlay');
 }
 const actualIds=new Set(context.actualScopeMemberIds||[]);
 if(actualIds.size&&!scope.some(feature=>actualIds.has(feature.properties?.code))&&!context.fallbackLevel)throw new Error('Spatial context does not contain the analytical scope geometry');
 return context;
}

export function franceContextCoordinate(longitude,latitude){
 const insets=[
  {test:(x,y)=>x<-50&&y<10,source:[-53.2,3.9],target:[-3.8,39.4],scale:.48},
  {test:(x,y)=>x<-59&&y<15.5,source:[-61,14.65],target:[-1.7,39.4],scale:1.35},
  {test:(x,y)=>x<-59&&y>=15.5&&y<17.5,source:[-61.55,16.2],target:[-.3,39.4],scale:1.15},
  {test:(x,y)=>x>50&&y<0,source:[55.53,-21.13],target:[2,39.4],scale:1.25},
  {test:(x,y)=>x>40&&x<50&&y<0,source:[45.16,-12.82],target:[3.8,39.4],scale:2},
  {test:(x,y)=>x<-54&&y>40,source:[-56.28,46.9],target:[5.4,39.4],scale:1.5},
  {test:(x,y)=>x<-60&&y>=17.5,source:[-62.95,18.02],target:[7,39.4],scale:2.2}
 ];
 const inset=insets.find(item=>item.test(longitude,latitude));
 return inset?[inset.target[0]+(longitude-inset.source[0])*inset.scale,inset.target[1]+(latitude-inset.source[1])*inset.scale]:[longitude,latitude];
}
