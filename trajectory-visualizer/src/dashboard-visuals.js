import * as d3 from 'd3';
import {ScopeMap} from './scope-map.js';
import {indicatorSpatialLevels,indicatorTemporalLevels} from '../lib/dashboard-model.mjs';
import {dualAxes} from '../lib/axis.mjs';
import {motionDuration} from './motion.js';
import {dualBarLayout,measureChartContainer,rankingBarLayout} from '../lib/bar-layout.mjs';

const TYPES=[['racingbarv2-2','Ranking bars'],['racingbarv3-2','Dual bars'],['map','Indicator map'],['line','Trajectory line'],['anneau','Ring / composition']];
const el=(tag,label,cls)=>{const node=document.createElement(tag);if(label!=null)node.textContent=label;if(cls)node.className=cls;return node;};
const format=value=>value==null?'—':new Intl.NumberFormat('fr-FR',{maximumFractionDigits:2}).format(value);
const post=async(url,body)=>{const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const json=await response.json();if(!response.ok)throw new Error(json.error||response.statusText);return json;};

export class DashboardVisuals{
 constructor(host,store,{metrics,onError,onData,onFocus,onCompare,onAdded}){
  this.host=host;this.store=store;this.metrics=metrics;this.onError=onError;this.onData=onData;this.onFocus=onFocus;this.onCompare=onCompare;this.onAdded=onAdded;this.cards=new Map();this.cache=new Map();
  this.resizeFrames=new Map();this.resizeObserver=new ResizeObserver(entries=>{for(const entry of entries){const id=entry.target.dataset.visualId,visual=this.store.state.activeVisualizations.find(item=>item.id===id);if(!visual||entry.target.hidden)continue;cancelAnimationFrame(this.resizeFrames.get(id));this.resizeFrames.set(id,requestAnimationFrame(()=>this.render(visual)));}});
  this.lastRenderSignature='';store.subscribe(state=>{this.syncSelection();const signature=JSON.stringify([state.currentTrajectory?.trajID,state.currentStateIndex,state.crossFilters,state.activeVisualizations]);if(signature===this.lastRenderSignature)return;this.lastRenderSignature=signature;this.renderAll();});
 }
 reset(){for(const card of this.cards.values()){card.map?.destroy();this.resizeObserver.unobserve(card.root);}this.cards.clear();this.cache.clear();this.lastRenderSignature='';this.host.replaceChildren();}
 add(type='racingbarv2-2',indicatorId=null){const visual=this.store.add({type,indicatorId:indicatorId||this.metrics()[0]?.indicatorID});
  this.mount(visual);this.onAdded?.(visual,this.cards.get(visual.id)?.root);return visual;
 }
 mount(visual){
  const root=el('article',null,'panel visual-instance');root.dataset.visualId=visual.id;
  root.tabIndex=0;root.setAttribute('role','group');root.setAttribute('aria-label',`Visualization ${visual.id}`);
  root.addEventListener('pointerdown',()=>this.store.selectVisual(visual.id));
  root.addEventListener('focusin',event=>{if(!event.target.closest('.remove-visual,.layout-action'))this.store.selectVisual(visual.id);});
  const heading=el('div',null,'visual-instance-heading'),title=el('strong','Visualization');
  const actions=el('div',null,'visual-card-actions'),focus=el('button','Focus','layout-action focus-visual'),compare=el('button','Compare','layout-action compare-visual'),remove=el('button','Remove','remove-visual');for(const button of [focus,compare,remove]){button.type='button';button.onpointerdown=event=>event.stopPropagation();}
  focus.setAttribute('aria-label',`Focus visualization ${visual.id}`);compare.setAttribute('aria-label',`Compare visualization ${visual.id}`);remove.setAttribute('aria-label',`Remove visualization ${visual.id}`);focus.onclick=()=>this.onFocus?.(visual.id);compare.onclick=()=>this.onCompare?.(visual.id);remove.onclick=()=>this.remove(visual.id);
  actions.append(focus,compare,remove);heading.append(title,actions);root.append(heading);
  const caption=el('div',null,'small-note visual-caption'),canvas=el('div',null,'visual-canvas');root.append(caption,canvas);this.host.append(root);
  const card={root,title,caption,canvas,map:null,revision:0,lastKey:null,lineScene:null};this.cards.set(visual.id,card);
  this.resizeObserver.observe(root);this.syncSelection();this.render(visual);return visual;
 }
 remove(id){const card=this.cards.get(id);card?.map?.destroy();if(card)this.resizeObserver.unobserve(card.root);card?.root.remove();this.cards.delete(id);this.store.remove(id);}
 syncSelection(){for(const [id,card] of this.cards){const selected=id===this.store.state.selectedVisualId;card.root.classList.toggle('selected-visual',selected);card.root.setAttribute('aria-selected',String(selected));}}
 renderAll(){this.syncSelection();for(const visual of this.store.state.activeVisualizations)if(this.cards.has(visual.id))this.render(visual);}
 async view(visual,stateIndex,spatialLevel,selectedCodes=[]){const trajectory=this.store.state.currentTrajectory;
  const body={state:stateIndex,indicatorId:visual.indicatorId,spatialLevel,temporalLevel:visual.temporalLevel,selectedCodes};
  const key=JSON.stringify([trajectory.trajID,body]);if(!this.cache.has(key))this.cache.set(key,post(`/api/trajectory/${trajectory.trajID}/indicator-view`,body).catch(error=>{this.cache.delete(key);throw error;}));
  return this.cache.get(key);
 }
 async render(visual){const card=this.cards.get(visual.id),trajectory=this.store.state.currentTrajectory;if(!card||!trajectory)return;
  const token=++card.revision,stateIndex=this.store.state.currentStateIndex;
  const definitions=this.metrics(),associated=trajectory.states[stateIndex].metrics;
  const definition=definitions.find(metric=>metric.indicatorID===visual.indicatorId);
  if(!definition){card.caption.textContent='Indicator is unavailable';return;}
  if(!associated.some(metric=>metric.indicatorID===visual.indicatorId)){
   card.caption.textContent='Indicator is not associated with this trajectory state.';
   card.canvas.replaceChildren(el('p','No observations in this state.','small-note'));return;
  }
  const metadataLevels=indicatorSpatialLevels(trajectory.states[stateIndex],definition);
  const initialLevel=metadataLevels.includes(visual.spatialLevel)?visual.spatialLevel:
   metadataLevels.includes(trajectory.states[stateIndex].scope.spatialScope.spatialScopeLevel)?trajectory.states[stateIndex].scope.spatialScope.spatialScopeLevel:metadataLevels.at(-1)||null;
  const temporalLevels=indicatorTemporalLevels(trajectory.states[stateIndex],definition),scopeTemporal=trajectory.states[stateIndex].scope.temporalScope.temporalScopeLevel;
  const initialTemporal=temporalLevels.includes(visual.temporalLevel)?visual.temporalLevel:temporalLevels.includes(scopeTemporal)?scopeTemporal:temporalLevels[0]||scopeTemporal;
  if(visual.spatialLevel!==initialLevel||visual.temporalLevel!==initialTemporal){this.store.update(visual.id,{spatialLevel:initialLevel,temporalLevel:initialTemporal,selectedMembers:visual.spatialLevel===initialLevel?visual.selectedMembers:[]});return;}
  try{
   const overview=await this.view(visual,stateIndex,visual.spatialLevel);if(token!==card.revision)return;
   this.onData?.(visual,overview);
   if(visual.spatialLevel!==overview.spatialLevel){this.store.update(visual.id,{spatialLevel:overview.spatialLevel});return;}
   const shared=this.store.state.crossFilters,local=new Set(visual.selectedMembers);
   if(shared.spatialLevel===overview.spatialLevel&&shared.codes.length){const sharedSet=new Set(shared.codes);if(local.size){for(const code of [...local])if(!sharedSet.has(code))local.delete(code);}else for(const code of sharedSet)local.add(code);}
   const effective=[...local];let data=effective.length?await this.view(visual,stateIndex,overview.spatialLevel,effective):overview;
   if(token!==card.revision)return;
   if(shared.spatialLevel===overview.spatialLevel&&shared.codes.length&&visual.selectedMembers.length&&!effective.length)data={...overview,groups:[],value:null};
   card.title.textContent=`${data.name} · ${TYPES.find(([type])=>type===visual.type)?.[1]||visual.type}`;
   card.caption.textContent=`${trajectory.states[stateIndex].label} · ${overview.spatialLevel.toUpperCase()} · ${(visual.temporalLevel||scopeTemporal).toUpperCase()} · ${data.groups.length} members`;
   if(visual.type==='map')await this.drawMap(card,visual,data,token);
   else if(visual.type==='line')await this.drawLine(card,visual,data,token);
   else if(visual.type==='anneau')this.drawRing(card,visual,data);
   else if(visual.type==='racingbarv3-2')await this.drawBars(card,visual,data,token,true);
   else this.drawBars(card,visual,data,token,false);
  }catch(error){if(token===card.revision){card.caption.textContent=error.message;card.canvas.replaceChildren(el('p',error.message,'small-note'));this.onError?.(error);}}
 }
 async drawMap(card,visual,data,token){
  card.barScene=null;card.lineScene=null;
  if(!data.groups.length){if(card.map)card.map.setData({type:'FeatureCollection',features:[]},new Map(),new Set());else card.canvas.replaceChildren(el('p','No observations for this selection.','small-note'));return;}
  const key=JSON.stringify([this.store.state.currentTrajectory.trajID,data.spatialLevel,data.groups.map(g=>g.code)]);
  if(!this.cache.has(`geometry:${key}`))this.cache.set(`geometry:${key}`,post(`/api/trajectory/${this.store.state.currentTrajectory.trajID}/geometry`,{level:data.spatialLevel,codes:data.groups.map(g=>g.code)}));
  const collection=await this.cache.get(`geometry:${key}`);if(token!==card.revision)return;
  if(!card.map){card.canvas.replaceChildren();card.map=new ScopeMap(card.canvas,{select:code=>this.store.select(data.spatialLevel,code)});}
  const label=visual.spatialAttribute==='code';const features=collection.features.map(feature=>({...feature,properties:{...feature.properties,name:label?feature.properties.code:data.groups.find(g=>g.code===feature.properties.code)?.name||feature.properties.name}}));
  card.map.setData({...collection,features},new Map(data.groups.map(g=>[g.code,g.value])),new Set(this.store.state.crossFilters.spatialLevel===data.spatialLevel?this.store.state.crossFilters.codes:[]));
 }
 async drawBars(card,visual,data,token,dual){
  card.map?.destroy();card.map=null;card.lineScene=null;
  let values=data.groups.filter(g=>Number.isFinite(g.value));let second=new Map();
  if(dual&&visual.secondaryIndicatorId){const other=await this.view({...visual,indicatorId:visual.secondaryIndicatorId},this.store.state.currentStateIndex,data.spatialLevel,visual.selectedMembers);if(token!==card.revision)return;second=new Map(other.groups.map(g=>[g.code,g.value]));values=values.filter(g=>Number.isFinite(second.get(g.code)));}
  const paired=dual&&second.size>0;
  values=values.sort((a,b)=>b.value-a.value).slice(0,Number(visual.topN)||10);
  if(!values.length){card.barScene=null;card.canvas.replaceChildren(el('p','No observations for this selection.','small-note'));return;}
  const {width,height}=measureChartContainer(card.canvas),layout=dual?dualBarLayout(width,height,values.length):rankingBarLayout(width,height,values.length),{margin,plotHeight,rowStep}=layout;
  card.canvas.dataset.renderer=dual?'dual-bars':'ranking-bars';card.canvas.dataset.plotWidth=String(Math.round(layout.plotWidth));card.canvas.dataset.plotHeight=String(Math.round(plotHeight));card.canvas.dataset.rowStep=String(rowStep);card.canvas.dataset.memberCount=String(values.length);
  if(card.barScene?.type!==visual.type){card.canvas.replaceChildren();card.barScene={type:visual.type,svg:d3.select(card.canvas).append('svg').attr('role','img')};}
  const svg=card.barScene.svg.attr('viewBox',`0 0 ${width} ${height}`).attr('width','100%').attr('height','100%').attr('preserveAspectRatio','none').style('height','100%').attr('aria-label',`${data.name} ${dual?'dual comparison':'ranking'} at ${data.spatialLevel}`);
  const maximum=d3.max(values,g=>Math.max(g.value,second.get(g.code)||0))||1,axis=paired?dualAxes(d3.max(values,g=>g.value)||0,d3.max(values,g=>second.get(g.code))||0,visual.axisMode||'auto'):null;
  if(paired){card.canvas.dataset.axisMode=axis.mode;card.canvas.dataset.axisMax1=axis.first.maximum;card.canvas.dataset.axisMax2=axis.second.maximum;}else{delete card.canvas.dataset.axisMode;delete card.canvas.dataset.axisMax1;delete card.canvas.dataset.axisMax2;}
  const x=d3.scaleLinear().domain([Math.min(0,d3.min(values,g=>g.value)),paired?axis.first.maximum:maximum]).range([margin.left,width-margin.right]);
  const xSecond=paired?d3.scaleLinear().domain([0,axis.second.maximum]).range([margin.left,width-margin.right]):x;
  const duration=motionDuration('chart');
  svg.selectAll('g.value-axis').data([null]).join('g').attr('class','value-axis').attr('transform',`translate(0,${height-margin.bottom})`).transition().duration(duration).call(d3.axisBottom(x).ticks(4).tickFormat(d3.format('~s')));
  svg.selectAll('g.secondary-value-axis').data(paired?[null]:[]).join('g').attr('class','secondary-value-axis').attr('transform',`translate(0,${margin.top})`).transition().duration(duration).call(d3.axisTop(xSecond).ticks(4).tickFormat(d3.format('~s')));
  const rowIndex=new Map(values.map((value,index)=>[value.code,index]));
  const rowTop=g=>margin.top+(rowIndex.get(g.code)||0)*rowStep;
  const categoryY=g=>rowTop(g)+rowStep/2+4;
  const primaryY=g=>dual?rowTop(g)+layout.rowOffset:rowTop(g)+layout.rowOffset;
  const primaryHeight=dual?layout.subHeight:layout.barHeight;
  const secondaryY=g=>rowTop(g)+layout.rowOffset+layout.subHeight+layout.pairGap;
  svg.selectAll('text.category').data(values,g=>g.code).join(enter=>enter.append('text').attr('class','category').attr('opacity',0),update=>update,exit=>exit.transition().duration(duration).attr('opacity',0).remove()).attr('x',margin.left-8).attr('text-anchor','end').text(g=>visual.spatialAttribute==='code'?g.code:g.name)
   .transition().duration(duration).attr('opacity',1).attr('y',categoryY);
  svg.selectAll('rect.primary-bar').data(values,g=>g.code).join(enter=>enter.append('rect').attr('class','primary-bar').attr('x',x(0)).attr('width',0).attr('opacity',0),update=>update,exit=>exit.transition().duration(duration).attr('width',0).attr('opacity',0).remove())
   .style('cursor','pointer').on('click',(_,g)=>this.store.select(data.spatialLevel,g.code))
   .transition().duration(duration).attr('opacity',1).attr('y',primaryY).attr('height',primaryHeight).attr('x',g=>x(Math.min(0,g.value))).attr('width',g=>Math.abs(x(g.value)-x(0)));
  svg.selectAll('rect.secondary-bar').data(paired?values:[],g=>g.code).join(enter=>enter.append('rect').attr('class','secondary-bar').attr('x',x(0)).attr('width',0).attr('opacity',0),update=>update,exit=>exit.transition().duration(duration).attr('width',0).attr('opacity',0).remove())
   .style('cursor','pointer').on('click',(_,g)=>this.store.select(data.spatialLevel,g.code))
   .transition().duration(duration).attr('opacity',1).attr('y',secondaryY).attr('height',dual?layout.subHeight:0).attr('width',g=>Math.max(0,xSecond(second.get(g.code))-xSecond(0)));
  svg.selectAll('text.primary-value-label').data(values,g=>g.code).join(enter=>enter.append('text').attr('class','primary-value-label value-label').attr('opacity',0),update=>update,exit=>exit.transition().duration(duration).attr('opacity',0).remove()).text(g=>format(g.value))
   .transition().duration(duration).attr('opacity',1).attr('x',g=>x(g.value)+4).attr('y',g=>primaryY(g)+primaryHeight/2+4);
  svg.selectAll('text.secondary-value-label').data(paired?values:[],g=>g.code).join(enter=>enter.append('text').attr('class','secondary-value-label').attr('opacity',0),update=>update,exit=>exit.transition().duration(duration).attr('opacity',0).remove()).text(g=>format(second.get(g.code)))
   .transition().duration(duration).attr('opacity',1).attr('x',g=>xSecond(second.get(g.code))+4).attr('y',g=>secondaryY(g)+layout.subHeight/2+4);
 }
 drawRing(card,visual,data){card.map?.destroy();card.map=null;card.barScene=null;card.lineScene=null;const values=data.groups.filter(group=>Number.isFinite(group.value)&&group.value>=0).sort((a,b)=>b.value-a.value).slice(0,Number(visual.topN)||10);card.canvas.replaceChildren();if(!values.length){card.canvas.append(el('p','No additive observations for this selection.','small-note'));return;}const width=card.canvas.clientWidth||500,height=card.canvas.clientHeight||260,radius=Math.max(55,Math.min(width,height)/2-24),svg=d3.select(card.canvas).append('svg').attr('viewBox',`0 0 ${width} ${height}`).attr('role','img').attr('aria-label',`${data.name} composition`),group=svg.append('g').attr('transform',`translate(${width/2},${height/2})`),pie=d3.pie().value(item=>item.value).sort(null)(values),arc=d3.arc().innerRadius(radius*.52).outerRadius(radius),color=d3.scaleOrdinal(d3.schemeTableau10);group.selectAll('path').data(pie).join('path').attr('class','ring-segment').attr('d',arc).attr('fill',(_,index)=>color(index)).attr('stroke','#fff').style('cursor','pointer').on('click',(_,item)=>this.store.select(data.spatialLevel,item.data.code)).append('title').text(item=>`${visual.spatialAttribute==='code'?item.data.code:item.data.name}: ${format(item.data.value)}`);group.append('text').attr('text-anchor','middle').attr('dy','-.1em').attr('fill','#365546').attr('font-size',12).text(data.name);group.append('text').attr('text-anchor','middle').attr('dy','1.3em').attr('fill','#718178').attr('font-size',10).text(`${values.length} members`);}
 async drawLine(card,visual,data,token){card.map?.destroy();card.map=null;card.barScene=null;
  const trajectory=this.store.state.currentTrajectory;
  const width=card.canvas.clientWidth||600,height=Math.max(220,card.canvas.clientHeight||230),sceneKey=JSON.stringify([trajectory.trajID,visual.indicatorId,data.spatialLevel,visual.temporalLevel,visual.selectedMembers]);
  if(card.lineScene?.key===sceneKey&&card.lineScene.width===width){this.updateLineMarker(card);return;}
  const series=await Promise.all(trajectory.states.map(async(state,index)=>{
   try{const view=await this.view(visual,index,data.spatialLevel,visual.selectedMembers);return {index,label:state.label,value:view.value};}catch{return {index,label:state.label,value:null};}
  }));if(token!==card.revision)return;
  card.canvas.replaceChildren();const svg=d3.select(card.canvas).append('svg').attr('viewBox',`0 0 ${width} ${height}`);
  const x=d3.scalePoint().domain(series.map(d=>d.index)).range([55,width-20]).padding(.1),values=series.map(d=>d.value).filter(Number.isFinite),y=d3.scaleLinear().domain(values.length?d3.extent(values):[0,1]).nice().range([height-35,15]);
  svg.append('g').attr('transform',`translate(0,${height-35})`).call(d3.axisBottom(x).tickFormat(i=>series[i].label));svg.append('g').attr('transform','translate(55,0)').call(d3.axisLeft(y).ticks(4));
  const line=d3.line().defined(d=>d.value!=null).x(d=>x(d.index)).y(d=>y(d.value));svg.append('path').datum(series).attr('fill','none').attr('stroke','#397a62').attr('stroke-width',2.5).attr('d',line);
  svg.append('circle').attr('class','playback-marker').attr('r',7);card.lineScene={key:sceneKey,width,series,x,y,svg};this.updateLineMarker(card);
 }
 updateLineMarker(card){const scene=card.lineScene;if(!scene)return;const current=scene.series[this.store.state.currentStateIndex],marker=scene.svg.select('.playback-marker');marker.style('display',current?.value==null?'none':null);if(current?.value!=null)marker.transition().duration(motionDuration('playback')).attr('cx',scene.x(current.index)).attr('cy',scene.y(current.value));}
}
