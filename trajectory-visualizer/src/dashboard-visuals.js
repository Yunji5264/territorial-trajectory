import * as d3 from 'd3';
import {ScopeMap} from './scope-map.js';
import {renderRing} from './ring-visual.js';
import {indicatorGeometryKey,indicatorMapModel,validateIndicatorGeometry} from '../lib/indicator-map.mjs';
import {updateDualSeriesLegend} from './dual-series-legend.js';
import {indicatorSpatialLevels,indicatorTemporalLevels} from '../lib/dashboard-model.mjs';
import {dualAxes} from '../lib/axis.mjs';
import {motionDuration} from './motion.js';
import {dualBarLayout,dualBarRow,measureChartContainer,measureSvgLabelWidth,rankingBarLayout} from '../lib/bar-layout.mjs';
import {hasUsableValue,mergeDualSeries,sortDualSeries} from '../lib/dual-series.mjs';
import {getVisualIndicatorLabel,getVisualIndicatorTitle} from '../lib/indicator-label.mjs';
import {visualRenderKey} from '../lib/visual-render-key.mjs';
import {defaultPrimaryIndicatorId} from '../lib/default-indicator.mjs';
import {createReorderControls} from './card-reorder.js';
import {spatialSelectionActive} from '../lib/spatial-selection.mjs';
import {getSpatialMemberColor} from '../lib/spatial-member-color.mjs';

const el=(tag,label,cls)=>{const node=document.createElement(tag);if(label!=null)node.textContent=label;if(cls)node.className=cls;return node;};
const format=value=>value==null?'—':new Intl.NumberFormat('fr-FR',{maximumFractionDigits:2}).format(value);
const post=async(url,body)=>{const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const json=await response.json();if(!response.ok)throw new Error(json.error||response.statusText);return json;};

export class DashboardVisuals{
 constructor(host,store,{metrics,onError,onData,onFocus,onCompare,onCompareCandidate,onAdded,spatialSelection,renderCoordinator}){
  this.renderCoordinator=renderCoordinator;
  this.host=host;this.store=store;this.metrics=metrics;this.onError=onError;this.onData=onData;this.onFocus=onFocus;this.onCompare=onCompare;this.onCompareCandidate=onCompareCandidate;this.onAdded=onAdded;this.spatialSelection=spatialSelection;this.cards=new Map();this.cache=new Map();
  this.resizeFrames=new Map();this.resizeObserver=new ResizeObserver(entries=>{for(const entry of entries){const id=entry.target.dataset.visualId,visual=this.store.state.activeVisualizations.find(item=>item.id===id),card=this.cards.get(id);if(!visual||!card||entry.target.hidden)continue;
   const size=`${Math.round(entry.contentRect.width)}x${Math.round(entry.contentRect.height)}`;if(size===card.lastSize)continue;card.lastSize=size;
   cancelAnimationFrame(this.resizeFrames.get(id));this.resizeFrames.set(id,requestAnimationFrame(()=>this.render(visual,{resize:true})));}});
  store.subscribe(()=>this.renderAll());
 }
 reset(){for(const [id,card] of this.cards){card.reorder.destroy();card.map?.destroy();this.resizeObserver.unobserve(card.root);cancelAnimationFrame(this.resizeFrames.get(id));}this.cards.clear();this.resizeFrames.clear();this.cache.clear();this.host.replaceChildren();}
 add(type='racingbarv2-2',indicatorId=null){const visual=this.store.add({type,indicatorId:indicatorId||defaultPrimaryIndicatorId(this.metrics(),this.store.state.currentTrajectory?.trajID)});
  if(!this.cards.has(visual.id))this.mount(visual);this.onAdded?.(visual,this.cards.get(visual.id)?.root);return visual;
 }
 mount(visual){
  const root=el('article',null,'panel visual-instance');root.dataset.visualId=visual.id;
  root.tabIndex=0;root.setAttribute('role','group');root.setAttribute('aria-label',`Visualization ${visual.id}`);
  root.addEventListener('pointerdown',()=>this.store.selectVisual(visual.id));
  root.addEventListener('focusin',event=>{if(!event.target.closest('.remove-visual,.layout-action'))this.store.selectVisual(visual.id);});
  const heading=el('div',null,'visual-instance-heading'),title=el('strong','Visualization');
  const actions=el('div',null,'visual-card-actions'),anchorLabel=el('span','First comparison visual','compare-anchor-label'),candidate=el('button','Compare with this','compare-candidate-action'),focus=el('button','Focus','layout-action focus-visual'),compare=el('button','Compare','layout-action compare-visual'),remove=el('button','Remove','remove-visual');anchorLabel.hidden=true;candidate.hidden=true;for(const button of [candidate,focus,compare,remove]){button.type='button';button.onpointerdown=event=>event.stopPropagation();}
  candidate.setAttribute('aria-label',`Choose visualization ${visual.id} as comparison partner`);focus.setAttribute('aria-label',`Focus visualization ${visual.id}`);compare.setAttribute('aria-label',`Compare visualization ${visual.id}`);remove.setAttribute('aria-label',`Remove visualization ${visual.id}`);candidate.onclick=()=>this.onCompareCandidate?.(visual.id);focus.onclick=()=>this.onFocus?.(visual.id);compare.onclick=()=>this.onCompare?.(visual.id);remove.onclick=()=>this.remove(visual.id);
  heading.addEventListener('click',event=>{if(this.store.state.comparisonSelectionMode&&!event.target.closest('.visual-card-actions'))this.onCompareCandidate?.(visual.id);});
  const reorder=createReorderControls({card:root,host:document.querySelector('#dynamic-visual-grid'),zone:'dynamic',store:this.store,getId:()=>visual.id,selector:'.visual-instance',canDrag:()=>this.store.state.dynamicLayoutMode==='grid'&&!this.store.state.comparisonSelectionMode});
  actions.append(reorder.controls,anchorLabel,candidate,focus,compare,remove);heading.append(title,actions);root.append(heading);
  const caption=el('div',null,'small-note visual-caption'),legend=el('div',null,'dual-series-legend'),canvas=el('div',null,'visual-canvas');legend.hidden=true;root.append(caption,legend,canvas);this.host.append(root);
  const card={root,title,caption,legend,canvas,reorder,map:null,revision:0,highlightRevision:0,lastRenderKey:null,lastHighlightKey:null,lastSize:null,geometryKey:null,lineScene:null};this.cards.set(visual.id,card);
  this.resizeObserver.observe(root);this.syncSelection();this.render(visual);return visual;
 }
 unmount(id){const card=this.cards.get(id);card?.reorder.destroy();card?.map?.destroy();if(card)this.resizeObserver.unobserve(card.root);cancelAnimationFrame(this.resizeFrames.get(id));this.resizeFrames.delete(id);card?.root.remove();this.cards.delete(id);}
 remove(id){this.store.remove(id);}
 syncSelection(){for(const [id,card] of this.cards){const selected=id===this.store.state.selectedVisualId;card.root.classList.toggle('selected-visual',selected);card.root.setAttribute('aria-selected',String(selected));}}
 renderAll(){const visuals=this.store.state.activeVisualizations.filter(visual=>visual.role!=='main'),ids=new Set(visuals.map(visual=>visual.id));for(const id of this.cards.keys())if(!ids.has(id))this.unmount(id);
  for(let index=0;index<visuals.length;index++){const visual=visuals[index];if(!this.cards.has(visual.id))this.mount(visual);const root=this.cards.get(visual.id).root;if(this.host.children[index]!==root)this.host.insertBefore(root,this.host.children[index]||null);}
  this.syncSelection();for(const visual of visuals){this.cards.get(visual.id).reorder.refresh();this.render(visual);if(visual.type!=='line')this.updateHighlight(visual).catch(this.onError);}}
 updateHighlight(visual,options={}){return this.renderCoordinator?this.renderCoordinator.track(()=>this.updateHighlightContent(visual,options)):this.updateHighlightContent(visual,options);}
 async updateHighlightContent(visual,{force=false}={}){
  const card=this.cards.get(visual.id),level=card?.displayLevel;if(!card||!level||visual.type==='line')return;
  const selection=this.store.state.crossFilters,key=JSON.stringify([this.store.state.currentTrajectory?.trajID,level,selection,card.displayCodes]);
  if(!force&&card.lastHighlightKey===key)return;
  const revision=++card.highlightRevision;
  const projected=spatialSelectionActive(selection)?await this.spatialSelection.project(selection,level):[];
  if(revision!==card.highlightRevision||!card.root.isConnected)return;
  card.lastHighlightKey=key;
  const codes=new Set(projected),visible=new Set(card.displayCodes||[]),active=[...codes].some(code=>visible.has(code));
  if(card.map){card.map.updateSelection(active?codes:new Set());return;}
  const svg=d3.select(card.canvas),marks=svg.selectAll('rect.primary-bar,rect.secondary-bar,path.ring-segment');
  marks.classed('spatial-selected',item=>active&&codes.has(item?.data?.code||item.code))
   .classed('spatial-muted',item=>active&&!codes.has(item?.data?.code||item.code));
  svg.selectAll('text.category,text.primary-value-label,text.secondary-value-label')
   .classed('spatial-muted',item=>active&&!codes.has(item.code));
 }
 showNoData(card,message){
  card.map?.destroy();card.map=null;card.geometryKey=null;
  card.canvas.replaceChildren(el('p',message,'small-note visual-no-data'));
  for(const key of ['renderer','plotWidth','plotHeight','rowStep','memberCount','visibleSeries','axisMode','axisMax1','axisMax2'])delete card.canvas.dataset[key];
  card.barScene=null;card.lineScene=null;
 }
 clearNoData(card){card.canvas.querySelector(':scope > .visual-no-data')?.remove();}
 async view(visual,stateIndex,spatialLevel,selectedCodes=[]){const trajectory=this.store.state.currentTrajectory;
  const body={state:stateIndex,indicatorId:visual.indicatorId,spatialLevel,temporalLevel:visual.temporalLevel,selectedCodes};
  const key=JSON.stringify([trajectory.trajID,body]);if(!this.cache.has(key))this.cache.set(key,post(`/api/trajectory/${trajectory.trajID}/indicator-view`,body).catch(error=>{this.cache.delete(key);throw error;}));
  return this.cache.get(key);
 }
 render(visual,options={}){return this.renderCoordinator?this.renderCoordinator.track(()=>this.renderContent(visual,options)):this.renderContent(visual,options);}
 async renderContent(visual,{resize=false}={}){const card=this.cards.get(visual.id),trajectory=this.store.state.currentTrajectory;if(!card||!trajectory)return;
  const renderKey=visualRenderKey(trajectory.trajID,this.store.state.currentStateIndex,this.store.state.currentTemporalContext,visual,this.store.state.crossFilters);
  if(!resize&&renderKey===card.lastRenderKey)return;card.lastRenderKey=renderKey;
  const token=++card.revision,stateIndex=this.store.state.currentStateIndex;
  const definitions=this.metrics(),associated=trajectory.states[stateIndex].metrics;
  const definition=definitions.find(metric=>metric.indicatorID===visual.indicatorId),isDual=visual.type==='racingbarv3-2',secondaryDefinition=isDual?definitions.find(metric=>metric.indicatorID===visual.secondaryIndicatorId):null;
  card.title.textContent=getVisualIndicatorTitle(getVisualIndicatorLabel(visual,'primary',definition),isDual?getVisualIndicatorLabel(visual,'secondary',secondaryDefinition):null);
  card.legend.hidden=!isDual;if(isDual)updateDualSeriesLegend(card.legend,getVisualIndicatorLabel(visual,'primary',definition),getVisualIndicatorLabel(visual,'secondary',secondaryDefinition));
  const primaryAssociated=associated.some(metric=>metric.indicatorID===visual.indicatorId),secondaryAssociated=Boolean(secondaryDefinition&&associated.some(metric=>metric.indicatorID===visual.secondaryIndicatorId));
  if(!definition&&(!isDual||!secondaryDefinition)){card.caption.textContent='Indicator is unavailable';this.showNoData(card,'No observations in this state.');return;}
  const missingMap=visual.type==='map'&&!primaryAssociated&&!secondaryAssociated;
  if(!primaryAssociated&&!secondaryAssociated&&!missingMap){
   card.caption.textContent='Indicator is not associated with this trajectory state.';
   this.showNoData(card,'No observations in this state.');return;
  }
  const capabilityDefinition=primaryAssociated||missingMap?definition:secondaryDefinition,metadataLevels=indicatorSpatialLevels(trajectory.states[stateIndex],capabilityDefinition);
  const initialLevel=metadataLevels.includes(visual.spatialLevel)?visual.spatialLevel:
   metadataLevels.includes(trajectory.states[stateIndex].scope.spatialScope.spatialScopeLevel)?trajectory.states[stateIndex].scope.spatialScope.spatialScopeLevel:metadataLevels.at(-1)||(missingMap?trajectory.states[stateIndex].scope.spatialScope.spatialScopeLevel:null);
  const temporalLevels=indicatorTemporalLevels(trajectory.states[stateIndex],capabilityDefinition),scopeTemporal=trajectory.states[stateIndex].scope.temporalScope.temporalScopeLevel;
  const initialTemporal=temporalLevels.includes(visual.temporalLevel)?visual.temporalLevel:temporalLevels.includes(scopeTemporal)?scopeTemporal:temporalLevels[0]||scopeTemporal;
  if(visual.spatialLevel!==initialLevel||visual.temporalLevel!==initialTemporal){this.store.update(visual.id,{spatialLevel:initialLevel,temporalLevel:initialTemporal,selectedMembers:visual.spatialLevel===initialLevel?visual.selectedMembers:[]},{record:false});return;}
  try{
   const availableVisual=primaryAssociated?visual:{...visual,indicatorId:visual.secondaryIndicatorId};
   let overview=missingMap?{indicatorID:visual.indicatorId,name:definition.name,groups:[],value:null,spatialLevel:visual.spatialLevel}:await this.view(availableVisual,stateIndex,visual.spatialLevel);if(token!==card.revision)return;
   const memberOverview=overview;
   if(!primaryAssociated)overview={...overview,indicatorID:visual.indicatorId,name:definition?.name||'Primary indicator',groups:[],value:null};
   this.onData?.(visual,memberOverview);
   if(visual.spatialLevel!==overview.spatialLevel){this.store.update(visual.id,{spatialLevel:overview.spatialLevel},{record:false});return;}
   const effective=[...visual.selectedMembers];let data=missingMap?overview:effective.length?await this.view(availableVisual,stateIndex,overview.spatialLevel,effective):overview;
   if(token!==card.revision)return;
   if(!primaryAssociated)data={...data,indicatorID:visual.indicatorId,name:definition?.name||'Primary indicator',groups:[],value:null};
   const primaryLabel=getVisualIndicatorLabel(visual,'primary',data),secondaryLabel=getVisualIndicatorLabel(visual,'secondary',secondaryDefinition),displayData={...data,name:primaryLabel,secondaryName:secondaryLabel,selectedCodes:effective};
   card.displayLevel=data.spatialLevel;card.displayCodes=data.groups.map(group=>group.code);
   card.title.textContent=getVisualIndicatorTitle(primaryLabel,isDual?secondaryLabel:null);
   card.caption.textContent=`${trajectory.states[stateIndex].label} · ${overview.spatialLevel.toUpperCase()} · ${(visual.temporalLevel||scopeTemporal).toUpperCase()} · ${data.groups.length} members`;
   if(visual.type==='map')await this.drawMap(card,visual,displayData,token,resize);
   else if(visual.type==='line')await this.drawLine(card,visual,displayData,token);
   else if(visual.type==='anneau')this.drawRing(card,visual,displayData);
   else if(visual.type==='racingbarv3-2')await this.drawBars(card,visual,displayData,token,true);
   else this.drawBars(card,visual,displayData,token,false);
   if(visual.type!=='line')await this.updateHighlight(visual,{force:true});
  }catch(error){if(token===card.revision){card.caption.textContent=error.message;this.showNoData(card,error.message);this.onError?.(error);}}
 }
 async drawMap(card,visual,data,token,resize=false){
  card.barScene=null;card.lineScene=null;
  const stateIndex=this.store.state.currentStateIndex,trajectory=this.store.state.currentTrajectory,state=trajectory.states[stateIndex];
  const key=indicatorGeometryKey(trajectory.trajID,state.scope.spatialScope,data.spatialLevel);
  if(card.map&&card.geometryKey===key&&card.mapAttribute===visual.spatialAttribute){const model=indicatorMapModel({level:data.spatialLevel,features:card.map.features},data.groups,visual.spatialAttribute);card.displayCodes=model.codes;this.clearNoData(card);card.map.updateData(model.values);if(resize)card.map.resize();return;}
  if(!this.cache.has(`geometry:${key}`))this.cache.set(`geometry:${key}`,post(`/api/trajectory/${trajectory.trajID}/geometry`,{state:stateIndex,level:data.spatialLevel}).then(validateIndicatorGeometry).catch(error=>{this.cache.delete(`geometry:${key}`);throw error;}));
  const collection=await this.cache.get(`geometry:${key}`);if(token!==card.revision)return;
  this.clearNoData(card);
  if(!card.map||!card.map.svg.node()?.isConnected){card.map?.destroy();card.canvas.replaceChildren();card.map=new ScopeMap(card.canvas,{select:code=>this.store.select(card.displayLevel,code)});}
  const model=indicatorMapModel(collection,data.groups,visual.spatialAttribute);
  card.map.setData({...collection,features:model.features},model.values);card.geometryKey=key;card.mapAttribute=visual.spatialAttribute;card.displayCodes=model.codes;
 }
 async drawBars(card,visual,data,token,dual){
  card.map?.destroy();card.map=null;card.lineScene=null;
  let values=data.groups.filter(g=>Number.isFinite(g.value)),hasPrimary=values.length>0,hasSecondary=false;
  if(dual){let secondaryGroups=[];
   if(visual.secondaryIndicatorId){try{const other=await this.view({...visual,indicatorId:visual.secondaryIndicatorId},this.store.state.currentStateIndex,data.spatialLevel,data.selectedCodes);secondaryGroups=other.groups;}catch{/* A missing series must not suppress the available series. */}}
   if(token!==card.revision)return;const merged=mergeDualSeries(data.groups,secondaryGroups);hasPrimary=merged.hasPrimary;hasSecondary=merged.hasSecondary;values=sortDualSeries(merged.rows,visual.sortBy||'v1');
  }else values=values.sort((a,b)=>b.value-a.value);
  values=values.slice(0,Number(visual.topN)||10);card.displayCodes=values.map(group=>group.code);
  if(!values.length){this.showNoData(card,'No observations in this state.');return;}
  this.clearNoData(card);
  const paired=dual&&hasPrimary&&hasSecondary,{width,height}=measureChartContainer(card.canvas);
  if(card.barScene?.type!==visual.type||!card.barScene.svg.node()?.isConnected){card.canvas.replaceChildren();card.barScene={type:visual.type,svg:d3.select(card.canvas).append('svg').attr('role','img')};}
  const svg=card.barScene.svg.attr('viewBox',`0 0 ${width} ${height}`).attr('width','100%').attr('height','100%').attr('preserveAspectRatio','none').style('height','100%').attr('aria-label',`${data.name}${dual?` and ${data.secondaryName}`:''} ${dual?'dual comparison':'ranking'} at ${data.spatialLevel}`);
  const labelWidth=dual?measureSvgLabelWidth(svg.node(),values.map(group=>visual.spatialAttribute==='code'?group.code:group.name),'category'):0;
  const layout=dual?dualBarLayout(width,height,values.length,labelWidth):rankingBarLayout(width,height,values.length),{margin,plotHeight,rowStep}=layout;
  card.canvas.dataset.renderer=dual?'dual-bars':'ranking-bars';card.canvas.dataset.plotWidth=String(Math.round(layout.plotWidth));card.canvas.dataset.plotHeight=String(Math.round(plotHeight));card.canvas.dataset.rowStep=String(rowStep);card.canvas.dataset.memberCount=String(values.length);
  card.canvas.dataset.visibleSeries=dual?[hasPrimary?'primary':null,hasSecondary?'secondary':null].filter(Boolean).join(','):'primary';
  const primaryValues=values.filter(g=>hasUsableValue(dual?g.value1:g.value)),secondaryValues=dual?values.filter(g=>hasUsableValue(g.value2)):[],primaryMax=d3.max(primaryValues,g=>dual?g.value1:g.value)||0,secondaryMax=d3.max(secondaryValues,g=>g.value2)||0,primaryMin=d3.min(primaryValues,g=>dual?g.value1:g.value)||0,secondaryMin=d3.min(secondaryValues,g=>g.value2)||0;
  const axis=paired?dualAxes(primaryMax,secondaryMax,visual.axisMode||'auto'):null,activeMaximum=hasPrimary?primaryMax:secondaryMax;
  if(dual)updateDualSeriesLegend(card.legend,data.name,data.secondaryName,{independent:paired&&axis.mode==='independent'});
  if(paired){card.canvas.dataset.axisMode=axis.mode;card.canvas.dataset.axisMax1=axis.first.maximum;card.canvas.dataset.axisMax2=axis.second.maximum;}else{delete card.canvas.dataset.axisMode;delete card.canvas.dataset.axisMax1;delete card.canvas.dataset.axisMax2;}
  const activeMinimum=hasPrimary?primaryMin:secondaryMin,x=d3.scaleLinear().domain([Math.min(0,paired?primaryMin:activeMinimum),paired?axis.first.maximum:activeMaximum||1]).range([margin.left,width-margin.right]);
  const xSecond=paired?d3.scaleLinear().domain([Math.min(0,secondaryMin),axis.second.maximum]).range([margin.left,width-margin.right]):x;
  const duration=motionDuration('chart');
  svg.selectAll('g.secondary-value-axis').interrupt().remove();
  svg.selectAll('g.value-axis').data([null]).join('g').attr('class','value-axis').attr('transform',`translate(0,${margin.top})`).transition().duration(duration).call(d3.axisTop(hasPrimary?x:xSecond).ticks(4).tickFormat(d3.format('~s')));
  const rowIndex=new Map(values.map((value,index)=>[value.code,index]));
  const dualRows=dual?new Map(values.map((value,index)=>[value.code,dualBarRow(layout,index,{primary:hasUsableValue(value.value1),secondary:hasUsableValue(value.value2),top:margin.top})])):null;
  const rowTop=g=>margin.top+(rowIndex.get(g.code)||0)*rowStep;
  const dualRow=g=>dualRows.get(g.code);
  const categoryY=g=>dual?dualRow(g).center:rowTop(g)+rowStep/2;
  const loneHeight=paired?layout.singleHeight:layout.barHeight,loneY=g=>rowTop(g)+(rowStep-loneHeight)/2;
  const primaryY=g=>dual?dualRow(g).primaryY:loneY(g),primaryHeight=g=>dual?dualRow(g).primaryHeight:loneHeight;
  const secondaryY=g=>dualRow(g).secondaryY,secondaryHeight=g=>dualRow(g).secondaryHeight;
  svg.selectAll('text.category').data(values,g=>g.code).join(enter=>enter.append('text').attr('class','category').attr('opacity',0),update=>update,exit=>exit.transition().duration(duration).attr('opacity',0).remove()).attr('x',margin.left-8).attr('text-anchor','end').attr('dominant-baseline','central').text(g=>visual.spatialAttribute==='code'?g.code:g.name)
   .transition().duration(duration).attr('opacity',1).attr('y',categoryY);
  svg.selectAll('rect.primary-bar').data(primaryValues,g=>g.code).join(enter=>enter.append('rect').attr('class','primary-bar').attr('x',x(0)).attr('width',0).attr('opacity',0),update=>update,exit=>exit.transition().duration(duration).attr('width',0).attr('opacity',0).remove())
   .style('fill',g=>dual?null:getSpatialMemberColor({level:data.spatialLevel,memberId:g.code}))
   .style('cursor','pointer').on('click',(_,g)=>this.store.select(data.spatialLevel,g.code))
   .transition().duration(duration).attr('opacity',1).attr('y',primaryY).attr('height',primaryHeight)
   .attr('x',g=>x(Math.min(0,dual?g.value1:g.value))).attr('width',g=>Math.abs(x(dual?g.value1:g.value)-x(0)));
  svg.selectAll('rect.secondary-bar').data(secondaryValues,g=>g.code).join(enter=>enter.append('rect').attr('class','secondary-bar').attr('x',xSecond(0)).attr('width',0).attr('opacity',0),update=>update,exit=>exit.transition().duration(duration).attr('width',0).attr('opacity',0).remove())
   .style('cursor','pointer').on('click',(_,g)=>this.store.select(data.spatialLevel,g.code))
   .transition().duration(duration).attr('opacity',1).attr('y',secondaryY).attr('height',secondaryHeight).attr('x',g=>xSecond(Math.min(0,g.value2))).attr('width',g=>Math.abs(xSecond(g.value2)-xSecond(0)));
  svg.selectAll('text.primary-value-label').data(primaryValues,g=>g.code).join(enter=>enter.append('text').attr('class','primary-value-label value-label').attr('opacity',0),update=>update,exit=>exit.transition().duration(duration).attr('opacity',0).remove()).attr('dominant-baseline','central').text(g=>format(dual?g.value1:g.value))
   .transition().duration(duration).attr('opacity',1).attr('x',g=>x(dual?g.value1:g.value)+4).attr('y',g=>primaryY(g)+primaryHeight(g)/2);
  svg.selectAll('text.secondary-value-label').data(secondaryValues,g=>g.code).join(enter=>enter.append('text').attr('class','secondary-value-label').attr('opacity',0),update=>update,exit=>exit.transition().duration(duration).attr('opacity',0).remove()).attr('dominant-baseline','central').text(g=>format(g.value2))
   .transition().duration(duration).attr('opacity',1).attr('x',g=>xSecond(g.value2)+4).attr('y',g=>secondaryY(g)+secondaryHeight(g)/2);
 }
 drawRing(card,visual,data){
  card.map?.destroy();card.map=null;card.barScene=null;card.lineScene=null;
  const values=data.groups.filter(group=>Number.isFinite(group.value)&&group.value>=0).sort((a,b)=>b.value-a.value).slice(0,Number(visual.topN)||10);
  card.displayCodes=values.map(group=>group.code);this.clearNoData(card);
  renderRing(card.canvas,values.map(group=>({code:group.code,name:visual.spatialAttribute==='code'?group.code:group.name,value:group.value})),
   {name:data.name,spatialLevel:data.spatialLevel,select:code=>this.store.select(data.spatialLevel,code)});
 }
 async drawLine(card,visual,data,token){card.map?.destroy();card.map=null;card.barScene=null;
  const trajectory=this.store.state.currentTrajectory;
  const context=await this.spatialSelection.effective(visual),width=card.canvas.clientWidth||600,height=Math.max(220,card.canvas.clientHeight||230),sceneKey=JSON.stringify([trajectory.trajID,visual.indicatorId,context,visual.temporalLevel]);
   if(card.lineScene?.key===sceneKey&&card.lineScene.width===width&&card.lineScene.svg.node()?.isConnected){this.clearNoData(card);card.lineScene.svg.attr('aria-label',`${data.name} trajectory line`);this.updateLineMarker(card);return;}
  const series=await Promise.all(trajectory.states.map(async(state,index)=>{
   if(context.empty)return {index,label:state.label,value:null};
   try{const view=await this.view(visual,index,context.spatialLevel,context.codes);return {index,label:state.label,value:view.value};}catch{return {index,label:state.label,value:null};}
  }));if(token!==card.revision)return;
   this.clearNoData(card);card.canvas.replaceChildren();const svg=d3.select(card.canvas).append('svg').attr('viewBox',`0 0 ${width} ${height}`).attr('role','img').attr('aria-label',`${data.name} trajectory line`);
  const x=d3.scalePoint().domain(series.map(d=>d.index)).range([55,width-20]).padding(.1),values=series.map(d=>d.value).filter(Number.isFinite),y=d3.scaleLinear().domain(values.length?d3.extent(values):[0,1]).nice().range([height-35,15]);
  svg.append('g').attr('transform',`translate(0,${height-35})`).call(d3.axisBottom(x).tickFormat(i=>series[i].label));svg.append('g').attr('transform','translate(55,0)').call(d3.axisLeft(y).ticks(4));
  const line=d3.line().defined(d=>d.value!=null).x(d=>x(d.index)).y(d=>y(d.value));svg.append('path').datum(series).attr('fill','none').attr('stroke','#397a62').attr('stroke-width',2.5).attr('d',line);
  svg.append('circle').attr('class','playback-marker').attr('r',7);card.lineScene={key:sceneKey,width,series,x,y,svg};this.updateLineMarker(card);
 }
 updateLineMarker(card){const scene=card.lineScene;if(!scene)return;const current=scene.series[this.store.state.currentStateIndex],marker=scene.svg.select('.playback-marker');marker.style('display',current?.value==null?'none':null);if(current?.value!=null)marker.transition().duration(motionDuration('playback')).attr('cx',scene.x(current.index)).attr('cy',scene.y(current.value));}
}
