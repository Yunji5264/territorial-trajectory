// Pure dashboard state: visual configuration is local, playback and selections are shared.
import {code as canonicalCode} from './model.mjs';
import {validDashboardPresentation} from './dashboard-presentation.mjs';
export const SPATIAL_BRANCHES = [
 ['country','region','academie','departement','arrondissement_departemental','canton','commune','arrondissement_communal','iris'],
 ['country','epci','commune','arrondissement_communal','iris'],
];
export const DYNAMIC_PAGE_SIZE = 4;
export const SYNTHETIC_PAGE_SIZE = 6;
export const KPI_PAGE_SIZE = 6;
export const DASHBOARD_HISTORY_LIMIT = 100;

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
 // The KPI section precedes the full-visual workspace on the page.
 const ids=[...kpiIndicatorIds.filter(Boolean)];
 for(const visual of visuals){
  if(visual.indicatorId)ids.push(visual.indicatorId);
  if(visual.type?.startsWith('racingbarv3')&&visual.secondaryIndicatorId)ids.push(visual.secondaryIndicatorId);
 }
 return [...new Set(ids)];
}

export function createDashboardState(){
 let nextId=1;
 let past=[],future=[],recordingDepth=0,coalescedEdit=null,historySuspensions=0;
 const listeners=new Set();
 const state={currentTrajectory:null,currentStateIndex:0,currentTemporalContext:null,
  activeVisualizations:[],kpiVisualizations:[],selectedVisualId:null,kpiIndicatorIds:[],dynamicIndicators:[],crossFilters:{spatialLevel:null,codes:[]},
  dynamicLayoutMode:'grid',dynamicFocusVisualIds:[],dynamicPage:0,comparisonSelectionMode:false,compareAnchorVisualId:null,comparisonReturnLayout:null,kpiPage:0,syntheticLayoutMode:'grid',syntheticFocusVisualIds:[],syntheticPage:0,
  history:{canUndo:false,canRedo:false,undoLabel:null,redoLabel:null,undoCount:0,redoCount:0}};
 const snapshot=()=>{
  const prior=state.comparisonSelectionMode?state.comparisonReturnLayout:null;
  return {activeVisualizations:structuredClone(state.activeVisualizations),kpiVisualizations:structuredClone(state.kpiVisualizations),selectedVisualId:state.selectedVisualId,
   crossFilters:structuredClone(state.crossFilters),dynamicLayoutMode:prior?.mode||state.dynamicLayoutMode,dynamicFocusVisualIds:[...(prior?.focusIds||state.dynamicFocusVisualIds)],dynamicPage:prior?.page??state.dynamicPage,
   kpiPage:state.kpiPage,syntheticLayoutMode:state.syntheticLayoutMode,syntheticFocusVisualIds:[...state.syntheticFocusVisualIds],syntheticPage:state.syntheticPage};
 };
 const restore=entry=>{for(const [key,value] of Object.entries(entry))state[key]=structuredClone(value);state.comparisonSelectionMode=false;state.compareAnchorVisualId=null;state.comparisonReturnLayout=null;};
 const historyStatus=()=>{state.history={canUndo:past.length>0,canRedo:future.length>0,undoLabel:past.at(-1)?.label||null,redoLabel:future.at(-1)?.label||null,undoCount:past.length,redoCount:future.length};};
 const pushHistory=(before,label)=>{if(JSON.stringify(before)===JSON.stringify(snapshot()))return false;past.push({snapshot:before,label});if(past.length>DASHBOARD_HISTORY_LIMIT)past.shift();future=[];historyStatus();return true;};
 const allVisuals=()=>[...state.kpiVisualizations,...state.activeVisualizations];
 const normalizeLayout=(zone,validIds)=>{const modeKey=`${zone}LayoutMode`,focusKey=`${zone}FocusVisualIds`,pageKey=`${zone}Page`,valid=new Set(validIds);state[focusKey]=state[focusKey].filter(id=>valid.has(id)).slice(0,2);
  if(state[modeKey]==='compare'&&state[focusKey].length===1)state[modeKey]='focus';if(state[modeKey]!=='grid'&&!state[focusKey].length)state[modeKey]='grid';if(state[modeKey]==='focus'&&state[focusKey].length>1)state[focusKey]=state[focusKey].slice(0,1);
  const pageSize=zone==='dynamic'?DYNAMIC_PAGE_SIZE:SYNTHETIC_PAGE_SIZE,pages=Math.max(1,Math.ceil(validIds.length/pageSize));state[pageKey]=Math.max(0,Math.min(state[pageKey],pages-1));};
 const restoreComparison=()=>{const previous=state.comparisonReturnLayout;state.comparisonSelectionMode=false;state.compareAnchorVisualId=null;state.comparisonReturnLayout=null;if(previous){state.dynamicLayoutMode=previous.mode;state.dynamicFocusVisualIds=[...previous.focusIds];state.dynamicPage=previous.page;}};
 const notify=()=>{state.kpiIndicatorIds=state.kpiVisualizations.map(visual=>visual.indicatorId).filter(Boolean);state.dynamicIndicators=getDynamicIndicatorIds(state.activeVisualizations,state.kpiIndicatorIds);normalizeLayout('dynamic',state.activeVisualizations.map(visual=>visual.id));normalizeLayout('synthetic',state.dynamicIndicators);state.kpiPage=Math.min(state.kpiPage,Math.max(0,Math.ceil(state.kpiVisualizations.length/KPI_PAGE_SIZE)-1));if(state.selectedVisualId&&!allVisuals().some(visual=>visual.id===state.selectedVisualId))state.selectedVisualId=allVisuals()[0]?.id||null;if(recordingDepth)return;for(const listener of listeners)listener(state);};
 const api={
  state,subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener);},
  presentation(){return {version:1,trajectoryId:state.currentTrajectory?.trajID,activeVisualizations:structuredClone(state.activeVisualizations),kpiVisualizations:structuredClone(state.kpiVisualizations),selectedVisualId:state.selectedVisualId};},
  restorePresentation(value){
   if(!validDashboardPresentation(value,state.currentTrajectory?.trajID))return false;
   state.activeVisualizations=structuredClone(value.activeVisualizations);state.kpiVisualizations=structuredClone(value.kpiVisualizations);state.selectedVisualId=value.selectedVisualId;
   for(const item of allVisuals())nextId=Math.max(nextId,Number(item.id.split('-').at(-1))+1);
   state.dynamicPage=Math.max(0,Math.floor(state.activeVisualizations.findIndex(item=>item.id===state.selectedVisualId)/DYNAMIC_PAGE_SIZE));
   state.kpiPage=Math.max(0,Math.floor(state.kpiVisualizations.findIndex(item=>item.id===state.selectedVisualId)/KPI_PAGE_SIZE));
   notify();return true;
  },
  beginExportSession(){
   api.commitCoalescedEdit();const saved={...snapshot(),comparisonSelectionMode:state.comparisonSelectionMode,compareAnchorVisualId:state.compareAnchorVisualId,comparisonReturnLayout:structuredClone(state.comparisonReturnLayout)};
   const index=state.currentStateIndex;historySuspensions++;let restored=false;
   return {index,restore(){if(restored)return;restored=true;for(const [key,value] of Object.entries(saved))state[key]=structuredClone(value);historySuspensions--;notify();}};
  },
  load(trajectory){past=[];future=[];coalescedEdit=null;historyStatus();state.currentTrajectory=trajectory;state.currentStateIndex=0;state.currentTemporalContext=trajectory?.states?.[0]?.scope?.temporalScope||null;state.activeVisualizations=[];state.kpiVisualizations=[];state.selectedVisualId=null;state.kpiIndicatorIds=[];state.crossFilters={spatialLevel:null,codes:[]};state.dynamicLayoutMode='grid';state.dynamicFocusVisualIds=[];state.dynamicPage=0;state.comparisonSelectionMode=false;state.compareAnchorVisualId=null;state.comparisonReturnLayout=null;state.kpiPage=0;state.syntheticLayoutMode='grid';state.syntheticFocusVisualIds=[];state.syntheticPage=0;notify();},
  setState(index){if(!state.currentTrajectory?.states[index])return;state.currentStateIndex=index;state.currentTemporalContext=state.currentTrajectory.states[index].scope.temporalScope;notify();},
  add(config){if(state.comparisonSelectionMode)restoreComparison();const visual={id:`visual-${nextId++}`,zone:'full',type:'racingbarv2-2',indicatorId:null,secondaryIndicatorId:null,primaryLabelOverride:'',secondaryLabelOverride:'',spatialLevel:null,temporalLevel:null,spatialAttribute:'name',selectedMembers:[],topN:10,selectionMode:'highlight',axisMode:'auto',sortBy:'v1',...config};state.activeVisualizations.push(visual);state.selectedVisualId=visual.id;state.dynamicLayoutMode='grid';state.dynamicFocusVisualIds=[];state.dynamicPage=Math.floor((state.activeVisualizations.length-1)/DYNAMIC_PAGE_SIZE);notify();return visual;},
  addKpi(indicatorId){const visual={id:`kpi-${nextId++}`,zone:'kpi',type:'kpi',indicatorId,primaryLabelOverride:'',temporalLevel:null};state.kpiVisualizations.push(visual);state.selectedVisualId=visual.id;state.kpiPage=Math.floor((state.kpiVisualizations.length-1)/KPI_PAGE_SIZE);notify();return visual;},
  selectVisual(id){const visual=allVisuals().find(item=>item.id===id)||null;if(id!=null&&!visual)return;if(state.selectedVisualId===id)return visual;state.selectedVisualId=id;notify();return visual;},
  update(id,patch){const visual=allVisuals().find(v=>v.id===id);if(!visual)return;
   if('indicatorId' in patch&&patch.indicatorId!==visual.indicatorId)visual.primaryLabelOverride='';
   if('secondaryIndicatorId' in patch&&patch.secondaryIndicatorId!==visual.secondaryIndicatorId)visual.secondaryLabelOverride='';
   Object.assign(visual,patch);notify();return visual;},
  remove(id){const index=state.activeVisualizations.findIndex(v=>v.id===id);if(index<0)return;
   if(state.comparisonSelectionMode&&(state.compareAnchorVisualId===id||state.activeVisualizations.length<=2))restoreComparison();
   state.activeVisualizations.splice(index,1);
   if(state.selectedVisualId===id){const replacement=state.activeVisualizations[Math.max(0,index-1)]||state.activeVisualizations[index]||state.kpiVisualizations[0]||null;state.selectedVisualId=replacement?.id||null;}
   notify();},
  removeKpi(id){const index=state.kpiVisualizations.findIndex(visual=>visual.id===id);if(index<0)return;state.kpiVisualizations.splice(index,1);if(state.selectedVisualId===id)state.selectedVisualId=state.kpiVisualizations[Math.max(0,index-1)]?.id||state.activeVisualizations[0]?.id||null;notify();},
  reorder(zone,id,targetId,after=false,{reveal=false}={}){
   const items=zone==='dynamic'?state.activeVisualizations:zone==='kpi'?state.kpiVisualizations:null;
   if(!items||(zone==='dynamic'&&(state.dynamicLayoutMode!=='grid'||state.comparisonSelectionMode)))return false;
   const from=items.findIndex(item=>item.id===id),target=items.findIndex(item=>item.id===targetId);
   if(from<0||target<0||from===target)return false;
   const [visual]=items.splice(from,1);let insert=items.findIndex(item=>item.id===targetId)+(after?1:0);
   items.splice(insert,0,visual);
   if(items[from]===visual)return false;
   if(reveal)state[zone==='kpi'?'kpiPage':'dynamicPage']=Math.floor(insert/(zone==='kpi'?KPI_PAGE_SIZE:DYNAMIC_PAGE_SIZE));
   notify();return true;
  },
  move(zone,id,direction){
   const items=zone==='dynamic'?state.activeVisualizations:zone==='kpi'?state.kpiVisualizations:null;
   if(!items)return false;const index=items.findIndex(item=>item.id===id),target=index+direction;
   if(index<0||target<0||target>=items.length)return false;
   return api.reorder(zone,id,items[target].id,direction>0,{reveal:true});
  },
  setKpis(indicatorIds){const desired=[...new Set((indicatorIds||[]).filter(Boolean))],available=[...state.kpiVisualizations],next=[];for(const indicatorId of desired){const index=available.findIndex(visual=>visual.indicatorId===indicatorId);next.push(index>=0?available.splice(index,1)[0]:{id:`kpi-${nextId++}`,zone:'kpi',type:'kpi',indicatorId,primaryLabelOverride:'',temporalLevel:null});}state.kpiVisualizations=next;if(state.selectedVisualId&&available.some(visual=>visual.id===state.selectedVisualId))state.selectedVisualId=next[0]?.id||state.activeVisualizations[0]?.id||null;notify();},
  setLayout(zone,mode,focusIds=[]){if(!['dynamic','synthetic'].includes(zone)||!['grid','focus','compare'].includes(mode))return;const valid=zone==='dynamic'?state.activeVisualizations.map(visual=>visual.id):state.dynamicIndicators,requested=[...new Set(focusIds)].filter(id=>valid.includes(id)).slice(0,mode==='compare'?2:1);if(mode!=='grid'&&!requested.length)return;if(zone==='dynamic'){state.comparisonSelectionMode=false;state.compareAnchorVisualId=null;state.comparisonReturnLayout=null;}state[`${zone}LayoutMode`]=mode;state[`${zone}FocusVisualIds`]=mode==='grid'?[]:requested;notify();},
  beginComparison(id){const index=state.activeVisualizations.findIndex(visual=>visual.id===id);if(index<0||state.activeVisualizations.length<2)return false;
   if(!state.comparisonSelectionMode)state.comparisonReturnLayout={mode:state.dynamicLayoutMode,focusIds:[...state.dynamicFocusVisualIds],page:state.dynamicPage};
   state.comparisonSelectionMode=true;state.compareAnchorVisualId=id;state.dynamicLayoutMode='grid';state.dynamicFocusVisualIds=[];state.dynamicPage=Math.floor(index/DYNAMIC_PAGE_SIZE);notify();return true;},
  chooseComparisonPartner(id){if(!state.comparisonSelectionMode||id===state.compareAnchorVisualId||!state.activeVisualizations.some(visual=>visual.id===id))return false;
   const anchor=state.compareAnchorVisualId;state.comparisonSelectionMode=false;state.compareAnchorVisualId=null;state.comparisonReturnLayout=null;state.dynamicLayoutMode='compare';state.dynamicFocusVisualIds=[anchor,id];notify();return true;},
  cancelComparison(){if(!state.comparisonSelectionMode)return false;restoreComparison();notify();return true;},
  setPage(zone,page){const key=zone==='kpi'?'kpiPage':`${zone}Page`;if(!(key in state))return;state[key]=Math.max(0,Number(page)||0);notify();},
  select(level,memberId){const spatialLevel=String(level||'').toLowerCase(),canonical=canonicalCode(memberId,spatialLevel);if(!spatialLevel||!canonical)return;
   const same=state.crossFilters.spatialLevel===spatialLevel&&state.crossFilters.codes.includes(canonical);
   state.crossFilters=same?{spatialLevel:null,codes:[]}:{spatialLevel,codes:[canonical]};notify();},
  clearSelection(){state.crossFilters={spatialLevel:null,codes:[]};notify();},
  resetHistory(){past=[];future=[];coalescedEdit=null;historyStatus();notify();},
  beginCoalescedEdit(key){if(coalescedEdit?.key===key)return;api.commitCoalescedEdit();coalescedEdit={key,before:snapshot()};},
  commitCoalescedEdit(label='Rename indicator'){if(!coalescedEdit)return false;const before=coalescedEdit.before;coalescedEdit=null;const changed=pushHistory(before,label);if(changed)notify();return changed;},
  undo(){api.commitCoalescedEdit();if(!past.length)return false;const entry=past.pop();future.push({snapshot:snapshot(),label:entry.label});restore(entry.snapshot);historyStatus();notify();return true;},
  redo(){api.commitCoalescedEdit();if(!future.length)return false;const entry=future.pop();past.push({snapshot:snapshot(),label:entry.label});restore(entry.snapshot);historyStatus();notify();return true;},
 };
 const labels={add:'Add visualization',addKpi:'Add KPI',remove:'Remove visualization',removeKpi:'Remove KPI',setKpis:'Change KPIs',chooseComparisonPartner:'Compare visualizations',select:'Select spatial member',clearSelection:'Clear selection',reorder:'Reorder visualizations'};
 const updateLabel=patch=>('primaryLabelOverride' in patch||'secondaryLabelOverride' in patch)?'Rename indicator':('indicatorId' in patch||'secondaryIndicatorId' in patch)?'Change indicator':('type' in patch)?'Change visualization type':('spatialLevel' in patch)?'Change spatial level':('temporalLevel' in patch)?'Change temporal level':('spatialAttribute' in patch)?'Change dimension attribute':('selectedMembers' in patch)?'Change spatial members':('topN' in patch)?'Change Top N':'Change visualization settings';
 for(const name of ['add','addKpi','remove','removeKpi','setKpis','update','setLayout','chooseComparisonPartner','select','clearSelection','reorder']){
  const original=api[name];api[name]=(...args)=>{
   if(historySuspensions||(name==='update'&&args[2]?.record===false))return original(...args);
   api.commitCoalescedEdit();const before=snapshot();recordingDepth++;
   let result;try{result=original(...args);}finally{recordingDepth--;}
   const label=name==='update'?updateLabel(args[1]||{}):name==='setLayout'?`${args[1]==='focus'?'Focus':args[1]==='compare'?'Compare':'Grid'} ${args[0]} visualizations`:name==='reorder'&&args[0]==='kpi'?'Reorder KPI cards':labels[name];
   pushHistory(before,label);notify();return result;
  };
 }
 return api;
}
