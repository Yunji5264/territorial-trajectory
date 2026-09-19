import * as d3 from 'd3';
import {ScopeMap} from './scope-map.js';
import {visuals} from './visuals.js';
import {Workbench} from './workbench.js';
import {dualAxes} from '../lib/axis.mjs';
import {createDashboardState,indicatorSpatialLevels,indicatorTemporalLevels,temporalLabel,DYNAMIC_PAGE_SIZE,SYNTHETIC_PAGE_SIZE,KPI_PAGE_SIZE} from '../lib/dashboard-model.mjs';
import {DashboardVisuals} from './dashboard-visuals.js';
import {motionDuration} from './motion.js';
import {describeKpiDelta} from '../lib/kpi-delta.mjs';

const $=selector=>document.querySelector(selector);
const text=(selector,value)=>{$(selector).textContent=value;};
const number=value=>value==null?'—':new Intl.NumberFormat('fr-FR',{maximumFractionDigits:Math.abs(value)<10?3:1}).format(value);
const element=(tag,content,cls)=>{const el=document.createElement(tag);if(content!=null)el.textContent=content;if(cls)el.className=cls;return el;};
const app={data:null,ready:false,index:0,primary:null,secondary:null,synthetic:null,syntheticSeries:new Map(),syntheticRevision:0,selected:new Set(),selectionLevel:null,timer:null,sort:'v1',chart:null,chartKey:null,revision:0,chartRenderRevision:0,kpiRenderRevision:0,mapCache:new Map(),measureCache:new Map(),indicatorViewCache:new Map()};
const dashboard=createDashboardState();
const palette=d3.scaleOrdinal(d3.schemeTableau10);
const visualTypeLabels={'racingbarv2-2':'Ranking bars','racingbarv3-2':'Dual bars',anneau:'Ring / composition',map:'Indicator map',line:'Trajectory line'};
const scopeMap=new ScopeMap($('#scope-map'));
const getState=()=>app.data.states[app.index];
const getMetric=(id,index=app.index)=>app.data.states[index]?.metrics.find(m=>m.indicatorID===id);
const allMetrics=()=>[...new Map(app.data.states.flatMap(s=>s.metrics).map(m=>[m.indicatorID,m])).values()];
const selectedVisual=()=>[...dashboard.state.kpiVisualizations,...dashboard.state.activeVisualizations].find(visual=>visual.id===dashboard.state.selectedVisualId)||null;
function syncSyntheticChoices(){if(!app.data)return;const used=new Set(dashboard.state.dynamicIndicators),metrics=allMetrics().filter(m=>used.has(m.indicatorID));
 if(!used.has(app.synthetic))app.synthetic=metrics[0]?.indicatorID||null;
 choices($('#synthetic-indicator'),metrics,app.synthetic);$('#synthetic-indicator').disabled=!metrics.length;
}
const percent=(a,b)=>b===0?null:(a-b)/Math.abs(b)*100;
const comparable=(a,b)=>a&&b&&a.comparisonKey===b.comparisonKey&&a.value!=null&&b.value!=null;
const json=async url=>{const res=await fetch(url);const body=await res.json();if(!res.ok)throw new Error(body.error||res.statusText);return body;};
const post=async(url,body={})=>{const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await res.json();if(!res.ok)throw new Error(data.error||res.statusText);return data;};
const indicatorView=body=>{const key=JSON.stringify([app.data.trajID,body]);if(!app.indicatorViewCache.has(key))app.indicatorViewCache.set(key,post(`/api/trajectory/${app.data.trajID}/indicator-view`,body).catch(error=>{app.indicatorViewCache.delete(key);throw error;}));return app.indicatorViewCache.get(key);};
const isContextual=id=>allMetrics().find(m=>m.indicatorID===id)?.evaluationMode==='contextual';
async function ensureMeasure(id,index=app.index,scopeView=false,visual=app.mainVisual){
 if(!isContextual(id))return;
 const definition=allMetrics().find(m=>m.indicatorID===id),state=app.data.states[index];
 const view=visual?.spatialLevel,timeView=visual?.temporalLevel,spatialLevel=!scopeView&&index===app.index&&view&&definition.availableSpatialLevels?.includes(view)?view:
  definition.availableSpatialLevels?.includes(state.scope.spatialScope.spatialScopeLevel)?state.scope.spatialScope.spatialScopeLevel:definition.finestReachableSpatialLevel;
 const temporalLevel=!scopeView&&index===app.index&&timeView&&definition.availableTemporalLevels?.includes(timeView)?timeView:state.scope.temporalScope.temporalScopeLevel;
 const selectedCodes=!scopeView&&index===app.index&&visual?.selectionMode==='filter'?[...app.selected]:[];
 const request={state:index,spatialLevel,temporalLevel,selectedCodes,selectionLevel:app.selectionLevel||spatialLevel};
 const key=JSON.stringify([id,request]);if(!app.measureCache.has(key))app.measureCache.set(key,post(`/api/trajectory/${app.data.trajID}/calculated-indicators/${id}/evaluate`,request));
 let result;try{result=await app.measureCache.get(key);}catch(e){app.measureCache.delete(key);throw e;}
 const metric=state.metrics.find(m=>m.indicatorID===id);if(!metric)return;
 const groups=result.groups.map(g=>({...g,name:temporalLevel!==state.scope.temporalScope.temporalScopeLevel?`${g.name} · ${g.temporalValue}`:g.name}));
 const values={value:result.value,groups,granularity:{spatialGranularity:result.spatialLevel,temporalGranularity:result.temporalLevel},aggregation:'contextual',warning:null,provenance:'Evaluated in current view context'};
 const evaluated={...metric,...values};if(scopeView)return evaluated;Object.assign(metric,values);return metric;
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
 $('#top-n').value=String(visual.topN||10);$('#selection-mode').value=visual.selectionMode||'highlight';$('#view-attribute').value=visual.spatialAttribute||'name';$('#axis-mode').value=visual.axisMode||'auto';
 viewChoices(visual);workbench.setSelectedVisual(visual);workbench.renderFields();
}
function report(error){console.error(error);text('#status',error.message);$('#status').classList.add('error');}
function stop(){clearInterval(app.timer);app.timer=null;const end=app.data&&app.index===app.data.states.length-1;text('#play',end?'\u21ba Replay':'\u25b6 Play');$('#play').setAttribute('aria-label',end?'Replay trajectory':'Play trajectory');}
function start(){if(app.timer)return;if(app.index===app.data.states.length-1)changeState(0).catch(report);text('#play','\u2161 Pause');$('#play').setAttribute('aria-label','Pause trajectory');app.timer=setInterval(()=>{if(app.index>=app.data.states.length-1){stop();return;}changeState(app.index+1).catch(report);},Number($('#speed').value));}
function choices(select,metrics,selected,allowNone=false){select.replaceChildren();if(allowNone)select.append(new Option('None',''));for(const m of metrics){const current=getMetric(m.indicatorID);select.append(new Option(m.name+(!current?' · outside current state':''),m.indicatorID));}select.value=selected||'';}
async function load(id){
  stop();text('#status',`Reading ${id} metadata and local Parquet tables…`);$('#status').classList.remove('error');
  const data=await json('/api/trajectory/'+encodeURIComponent(id));app.data=data;app.index=0;app.selected.clear();app.selectionLevel=null;app.measureCache.clear();app.indicatorViewCache.clear();
  visualBoard.reset();app.ready=false;app.syntheticSeries.clear();++app.syntheticRevision;dashboard.load(data);$('.chart-panel').hidden=false;
  const metrics=allMetrics();app.primary=metrics.find(m=>m.name==='NB')?.indicatorID||metrics[0]?.indicatorID;
  app.secondary=metrics.find(m=>m.name==='nombre_eleves_total')?.indicatorID||metrics.find(m=>m.indicatorID!==app.primary)?.indicatorID||'';app.synthetic=app.primary;
  const derived=metrics.find(m=>m.derived&&m.name.toLowerCase().includes('taux'))||metrics.find(m=>m.derived);
  dashboard.setKpis([app.primary,app.secondary,derived?.indicatorID]);
  app.mainVisual=dashboard.add({type:'racingbarv2-2',indicatorId:app.primary,secondaryIndicatorId:app.secondary,topN:Number($('#top-n').value),selectionMode:$('#selection-mode').value});
  $('.chart-panel').dataset.visualId=app.mainVisual.id;applyDynamicLayout();
  text('#type-badge',`${data.type==='natural'?'Natural':'Customized'} trajectory`);
  text('#axis-label',data.type==='natural'?'Timeline':'State sequence');$('#temporal-panel').hidden=data.type==='natural';
  text('#source-caption',`${data.source.metadata} · ${data.source.data}`);
  text('#status',data.warnings.length?data.warnings.join(' · '):`${data.trajID} loaded · ${data.states.length} ordered states · ${metrics.length} indicators`);
  syncSyntheticChoices();renderSummary();await changeState(0);app.ready=true;
}
function renderSummary(){const box=$('#trajectory-summary');box.replaceChildren();const spatial=new Set(app.data.states.map(s=>JSON.stringify(s.scope.spatialScope)));const themes=new Set(app.data.states.flatMap(s=>s.scope.themes.map(t=>typeof t==='string'?t:t.themeName)));
 for(const [value,label] of [[app.data.states.length,'ORDERED STATES'],[allMetrics().length,'INDICATORS'],[spatial.size,'SPATIAL CONTEXTS'],[themes.size,'THEMES']]){const item=element('div');item.append(element('strong',value),element('span',label));box.append(item);}}
function dynamicElement(id){return id===app.mainVisual?.id?$('.chart-panel'):document.querySelector(`.visual-instance[data-visual-id="${CSS.escape(id)}"]`);}
function updatePager(selector,page,pages){const pager=$(selector);pager.hidden=pages<=1;pager.querySelector('span').textContent=`${page+1} / ${pages}`;pager.querySelector('[data-page-direction="previous"]').disabled=page===0;pager.querySelector('[data-page-direction="next"]').disabled=page===pages-1;}
function applyDynamicLayout(){if(!app.data)return;const state=dashboard.state,ids=state.activeVisualizations.map(visual=>visual.id),mode=state.dynamicLayoutMode,pages=Math.max(1,Math.ceil(ids.length/DYNAMIC_PAGE_SIZE)),page=Math.min(state.dynamicPage,pages-1),visible=mode==='grid'?ids.slice(page*DYNAMIC_PAGE_SIZE,page*DYNAMIC_PAGE_SIZE+DYNAMIC_PAGE_SIZE):state.dynamicFocusVisualIds,paginationActive=mode==='grid'&&ids.length>DYNAMIC_PAGE_SIZE;
 for(const id of ids){const node=dynamicElement(id);if(node)node.hidden=!visible.includes(id);}const grid=$('#dynamic-visual-grid');grid.dataset.layoutMode=mode;grid.dataset.visibleCount=String(visible.length);$('#dynamic-workspace-heading').textContent=mode==='grid'?'Grid':mode==='focus'?'Focused visualization':'Compare visualizations';$('#dynamic-back-grid').hidden=mode==='grid';$('#dynamic-workspace-empty').hidden=ids.length>0;updatePager('#dynamic-pagination',page,pages);$('#dynamic-pagination').hidden=mode!=='grid'||pages<=1;
 grid.dataset.paginationActive=String(paginationActive);grid.dataset.pageCapacity=paginationActive?String(DYNAMIC_PAGE_SIZE):'';grid.classList.remove('page-enter');requestAnimationFrame(()=>grid.classList.add('page-enter'));
 requestAnimationFrame(()=>{if(app.mainVisual&&visible.includes(app.mainVisual.id))renderChart().catch(report);});
}
function focusDynamic(id){dashboard.selectVisual(id);dashboard.setLayout('dynamic','focus',[id]);}
function compareDynamic(id){const state=dashboard.state;if(state.dynamicLayoutMode==='compare'&&state.dynamicFocusVisualIds.includes(id))return;let anchor=state.dynamicLayoutMode==='focus'?state.dynamicFocusVisualIds[0]:state.dynamicLayoutMode==='compare'?state.dynamicFocusVisualIds[0]:state.selectedVisualId;if(!state.activeVisualizations.some(visual=>visual.id===anchor)||anchor===id)anchor=state.activeVisualizations.find(visual=>visual.id!==id)?.id;if(anchor)dashboard.setLayout('dynamic','compare',[anchor,id]);else focusDynamic(id);}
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
async function changeState(index){
  if(index<0||index>=app.data.states.length)return;const preceding=getState();app.index=index;const state=getState();
  if(preceding&&JSON.stringify(preceding.scope.spatialScope)!==JSON.stringify(state.scope.spatialScope))dashboard.clearSelection();
  dashboard.setState(index);const revision=++app.revision;++app.chartRenderRevision;
  renderAxis();text('#indicator-count',`${state.metrics.length} associated indicators`);
  text('#scope-label',`${state.scope.spatialScope.spatialScopeLevel} · ${state.scope.spatialScope.spatialValue.join(', ')}`);text('#temporal-value',`${state.label} · ${state.scope.temporalScope.temporalScopeLevel}`);renderThemes(state.themeTree);
  workbench.update(allMetrics(),state,app.data.sources);syncSelectedVisualSidebar();
  try{await Promise.all([ensureMeasure(app.primary),ensureMeasure(app.secondary)]);if(revision!==app.revision)return;}catch(e){report(e);}
  renderKPIs().catch(report);refreshSyntheticForState();renderChart().catch(report);
  text('#scope-map-status','Loading reference boundaries…');scopeMap.setData({features:[]});
  try{const key=`scope:${app.data.trajID}:${index}`;if(!app.mapCache.has(key))app.mapCache.set(key,json(`/api/trajectory/${app.data.trajID}/scope?state=${index}`));const data=await app.mapCache.get(key);if(revision!==app.revision)return;scopeMap.setData(data);
    text('#scope-label',`${state.scope.spatialScope.spatialScopeLevel} · ${data.features.map(f=>f.properties.name).join(', ')||state.scope.spatialScope.spatialValue.join(', ')}`);
    text('#scope-map-status',data.missing?.length?`Boundary unavailable: ${data.missing.join(', ')}`:`${data.features.length} spatial ${data.features.length===1?'unit':'units'} · local reference`);
  }catch(e){if(revision===app.revision)text('#scope-map-status',e.message);}
}
async function renderKPIs(){
 const token=++app.kpiRenderRevision,box=$('#kpis'),metrics=allMetrics(),all=dashboard.state.kpiVisualizations,pages=Math.max(1,Math.ceil(all.length/KPI_PAGE_SIZE)),page=Math.min(dashboard.state.kpiPage,pages-1),visuals=all.slice(page*KPI_PAGE_SIZE,page*KPI_PAGE_SIZE+KPI_PAGE_SIZE),pager=$('#kpi-pagination');
 pager.hidden=pages<=1;pager.querySelector('span').textContent=`${page+1} / ${pages}`;pager.querySelector('[data-page-direction="previous"]').disabled=page===0;pager.querySelector('[data-page-direction="next"]').disabled=page===pages-1;
 box.setAttribute('aria-busy','true');box.replaceChildren();
 const pending=visuals.map(async(visual,pageIndex)=>{const id=visual.indicatorId,index=page*6+pageIndex;
  const def=metrics.find(metric=>metric.indicatorID===id);if(!def)return;
  const card=element('article',null,'metric-card');card.dataset.indicatorId=id;card.dataset.visualId=visual.id;card.tabIndex=0;card.setAttribute('role','group');card.setAttribute('aria-label',`KPI ${def.name}`);card.classList.toggle('selected-visual',visual.id===dashboard.state.selectedVisualId);card.onpointerdown=()=>dashboard.selectVisual(visual.id);card.onfocus=()=>dashboard.selectVisual(visual.id);
  const controls=element('div',null,'metric-card-controls'),indicatorLabel=element('strong',def.name,'metric-label');
  const remove=element('button','×','remove-kpi');remove.type='button';remove.onpointerdown=event=>event.stopPropagation();remove.type='button';remove.setAttribute('aria-label',`Remove KPI ${def.name}`);remove.onclick=()=>{dashboard.removeKpi(visual.id);renderKPIs().catch(report);};
  const value=element('div','…','metric-value'),delta=element('div','Calculating in the current context…','metric-delta neutral');controls.append(indicatorLabel,remove);card.append(controls,value,delta);box.append(card);
  let m,previous=null,error;try{
   m=isContextual(id)?await ensureMeasure(id,app.index,false,visual):getMetric(id);
   if(app.index>0){try{previous=isContextual(id)?await ensureMeasure(id,app.index-1,false,visual):getMetric(id,app.index-1);}catch{/* A current KPI may have no preceding-state dependency context. */}}
  }catch(reason){m=getMetric(id);error=reason.message;}
  if(token!==app.kpiRenderRevision||!card.isConnected)return;value.classList.add('value-updating');value.textContent=number(m?.value);requestAnimationFrame(()=>value.classList.remove('value-updating'));
  let label='Not associated with this state',deltaClass='neutral';if(error)label=error;else if(m){if(m.value==null)label='No numeric value available';else{const trend=describeKpiDelta(m,previous);if(trend.status==='comparable'){label=`${trend.display} vs preceding state`;deltaClass=trend.className;}else if(trend.status==='zero-base')label='Previous value is zero';else label=app.index?'No comparable preceding state':'First state';}}
  delta.textContent=label;delta.className=`metric-delta ${deltaClass}`;delta.dataset.direction=deltaClass;if(m?.warning){const warning=element('div',m.warning,'small-note');warning.style.color='#997241';card.append(warning);}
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
async function renderMainTrend(renderToken){
 const visual=app.mainVisual,container=$('#main-chart'),width=container.clientWidth||600,height=container.clientHeight||300;
 const key=JSON.stringify([app.data.trajID,visual.indicatorId,visual.spatialLevel,visual.temporalLevel,visual.selectedMembers,width,height]);
 if(app.chartKey==='line'&&app.chart?.key===key){const current=app.chart.series[app.index],marker=app.chart.svg.select('.playback-marker');marker.style('display',current?.value==null?'none':null);if(current?.value!=null)marker.transition().duration(motionDuration('playback',Number($('#speed').value)*.22)).attr('cx',app.chart.x(current.index)).attr('cy',app.chart.y(current.value));return;}
 const series=await Promise.all(app.data.states.map(async(state,index)=>{try{const result=await indicatorView({state:index,indicatorId:visual.indicatorId,spatialLevel:visual.spatialLevel,temporalLevel:visual.temporalLevel,selectedCodes:visual.selectedMembers});return {index,label:state.label,value:result.value};}catch{return {index,label:state.label,value:null};}}));
 if(renderToken!==app.chartRenderRevision)return;clearChart();app.chartKey='line';container.className='main-chart legacy-line';const svg=d3.select(container).append('svg').attr('viewBox',`0 0 ${width} ${height}`),x=d3.scalePoint().domain(series.map(row=>row.index)).range([58,width-22]).padding(.12),values=series.map(row=>row.value).filter(Number.isFinite),y=d3.scaleLinear().domain(values.length?d3.extent(values):[0,1]).nice().range([height-40,22]);
 svg.append('g').attr('class','trend-axis').attr('transform',`translate(0,${height-40})`).call(d3.axisBottom(x).tickFormat(index=>series[index].label));svg.append('g').attr('class','trend-axis').attr('transform','translate(58,0)').call(d3.axisLeft(y).ticks(5));svg.append('path').datum(series).attr('fill','none').attr('stroke','#397a62').attr('stroke-width',2.5).attr('d',d3.line().defined(row=>row.value!=null).x(row=>x(row.index)).y(row=>y(row.value)));svg.append('circle').attr('class','playback-marker').attr('r',8);app.chart={key,series,svg,x,y};await renderMainTrend(renderToken);
}
async function renderChart(){
 if($('.chart-panel').hidden||!app.mainVisual)return;
 const renderToken=++app.chartRenderRevision;
 await Promise.all([ensureMeasure(app.primary,app.index,false,app.mainVisual),ensureMeasure(app.secondary,app.index,false,app.mainVisual)]);
 if(renderToken!==app.chartRenderRevision)return;
 const state=getState(),kind=app.mainVisual.type,revision=app.revision,level=app.mainVisual.spatialLevel;
 let primary=getMetric(app.primary),secondary=getMetric(app.secondary);
 if(primary&&level&&!isContextual(app.primary)&&primary.sourceCandidateId){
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
 const top=Number(app.mainVisual.topN)||10,filter=app.mainVisual.selectionMode==='filter';const frameLabel=app.data.type==='natural'?state.label:`S${state.index+1}`;
 const displayName=primary?.name||allMetrics().find(m=>m.indicatorID===app.primary)?.name||'Indicator';text('#chart-title',`${displayName} · ${visualTypeLabels[kind]||kind}`);text('#chart-subtitle',`${frameLabel} · ${primary?.granularity?.spatialGranularity||'state scope'} / ${primary?.granularity?.temporalGranularity||'period'} · ${primary?.aggregation||'derived indicator'}`);text('#chart-message',primary?.warning||'');
 $('#sort-dual').hidden=!kind.startsWith('racingbarv3');text('#selection-summary',app.selected.size?`${app.selected.size} spatial units selected · ${filter?'filter':'highlight'}`:'Click a bar, ring segment or map area to select spatial units.');
 if(!primary||primary.value==null||!primary.groups.length){emptyChart(primary?.warning||'This indicator is not associated with the current state.');return;}
 const memberSelection=new Set(app.mainVisual?.selectedMembers||[]);
 let groups=primary.groups.filter(g=>(!memberSelection.size||memberSelection.has(g.code))&&(isContextual(app.primary)||!filter||!app.selected.size||app.selected.has(g.code)));
 const mapNames=new Map(primary.groups.map(g=>[g.code,g.name]));
 const highlightNames=new Set([...app.selected].map(id=>mapNames.get(id)).filter(Boolean));const highlighted=highlightNames.size?highlightNames:null;
 const isDual=kind.startsWith('racingbarv3');
 if(isDual && (!secondary||secondary.value==null)){emptyChart('Select a secondary indicator with observations in this state.');return;}
 if(isDual && (primary.granularity?.spatialGranularity!==secondary.granularity?.spatialGranularity||primary.granularity?.temporalGranularity!==secondary.granularity?.temporalGranularity)){emptyChart('The two indicators have different spatial or temporal granularities. They remain visible in the summary cards.');return;}
 if(groups.some(g=>g.value<0)&&kind!=='map'){emptyChart('This original visual requires non-negative observations. Use the trend or comparison table for signed values.');return;}
 if(!groups.length){emptyChart('No observations in the selection.');return;}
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
   const metrics=[primary,secondary].filter(m=>m?.value!=null).map(m=>{const previous=getMetric(m.indicatorID,app.index-1);return {label:m.name,value:m.value,previousValue:comparable(m,previous)?previous.value:undefined,isPercentage:m.format?.includes('%')||false};});
   app.chart.render(metrics);return;
 }
 if(kind==='map'){
   if(new Set(groups.map(g=>g.code)).size!==groups.length){emptyChart('Mapping multiple time periods at once is ambiguous. Use the state temporal level.');return;}
   text('#chart-message','Loading indicator boundaries...');
   const spatialLevel=primary.granularity?.spatialGranularity,key='geometry:'+spatialLevel+':'+groups.map(g=>g.code).join(',');
   if(!app.mapCache.has(key))app.mapCache.set(key,post('/api/trajectory/'+app.data.trajID+'/geometry',{level:spatialLevel,codes:groups.map(g=>g.code)}));
   const collection=await app.mapCache.get(key);if(revision!==app.revision||renderToken!==app.chartRenderRevision||kind!==app.mainVisual?.type)return;
   const names=new Map(groups.map(g=>[g.code,g.name]));const features=collection.features.map(feature=>({...feature,properties:{...feature.properties,name:names.get(feature.properties.code)||feature.properties.name}}));
   text('#chart-message','');app.chart.setData({...collection,features},new Map(groups.map(g=>[g.code,g.value])),app.selected);return;
 }
 if(kind==='franceGeo'||kind==='communeGeo'){
   const expected=kind==='franceGeo'?'region':'commune';if(groups.some(g=>g.level!==expected)){emptyChart(`The original map requires ${expected}-level observations. Use the all-level indicator map.`);return;}
   const sec=new Map((secondary?.groups||[]).map(g=>[g.code,g.value]));const data=groups.map(g=>({geoName:g.name,geoCode:g.code,value:g.value,value2:sec.get(g.code)??0}));
   const max=d3.max(groups,g=>g.value),min=d3.min(groups,g=>g.value);app.chart.render({data,totalSum:d3.sum(groups,g=>g.value),maxValue:max,minValue:min,maxLocation:groups.find(g=>g.value===max)?.name,minLocation:groups.find(g=>g.value===min)?.name,hasIndicator:true,measureName:primary.name,isPercentage:false,hasIndicator2:false,measureName2:'',maxValue2:0,minValue2:0,maxLocation2:'',minLocation2:'',isPercentage2:false},container.clientWidth,container.clientHeight);app.chart.setSelection?.([...app.selected]);return;
 }
 if(isDual){
   const other=new Map(secondary.groups.map(g=>[g.code,g]));let dual=groups.filter(g=>other.has(g.code)).map(g=>({category:g.name,value1:g.value,value2:other.get(g.code).value,code:g.code}));
   if(!dual.length){emptyChart('No shared spatial units between the selected indicators.');return;}
   dual.sort((a,b)=>app.sort==='v1'?b.value1-a.value1:b.value2-a.value2);
   app.chart.setSortBy?.(app.sort);app.chart.setHighlight?.(highlighted);
   const prev1=getMetric(app.primary,app.index-1),prev2=getMetric(app.secondary,app.index-1),trend=new Map();
   if(comparable(primary,prev1)&&comparable(secondary,prev2)){const a=new Map(prev1.groups.map(g=>[g.code,g.value])),b=new Map(prev2.groups.map(g=>[g.code,g.value]));dual.forEach(g=>{if(a.has(g.code)&&b.has(g.code))trend.set(g.category,[Math.sign(g.value1-a.get(g.code)),Math.sign(g.value2-b.get(g.code))]);});}
   const visible=dual.slice(0,top),axes=dualAxes(d3.max(visible,g=>g.value1)||0,d3.max(visible,g=>g.value2)||0,app.mainVisual.axisMode||'auto');
   container.dataset.axisMode=axes.mode;container.dataset.axisMax1=axes.first.maximum;container.dataset.axisMax2=axes.second.maximum;
   const axisNumber=d3.format(',.6~g');
   text('#axis-summary',`${axes.requested==='auto'?'Auto → ':''}${axes.mode==='shared'?'Shared':'Independent'} · Ind. 1: 0–${axisNumber(axes.first.maximum)} (step ${axisNumber(axes.first.step)}) · Ind. 2: 0–${axisNumber(axes.second.maximum)} (step ${axisNumber(axes.second.step)})`);
   app.chart.render({bars:visible,allBars:dual,year:frameLabel,trend},primary.name,secondary.name,axes.first.maximum,axes.second.maximum,duration);
   d3.select(container).select('.axis-bot').style('display',axes.mode==='shared'?'none':null);
 }else if(kind==='anneau'){
   if(primary.aggregation!=='sum'&&primary.aggregation!=='count'){emptyChart('Composition requires additive values; this indicator cannot be interpreted as a share.');return;}
   groups.sort((a,b)=>b.value-a.value);const slices=groups.slice(0,top).map(g=>({category:g.name,value:g.value,color:palette(g.code),code:g.code}));const rest=groups.slice(top);if(rest.length)slices.push({category:'Other spatial units',value:d3.sum(rest,g=>g.value),color:'#c0c8bc',code:null});
   app.chart.render({slices,year:frameLabel},primary.name,duration);
 }else{
   groups.sort((a,b)=>b.value-a.value);const allBars=groups.map(g=>({category:g.name,value:g.value,color:palette(g.code),code:g.code}));app.chart.setHighlight?.(highlighted);
   const frame={bars:allBars.slice(0,top),allBars,year:frameLabel};
   if(kind==='racingbar'){
     app.chart.setTopN(top);const measures=[primary];if(secondary && primary.granularity?.spatialGranularity===secondary.granularity?.spatialGranularity)measures.push(secondary);
     const lookups=measures.map(m=>new Map(m.groups.map(g=>[g.code,g.value])));const totals=measures.map(m=>d3.sum(m.groups,g=>g.value));
     const data=groups.filter(g=>lookups.every(map=>map.has(g.code))).slice(0,top).map(g=>({category:g.name,categoryColor:palette(g.code),sortScore:g.value,measures:measures.map((m,i)=>({name:m.name,value:lookups[i].get(g.code),pct:totals[i]?lookups[i].get(g.code)/totals[i]*100:0}))}));
     app.chart.renderMulti(data,frameLabel,measures.map(m=>m.name),Object.fromEntries(measures.map(m=>[m.name,d3.max(m.groups,g=>g.value)||1])),duration);
   }else if(kind.startsWith('racingbarv1'))app.chart.render(frame,primary.name,d3.max(groups,g=>g.value)||1,duration);
   else app.chart.render(frame,primary.name,duration);
 }
 if(kind==='anneau')d3.select(container).selectAll('path.slice').style('opacity',d=>highlighted&&!highlighted.has(d.data.category)?0.2:0.88);
 d3.select(container).selectAll('rect.bar,rect.bar1,rect.bar2,path.slice').style('cursor','pointer').on('click.selection',(_,d)=>{const datum=d.data||d;const group=groups.find(g=>g.name===datum.category);if(group)selectCode(group.code);});
}
function renderSynthetic(){return updateSynthetic().catch(report);}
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
function renderSyntheticStatistics(series,host){host.replaceChildren();if(app.data.type!=='natural'||series.length<2||series.some(row=>row.metric?.value==null)||new Set(series.map(row=>row.metric.comparisonKey)).size!==1){host.hidden=true;return;}
 host.hidden=false;const values=series.map(row=>row.metric.value),first=values[0],last=values.at(-1),stats=[['Start',first],['End',last],['Minimum',d3.min(values)],['Maximum',d3.max(values)],['Period average',d3.mean(values)],['Absolute change',last-first]];
 if(first!==0)stats.push(['Percentage change',(last-first)/Math.abs(first)*100,'%']);const firstYear=Number(series[0].state.label),lastYear=Number(series.at(-1).state.label);
 if(Number.isInteger(firstYear)&&Number.isInteger(lastYear)&&lastYear>firstYear&&first>0&&last>0)stats.push(['Average annual growth',((last/first)**(1/(lastYear-firstYear))-1)*100,'%']);
 for(const [label,value,unit=''] of stats){const item=element('div');item.append(element('strong',number(value)+unit),element('span',label.toUpperCase()));host.append(item);}
}
function renderSyntheticTable(cached){const table=$('#state-table');table.replaceChildren();if(!cached)return;const head=element('thead'),row=element('tr');['State','Period','Value','Change vs preceding state','Spatial & thematic context'].forEach(t=>row.append(element('th',t)));head.append(row);table.append(head);const body=element('tbody');
 cached.series.forEach((d,i)=>{const tr=element('tr',null,i===app.index?'current-row':'');const state=element('td'),button=element('button',`S${i+1}`);button.title=d.state.stateID;button.setAttribute('aria-label',`State S${i+1} (${d.state.stateID})`);button.onclick=()=>{stop();changeState(i).catch(report);};state.append(button);tr.append(state,element('td',d.state.label),element('td',number(d.metric?.value)));
  const previous=cached.series[i-1]?.metric;let change='--';if(i>0){change='Not comparable';if(!d.metric)change='Not associated';else if(d.metric.value==null)change='Missing value';else if(comparable(d.metric,previous)){const p=percent(d.metric.value,previous.value);change=p===null?'Previous value is zero':`${p>=0?'+':''}${p.toFixed(1)}%`;}}
  tr.append(element('td',change));const s=d.state.scope,context=element('td',`${s.spatialScope.spatialScopeLevel}: ${s.spatialScope.spatialValue.join(', ')} · ${s.temporalScope.temporalScopeLevel} · ${s.themes.map(t=>typeof t==='string'?t:t.themeName).join(' / ')}`,'context-cell');if(d.metric?.warning)context.append(element('p',d.metric.warning));tr.append(context);body.append(tr);});table.append(body);
}
async function ensureSyntheticSummary(indicatorID,revision){const gallery=$('#trend-chart'),def=allMetrics().find(metric=>metric.indicatorID===indicatorID);if(!def)return;
 let card=gallery.querySelector(`[data-indicator-id="${CSS.escape(indicatorID)}"]`);if(!card){card=element('article',null,'synthetic-summary');card.dataset.indicatorId=indicatorID;card.tabIndex=0;card.setAttribute('role','group');card.setAttribute('aria-label',`Synthetic summary ${def.name}`);card.onpointerdown=()=>selectSynthetic(indicatorID);const heading=element('div',null,'synthetic-summary-heading'),identity=element('div');identity.append(element('h4',def.name),element('span',def.unit||def.format||''));const actions=element('div',null,'visual-card-actions'),focus=element('button','Focus','layout-action'),compare=element('button','Compare','layout-action');for(const button of [focus,compare])button.onpointerdown=event=>event.stopPropagation();focus.onclick=()=>focusSynthetic(indicatorID);compare.onclick=()=>compareSynthetic(indicatorID);actions.append(focus,compare);heading.append(identity,actions);const stats=element('div',null,'synthetic-indicator-statistics'),chart=element('div',null,'synthetic-line'),status=element('div',null,'small-note synthetic-summary-status');card.append(heading,stats,chart,status);gallery.append(card);}
 const chart=card.querySelector('.synthetic-line'),width=chart.clientWidth||520,cached=app.syntheticSeries.get(indicatorID);if(cached?.trajectoryID===app.data.trajID&&cached.width===width){gallery.append(card);return cached;}
 const contextual=isContextual(indicatorID),metrics=contextual?await Promise.all(app.data.states.map(async(_,index)=>{try{return await ensureMeasure(indicatorID,index,true);}catch{return null;}})):null;if(revision!==app.syntheticRevision||!dashboard.state.dynamicIndicators.includes(indicatorID))return;
 const series=app.data.states.map((state,index)=>({state,index,metric:contextual?metrics[index]:state.metrics.find(metric=>metric.indicatorID===indicatorID)||null})),height=245,margin={left:60,right:22,top:22,bottom:42};chart.replaceChildren();
 const svg=d3.select(chart).append('svg').attr('viewBox',`0 0 ${width} ${height}`).attr('role','img').attr('aria-label',`${def.name} across all states`),x=d3.scalePoint().domain(series.map(item=>item.index)).range([margin.left,width-margin.right]).padding(.2),values=series.map(item=>item.metric?.value).filter(Number.isFinite),extent=d3.extent(values),y=d3.scaleLinear().domain(values.length?[Math.min(0,extent[0]),extent[1]===0?1:extent[1]]:[0,1]).nice().range([height-margin.bottom,margin.top]);
 svg.append('g').attr('class','trend-axis').attr('transform',`translate(0,${height-margin.bottom})`).call(d3.axisBottom(x).tickFormat(index=>app.data.type==='natural'?temporalLabel(series[index].state):`S${index+1}`).tickSize(0));svg.append('g').attr('class','trend-axis').attr('transform',`translate(${margin.left},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(width-margin.left-margin.right)).tickFormat(d3.format('~s')));
 for(let index=1;index<series.length;index++){const previous=series[index-1],current=series[index];if(comparable(current.metric,previous.metric))svg.append('line').attr('x1',x(previous.index)).attr('x2',x(current.index)).attr('y1',y(previous.metric.value)).attr('y2',y(current.metric.value)).attr('stroke','#397a62').attr('stroke-width',2.5);}
 const points=svg.selectAll('circle.series-point').data(series.filter(item=>Number.isFinite(item.metric?.value))).join('circle').attr('class','series-point').attr('cx',item=>x(item.index)).attr('cy',item=>y(item.metric.value)).attr('r',4).attr('fill','#3c8164').attr('stroke','white').attr('stroke-width',2).attr('tabindex',0).attr('role','button').attr('aria-label',item=>`${item.state.stateID}: ${number(item.metric.value)}`).style('cursor','pointer').on('click',(_,item)=>{stop();changeState(item.index).catch(report);}).on('keydown',(event,item)=>{if(event.key==='Enter')changeState(item.index).catch(report);});points.append('title').text(item=>`${item.state.stateID} · ${item.state.label}\n${def.name}: ${number(item.metric.value)}`);
 svg.append('circle').attr('class','playback-marker').attr('r',8).attr('aria-label',`Current playback point for ${def.name}`);if(!values.length)svg.append('text').attr('x',width/2).attr('y',height/2).attr('text-anchor','middle').attr('fill','#81907e').text('No numeric values available');
 const result={indicatorID,trajectoryID:app.data.trajID,metrics:series.map(item=>item.metric),series,width,card,chart,x,y};app.syntheticSeries.set(indicatorID,result);renderSyntheticStatistics(series,card.querySelector('.synthetic-indicator-statistics'));card.querySelector('.synthetic-summary-status').textContent=`${series.filter(item=>Number.isFinite(item.metric?.value)).length}/${series.length} states with numeric values`;gallery.append(card);if(indicatorID===app.synthetic||!$('#state-table tbody'))renderSyntheticTable(result);return result;
}
async function updateSynthetic(){const ids=[...dashboard.state.dynamicIndicators],gallery=$('#trend-chart'),revision=++app.syntheticRevision;for(const [id,cached] of app.syntheticSeries)if(!ids.includes(id)){cached.card?.remove();app.syntheticSeries.delete(id);}for(const card of [...gallery.querySelectorAll('.synthetic-summary')])if(!ids.includes(card.dataset.indicatorId))card.remove();
 if(!ids.length){gallery.replaceChildren(element('p','Add a Dynamic visualization to create trajectory-level summaries.','small-note'));gallery.dataset.visibleCount='0';$('#state-table').replaceChildren();applySyntheticLayout();return;}
 gallery.querySelector(':scope > .small-note')?.remove();await Promise.all(ids.map(id=>ensureSyntheticSummary(id,revision)));if(revision!==app.syntheticRevision)return;for(const card of gallery.querySelectorAll('.synthetic-summary'))card.classList.toggle('selected-visual',card.dataset.indicatorId===app.synthetic);applySyntheticLayout();updateSyntheticMarkers();renderSyntheticTable(app.syntheticSeries.get(app.synthetic)||app.syntheticSeries.get(ids[0]));
}
function exportCSV(){const def=allMetrics().find(m=>m.indicatorID===app.synthetic),cached=app.syntheticSeries.get(app.synthetic);const rows=[['trajectory','state','period','indicator','value','spatial_level','spatial_scope','themes','comparison_key','provenance'],...app.data.states.map((s,index)=>{const m=cached?.metrics[index]||s.metrics.find(m=>m.indicatorID===app.synthetic);return[app.data.trajID,s.stateID,s.label,def.name,m?.value??'',s.scope.spatialScope.spatialScopeLevel,s.scope.spatialScope.spatialValue.join('|'),s.scope.themes.map(t=>typeof t==='string'?t:t.themeName).join('|'),m?.comparisonKey||'',m?.provenance||''];})];const quote=value=>'"'+String(value).replaceAll('"','""')+'"';const blob=new Blob(['\ufeff'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob),a=element('a');a.href=url;a.download=`${app.data.trajID}-comparison.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
const workbench=new Workbench();
$('#previous').onclick=()=>{stop();changeState(app.index-1).catch(report);};$('#next').onclick=()=>{stop();changeState(app.index+1).catch(report);};$('#play').onclick=()=>app.timer?stop():start();$('#speed').onchange=()=>{if(app.timer)start();};
$('#scope-reset').onclick=()=>scopeMap.reset();$('#scope-in').onclick=()=>scopeMap.zoomBy(1.5);$('#scope-out').onclick=()=>scopeMap.zoomBy(1/1.5);
$('#primary').onchange=e=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{indicatorId:e.target.value,spatialLevel:null,selectedMembers:[]});dashboard.clearSelection();if(visual.id===app.mainVisual?.id){app.primary=e.target.value;renderChart().catch(report);}if(visual.zone==='kpi')renderKPIs().catch(report);syncSelectedVisualSidebar();};
$('#secondary').onchange=e=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{secondaryIndicatorId:e.target.value});if(visual.id===app.mainVisual?.id){app.secondary=e.target.value;renderChart().catch(report);}};
$('#top-n').onchange=()=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{topN:Number($('#top-n').value)});if(visual.id===app.mainVisual?.id)renderChart().catch(report);};
$('#selection-mode').onchange=()=>{const visual=selectedVisual();if(!visual)return;dashboard.update(visual.id,{selectionMode:$('#selection-mode').value});if(visual.id===app.mainVisual?.id)renderChart().catch(report);};
$('#clear-selection').onclick=()=>dashboard.clearSelection();$('#sort-dual').onclick=()=>{app.sort=app.sort==='v1'?'v2':'v1';text('#sort-dual',`Sort: Ind. ${app.sort==='v1'?1:2}`);renderChart().catch(report);};
$('#synthetic-indicator').onchange=e=>{selectSynthetic(e.target.value);renderSynthetic();};$('#export').onclick=async()=>{await renderSynthetic();exportCSV();};$('#trajectory-select').onchange=e=>load(e.target.value).catch(report);
let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(app.data){scopeMap.render();renderChart().catch(report);renderSynthetic();}},150);});
const visualBoard=new DashboardVisuals($('#visual-gallery'),dashboard,{metrics:allMetrics,onError:report,onData:(visual,data)=>renderVisualMembers(visual,data.groups),onFocus:focusDynamic,onCompare:compareDynamic,onAdded:applyDynamicLayout});
workbench.onAddVisualization=type=>{if(type==='territorialvisual'){const next=allMetrics().find(metric=>!dashboard.state.kpiIndicatorIds.includes(metric.indicatorID))||allMetrics()[0];if(next){dashboard.addKpi(next.indicatorID);renderKPIs().catch(report);}}else visualBoard.add(type,app.primary);};
workbench.onChangeVisualizationType=type=>{const visual=selectedVisual();if(!visual)return;if(visual.zone==='kpi'||type==='territorialvisual')return;dashboard.update(visual.id,{type});if(visual.id===app.mainVisual?.id)renderChart().catch(report);syncSelectedVisualSidebar();};
$('#remove-main-visual').onpointerdown=event=>event.stopPropagation();$('#remove-main-visual').onclick=()=>{if(app.mainVisual)dashboard.remove(app.mainVisual.id);app.mainVisual=null;$('.chart-panel').hidden=true;};
$('.chart-panel').addEventListener('pointerdown',()=>{if(app.mainVisual)dashboard.selectVisual(app.mainVisual.id);});
let lastCrossFilter='',lastSelectedVisual='',lastDynamicIndicators='',lastLayout='';dashboard.subscribe(state=>{if(!app.data)return;const previousSynthetic=app.synthetic;syncSyntheticChoices();
 const selected=[...state.kpiVisualizations,...state.activeVisualizations].find(visual=>visual.id===state.selectedVisualId),selectedSignature=JSON.stringify(selected||null);
 if(selectedSignature!==lastSelectedVisual){lastSelectedVisual=selectedSignature;syncSelectedVisualSidebar();}
 const dynamicSignature=state.dynamicIndicators.join('|');if(app.ready&&(previousSynthetic!==app.synthetic||dynamicSignature!==lastDynamicIndicators))renderSynthetic();lastDynamicIndicators=dynamicSignature;
 const layoutSignature=JSON.stringify([state.activeVisualizations.map(visual=>visual.id),state.kpiVisualizations.map(visual=>visual.id),state.dynamicLayoutMode,state.dynamicFocusVisualIds,state.dynamicPage,state.kpiPage,state.syntheticLayoutMode,state.syntheticFocusVisualIds,state.syntheticPage]);if(layoutSignature!==lastLayout){lastLayout=layoutSignature;applyDynamicLayout();applySyntheticLayout();}
 const cross=JSON.stringify(state.crossFilters);if(cross!==lastCrossFilter){lastCrossFilter=cross;
 const level=app.mainVisual?.spatialLevel||getMetric(app.primary)?.groups?.[0]?.level;app.selected=new Set(level===state.crossFilters.spatialLevel?state.crossFilters.codes:[]);app.selectionLevel=state.crossFilters.spatialLevel;
 if(state.currentTrajectory?.states?.length)renderChart().catch(report);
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
for(const [selector,zone] of [['#dynamic-pagination','dynamic'],['#synthetic-pagination','synthetic']]){const pager=$(selector);for(const button of pager.querySelectorAll('button'))button.onclick=()=>{const page=dashboard.state[`${zone}Page`]+(button.dataset.pageDirection==='next'?1:-1);dashboard.setPage(zone,page);};}
for(const button of $('#kpi-pagination').querySelectorAll('button'))button.onclick=()=>{dashboard.setPage('kpi',dashboard.state.kpiPage+(button.dataset.pageDirection==='next'?1:-1));renderKPIs().catch(report);};
let mainResizeTimer,syntheticResizeTimer;new ResizeObserver(()=>{clearTimeout(mainResizeTimer);mainResizeTimer=setTimeout(()=>{if(app.data&&app.mainVisual&&!$('.chart-panel').hidden)renderChart().catch(report);},100);}).observe($('.chart-panel'));
new ResizeObserver(()=>{clearTimeout(syntheticResizeTimer);syntheticResizeTimer=setTimeout(()=>{if(app.data)renderSynthetic();},120);}).observe($('#trend-chart'));
async function init(){const catalog=await json('/api/catalog');for(const t of catalog.trajectories)$('#trajectory-select').append(new Option(t.trajID,t.trajID));if(!catalog.trajectories.length)throw new Error('No local trajectory metadata found in analytical/.');await load(catalog.trajectories[0].trajID);}
init().catch(report);
