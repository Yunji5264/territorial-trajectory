// Pure dashboard state: visual configuration is local, playback and selections are shared.
export const SPATIAL_BRANCHES = [
 ['country','region','academie','departement','arrondissement_departemental','canton','commune','arrondissement_communal','iris'],
 ['country','epci','commune','arrondissement_communal','iris'],
];
export const DYNAMIC_PAGE_SIZE = 4;
export const SYNTHETIC_PAGE_SIZE = 6;
export const KPI_PAGE_SIZE = 6;

export function availableSpatialLevels(scopeLevel, finestLevel){
 const branch=SPATIAL_BRANCHES.find(items=>items.includes(scopeLevel)&&items.includes(finestLevel)&&items.indexOf(scopeLevel)<=items.indexOf(finestLevel));
 return branch ? branch.slice(branch.indexOf(scopeLevel),branch.indexOf(finestLevel)+1) : scopeLevel===finestLevel?[scopeLevel]:[];
}

// Populate a visual's level selector from trajectory metadata immediately. The
// indicator-view response subsequently narrows this list to levels supported by
// the rows that are actually available in the current state.
export function indicatorSpatialLevels(state,indicator){
 const scopeLevel=state?.scope?.spatialScope?.spatialScopeLevel;
 if(!scopeLevel||!indicator)return [];
 const contextual=indicator.evaluationMode==='contextual';
 const finestLevel=contextual?indicator.finestReachableSpatialLevel:
  indicator.granularity?.spatialGranularity||scopeLevel;
 let levels=availableSpatialLevels(scopeLevel,finestLevel);
 if(contextual&&indicator.availableSpatialLevels?.length){
  const supported=new Set(indicator.availableSpatialLevels);levels=levels.filter(level=>supported.has(level));
 }
 return levels;
}

// Temporal capabilities come from analytical metadata. Existing indicators
// expose their native grain; contextual indicators expose the common reachable
// levels resolved from all formula dependencies.
export function indicatorTemporalLevels(state,indicator){
 const scopeLevel=state?.scope?.temporalScope?.temporalScopeLevel;
 if(!indicator)return scopeLevel?[scopeLevel]:[];
 const declared=(indicator.availableTemporalLevels||[]).filter(Boolean);
 if(declared.length)return [...new Set(declared)];
 const native=indicator.finestReachableTemporalLevel||indicator.granularity?.temporalGranularity||scopeLevel;
 return native?[native]:[];
}

export function temporalLabel(state){
 const value=String(state.label??''),level=state.scope?.temporalScope?.temporalScopeLevel;
 if(level==='month'&&/^\d{4}-\d{2}$/.test(value)){
  const date=new Date(`${value}-01T00:00:00Z`);
  if(!Number.isNaN(date.valueOf()))return new Intl.DateTimeFormat('en-GB',{month:'short',year:'numeric',timeZone:'UTC'}).format(date);
 }
 if(level==='quarter'){
  const match=value.match(/^(\d{4})[- ]?Q([1-4])$/i)||value.match(/^Q([1-4])[- ]?(\d{4})$/i);
  if(match)return value.match(/^Q/i)?`Q${match[1]} ${match[2]}`:`Q${match[2]} ${match[1]}`;
 }
 return value;
}

export function getDynamicIndicatorIds(visuals=[],kpiIndicatorIds=[]){
 const ids=[];
 for(const visual of visuals){
  if(visual.indicatorId)ids.push(visual.indicatorId);
  if((visual.type?.startsWith('racingbarv3')||visual.type==='racingbar'||visual.type==='territorialvisual')&&visual.secondaryIndicatorId)ids.push(visual.secondaryIndicatorId);
 }
 ids.push(...kpiIndicatorIds.filter(Boolean));
 return [...new Set(ids)];
}

export function createDashboardState(){
 let nextId=1;
 const listeners=new Set();
 const state={currentTrajectory:null,currentStateIndex:0,currentTemporalContext:null,
  activeVisualizations:[],kpiVisualizations:[],selectedVisualId:null,kpiIndicatorIds:[],dynamicIndicators:[],crossFilters:{spatialLevel:null,codes:[]},selectedSpatialMembers:[],
  dynamicLayoutMode:'grid',dynamicFocusVisualIds:[],dynamicPage:0,kpiPage:0,syntheticLayoutMode:'grid',syntheticFocusVisualIds:[],syntheticPage:0};
 const allVisuals=()=>[...state.kpiVisualizations,...state.activeVisualizations];
 const normalizeLayout=(zone,validIds)=>{const modeKey=`${zone}LayoutMode`,focusKey=`${zone}FocusVisualIds`,pageKey=`${zone}Page`,valid=new Set(validIds);state[focusKey]=state[focusKey].filter(id=>valid.has(id)).slice(0,2);
  if(state[modeKey]==='compare'&&state[focusKey].length===1)state[modeKey]='focus';if(state[modeKey]!=='grid'&&!state[focusKey].length)state[modeKey]='grid';if(state[modeKey]==='focus'&&state[focusKey].length>1)state[focusKey]=state[focusKey].slice(0,1);
  const pageSize=zone==='dynamic'?DYNAMIC_PAGE_SIZE:SYNTHETIC_PAGE_SIZE,pages=Math.max(1,Math.ceil(validIds.length/pageSize));state[pageKey]=Math.max(0,Math.min(state[pageKey],pages-1));};
 const notify=()=>{state.kpiIndicatorIds=state.kpiVisualizations.map(visual=>visual.indicatorId).filter(Boolean);state.dynamicIndicators=getDynamicIndicatorIds(state.activeVisualizations,state.kpiIndicatorIds);normalizeLayout('dynamic',state.activeVisualizations.map(visual=>visual.id));normalizeLayout('synthetic',state.dynamicIndicators);state.kpiPage=Math.min(state.kpiPage,Math.max(0,Math.ceil(state.kpiVisualizations.length/KPI_PAGE_SIZE)-1));if(state.selectedVisualId&&!allVisuals().some(visual=>visual.id===state.selectedVisualId))state.selectedVisualId=allVisuals()[0]?.id||null;for(const listener of listeners)listener(state);};
 return {
  state,subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener);},
  load(trajectory){state.currentTrajectory=trajectory;state.currentStateIndex=0;state.currentTemporalContext=trajectory?.states?.[0]?.scope?.temporalScope||null;state.activeVisualizations=[];state.kpiVisualizations=[];state.selectedVisualId=null;state.kpiIndicatorIds=[];state.crossFilters={spatialLevel:null,codes:[]};state.selectedSpatialMembers=[];state.dynamicLayoutMode='grid';state.dynamicFocusVisualIds=[];state.dynamicPage=0;state.kpiPage=0;state.syntheticLayoutMode='grid';state.syntheticFocusVisualIds=[];state.syntheticPage=0;notify();},
  setState(index){if(!state.currentTrajectory?.states[index])return;state.currentStateIndex=index;state.currentTemporalContext=state.currentTrajectory.states[index].scope.temporalScope;notify();},
  add(config){const visual={id:`visual-${nextId++}`,zone:'full',type:'racingbarv2-2',indicatorId:null,secondaryIndicatorId:null,spatialLevel:null,temporalLevel:null,spatialAttribute:'name',selectedMembers:[],topN:10,selectionMode:'highlight',axisMode:'auto',...config};state.activeVisualizations.push(visual);state.selectedVisualId=visual.id;state.dynamicLayoutMode='grid';state.dynamicFocusVisualIds=[];state.dynamicPage=Math.floor((state.activeVisualizations.length-1)/DYNAMIC_PAGE_SIZE);notify();return visual;},
  addKpi(indicatorId){const visual={id:`kpi-${nextId++}`,zone:'kpi',type:'kpi',indicatorId,temporalLevel:null};state.kpiVisualizations.push(visual);state.selectedVisualId=visual.id;state.kpiPage=Math.floor((state.kpiVisualizations.length-1)/KPI_PAGE_SIZE);notify();return visual;},
  selectVisual(id){const visual=allVisuals().find(item=>item.id===id)||null;if(id!=null&&!visual)return;if(state.selectedVisualId===id)return visual;state.selectedVisualId=id;notify();return visual;},
  update(id,patch){const visual=allVisuals().find(v=>v.id===id);if(!visual)return;Object.assign(visual,patch);notify();return visual;},
  remove(id){const index=state.activeVisualizations.findIndex(v=>v.id===id);if(index<0)return;
   state.activeVisualizations.splice(index,1);
   if(state.selectedVisualId===id){const replacement=state.activeVisualizations[Math.max(0,index-1)]||state.activeVisualizations[index]||state.kpiVisualizations[0]||null;state.selectedVisualId=replacement?.id||null;}
   notify();},
  removeKpi(id){const index=state.kpiVisualizations.findIndex(visual=>visual.id===id);if(index<0)return;state.kpiVisualizations.splice(index,1);if(state.selectedVisualId===id)state.selectedVisualId=state.kpiVisualizations[Math.max(0,index-1)]?.id||state.activeVisualizations[0]?.id||null;notify();},
  setKpis(indicatorIds){const desired=[...new Set((indicatorIds||[]).filter(Boolean))],available=[...state.kpiVisualizations],next=[];for(const indicatorId of desired){const index=available.findIndex(visual=>visual.indicatorId===indicatorId);next.push(index>=0?available.splice(index,1)[0]:{id:`kpi-${nextId++}`,zone:'kpi',type:'kpi',indicatorId,temporalLevel:null});}state.kpiVisualizations=next;if(state.selectedVisualId&&available.some(visual=>visual.id===state.selectedVisualId))state.selectedVisualId=next[0]?.id||state.activeVisualizations[0]?.id||null;notify();},
  setLayout(zone,mode,focusIds=[]){if(!['dynamic','synthetic'].includes(zone)||!['grid','focus','compare'].includes(mode))return;const valid=zone==='dynamic'?state.activeVisualizations.map(visual=>visual.id):state.dynamicIndicators,requested=[...new Set(focusIds)].filter(id=>valid.includes(id)).slice(0,mode==='compare'?2:1);if(mode!=='grid'&&!requested.length)return;state[`${zone}LayoutMode`]=mode;state[`${zone}FocusVisualIds`]=mode==='grid'?[]:requested;notify();},
  setPage(zone,page){const key=zone==='kpi'?'kpiPage':`${zone}Page`;if(!(key in state))return;state[key]=Math.max(0,Number(page)||0);notify();},
  select(level,code){const current=state.crossFilters.spatialLevel===level?new Set(state.crossFilters.codes):new Set();current.has(code)?current.delete(code):current.add(code);state.crossFilters={spatialLevel:level,codes:[...current]};state.selectedSpatialMembers=[...current];notify();},
  clearSelection(){state.crossFilters={spatialLevel:null,codes:[]};state.selectedSpatialMembers=[];notify();},
 };
}
