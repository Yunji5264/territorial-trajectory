import * as d3 from 'd3';
import {ScopeMap} from './scope-map.js';
import {indicatorGeometryKey,indicatorMapModel,validateIndicatorGeometry} from '../lib/indicator-map.mjs';
import {RenderCoordinator} from '../lib/render-coordinator.mjs';
import {DynamicVideoExporter,nextPaint} from './dynamic-video-export.js';
import {visuals} from './visuals.js';
import {Workbench} from './workbench.js';
import {dualAxes} from '../lib/axis.mjs';
import {createDashboardState,indicatorSpatialLevels,indicatorTemporalLevels,temporalLabel,DYNAMIC_PAGE_SIZE,SYNTHETIC_PAGE_SIZE,KPI_PAGE_SIZE} from '../lib/dashboard-model.mjs';
import {DashboardVisuals} from './dashboard-visuals.js';
import {updateDualSeriesLegend} from './dual-series-legend.js';
import {motionDuration} from './motion.js';
import {describeKpiChange} from '../lib/kpi-delta.mjs';
import {getVisualIndicatorLabel,getVisualIndicatorTitle,getSyntheticIndicatorLabel} from '../lib/indicator-label.mjs';
import {summarizeTrajectoryIndicator} from '../lib/trajectory-kpi.mjs';
import {comparisonKey,metricFromIndicatorView} from '../lib/model.mjs';
import {createScopeDisplayState,moveScopeDisplay,resetScopeDisplay,scopeDisplayControls,validateScopeContext} from '../lib/scope-context.mjs';
import {hasUsableValue,mergeDualSeries,sortDualSeries} from '../lib/dual-series.mjs';
import {defaultPrimaryIndicatorId} from '../lib/default-indicator.mjs';
import {spatialSelectionActive} from '../lib/spatial-selection.mjs';
import {getSpatialMemberColor} from '../lib/spatial-member-color.mjs';
import {SpatialSelectionClient} from './spatial-selection-client.js';
import {createReorderControls} from './card-reorder.js';
import {readDashboardPresentation,writeDashboardPresentation} from '../lib/dashboard-presentation.mjs';
import {deriveTrajectoryScopeSummary} from '../lib/trajectory-scope.mjs';

const $=selector=>document.querySelector(selector);
const text=(selector,value)=>{$(selector).textContent=value;};
const number=value=>value==null?'—':new Intl.NumberFormat('fr-FR',{maximumFractionDigits:Math.abs(value)<10?3:1}).format(value);
const element=(tag,content,cls)=>{const el=document.createElement(tag);if(content!=null)el.textContent=content;if(cls)el.className=cls;return el;};
const app={data:null,ready:false,index:0,primary:null,secondary:null,mainVisual:null,mainVisualId:null,synthetic:null,syntheticSeries:new Map(),syntheticRevision:0,selected:new Set(),selectionLevel:null,timer:null,chart:null,chartKey:null,revision:0,chartRenderRevision:0,kpiRenderRevision:0,scopeRenderRevision:0,scopeDisplay:null,mapCache:new Map(),measureCache:new Map(),indicatorViewCache:new Map()};
const dashboard=createDashboardState();
const kpiReorders=new Map();
let lastSavedPresentation='';
const renderCoordinator=new RenderCoordinator();
const spatialSelection=new SpatialSelectionClient(dashboard);
const scopeMap=new ScopeMap($('#scope-map'));
const getState=()=>app.data.states[app.index];
const getMetric=(id,index=app.index)=>app.data.states[index]?.metrics.find(m=>m.indicatorID===id);
const allMetrics=()=>[...new Map(app.data.states.flatMap(s=>s.metrics).map(m=>[m.indicatorID,m])).values()];
const selectedVisual=()=>[...dashboard.state.kpiVisualizations,...dashboard.state.activeVisualizations].find(visual=>visual.id===dashboard.state.selectedVisualId)||null;
const indicatorLabel=(visual,metric,secondary=false)=>getVisualIndicatorLabel(visual,secondary?'secondary':'primary',metric);
const syntheticLabel=metric=>getSyntheticIndicatorLabel([...dashboard.state.kpiVisualizations,...dashboard.state.activeVisualizations],metric);
function syncSyntheticChoices(){if(!app.data)return;const byId=new Map(allMetrics().map(metric=>[metric.indicatorID,metric])),metrics=dashboard.state.dynamicIndicators.map(id=>byId.get(id)).filter(Boolean);
 if(!dashboard.state.dynamicIndicators.includes(app.synthetic))app.synthetic=metrics[0]?.indicatorID||null;
 choices($('#synthetic-indicator'),metrics,app.synthetic);$('#synthetic-indicator').disabled=!metrics.length;
}
const percent=(a,b)=>b===0?null:(a-b)/Math.abs(b)*100;
const comparable=(a,b)=>a&&b&&a.comparisonKey===b.comparisonKey&&a.value!=null&&b.value!=null;
const json=async url=>{const res=await fetch(url);let body;try{body=await res.json();}catch{body={};}if(!res.ok)throw new Error(`${body.error||res.statusText} [${res.status} ${url}]`);return body;};
const post=async(url,body={})=>{const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await res.json();if(!res.ok)throw new Error(data.error||res.statusText);return data;};
const indicatorView=body=>{const key=JSON.stringify([app.data.trajID,body]);if(!app.indicatorViewCache.has(key))app.indicatorViewCache.set(key,post(`/api/trajectory/${app.data.trajID}/indicator-view`,body).catch(error=>{app.indicatorViewCache.delete(key);throw error;}));return app.indicatorViewCache.get(key);};
const isContextual=id=>allMetrics().find(m=>m.indicatorID===id)?.evaluationMode==='contextual';
async function ensureMeasure(id,index=app.index,scopeView=false,visual=app.mainVisual){
 if(!isContextual(id))return;
 const definition=allMetrics().find(m=>m.indicatorID===id),state=app.data.states[index];
 const view=scopeView?null:visual?.spatialLevel,timeView=scopeView?null:visual?.temporalLevel,spatialLevel=view&&definition.availableSpatialLevels?.includes(view)?view:
  definition.availableSpatialLevels?.includes(state.scope.spatialScope.spatialScopeLevel)?state.scope.spatialScope.spatialScopeLevel:definition.finestReachableSpatialLevel;
 const temporalLevel=timeView&&definition.availableTemporalLevels?.includes(timeView)?timeView:state.scope.temporalScope.temporalScopeLevel;
 const selectedCodes=[];
 const request={state:index,spatialLevel,temporalLevel,selectedCodes,selectionLevel:app.selectionLevel||spatialLevel};
 const key=JSON.stringify([id,request]);if(!app.measureCache.has(key))app.measureCache.set(key,post(`/api/trajectory/${app.data.trajID}/calculated-indicators/${id}/evaluate`,request));
 let result;try{result=await app.measureCache.get(key);}catch(e){app.measureCache.delete(key);throw e;}
 const metric=state.metrics.find(m=>m.indicatorID===id);if(!metric)return;
 const groups=result.groups.map(g=>({...g,name:temporalLevel!==state.scope.temporalScope.temporalScopeLevel?`${g.name} · ${g.temporalValue}`:g.name}));
 const values={value:result.value,groups,granularity:{spatialGranularity:result.spatialLevel,temporalGranularity:result.temporalLevel},aggregation:'contextual',warning:null,provenance:'Evaluated in current view context'};
 const evaluated={...metric,...values};evaluated.comparisonKey=comparisonKey({stateScope:state.scope},evaluated);
 if(!scopeView)Object.assign(metric,values,{comparisonKey:evaluated.comparisonKey});
 // Keep the legacy state cache warm, but return this request's own snapshot.
 // While a KPI awaits its preceding state, the main visual can evaluate the
 // same indicator at another grain and replace the cached comparison key.
 return evaluated;
}
async function evaluateIndicator(id,index=app.index,{scopeView=false,visual=app.mainVisual}={}){
 if(!id)return null;
 return isContextual(id)?await ensureMeasure(id,index,scopeView,visual):getMetric(id,index)||null;
}
async function contextualMetric(id,index=app.index,{visual=null,scopeView=false}={}){
 const selection=dashboard.state.crossFilters;
 if(!spatialSelectionActive(selection))return evaluateIndicator(id,index,{scopeView,visual});
 const state=app.data.states[index],base=state?.metrics.find(metric=>metric.indicatorID===id);
 if(!base)return null;
 const context=visual?.selectedMembers?.length?await spatialSelection.effective(visual,selection):{spatialLevel:selection.spatialLevel,codes:selection.codes,empty:false};
 if(context.empty)return {...base,value:null,groups:[],warning:'Spatial selection does not intersect this visual.'};
 try{
  const view=await indicatorView({state:index,indicatorId:id,spatialLevel:context.spatialLevel,temporalLevel:visual?.temporalLevel||state.scope.temporalScope.temporalScopeLevel,selectedCodes:context.codes});
  return metricFromIndicatorView(base,view,state.scope,{spatialScopeLevel:context.spatialLevel,spatialValue:context.codes});
 }catch(error){return {...base,value:null,groups:[],warning:`Selected context unavailable: ${error.message}`};}
}
async function renderSpatialSelectionContext(){
 const selection=dashboard.state.crossFilters,box=$('#spatial-selection-context'),label=$('#spatial-selection-label'),clear=$('#spatial-selection-clear');
 if(!spatialSelectionActive(selection)){box.hidden=true;return;}
 box.hidden=false;clear.disabled=false;label.textContent=`${selection.spatialLevel.toUpperCase()} · ${selection.codes.join(', ')}`;
 try{const members=await spatialSelection.names(selection);if(dashboard.state.crossFilters!==selection)return;
  label.textContent=`${selection.spatialLevel.toUpperCase()} · ${members.map(member=>member.name).join(', ')}`;
 }catch{/* Canonical codes remain visible if the name reference is unavailable. */}
}
function viewChoices(visual=selectedVisual()){const definition=allMetrics().find(m=>m.indicatorID===visual?.indicatorId),select=$('#view-level'),previous=visual?.spatialLevel||select.value,time=$('#view-time-level'),timePrevious=visual?.temporalLevel||time.value;select.replaceChildren();time.replaceChildren();
 const scope=getState().scope.spatialScope.spatialScopeLevel;
 const levels=indicatorSpatialLevels(getState(),definition);
 for(const level of levels)select.append(new Option(level.toUpperCase(),level));
 select.value=levels.includes(previous)?previous:levels.includes(scope)?scope:levels.at(-1)||'';
 if(visual&&select.value&&!levels.includes(visual.spatialLevel))visual.spatialLevel=select.value;
 const periods=indicatorTemporalLevels(getState(),definition);for(const period of periods)time.append(new Option(period.toUpperCase(),period));
 const scopePeriod=getState().scope.temporalScope.temporalScopeLevel;time.value=periods.includes(timePrevious)?timePrevious:periods.includes(scopePeriod)?scopePeriod:periods[0]||'';
 if(visual&&time.value&&!periods.includes(visual.temporalLevel))visual.temporalLevel=time.value;
}
function syncSelectedVisualSidebar(){if(!app.data)return;const visual=selectedVisual();
 $('.chart-panel').classList.toggle('selected-visual',visual?.id===app.mainVisual?.id);$('#view-member-list').replaceChildren();$('#view-members summary').textContent='Spatial members · all';
 for(const card of document.querySelectorAll('.metric-card[data-visual-id]'))card.classList.toggle('selected-visual',card.dataset.visualId===visual?.id);
 workbench.setSelectedVisual(visual);if(!visual)return;
 choices($('#primary'),allMetrics(),visual.indicatorId);choices($('#secondary'),allMetrics(),visual.secondaryIndicatorId,true);
 if(document.activeElement!==$('#primary-label-override'))$('#primary-label-override').value=visual.primaryLabelOverride||'';
 if(document.activeElement!==$('#secondary-label-override'))$('#secondary-label-override').value=visual.secondaryLabelOverride||'';
 $('#top-n').value=String(visual.topN||10);$('#selection-mode').value=visual.selectionMode||'highlight';$('#view-attribute').value=visual.spatialAttribute||'name';$('#axis-mode').value=visual.axisMode||'auto';text('#sort-dual',`Sort: Ind. ${(visual.sortBy||'v1')==='v1'?1:2}`);
 viewChoices(visual);workbench.setSelectedVisual(visual);workbench.renderFields();
}
function report(error){if(app.exporting)renderCoordinator.fail(error);console.error(error);text('#status',error.message);$('#status').classList.add('error');}
function stop(){clearInterval(app.timer);app.timer=null;const end=app.data&&app.index===app.data.states.length-1;text('#play',end?'\u21ba Replay':'\u25b6 Play');$('#play').setAttribute('aria-label',end?'Replay trajectory':'Play trajectory');}
function start(){if(app.timer)return;if(app.index===app.data.states.length-1)changeState(0).catch(report);text('#play','\u2161 Pause');$('#play').setAttribute('aria-label','Pause trajectory');app.timer=setInterval(()=>{if(app.index>=app.data.states.length-1){stop();return;}changeState(app.index+1).catch(report);},Number($('#speed').value));}
function choices(select,metrics,selected,allowNone=false){select.replaceChildren();if(allowNone)select.append(new Option('None',''));for(const m of metrics){const current=getMetric(m.indicatorID);select.append(new Option(m.name+(!current?' · outside current state':''),m.indicatorID));}select.value=selected||'';}
async function load(id){
  stop();app.ready=false;lastSavedPresentation='';text('#status',`Reading ${id} metadata and local Parquet tables…`);$('#status').classList.remove('error');spatialSelection.clear();
  const data=await json('/api/trajectory/'+encodeURIComponent(id));app.data=data;app.index=0;app.selected.clear();app.selectionLevel=null;app.measureCache.clear();app.indicatorViewCache.clear();
  visualBoard.reset();app.ready=false;app.mainVisual=null;app.mainVisualId=null;app.syntheticSeries.clear();++app.syntheticRevision;dashboard.load(data);$('.chart-panel').hidden=false;
  const metrics=allMetrics();app.primary=defaultPrimaryIndicatorId(metrics,data.trajID);
  const preferredSecondary=metrics.find(m=>m.name==='nombre_eleves_total')?.indicatorID;
  app.secondary=(preferredSecondary!==app.primary?preferredSecondary:null)||metrics.find(m=>m.indicatorID!==app.primary)?.indicatorID||'';app.synthetic=app.primary;
  const derived=metrics.find(m=>m.derived&&m.name.toLowerCase().includes('taux'))||metrics.find(m=>m.derived);
  dashboard.setKpis([app.primary,app.secondary,derived?.indicatorID]);
  app.mainVisual=dashboard.add({role:'main',type:'racingbarv2-2',indicatorId:app.primary,secondaryIndicatorId:app.secondary,topN:Number($('#top-n').value),selectionMode:$('#selection-mode').value});app.mainVisualId=app.mainVisual.id;
  dashboard.restorePresentation(readDashboardPresentation(data.trajID));
  if(app.mainVisual)$('.chart-panel').dataset.visualId=app.mainVisual.id;applyDynamicLayout();
  text('#type-badge',`${data.type==='natural'?'Natural':'Customized'} trajectory`);
  text('#axis-label',data.type==='natural'?'Timeline':'State sequence');$('#temporal-panel').hidden=data.type==='natural';
  text('#source-caption',`${data.source.metadata} · ${data.source.data}`);
  text('#status',data.warnings.length?data.warnings.join(' · '):`${data.trajID} loaded · ${data.states.length} ordered states · ${metrics.length} indicators`);
  syncSyntheticChoices();renderSummary();await changeState(0);app.ready=true;dashboard.resetHistory();
}
function renderSummary(){const box=$('#trajectory-summary');box.replaceChildren();const spatial=new Set(app.data.states.map(s=>JSON.stringify([s.scope.spatialScope.spatialScopeLevel,s.scope.spatialScope.spatialValue])));const themes=new Set(app.data.states.flatMap(s=>s.scope.themes.map(t=>typeof t==='string'?t:t.themeName)));
 for(const [value,label] of [[app.data.states.length,'ORDERED STATES'],[allMetrics().length,'INDICATORS'],[spatial.size,'SPATIAL CONTEXTS'],[themes.size,'THEMES']]){const item=element('div');item.append(element('strong',value),element('span',label));box.append(item);}
 const scope=deriveTrajectoryScopeSummary(app.data);for(const part of ['spatial','temporal','thematic'])text(`#trajectory-scope-${part}`,scope[part]);}
function dynamicElement(id){return id===app.mainVisual?.id?$('.chart-panel'):document.querySelector(`.visual-instance[data-visual-id="${CSS.escape(id)}"]`);}
function updatePager(selector,page,pages){const pager=$(selector);pager.hidden=pages<=1;pager.querySelector('span').textContent=`${page+1} / ${pages}`;pager.querySelector('[data-page-direction="previous"]').disabled=page===0;pager.querySelector('[data-page-direction="next"]').disabled=page===pages-1;}
function applyDynamicLayout(){if(!app.data)return;const state=dashboard.state,ids=state.activeVisualizations.map(visual=>visual.id),mode=state.dynamicLayoutMode,pages=Math.max(1,Math.ceil(ids.length/DYNAMIC_PAGE_SIZE)),page=Math.min(state.dynamicPage,pages-1),visible=mode==='grid'?ids.slice(page*DYNAMIC_PAGE_SIZE,page*DYNAMIC_PAGE_SIZE+DYNAMIC_PAGE_SIZE):state.dynamicFocusVisualIds,paginationActive=mode==='grid'&&ids.length>DYNAMIC_PAGE_SIZE;
 for(const [index,id] of ids.entries()){const node=dynamicElement(id);if(!node)continue;node.style.order=String(index);const anchor=state.comparisonSelectionMode&&id===state.compareAnchorVisualId;node.hidden=!visible.includes(id);node.classList.toggle('comparison-anchor',anchor);node.classList.toggle('comparison-candidate',state.comparisonSelectionMode&&!anchor);const action=node.querySelector('.compare-candidate-action');if(action)action.hidden=!state.comparisonSelectionMode||anchor;const label=node.querySelector('.compare-anchor-label');if(label)label.hidden=!anchor;const compare=node.querySelector('.compare-visual,#compare-main-visual');if(compare)compare.disabled=ids.length<2;}
 mainReorder?.refresh();
 const banner=$('#compare-selection-banner');banner.hidden=!state.comparisonSelectionMode;if(state.comparisonSelectionMode){const anchor=dynamicElement(state.compareAnchorVisualId),title=anchor?.querySelector('#chart-title,.visual-instance-heading strong')?.textContent||'the first visualization';$('#compare-selection-message').textContent=`Choose a second visualization to compare with ${title}. Use the card heading or “Compare with this” button; chart selections remain available.`;}
 const grid=$('#dynamic-visual-grid');grid.dataset.layoutMode=mode;grid.dataset.visibleCount=String(visible.length);$('#dynamic-workspace-heading').textContent=state.comparisonSelectionMode?'Choose comparison partner':mode==='grid'?'Grid':mode==='focus'?'Focused visualization':'Compare visualizations';$('#dynamic-back-grid').hidden=mode==='grid';$('#dynamic-workspace-empty').hidden=ids.length>0;updatePager('#dynamic-pagination',page,pages);$('#dynamic-pagination').hidden=mode!=='grid'||pages<=1;
 grid.dataset.paginationActive=String(paginationActive);grid.dataset.pageCapacity=paginationActive?String(DYNAMIC_PAGE_SIZE):'';grid.classList.remove('page-enter');requestAnimationFrame(()=>grid.classList.add('page-enter'));
 requestAnimationFrame(()=>{if(app.mainVisual&&visible.includes(app.mainVisual.id))renderChart().catch(report);});
}
function focusDynamic(id){dashboard.selectVisual(id);dashboard.setLayout('dynamic','focus',[id]);}
function compareDynamic(id){dashboard.beginComparison(id);}
function chooseDynamicComparisonPartner(id){dashboard.chooseComparisonPartner(id);}
function selectSynthetic(indicatorID){if(!dashboard.state.dynamicIndicators.includes(indicatorID))return;app.synthetic=indicatorID;$('#synthetic-indicator').value=indicatorID;workbench.setTarget('synthetic',false);for(const card of document.querySelectorAll('.synthetic-summary'))card.classList.toggle('selected-visual',card.dataset.indicatorId===indicatorID);renderSyntheticTable(app.syntheticSeries.get(indicatorID));}
function focusSynthetic(indicatorID){selectSynthetic(indicatorID);dashboard.setLayout('synthetic','focus',[indicatorID]);}
function compareSynthetic(indicatorID){const state=dashboard.state;let anchor=state.syntheticLayoutMode==='focus'?state.syntheticFocusVisualIds[0]:state.syntheticLayoutMode==='compare'?state.syntheticFocusVisualIds[0]:app.synthetic;if(!state.dynamicIndicators.includes(anchor)||anchor===indicatorID)anchor=state.dynamicIndicators.find(id=>id!==indicatorID);if(anchor)dashboard.setLayout('synthetic','compare',[anchor,indicatorID]);else focusSynthetic(indicatorID);}
function applySyntheticLayout(){const state=dashboard.state,ids=state.dynamicIndicators,mode=state.syntheticLayoutMode,pages=Math.max(1,Math.ceil(ids.length/SYNTHETIC_PAGE_SIZE)),page=Math.min(state.syntheticPage,pages-1),visible=mode==='grid'?ids.slice(page*SYNTHETIC_PAGE_SIZE,page*SYNTHETIC_PAGE_SIZE+SYNTHETIC_PAGE_SIZE):state.syntheticFocusVisualIds;for(const card of document.querySelectorAll('.synthetic-summary'))card.hidden=!visible.includes(card.dataset.indicatorId);const grid=$('#trend-chart');grid.dataset.layoutMode=mode;grid.dataset.visibleCount=String(visible.length);$('#synthetic-workspace-heading').textContent=mode==='grid'?'Global indicator summaries':mode==='focus'?'Focused trajectory summary':'Compare trajectory summaries';$('#synthetic-back-grid').hidden=mode==='grid';updatePager('#synthetic-pagination',page,pages);$('#synthetic-pagination').hidden=mode!=='grid'||pages<=1;}
function renderAxis(){const axis=$('#state-axis'),natural=app.data.type==='natural';axis.classList.toggle('temporal-slider',natural);axis.classList.toggle('state-steps',!natural);
 if(natural){
  if(!axis.querySelector('input')){axis.replaceChildren();const header=element('div',null,'temporal-slider-header'),level=element('span',null,'temporal-level'),current=element('strong',null,'temporal-current');header.append(level,current);
   const track=element('div',null,'temporal-track'),fill=element('div',null,'temporal-progress'),thumb=element('div',null,'temporal-thumb'),input=element('input');input.type='range';input.min='0';input.step='1';input.setAttribute('aria-label','Temporal playback position');
   input.onpointerdown=()=>{if(app.timer)stop();};input.oninput=()=>{stop();changeState(Number(input.value)).catch(report);};track.append(fill,thumb,input);axis.append(header,track);}
  const level=app.data.states[app.index].scope.temporalScope.temporalScopeLevel;const labels={year:'Ann\u00e9e',month:'Mois',quarter:'Trimestre',week:'Semaine',date:'Date'};
  axis.querySelector('.temporal-level').textContent=labels[level]||level;axis.querySelector('.temporal-current').textContent=temporalLabel(app.data.states[app.index]);
  const input=axis.querySelector('input'),position=app.data.states.length>1?app.index/(app.data.states.length-1)*100:0;input.max=String(app.data.states.length-1);input.value=String(app.index);input.setAttribute('aria-valuetext',temporalLabel(app.data.states[app.index]));
  axis.style.setProperty('--playback-position',position+'%');axis.style.setProperty('--playback-transition',`${motionDuration('playback',Number($('#speed').value)*.22)}ms`);
 }else{axis.replaceChildren();app.data.states.forEach((state,i)=>{const b=element('button','S'+(i+1),i===app.index?'active':'');b.setAttribute('aria-current',i===app.index?'step':'false');b.dataset.stateIndex=i;b.title=state.stateID+' / '+state.label;b.onclick=()=>{stop();changeState(i).catch(report);};axis.append(b);});}
 $('#previous').disabled=app.index===0;$('#next').disabled=app.index===app.data.states.length-1;if(!app.timer)stop();}
function renderThemes(tree){const target=$('#theme-tree');target.replaceChildren();const build=node=>{const li=element('li');const label=element('span',node.name,node.selected?'selected-theme':'');if(node.unresolved)label.title='Not found in reference framework';li.append(label);if(node.children.length){const ul=element('ul');node.children.forEach(c=>ul.append(build(c)));li.append(ul);}return li;};const ul=element('ul');tree.children.forEach(n=>ul.append(build(n)));target.append(ul);}
function syncScopeControls(){const model=app.scopeDisplay;if(!model)return;const controls=scopeDisplayControls(model);$('#scope-in').disabled=!controls.canZoomIn;$('#scope-out').disabled=!controls.canZoomOut;$('#scope-view-level').textContent=`View: ${model.displayScopeLevel==='country'?'France':model.displayScopeLevel}`;}
function renderScopeContext(index=app.index){return renderCoordinator.track(()=>renderScopeContextContent(index));}
async function renderScopeContextContent(index=app.index){const model=app.scopeDisplay;if(!model)return;const token=++app.scopeRenderRevision;syncScopeControls();text('#scope-map-status','Loading contextual boundaries…');
 const key=`scope-context:${app.data.trajID}:${index}:${model.displayScopeLevel}`;if(!app.mapCache.has(key))app.mapCache.set(key,json(`/api/trajectory/${app.data.trajID}/scope-context?state=${index}&display=${encodeURIComponent(model.displayScopeLevel)}`));
 try{const data=validateScopeContext(await app.mapCache.get(key),model.displayScopeLevel);if(token!==app.scopeRenderRevision||index!==app.index)return;scopeMap.setContext(data);const contextCount=data.layers?.filter(layer=>layer.id!=='scope').reduce((sum,layer)=>sum+(layer.features?.length||0),0)||0,scopeNames=data.layers?.find(layer=>layer.id==='scope')?.features?.map(feature=>feature.properties.name).filter(Boolean)||[];
  text('#scope-label',`${model.actualScopeLevel} · ${!data.fallbackLevel&&scopeNames.length?scopeNames.join(', '):model.actualScopeMemberIds.join(', ')}`);
  const contextLabel=`${model.displayScopeLevel==='country'?'France':model.displayScopeLevel} context · ${contextCount} surrounding boundaries`,hasGeometry=data.layers?.some(layer=>layer.features?.length);
  text('#scope-map-status',data.notice?`${data.notice} ${contextLabel}`:hasGeometry?contextLabel:'No reference boundary could be resolved for this context.');
 }catch(error){app.mapCache.delete(key);if(token!==app.scopeRenderRevision)return;console.error('Spatial context request failed',{url:`/api/trajectory/${app.data.trajID}/scope-context?state=${index}&display=${model.displayScopeLevel}`,error});scopeMap.setContext({type:'ScopeContext',actualScopeLevel:model.actualScopeLevel,actualScopeMemberIds:model.actualScopeMemberIds,displayScopeLevel:model.displayScopeLevel,layers:[],frame:{layer:model.displayScopeLevel==='country'?'regions':'scope',codes:[]}});text('#scope-map-status',`Context unavailable: ${error.message}`);}
}
function changeScopeDisplay(direction){if(!app.scopeDisplay)return;const next=moveScopeDisplay(app.scopeDisplay,direction);if(next.displayIndex===app.scopeDisplay.displayIndex)return;app.scopeDisplay=next;renderScopeContext().catch(report);}
function fitScopeDisplay(){if(!app.scopeDisplay)return;const next=resetScopeDisplay(app.scopeDisplay),changed=next.displayIndex!==app.scopeDisplay.displayIndex;app.scopeDisplay=next;syncScopeControls();if(changed)renderScopeContext().catch(report);else scopeMap.reset();}
async function changeState(index){
  if(index<0||index>=app.data.states.length)return;app.index=index;const state=getState();
  dashboard.setState(index);const revision=++app.revision;++app.chartRenderRevision;
  renderAxis();text('#indicator-count',`${state.metrics.length} associated indicators`);
  app.scopeDisplay=createScopeDisplayState(state.scope.spatialScope.spatialScopeLevel,state.scope.spatialScope.spatialValue);
  text('#scope-label',`${state.scope.spatialScope.spatialScopeLevel} · ${state.scope.spatialScope.spatialValue.join(', ')}`);text('#temporal-value',`${state.label} · ${state.scope.temporalScope.temporalScopeLevel}`);renderThemes(state.themeTree);
  workbench.update(allMetrics(),state,app.data.sources);syncSelectedVisualSidebar();
  try{await Promise.all([ensureMeasure(app.primary),ensureMeasure(app.secondary)]);if(revision!==app.revision)return;}catch(e){report(e);}
  renderKPIs().catch(report);refreshSyntheticForState();renderChart().catch(report);
  await renderScopeContext(index);if(revision!==app.revision)return;
}
function renderKPIs(){return renderCoordinator.track(renderKPIsContent);}
async function renderKPIsContent(){
 const token=++app.kpiRenderRevision,box=$('#kpis'),metrics=allMetrics(),all=dashboard.state.kpiVisualizations,pages=Math.max(1,Math.ceil(all.length/KPI_PAGE_SIZE)),page=Math.min(dashboard.state.kpiPage,pages-1),visuals=all.slice(page*KPI_PAGE_SIZE,page*KPI_PAGE_SIZE+KPI_PAGE_SIZE),pager=$('#kpi-pagination');
 pager.hidden=pages<=1;pager.querySelector('span').textContent=`${page+1} / ${pages}`;pager.querySelector('[data-page-direction="previous"]').disabled=page===0;pager.querySelector('[data-page-direction="next"]').disabled=page===pages-1;
 for(const reorder of kpiReorders.values())reorder.destroy();kpiReorders.clear();
 box.setAttribute('aria-busy','true');box.replaceChildren();
 const pending=visuals.map(async(visual,pageIndex)=>{const id=visual.indicatorId,index=page*6+pageIndex;
  const def=metrics.find(metric=>metric.indicatorID===id);if(!def)return;
  const displayLabel=indicatorLabel(visual,def),card=element('article',null,'metric-card');card.dataset.indicatorId=id;card.dataset.visualId=visual.id;card.tabIndex=0;card.setAttribute('role','group');card.setAttribute('aria-label',`KPI ${displayLabel}`);card.classList.toggle('selected-visual',visual.id===dashboard.state.selectedVisualId);card.onpointerdown=()=>dashboard.selectVisual(visual.id);card.onfocus=()=>dashboard.selectVisual(visual.id);
  const controls=element('div',null,'metric-card-controls'),indicatorLabelNode=element('strong',displayLabel,'metric-label');
  const reorder=createReorderControls({card,host:box,zone:'kpi',store:dashboard,getId:()=>visual.id,selector:'.metric-card'});reorder.refresh();
  kpiReorders.set(visual.id,reorder);
  const remove=element('button','×','remove-kpi');remove.type='button';remove.onpointerdown=event=>event.stopPropagation();remove.type='button';remove.setAttribute('aria-label',`Remove KPI ${displayLabel}`);remove.onclick=()=>{dashboard.removeKpi(visual.id);renderKPIs().catch(report);};
  const value=element('div','…','metric-value'),delta=element('div','Calculating in the current context…','metric-delta neutral');controls.append(indicatorLabelNode,reorder.controls,remove);card.append(controls,value,delta);box.append(card);
  const selection=dashboard.state.crossFilters;if(spatialSelectionActive(selection)){const context=element('div',`${selection.spatialLevel.toUpperCase()} · ${selection.codes.join(', ')}`,'small-note kpi-spatial-context');card.append(context);
   spatialSelection.names(selection).then(members=>{if(token===app.kpiRenderRevision&&card.isConnected)context.textContent=`${selection.spatialLevel.toUpperCase()} · ${members.map(member=>member.name).join(', ')}`;}).catch(()=>{});}
  let m,previous=null,error;try{
   m=await contextualMetric(id,app.index,{visual});
   if(app.index>0){try{previous=await contextualMetric(id,app.index-1,{visual});}catch{/* Missing preceding dependencies remain unavailable; they are never zero-filled. */}}
  }catch(reason){m=getMetric(id);error=reason.message;}
  if(token!==app.kpiRenderRevision||!card.isConnected)return;value.classList.add('value-updating');value.textContent=number(m?.value);requestAnimationFrame(()=>value.classList.remove('value-updating'));
  let label='Not associated with this state',deltaClass='neutral',direction='neutral';if(error)label=error;else if(m){if(m.value==null)label='No numeric value available';else{const change=describeKpiChange(m,previous);if(change.status==='comparable'||change.status==='zero-base'){const arrow=change.direction==='up'?'▲ ':change.direction==='down'?'▼ ':'',sign=change.absolute>0?'+':'',percentage=change.value==null?'percentage unavailable':`${change.value>0?'+':''}${change.value.toFixed(1)}%`;label=`${arrow}${sign}${number(change.absolute)} (${percentage}) vs preceding state`;deltaClass=change.className;direction=change.direction;}else label=app.index?'No comparable preceding state':'First state';}}
  delta.textContent=label;delta.className=`metric-delta ${deltaClass}`;delta.dataset.direction=direction;if(m?.warning){const warning=element('div',m.warning,'small-note');warning.style.color='#997241';card.append(warning);}
 });
 await Promise.all(pending);if(token===app.kpiRenderRevision)box.removeAttribute('aria-busy');
}
function selectCode(code){dashboard.select(app.mainVisual?.spatialLevel||getMetric(app.primary)?.groups?.[0]?.level||getState().scope.spatialScope.spatialScopeLevel,code);}
function renderMainMembers(groups){if(app.mainVisual?.id!==dashboard.state.selectedVisualId)return;const list=$('#view-member-list'),selected=new Set(app.mainVisual?.selectedMembers||[]);list.replaceChildren();
 for(const group of groups){const label=element('label'),input=element('input');input.type='checkbox';input.dataset.code=group.code;input.checked=selected.has(group.code);
  input.onchange=()=>{input.checked?selected.add(group.code):selected.delete(group.code);dashboard.update(app.mainVisual?.id,{selectedMembers:[...selected]});renderChart().catch(report);};
  label.append(input,element('span',group.name+' ('+group.code+')'));list.append(label);}
 $('#view-members summary').textContent=selected.size?'Spatial members · '+selected.size+' selected':'Spatial members · all';
}
function renderVisualMembers(visual,groups){if(!visual||visual.id===app.mainVisual?.id||visual.id!==dashboard.state.selectedVisualId)return;const list=$('#view-member-list'),selected=new Set(visual.selectedMembers||[]);list.replaceChildren();
 for(const group of groups){const label=element('label'),input=element('input');input.type='checkbox';input.dataset.code=group.code;input.checked=selected.has(group.code);
  input.onchange=()=>{input.checked?selected.add(group.code):selected.delete(group.code);dashboard.update(visual.id,{selectedMembers:[...selected]});};
  label.append(input,element('span',group.name+' ('+group.code+')'));list.append(label);}
 $('#view-members summary').textContent=selected.size?'Spatial members · '+selected.size+' selected':'Spatial members · all';
}
function clearChart(){d3.select('#main-chart').selectAll('*').interrupt();app.chart?.destroy?.();$('#main-chart').replaceChildren();app.chart=null;app.chartKey=null;}
function emptyChart(message){clearChart();const el=element('div',null,'empty-chart');el.append(element('strong','No comparable observations'),element('span',message));$('#main-chart').append(el);}
function emptyRanking(){clearChart();$('#main-chart').append(element('p','No observations in this state.','small-note visual-no-data'));}
async function renderMainTrend(renderToken){
 const visual=app.mainVisual,container=$('#main-chart'),width=container.clientWidth||600,height=container.clientHeight||300;
 const context=await spatialSelection.effective(visual),key=JSON.stringify([app.data.trajID,visual.indicatorId,context,visual.temporalLevel,width,height]);
 if(app.chartKey==='line'&&app.chart?.key===key){const current=app.chart.series[app.index],marker=app.chart.svg.select('.playback-marker');marker.style('display',current?.value==null?'none':null);if(current?.value!=null)marker.transition().duration(motionDuration('playback',Number($('#speed').value)*.22)).attr('cx',app.chart.x(current.index)).attr('cy',app.chart.y(current.value));return;}
 const series=await Promise.all(app.data.states.map(async(state,index)=>{if(context.empty)return {index,label:state.label,value:null};try{const result=await indicatorView({state:index,indicatorId:visual.indicatorId,spatialLevel:context.spatialLevel,temporalLevel:visual.temporalLevel,selectedCodes:context.codes});return {index,label:state.label,value:result.value};}catch{return {index,label:state.label,value:null};}}));
 if(renderToken!==app.chartRenderRevision)return;clearChart();app.chartKey='line';container.className='main-chart legacy-line';const svg=d3.select(container).append('svg').attr('viewBox',`0 0 ${width} ${height}`),x=d3.scalePoint().domain(series.map(row=>row.index)).range([58,width-22]).padding(.12),values=series.map(row=>row.value).filter(Number.isFinite),y=d3.scaleLinear().domain(values.length?d3.extent(values):[0,1]).nice().range([height-40,22]);
 svg.append('g').attr('class','trend-axis').attr('transform',`translate(0,${height-40})`).call(d3.axisBottom(x).tickFormat(index=>series[index].label));svg.append('g').attr('class','trend-axis').attr('transform','translate(58,0)').call(d3.axisLeft(y).ticks(5));svg.append('path').datum(series).attr('fill','none').attr('stroke','#397a62').attr('stroke-width',2.5).attr('d',d3.line().defined(row=>row.value!=null).x(row=>x(row.index)).y(row=>y(row.value)));svg.append('circle').attr('class','playback-marker').attr('r',8);app.chart={key,series,svg,x,y};await renderMainTrend(renderToken);
}
function renderChart(){return renderCoordinator.track(renderChartContent);}
async function renderChartContent(){
 if($('.chart-panel').hidden||!app.mainVisual)return;
 const renderToken=++app.chartRenderRevision;
 const projected=await spatialSelection.project(dashboard.state.crossFilters,app.mainVisual.spatialLevel);
 if(renderToken!==app.chartRenderRevision)return;app.selected=new Set(projected);
 await Promise.all([ensureMeasure(app.primary,app.index,false,app.mainVisual),ensureMeasure(app.secondary,app.index,false,app.mainVisual)]);
 if(renderToken!==app.chartRenderRevision)return;
 const state=getState(),kind=app.mainVisual.type,revision=app.revision,level=app.mainVisual.spatialLevel;
 let primary=getMetric(app.primary),secondary=getMetric(app.secondary);
 if(kind==='map'&&!primary){const definition=allMetrics().find(metric=>metric.indicatorID===app.primary);if(definition)primary={...definition,value:null,groups:[],granularity:{...definition.granularity,spatialGranularity:level||state.scope.spatialScope.spatialScopeLevel}};}
 if(getMetric(app.primary)&&primary&&level&&!isContextual(app.primary)&&primary.sourceCandidateId){
  const data=await indicatorView({state:app.index,indicatorId:app.primary,spatialLevel:level,temporalLevel:app.mainVisual.temporalLevel});
  if(revision!==app.revision||renderToken!==app.chartRenderRevision)return;
  if(app.mainVisual.id===dashboard.state.selectedVisualId){const select=$('#view-level');if([...select.options].map(option=>option.value).join('|')!==data.availableLevels.join('|')){
   select.replaceChildren(...data.availableLevels.map(item=>new Option(item.toUpperCase(),item)));select.value=level;}}
  primary={...primary,...data,granularity:{...primary.granularity,spatialGranularity:data.spatialLevel}};
 }
 if(secondary&&level&&!isContextual(app.secondary)&&secondary.sourceCandidateId&&kind.startsWith('racingbarv3')){
  try{const data=await indicatorView({state:app.index,indicatorId:app.secondary,spatialLevel:level,temporalLevel:app.mainVisual.temporalLevel});
   if(revision!==app.revision||renderToken!==app.chartRenderRevision)return;secondary={...secondary,...data,granularity:{...secondary.granularity,spatialGranularity:data.spatialLevel}};
  }catch{secondary=null;}
 }
 if(primary){renderMainMembers(primary.groups);if(app.mainVisual.spatialAttribute==='code')primary={...primary,groups:primary.groups.map(group=>({...group,name:group.code}))};}
 const top=Number(app.mainVisual.topN)||10,filter=false;const frameLabel=app.data.type==='natural'?state.label:`S${state.index+1}`;
 const isDual=kind.startsWith('racingbarv3'),contextMetric=primary||secondary,primaryLabel=indicatorLabel(app.mainVisual,primary||allMetrics().find(m=>m.indicatorID===app.primary)),secondaryLabel=indicatorLabel(app.mainVisual,secondary||allMetrics().find(m=>m.indicatorID===app.secondary),true);text('#chart-title',getVisualIndicatorTitle(primaryLabel,isDual?secondaryLabel:null));text('#chart-subtitle',`${frameLabel} · ${contextMetric?.granularity?.spatialGranularity||'state scope'} / ${contextMetric?.granularity?.temporalGranularity||'period'} · ${contextMetric?.aggregation||'derived indicator'}`);text('#chart-message',primary?.warning||secondary?.warning||'');
 let legend=$('#chart-series-legend');if(!legend){legend=element('div',null,'dual-series-legend');legend.id='chart-series-legend';$('#chart-subtitle').after(legend);}legend.hidden=!isDual;if(isDual)updateDualSeriesLegend(legend,primaryLabel,secondaryLabel);
 $('#sort-dual').hidden=!kind.startsWith('racingbarv3');text('#selection-summary',app.selected.size?`${app.selected.size} spatial units selected · ${filter?'filter':'highlight'}`:'Click a bar, ring segment or map area to select spatial units.');
 const isRanking=kind.startsWith('racingbar')&&!isDual;
 if(isRanking&&!primary?.groups?.some(group=>Number.isFinite(group.value))){emptyRanking();return;}
 if(!isDual&&!isRanking&&kind!=='map'&&(!primary||primary.value==null||!primary.groups.length)){emptyChart(primary?.warning||'This indicator is not associated with the current state.');return;}
 if(kind==='map'&&!primary){emptyChart('Indicator is unavailable.');return;}
 if(isDual&&!(primary?.groups?.some(group=>Number.isFinite(group.value))||secondary?.groups?.some(group=>Number.isFinite(group.value)))){emptyChart('Neither indicator has observations in this state.');return;}
 const memberSelection=new Set(app.mainVisual?.selectedMembers||[]);
 let groups=(primary?.groups||[]).filter(g=>!memberSelection.size||memberSelection.has(g.code));
 if(isRanking)groups=groups.filter(group=>Number.isFinite(group.value));
 const mapNames=new Map([...(primary?.groups||[]),...(secondary?.groups||[])].map(g=>[g.code,g.name]));
 const highlightNames=new Set([...app.selected].map(id=>mapNames.get(id)).filter(Boolean));const highlighted=highlightNames.size?highlightNames:null;
 if(isDual&&primary?.groups?.length&&secondary?.groups?.length&&(primary.granularity?.spatialGranularity!==secondary.granularity?.spatialGranularity||primary.granularity?.temporalGranularity!==secondary.granularity?.temporalGranularity)){emptyChart('The two available series have different spatial or temporal granularities.');return;}
 if((groups.some(g=>g.value<0)||(isDual&&secondary?.groups?.some(g=>g.value<0)))&&kind!=='map'){emptyChart('This original visual requires non-negative observations. Use the trend or comparison table for signed values.');return;}
 if(isRanking&&!groups.length){emptyRanking();return;}
 if(!isDual&&!isRanking&&kind!=='map'&&!groups.length){emptyChart('No observations in the selection.');return;}
 if(kind==='line'){await renderMainTrend(renderToken);return;}
 const stableKey=kind;
 const container=$('#main-chart');
 if(app.chartKey!==stableKey){clearChart();container.className='main-chart legacy-'+(kind.startsWith('racingbarv3')?'racingbarv3-2':kind.startsWith('racingbar')?'racingbarv2-2':kind);
  if(kind==='map')app.chart=new ScopeMap(container,{select:selectCode});
  else if(kind==='franceGeo'||kind==='communeGeo')app.chart=new visuals[kind](container,codes=>{app.selected=new Set(codes);renderChart().catch(report);},()=>{app.selected.clear();renderChart().catch(report);});
  else app.chart=new visuals[kind](container);
  app.chartKey=stableKey;
 }
 const duration=motionDuration('chart',Number($('#speed').value)*.22);
 if(kind==='territorialvisual'){
   const metrics=[primary,secondary].filter(m=>m?.value!=null).map((m,index)=>{const previous=getMetric(m.indicatorID,app.index-1);return {label:index?secondaryLabel:primaryLabel,value:m.value,previousValue:comparable(m,previous)?previous.value:undefined,isPercentage:m.format?.includes('%')||false};});
   app.chart.render(metrics);return;
 }
 if(kind==='map'){
   if(new Set(groups.map(g=>g.code)).size!==groups.length){emptyChart('Mapping multiple time periods at once is ambiguous. Use the state temporal level.');return;}
   text('#chart-message','Loading indicator boundaries...');
   const spatialLevel=level||primary?.granularity?.spatialGranularity||state.scope.spatialScope.spatialScopeLevel;
   const key='geometry:'+indicatorGeometryKey(app.data.trajID,state.scope.spatialScope,spatialLevel);
   if(!app.mapCache.has(key))app.mapCache.set(key,post('/api/trajectory/'+app.data.trajID+'/geometry',{state:app.index,level:spatialLevel}).then(validateIndicatorGeometry).catch(error=>{app.mapCache.delete(key);throw error;}));
   const collection=await app.mapCache.get(key);if(revision!==app.revision||renderToken!==app.chartRenderRevision||kind!==app.mainVisual?.type)return;
   const model=indicatorMapModel(collection,groups,app.mainVisual.spatialAttribute);
   text('#chart-message','');app.chart.setData({...collection,features:model.features},model.values,app.selected);return;
 }
 if(kind==='franceGeo'||kind==='communeGeo'){
   const expected=kind==='franceGeo'?'region':'commune';if(groups.some(g=>g.level!==expected)){emptyChart(`The original map requires ${expected}-level observations. Use the all-level indicator map.`);return;}
   const sec=new Map((secondary?.groups||[]).map(g=>[g.code,g.value]));const data=groups.map(g=>({geoName:g.name,geoCode:g.code,value:g.value,value2:sec.get(g.code)??0}));
   const max=d3.max(groups,g=>g.value),min=d3.min(groups,g=>g.value);app.chart.render({data,totalSum:d3.sum(groups,g=>g.value),maxValue:max,minValue:min,maxLocation:groups.find(g=>g.value===max)?.name,minLocation:groups.find(g=>g.value===min)?.name,hasIndicator:true,measureName:primaryLabel,isPercentage:false,hasIndicator2:false,measureName2:'',maxValue2:0,minValue2:0,maxLocation2:'',minLocation2:'',isPercentage2:false},container.clientWidth,container.clientHeight);app.chart.setSelection?.([...app.selected]);return;
 }
 if(isDual){
   const secondaryGroups=(secondary?.groups||[]).filter(g=>!memberSelection.size||memberSelection.has(g.code));
   const merged=mergeDualSeries(groups,secondaryGroups);let dual=sortDualSeries(merged.rows,app.mainVisual.sortBy||'v1').map(row=>({...row,category:app.mainVisual.spatialAttribute==='code'?row.code:row.name}));
   if(!dual.length){emptyChart('Neither indicator has observations in the selection.');return;}
   renderMainMembers(dual.map(row=>({code:row.code,name:row.name,value:row.value1??row.value2})));
   app.chart.setSortBy?.(app.mainVisual.sortBy||'v1');app.chart.setHighlight?.(highlighted);
   const prev1=getMetric(app.primary,app.index-1),prev2=getMetric(app.secondary,app.index-1),trend=new Map();
   if(comparable(primary,prev1)||comparable(secondary,prev2)){const a=new Map((prev1?.groups||[]).map(g=>[g.code,g.value])),b=new Map((prev2?.groups||[]).map(g=>[g.code,g.value]));dual.forEach(g=>trend.set(g.category,[hasUsableValue(g.value1)&&a.has(g.code)?Math.sign(g.value1-a.get(g.code)):0,hasUsableValue(g.value2)&&b.has(g.code)?Math.sign(g.value2-b.get(g.code)):0]));}
   const visible=dual.slice(0,top),axes=dualAxes(d3.max(visible,g=>hasUsableValue(g.value1)?g.value1:0)||0,d3.max(visible,g=>hasUsableValue(g.value2)?g.value2:0)||0,app.mainVisual.axisMode||'auto');
   updateDualSeriesLegend(legend,primaryLabel,secondaryLabel,{independent:merged.hasPrimary&&merged.hasSecondary&&axes.mode==='independent'});
   container.dataset.axisMode=axes.mode;container.dataset.axisMax1=axes.first.maximum;container.dataset.axisMax2=axes.second.maximum;
   const axisNumber=d3.format(',.6~g');
   const axisParts=[];if(merged.hasPrimary)axisParts.push(`Ind. 1: 0–${axisNumber(axes.first.maximum)} (step ${axisNumber(axes.first.step)})`);if(merged.hasSecondary)axisParts.push(`Ind. 2: 0–${axisNumber(axes.second.maximum)} (step ${axisNumber(axes.second.step)})`);
   text('#axis-summary',`${merged.hasPrimary&&merged.hasSecondary?(axes.requested==='auto'?'Auto → ':'')+(axes.mode==='shared'?'Shared':'Independent')+' · ':''}${axisParts.join(' · ')}`);
   app.chart.render({bars:visible,allBars:dual,year:frameLabel,trend},primaryLabel,secondaryLabel,axes.first.maximum,axes.second.maximum,duration);
 }else if(kind==='anneau'){
   if(primary.aggregation!=='sum'&&primary.aggregation!=='count'){emptyChart('Composition requires additive values; this indicator cannot be interpreted as a share.');return;}
   groups.sort((a,b)=>b.value-a.value);const slices=groups.slice(0,top).map(g=>({category:g.name,value:g.value,code:g.code}));const rest=groups.slice(top);if(rest.length)slices.push({category:'Other spatial units',value:d3.sum(rest,g=>g.value),code:null});
   app.chart.render({slices,year:frameLabel,spatialLevel:level},primaryLabel,duration);
 }else{
   groups.sort((a,b)=>b.value-a.value);const allBars=groups.map(g=>({category:g.name,value:g.value,color:getSpatialMemberColor({level,memberId:g.code}),code:g.code}));app.chart.setHighlight?.(highlighted);
   const frame={bars:allBars.slice(0,top),allBars,year:frameLabel};
   if(kind==='racingbar'){
     app.chart.setTopN(top);const measures=[primary];if(secondary && primary.granularity?.spatialGranularity===secondary.granularity?.spatialGranularity)measures.push(secondary);
     const lookups=measures.map(m=>new Map(m.groups.map(g=>[g.code,g.value]))),totals=measures.map(m=>d3.sum(m.groups,g=>g.value)),labels=measures.map((m,index)=>index?secondaryLabel:primaryLabel);
     const data=groups.filter(g=>lookups.every(map=>map.has(g.code))).slice(0,top).map(g=>({category:g.name,categoryColor:getSpatialMemberColor({level,memberId:g.code}),sortScore:g.value,measures:measures.map((m,i)=>({name:labels[i],value:lookups[i].get(g.code),pct:totals[i]?lookups[i].get(g.code)/totals[i]*100:0}))}));
     app.chart.renderMulti(data,frameLabel,labels,Object.fromEntries(measures.map((m,index)=>[labels[index],d3.max(m.groups,g=>g.value)||1])),duration);
   }else if(kind.startsWith('racingbarv1'))app.chart.render(frame,primaryLabel,d3.max(groups,g=>g.value)||1,duration);
   else app.chart.render(frame,primaryLabel,duration);
 }
 if(kind==='anneau')d3.select(container).selectAll('path.slice').style('opacity',d=>highlighted&&!highlighted.has(d.data.category)?0.2:0.88);
 d3.select(container).selectAll('rect.bar,rect.bar1,rect.bar2,path.slice').style('cursor','pointer').on('click.selection',(_,d)=>{const datum=d.data||d;const group=groups.find(g=>g.name===datum.category);if(group)selectCode(group.code);});
}
function renderSynthetic(){return updateSynthetic().catch(report);}
function orderSyntheticCards(){
 for(const host of [$('#trend-chart'),$('#synthetic-kpis')]){
  const cards=new Map([...host.children].map(card=>[card.dataset.indicatorId,card]));let index=0;
  for(const id of dashboard.state.dynamicIndicators){const card=cards.get(id);if(!card)continue;if(host.children[index]!==card)host.insertBefore(card,host.children[index]||null);index++;}
 }
}
function refreshSyntheticForState(){
 const ids=dashboard.state.dynamicIndicators;
 const ready=ids.length&&ids.every(id=>{const cached=app.syntheticSeries.get(id);return cached?.trajectoryID===app.data.trajID&&cached.card?.isConnected;});
 if(!ready){renderSynthetic();return;}
 updateSyntheticMarkers();
 renderSyntheticTable(app.syntheticSeries.get(app.synthetic)||app.syntheticSeries.get(ids[0]));
}
function updateSyntheticMarkers(){for(const cached of app.syntheticSeries.values()){if(!cached.x||!cached.y||!cached.card?.isConnected)continue;
 const item=cached.series[app.index],marker=d3.select(cached.chart).select('.playback-marker');
 const meaningful=app.data.type==='natural'||(new Set(cached.series.map(row=>row.state.label)).size===cached.series.length&&item?.state.scope.temporalScope.timePeriods?.length===1);
 marker.style('display',meaningful&&item?.metric?.value!=null?null:'none');
 if(meaningful&&item?.metric?.value!=null)marker.transition().duration(motionDuration('playback',Number($('#speed').value)*.22)).attr('cx',cached.x(app.index)).attr('cy',cached.y(item.metric.value)).attr('data-state-index',app.index);
 }d3.select('#state-table').selectAll('tbody tr').classed('current-row',(_,index)=>index===app.index);
}
function renderSyntheticKpi(indicatorID,series){
 const def=allMetrics().find(metric=>metric.indicatorID===indicatorID),host=$('#synthetic-kpis');if(!def)return;
 let card=[...host.children].find(node=>node.dataset.indicatorId===indicatorID);if(!card){card=element('article',null,'metric-card synthetic-kpi');card.dataset.indicatorId=indicatorID;host.append(card);orderSyntheticCards();}
 const summary=summarizeTrajectoryIndicator(series),label=syntheticLabel(def),unit=def.unit||(def.format?.includes('%')?'%':'');
 card.setAttribute('aria-label',`Trajectory KPI ${label}`);const title=element('strong',label,'metric-label');title.title=label;card.replaceChildren(title,element('div','Last available value','small-note'));
 const value=element('div',number(summary.value),'metric-value');value.dataset.value=summary.value??'';if(unit)value.append(element('span',` ${unit}`,'metric-unit'));card.append(value);
 const {trend}=summary;let change=summary.availableCount?'Only one available observation':'No numeric value available';
 if(summary.availableCount>1)change='Contexts are not comparable';
 if(summary.comparable){const sign=trend.direction==='up'?'+':trend.direction==='down'?'-':'',arrow=trend.direction==='up'?'▲ ':trend.direction==='down'?'▼ ':'';
  const absolute=trend.direction==='neutral'?0:Math.abs(summary.absoluteChange),pct=trend.value==null?'percentage unavailable':`${trend.value>0?'+':''}${trend.value.toFixed(1)}%`;
  change=`${arrow}${sign}${number(absolute)}${unit?` ${unit}`:''} (${pct})`;
 }
 const delta=element('div',change,`metric-delta ${trend.className}`);delta.dataset.direction=trend.direction;card.append(delta);
 const position=row=>app.data.type==='natural'?temporalLabel(row.state):`S${row.index+1} · ${temporalLabel(row.state)}`;
 if(summary.first)card.append(element('div',summary.availableCount>1?`${position(summary.first)} → ${position(summary.last)}`:position(summary.last),'small-note synthetic-kpi-range'));
 card.append(element('div',`${summary.availableCount}/${summary.totalCount} states with numeric values`,'small-note'));
}
function renderSyntheticStatistics(series,host){host.replaceChildren();const summary=summarizeTrajectoryIndicator(series);if(!summary.comparable){host.hidden=true;return;}
 host.hidden=false;const values=series.map(row=>row.metric?.value).filter(Number.isFinite),stats=[['First available',summary.first.metric.value],['Last available',summary.last.metric.value],['Minimum',d3.min(values)],['Maximum',d3.max(values)]];
 for(const [label,value,unit=''] of stats){const item=element('div');item.append(element('strong',number(value)+unit),element('span',label.toUpperCase()));host.append(item);}
}
function renderSyntheticTable(cached){const table=$('#state-table');table.replaceChildren();if(!cached)return;const head=element('thead'),row=element('tr');['State','Period','Value','Change vs preceding state','Spatial & thematic context'].forEach(t=>row.append(element('th',t)));head.append(row);table.append(head);const body=element('tbody');
 cached.series.forEach((d,i)=>{const tr=element('tr',null,i===app.index?'current-row':'');const state=element('td'),button=element('button',`S${i+1}`);button.title=d.state.stateID;button.setAttribute('aria-label',`State S${i+1} (${d.state.stateID})`);button.onclick=()=>{stop();changeState(i).catch(report);};state.append(button);tr.append(state,element('td',d.state.label),element('td',number(d.metric?.value)));
  const previous=cached.series[i-1]?.metric;let change='--';if(i>0){change='Not comparable';if(!d.metric)change='Not associated';else if(d.metric.value==null)change='Missing value';else if(comparable(d.metric,previous)){const p=percent(d.metric.value,previous.value);change=p===null?'Previous value is zero':`${p>=0?'+':''}${p.toFixed(1)}%`;}}
  tr.append(element('td',change));const s=d.state.scope,context=element('td',`${s.spatialScope.spatialScopeLevel}: ${s.spatialScope.spatialValue.join(', ')} · ${s.temporalScope.temporalScopeLevel} · ${s.themes.map(t=>typeof t==='string'?t:t.themeName).join(' / ')}`,'context-cell');if(d.metric?.warning)context.append(element('p',d.metric.warning));tr.append(context);body.append(tr);});table.append(body);
}
async function ensureSyntheticSummary(indicatorID,revision){const gallery=$('#trend-chart'),canonical=allMetrics().find(metric=>metric.indicatorID===indicatorID);if(!canonical)return;const def={...canonical,name:syntheticLabel(canonical)};
 let card=gallery.querySelector(`[data-indicator-id="${CSS.escape(indicatorID)}"]`);if(!card){card=element('article',null,'synthetic-summary');card.dataset.indicatorId=indicatorID;card.tabIndex=0;card.setAttribute('role','group');card.setAttribute('aria-label',`Synthetic summary ${def.name}`);card.onpointerdown=()=>selectSynthetic(indicatorID);const heading=element('div',null,'synthetic-summary-heading'),identity=element('div');identity.append(element('h4',def.name),element('span',def.unit||def.format||''));const actions=element('div',null,'visual-card-actions'),focus=element('button','Focus','layout-action'),compare=element('button','Compare','layout-action');for(const button of [focus,compare])button.onpointerdown=event=>event.stopPropagation();focus.onclick=()=>focusSynthetic(indicatorID);compare.onclick=()=>compareSynthetic(indicatorID);actions.append(focus,compare);heading.append(identity,actions);const stats=element('div',null,'synthetic-indicator-statistics'),chart=element('div',null,'synthetic-line'),status=element('div',null,'small-note synthetic-summary-status');card.append(heading,stats,chart,status);gallery.append(card);}
 card.querySelector('h4').textContent=def.name;card.setAttribute('aria-label',`Synthetic summary ${def.name}`);
 const chart=card.querySelector('.synthetic-line'),width=chart.clientWidth||520,cached=app.syntheticSeries.get(indicatorID),selectionKey=JSON.stringify(dashboard.state.crossFilters);
 d3.select(chart).select('svg').attr('aria-label',`${def.name} across all states`);d3.select(chart).select('.playback-marker').attr('aria-label',`Current playback point for ${def.name}`);d3.select(chart).selectAll('circle.series-point title').text(item=>`${item.state.stateID} · ${item.state.label}\n${def.name}: ${number(item.metric.value)}`);if(cached?.trajectoryID===app.data.trajID&&cached.width===width&&cached.selectionKey===selectionKey){renderSyntheticKpi(indicatorID,cached.series);return cached;}
 card.setAttribute('aria-busy','true');card.querySelector('.synthetic-summary-status').textContent='Updating trajectory summary…';
 const selected=spatialSelectionActive(dashboard.state.crossFilters),contextual=isContextual(indicatorID),metrics=selected||contextual?await Promise.all(app.data.states.map(async(_,index)=>{try{return await contextualMetric(indicatorID,index,{scopeView:true});}catch{return null;}})):null;if(revision!==app.syntheticRevision||!dashboard.state.dynamicIndicators.includes(indicatorID))return;
 const series=app.data.states.map((state,index)=>({state,index,metric:selected||contextual?metrics[index]:state.metrics.find(metric=>metric.indicatorID===indicatorID)||null})),height=245,margin={left:60,right:22,top:22,bottom:42};chart.replaceChildren();
 const svg=d3.select(chart).append('svg').attr('viewBox',`0 0 ${width} ${height}`).attr('role','img').attr('aria-label',`${def.name} across all states`),x=d3.scalePoint().domain(series.map(item=>item.index)).range([margin.left,width-margin.right]).padding(.2),values=series.map(item=>item.metric?.value).filter(Number.isFinite),extent=d3.extent(values),y=d3.scaleLinear().domain(values.length?[Math.min(0,extent[0]),extent[1]===0?1:extent[1]]:[0,1]).nice().range([height-margin.bottom,margin.top]);
 svg.append('g').attr('class','trend-axis').attr('transform',`translate(0,${height-margin.bottom})`).call(d3.axisBottom(x).tickFormat(index=>app.data.type==='natural'?temporalLabel(series[index].state):`S${index+1}`).tickSize(0));svg.append('g').attr('class','trend-axis').attr('transform',`translate(${margin.left},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(width-margin.left-margin.right)).tickFormat(d3.format('~s')));
 for(let index=1;index<series.length;index++){const previous=series[index-1],current=series[index];if(comparable(current.metric,previous.metric))svg.append('line').attr('x1',x(previous.index)).attr('x2',x(current.index)).attr('y1',y(previous.metric.value)).attr('y2',y(current.metric.value)).attr('stroke','#397a62').attr('stroke-width',2.5);}
 const points=svg.selectAll('circle.series-point').data(series.filter(item=>Number.isFinite(item.metric?.value))).join('circle').attr('class','series-point').attr('cx',item=>x(item.index)).attr('cy',item=>y(item.metric.value)).attr('r',4).attr('fill','#3c8164').attr('stroke','white').attr('stroke-width',2).attr('tabindex',0).attr('role','button').attr('aria-label',item=>`${item.state.stateID}: ${number(item.metric.value)}`).style('cursor','pointer').on('click',(_,item)=>{stop();changeState(item.index).catch(report);}).on('keydown',(event,item)=>{if(event.key==='Enter')changeState(item.index).catch(report);});points.append('title').text(item=>`${item.state.stateID} · ${item.state.label}\n${def.name}: ${number(item.metric.value)}`);
 svg.append('circle').attr('class','playback-marker').attr('r',8).attr('aria-label',`Current playback point for ${def.name}`);if(!values.length)svg.append('text').attr('x',width/2).attr('y',height/2).attr('text-anchor','middle').attr('fill','#81907e').text('No numeric values available');
 const result={indicatorID,trajectoryID:app.data.trajID,selectionKey,metrics:series.map(item=>item.metric),series,width,card,chart,x,y};app.syntheticSeries.set(indicatorID,result);renderSyntheticKpi(indicatorID,series);renderSyntheticStatistics(series,card.querySelector('.synthetic-indicator-statistics'));card.querySelector('.synthetic-summary-status').textContent=`${series.filter(item=>Number.isFinite(item.metric?.value)).length}/${series.length} states with numeric values`;card.removeAttribute('aria-busy');if(indicatorID===app.synthetic||!$('#state-table tbody'))renderSyntheticTable(result);return result;
}
async function updateSynthetic(){const ids=[...dashboard.state.dynamicIndicators],gallery=$('#trend-chart'),revision=++app.syntheticRevision;for(const card of [...$('#synthetic-kpis').children])if(!ids.includes(card.dataset.indicatorId))card.remove();for(const [id,cached] of app.syntheticSeries)if(!ids.includes(id)){cached.card?.remove();app.syntheticSeries.delete(id);}for(const card of [...gallery.querySelectorAll('.synthetic-summary')])if(!ids.includes(card.dataset.indicatorId))card.remove();
 if(!ids.length){gallery.replaceChildren(element('p','Add a Dynamic visualization to create trajectory-level summaries.','small-note'));gallery.dataset.visibleCount='0';$('#state-table').replaceChildren();applySyntheticLayout();return;}
 gallery.querySelector(':scope > .small-note')?.remove();
 // Presentation order must not wait for contextual calculations to finish.
 const pending=ids.map(id=>ensureSyntheticSummary(id,revision));orderSyntheticCards();applySyntheticLayout();
 await Promise.all(pending);if(revision!==app.syntheticRevision)return;orderSyntheticCards();
 for(const card of gallery.querySelectorAll('.synthetic-summary'))card.classList.toggle('selected-visual',card.dataset.indicatorId===app.synthetic);applySyntheticLayout();updateSyntheticMarkers();renderSyntheticTable(app.syntheticSeries.get(app.synthetic)||app.syntheticSeries.get(ids[0]));
}
function exportCSV(){const def=allMetrics().find(m=>m.indicatorID===app.synthetic),cached=app.syntheticSeries.get(app.synthetic);const rows=[['trajectory','state','period','indicator','value','spatial_level','spatial_scope','themes','comparison_key','provenance'],...app.data.states.map((s,index)=>{const m=cached?.metrics[index]||s.metrics.find(m=>m.indicatorID===app.synthetic);return[app.data.trajID,s.stateID,s.label,def.name,m?.value??'',s.scope.spatialScope.spatialScopeLevel,s.scope.spatialScope.spatialValue.join('|'),s.scope.themes.map(t=>typeof t==='string'?t:t.themeName).join('|'),m?.comparisonKey||'',m?.provenance||''];})];const quote=value=>'"'+String(value).replaceAll('"','""')+'"';const blob=new Blob(['\ufeff'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob),a=element('a');a.href=url;a.download=`${app.data.trajID}-comparison.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
const workbench=new Workbench();
$('#previous').onclick=()=>{stop();changeState(app.index-1).catch(report);};$('#next').onclick=()=>{stop();changeState(app.index+1).catch(report);};$('#play').onclick=()=>app.timer?stop():start();$('#speed').onchange=()=>{if(app.timer)start();};
$('#scope-reset').onclick=fitScopeDisplay;$('#scope-in').onclick=()=>changeScopeDisplay('in');$('#scope-out').onclick=()=>changeScopeDisplay('out');
 $('#primary').onchange=e=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{indicatorId:e.target.value,spatialLevel:null,selectedMembers:[]});$('#primary-label-override').value=visual.primaryLabelOverride||'';if(visual.id===app.mainVisual?.id){app.primary=e.target.value;renderChart().catch(report);}if(visual.zone==='kpi')renderKPIs().catch(report);syncSelectedVisualSidebar();};
$('#secondary').onchange=e=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{secondaryIndicatorId:e.target.value});$('#secondary-label-override').value=visual.secondaryLabelOverride||'';if(visual.id===app.mainVisual?.id){app.secondary=e.target.value;renderChart().catch(report);}syncSelectedVisualSidebar();};
for(const [selector,field] of [['#primary-label-override','primaryLabelOverride'],['#secondary-label-override','secondaryLabelOverride']]){
 const input=$(selector);input.oninput=e=>{const visual=selectedVisual();if(!visual)return;dashboard.beginCoalescedEdit(`${visual.id}:${field}`);dashboard.update(visual.id,{[field]:e.target.value},{record:false});if(visual.id===app.mainVisual?.id)renderChart().catch(report);if(visual.zone==='kpi')renderKPIs().catch(report);};
 input.onblur=()=>dashboard.commitCoalescedEdit();input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();input.blur();}};
}
$('#top-n').onchange=()=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{topN:Number($('#top-n').value)});if(visual.id===app.mainVisual?.id)renderChart().catch(report);};
$('#selection-mode').onchange=()=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{selectionMode:$('#selection-mode').value});if(visual.id===app.mainVisual?.id)renderChart().catch(report);};
$('#clear-selection').onclick=()=>dashboard.clearSelection();$('#sort-dual').onclick=()=>{const visual=selectedVisual();if(!visual||!visual.type.startsWith('racingbarv3'))return;dashboard.update(visual.id,{sortBy:(visual.sortBy||'v1')==='v1'?'v2':'v1'});text('#sort-dual',`Sort: Ind. ${visual.sortBy==='v1'?1:2}`);if(visual.id===app.mainVisual?.id)renderChart().catch(report);};
$('#spatial-selection-clear').onclick=()=>dashboard.clearSelection();
$('#synthetic-indicator').onchange=e=>{selectSynthetic(e.target.value);renderSynthetic();};$('#export').onclick=async()=>{await renderSynthetic();exportCSV();};$('#trajectory-select').onchange=e=>load(e.target.value).catch(report);
let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(app.data){scopeMap.render();renderChart().catch(report);renderSynthetic();}},150);});
const visualBoard=new DashboardVisuals($('#visual-gallery'),dashboard,{metrics:allMetrics,onError:report,onData:(visual,data)=>renderVisualMembers(visual,data.groups),onFocus:focusDynamic,onCompare:compareDynamic,onCompareCandidate:chooseDynamicComparisonPartner,onAdded:applyDynamicLayout,spatialSelection,renderCoordinator});
const mainReorder=createReorderControls({card:$('.chart-panel'),host:$('#dynamic-visual-grid'),zone:'dynamic',store:dashboard,getId:()=>app.mainVisual?.id,selector:'.visual-instance',canDrag:()=>dashboard.state.dynamicLayoutMode==='grid'&&!dashboard.state.comparisonSelectionMode});
$('.chart-panel .chart-actions').prepend(mainReorder.controls);
workbench.onAddVisualization=type=>{if(type==='territorialvisual'){const indicatorId=defaultPrimaryIndicatorId(allMetrics(),app.data?.trajID);if(!indicatorId)return false;const created=dashboard.addKpi(indicatorId);renderKPIs().catch(report);return created;}return visualBoard.add(type);};
workbench.onChangeVisualizationType=type=>{const visual=selectedVisual();if(!visual)return;if(visual.zone==='kpi'||type==='territorialvisual')return;dashboard.update(visual.id,{type});if(visual.id===app.mainVisual?.id)renderChart().catch(report);syncSelectedVisualSidebar();};
$('#remove-main-visual').onpointerdown=event=>event.stopPropagation();$('#remove-main-visual').onclick=()=>{if(app.mainVisual)dashboard.remove(app.mainVisual.id);};
$('.chart-panel').addEventListener('pointerdown',()=>{if(app.mainVisual)dashboard.selectVisual(app.mainVisual.id);});
$('.chart-panel .chart-heading').addEventListener('click',event=>{if(dashboard.state.comparisonSelectionMode&&!event.target.closest('.chart-actions')&&app.mainVisual)chooseDynamicComparisonPartner(app.mainVisual.id);});
let lastCrossFilter='',lastSelectedVisual='',lastDynamicIndicators='',lastLayout='',lastMainVisual='',lastKpis='';dashboard.subscribe(state=>{if(!app.data)return;
 if(app.ready&&!app.exporting){const presentation=dashboard.presentation(),signature=JSON.stringify(presentation);if(signature!==lastSavedPresentation&&writeDashboardPresentation(presentation))lastSavedPresentation=signature;}
 const undo=$('#dashboard-undo'),redo=$('#dashboard-redo');undo.disabled=!state.history.canUndo;redo.disabled=!state.history.canRedo;undo.title=state.history.undoLabel?`Undo: ${state.history.undoLabel}`:'Undo';redo.title=state.history.redoLabel?`Redo: ${state.history.redoLabel}`:'Redo';
 const restoredMain=state.activeVisualizations.find(visual=>visual.role==='main')||null,mainSignature=JSON.stringify(restoredMain);
 app.mainVisual=restoredMain;if(restoredMain){app.mainVisualId=restoredMain.id;app.primary=restoredMain.indicatorId;app.secondary=restoredMain.secondaryIndicatorId;$('.chart-panel').dataset.visualId=restoredMain.id;}else $('.chart-panel').hidden=true;
 if(mainSignature!==lastMainVisual){lastMainVisual=mainSignature;if(app.ready&&restoredMain)renderChart().catch(report);}
 const kpiSignature=JSON.stringify(state.kpiVisualizations);if(kpiSignature!==lastKpis){lastKpis=kpiSignature;if(app.ready)renderKPIs().catch(report);}
 const previousSynthetic=app.synthetic;syncSyntheticChoices();
 const selected=[...state.kpiVisualizations,...state.activeVisualizations].find(visual=>visual.id===state.selectedVisualId),selectedSignature=JSON.stringify(selected||null);
 if(selectedSignature!==lastSelectedVisual){lastSelectedVisual=selectedSignature;syncSelectedVisualSidebar();}
 const dynamicSignature=JSON.stringify(state.dynamicIndicators.map(id=>[id,syntheticLabel(allMetrics().find(metric=>metric.indicatorID===id)||{indicatorID:id,name:id})]));if(app.ready&&(previousSynthetic!==app.synthetic||dynamicSignature!==lastDynamicIndicators))renderSynthetic();lastDynamicIndicators=dynamicSignature;
 const layoutSignature=JSON.stringify([state.activeVisualizations.map(visual=>visual.id),state.kpiVisualizations.map(visual=>visual.id),state.dynamicLayoutMode,state.dynamicFocusVisualIds,state.dynamicPage,state.comparisonSelectionMode,state.compareAnchorVisualId,state.kpiPage,state.syntheticLayoutMode,state.syntheticFocusVisualIds,state.syntheticPage]);if(layoutSignature!==lastLayout){lastLayout=layoutSignature;applyDynamicLayout();applySyntheticLayout();}
 const cross=JSON.stringify(state.crossFilters);if(cross!==lastCrossFilter){lastCrossFilter=cross;
 app.selectionLevel=state.crossFilters.spatialLevel;renderSpatialSelectionContext().catch(report);
 if(state.currentTrajectory?.states?.length){renderChart().catch(report);renderKPIs().catch(report);if(app.ready)renderSynthetic();}
 }});
workbench.onPreview=async input=>{
 const definition=await post(`/api/trajectory/${app.data.trajID}/calculated-indicators`,{...input,stateIndex:app.index});
 for(const state of app.data.states){if(definition.applicableStateIds?.length&&!definition.applicableStateIds.includes(state.stateID))continue;
  if(!state.metrics.some(m=>m.indicatorID===definition.indicatorID))state.metrics.push({...definition,value:null,groups:[],provenance:'Temporary contextual indicator'});}
 const visual=selectedVisual()||app.mainVisual;app.measureCache.clear();if(visual)dashboard.update(visual.id,{indicatorId:definition.indicatorID,spatialLevel:null,selectedMembers:[]});
 if(visual?.id===app.mainVisual?.id)app.primary=definition.indicatorID;workbench.update(allMetrics(),getState(),app.data.sources);syncSelectedVisualSidebar();
 await ensureMeasure(definition.indicatorID,app.index,false,visual);renderSummary();if(visual?.id===app.mainVisual?.id)renderChart().catch(report);return definition;
};
workbench.onSave=async id=>{
 const saved=await post(`/api/trajectory/${app.data.trajID}/calculated-indicators/${id}/save`);
 for(const state of app.data.states){const metric=state.metrics.find(m=>m.indicatorID===id);if(metric)Object.assign(metric,saved);}
 workbench.update(allMetrics(),getState(),app.data.sources);return saved;
};
$('#axis-mode').onchange=()=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{axisMode:$('#axis-mode').value});if(visual.id===app.mainVisual?.id)renderChart().catch(report);};
$('#view-level').onchange=()=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{spatialLevel:$('#view-level').value,selectedMembers:[]});if(visual.id===app.mainVisual?.id)renderChart().catch(report);};
$('#view-attribute').onchange=()=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{spatialAttribute:$('#view-attribute').value});if(visual.id===app.mainVisual?.id)renderChart().catch(report);};
$('#view-time-level').onchange=()=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{temporalLevel:$('#view-time-level').value});app.measureCache.clear();app.indicatorViewCache.clear();if(visual.id===app.mainVisual?.id)renderChart().catch(report);if(visual.zone==='kpi')renderKPIs().catch(report);};
for(const id of ['focus-main-visual','compare-main-visual'])$('#'+id).onpointerdown=event=>event.stopPropagation();
$('#focus-main-visual').onclick=()=>app.mainVisual&&focusDynamic(app.mainVisual.id);$('#compare-main-visual').onclick=()=>app.mainVisual&&compareDynamic(app.mainVisual.id);$('#dynamic-back-grid').onclick=()=>dashboard.setLayout('dynamic','grid');$('#synthetic-back-grid').onclick=()=>dashboard.setLayout('synthetic','grid');
$('#choose-main-compare').onclick=()=>app.mainVisual&&chooseDynamicComparisonPartner(app.mainVisual.id);$('#cancel-compare').onclick=()=>dashboard.cancelComparison();
$('#dashboard-undo').onclick=()=>{stop();dashboard.undo();};$('#dashboard-redo').onclick=()=>{stop();dashboard.redo();};
document.addEventListener('keydown',event=>{if(app.exporting){if(event.key==='Escape')videoExporter.controller?.abort(new DOMException('Video export cancelled.','AbortError'));return;}if(!(event.ctrlKey||event.metaKey)||event.altKey)return;
 const target=event.target;if(target instanceof Element&&(target.closest('input,textarea,[contenteditable]')||target.isContentEditable))return;
 const key=event.key.toLowerCase(),redo=(key==='y'&&!event.shiftKey)||(key==='z'&&event.shiftKey),undo=key==='z'&&!event.shiftKey;
 if(!undo&&!redo)return;if(undo&&!dashboard.state.history.canUndo||redo&&!dashboard.state.history.canRedo)return;
 event.preventDefault();stop();if(undo)dashboard.undo();else dashboard.redo();});
for(const [selector,zone] of [['#dynamic-pagination','dynamic'],['#synthetic-pagination','synthetic']]){const pager=$(selector);for(const button of pager.querySelectorAll('button'))button.onclick=()=>{const page=dashboard.state[`${zone}Page`]+(button.dataset.pageDirection==='next'?1:-1);dashboard.setPage(zone,page);};}
for(const button of $('#kpi-pagination').querySelectorAll('button'))button.onclick=()=>{dashboard.setPage('kpi',dashboard.state.kpiPage+(button.dataset.pageDirection==='next'?1:-1));renderKPIs().catch(report);};
let mainResizeTimer,syntheticResizeTimer;new ResizeObserver(()=>{clearTimeout(mainResizeTimer);mainResizeTimer=setTimeout(()=>{if(app.data&&app.mainVisual&&!$('.chart-panel').hidden)renderChart().catch(report);},100);}).observe($('.chart-panel'));
new ResizeObserver(()=>{clearTimeout(syntheticResizeTimer);syntheticResizeTimer=setTimeout(()=>{if(app.data)renderSynthetic();},120);}).observe($('#trend-chart'));
const exportControls=element('div',null,'video-export-controls'),exportButton=element('button','Export video'),exportCancel=element('button','Cancel'),exportStatus=element('span',null,'small-note');
exportButton.id='export-video';exportButton.disabled=true;exportCancel.id='cancel-video-export';exportCancel.hidden=true;exportStatus.id='video-export-status';exportStatus.setAttribute('role','status');exportStatus.setAttribute('aria-live','polite');exportControls.append(exportButton,exportCancel,exportStatus);$('.dynamic-global-actions').append(exportControls);
let exportErrorCheckpoint=0;
async function exportReady({transitions=false}={}){
 await renderCoordinator.settled({after:exportErrorCheckpoint,paint:nextPaint});
 if(transitions){const started=performance.now();while([...$('#dynamic-zone').querySelectorAll('*')].some(node=>node.__transition)||$('#dynamic-zone').getAnimations({subtree:true}).some(animation=>animation.playState==='running')){if(performance.now()-started>15000)throw new Error('A chart transition did not complete.');await nextPaint();}}
}
const videoExporter=new DynamicVideoExporter({target:$('#dynamic-zone'),button:exportButton,cancel:exportCancel,status:exportStatus,trajectory:()=>app.data,duration:()=>Number($('#speed').value),applyState:changeState,ready:exportReady,
 prepare:async()=>{
  const wasPlaying=Boolean(app.timer);stop();await renderCoordinator.settled({paint:nextPaint});
  const session=dashboard.beginExportSession(),scopeDisplay=structuredClone(app.scopeDisplay),maps=[{map:scopeMap,transform:d3.zoomTransform(scopeMap.svg.node())},...(app.chart instanceof ScopeMap?[{map:app.chart,transform:d3.zoomTransform(app.chart.svg.node())}]:[]),...[...visualBoard.cards.values()].filter(card=>card.map).map(card=>({map:card.map,transform:d3.zoomTransform(card.map.svg.node())}))];
  const locked=[...document.querySelectorAll('.masthead,.inspector,#synthetic-zone,#dynamic-zone .axis-card,#dynamic-zone .dynamic-layout,.dashboard-history-controls')].map(node=>({node,inert:node.inert}));locked.forEach(({node})=>node.inert=true);
  app.exporting=true;exportErrorCheckpoint=renderCoordinator.errors.length;document.body.classList.add('video-exporting');delete exportStatus.dataset.error;delete $('#dynamic-zone').dataset.exportResult;
  return {restore:async()=>{
   try{session.restore();await changeState(session.index);await renderCoordinator.settled({paint:nextPaint});app.scopeDisplay=scopeDisplay;await renderScopeContext();await renderCoordinator.settled({paint:nextPaint});for(const {map,transform} of maps)if(map.svg.node()?.isConnected)map.svg.interrupt().call(map.zoom.transform,transform);}
   finally{app.exporting=false;document.body.classList.remove('video-exporting');locked.forEach(({node,inert})=>node.inert=inert);if(wasPlaying)start();}
  }};
 }
});
async function init(){const catalog=await json('/api/catalog');for(const t of catalog.trajectories)$('#trajectory-select').append(new Option(t.trajID,t.trajID));if(!catalog.trajectories.length)throw new Error('No local trajectory metadata found in analytical/.');await load(catalog.trajectories[0].trajID);exportButton.disabled=false;}
init().catch(report);
