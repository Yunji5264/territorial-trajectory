import * as d3 from 'd3';
import {motionDuration} from './motion.js';
import {franceContextCoordinate} from '../lib/scope-context.mjs';
import {MAP_NO_DATA_FILL,hasMapValue,mapFeatureFill,numericMapValues} from '../lib/map-color.mjs';
import {formatChartValue} from '../lib/chart-format.mjs';

let nextLegendId=0;

const quantitativeScale=values=>{
 const numeric=numericMapValues(values),minimum=d3.min(numeric),maximum=d3.max(numeric);
 const domain=minimum==null?[0,1]:minimum===maximum?[Math.min(0,minimum),Math.max(1,maximum)]:[minimum,maximum];
 return {minimum,maximum,color:d3.scaleSequential(t=>d3.interpolateBlues(.18+.82*t)).domain(domain)};
};

export class ScopeMap {
 constructor(container,{select=null}={}){
  this.container=container;this.select=select;this.features=[];this.mode='data';this.legendId=`indicator-map-gradient-${++nextLegendId}`;
  this.svg=d3.select(container).append('svg').attr('role','img').attr('aria-label','Territorial scope context map');
  this.layer=this.svg.append('g');this.geometryLayer=this.layer.append('g').attr('class','scope-map-geometries');this.labelLayer=this.layer.append('g').attr('class','scope-map-labels');
  this.tooltip=d3.select(container).append('div').attr('class','map-tooltip');
  this.zoom=d3.zoom().scaleExtent([0.6,24]).on('zoom',event=>this.layer.attr('transform',event.transform));this.svg.call(this.zoom);
 }
 setData(collection,values=null,selected=new Set()){
  const next=collection.features||[],level=collection.level||next[0]?.properties.level||'',key=`${level}:${next.map(feature=>feature.properties.code).join('|')}`,reframe=this.mode!=='data'||this.featureKey!==key;
  const size=`${this.container.clientWidth}:${this.container.clientHeight}`;
  if(!reframe&&this.renderedSize===size&&next.every((feature,index)=>feature.properties.name===this.features[index]?.properties.name)){this.updateData(values,selected);return;}
  this.mode='data';this.dataLevel=level;this.featureKey=key;this.context=null;this.features=next;this.frameFeatures=this.features;this.values=values;this.selected=selected;
  this.container.removeAttribute('data-actual-scope-level');this.container.removeAttribute('data-display-scope-level');this.render();if(reframe)this.reset(false);
 }
 updateData(values,selected=new Set()){
  this.values=values;this.selected=selected;
  const {minimum,maximum,color}=quantitativeScale(values);
  this.geometryLayer.selectAll('path').interrupt('data').transition('data').duration(motionDuration('chart'))
   .style('fill',row=>mapFeatureFill(row.feature.properties.code,values,color));
  this.geometryLayer.selectAll('path.scope-feature').attr('data-value-state',row=>hasMapValue(values?.get(row.feature.properties.code))?'data':'no-data')
   .select('title').text(row=>this.featureTitle(row));
  this.updateLegend(this.container.clientHeight||235,minimum,maximum);
  this.updateSelection(selected);
 }
 featureTitle(row){const code=row.feature.properties.code,value=this.values?.get(code);return `${row.feature.properties.name||code} · ${code}${this.mode==='context'?(row.role==='scope'?' · current scope':''):` · ${hasMapValue(value)?formatChartValue(value):'No data'}`}`;}
 updateLegend(height,minimum,maximum){
  const visible=this.mode==='data'&&this.values;
  const quantitative=visible&&minimum!=null,barHeight=Math.min(82,Math.max(36,height*.28)),barBottom=height-47,barTop=barBottom-barHeight;
  const definitions=this.svg.selectAll('defs.map-legend-defs').data(quantitative?[1]:[]).join('defs').attr('class','map-legend-defs');
  const gradient=definitions.selectAll('linearGradient').data(quantitative?[1]:[]).join('linearGradient').attr('id',this.legendId).attr('x1','0%').attr('y1','0%').attr('x2','0%').attr('y2','100%');
  const color=quantitative?quantitativeScale(this.values).color:null;
  gradient.selectAll('stop').data(quantitative?d3.range(0,1.001,.1):[]).join('stop').attr('offset',fraction=>`${Math.round(fraction*100)}%`).attr('stop-color',fraction=>color(maximum-(maximum-minimum)*fraction));
  this.svg.selectAll('rect.map-gradient-bar').data(quantitative?[1]:[]).join('rect').attr('class','map-gradient-bar').attr('x',12).attr('y',barTop).attr('width',10).attr('height',barHeight).attr('rx',2).attr('fill',`url(#${this.legendId})`);
  this.svg.selectAll('text.map-legend-max').data(quantitative?[1]:[]).join('text').attr('class','map-legend-text map-legend-max').attr('x',27).attr('y',barTop+9).text(formatChartValue(maximum));
  this.svg.selectAll('text.map-legend-min').data(quantitative?[1]:[]).join('text').attr('class','map-legend-text map-legend-min').attr('x',27).attr('y',barBottom).text(formatChartValue(minimum));
  this.svg.selectAll('rect.map-no-data-swatch').data(visible?[1]:[]).join('rect').attr('class','map-no-data-swatch').attr('x',12).attr('y',height-28).attr('width',10).attr('height',10).attr('fill',MAP_NO_DATA_FILL).attr('stroke','#9ca8ad');
  this.svg.selectAll('text.map-no-data-label').data(visible?[1]:[]).join('text').attr('class','map-legend-text map-no-data-label').attr('x',27).attr('y',height-19).text('No data');
 }
 updateSelection(selected=new Set()){
  this.selected=selected;
  const paths=this.geometryLayer.selectAll('path.scope-feature'),available=new Set(paths.data().map(row=>row.feature.properties.code));
  const active=[...selected].some(code=>available.has(code));
  paths.classed('spatial-selected',row=>active&&selected.has(row.feature.properties.code))
   .classed('spatial-muted',row=>active&&!selected.has(row.feature.properties.code))
   .interrupt('selection').transition('selection').duration(motionDuration('chart'))
   .style('opacity',row=>active&&!selected.has(row.feature.properties.code)?hasMapValue(this.values?.get(row.feature.properties.code))?0.3:0.75:1);
 }
 resize(){this.render();}
 setContext(context){
  this.mode='context';this.context=context;this.values=null;this.selected=new Set();
  this.features=(context.layers||[]).flatMap(layer=>(layer.features||[]).map(feature=>({role:layer.id,feature})));
  const frameLayer=context.layers?.find(layer=>layer.id===context.frame?.layer),frameCodes=new Set(context.frame?.codes||[]);
  this.frameFeatures=context.frame?.features||frameLayer?.features?.filter(feature=>!frameCodes.size||frameCodes.has(feature.properties.code))||context.layers?.find(layer=>layer.id==='scope')?.features||[];
  this.container.dataset.actualScopeLevel=context.actualScopeLevel;this.container.dataset.displayScopeLevel=context.displayScopeLevel;this.container.dataset.scopeMemberIds=(context.actualScopeMemberIds||[]).join(',');
  this.render();this.reset(false);
 }
 projection(width,height){
  const france=this.mode==='context'&&this.context?.displayScopeLevel==='country',displayPoint=(x,y)=>france?franceContextCoordinate(x,y):[x,y];
  const mercator=d3.geoTransform({point(x,y){[x,y]=displayPoint(x,y);this.stream.point(x*Math.PI/180,-Math.log(Math.tan(Math.PI/4+Math.max(-85,Math.min(85,y))*Math.PI/360)));}}),rawPath=d3.geoPath(mercator);
  const framed={type:'FeatureCollection',features:this.frameFeatures||[]};const [[x0,y0],[x1,y1]]=(this.frameFeatures||[]).length?rawPath.bounds(framed):[[0,0],[1,1]];
  const padding=this.mode==='context'?(this.context?.frame?.padding??24):14,scale=Math.max(.001,Math.min((width-padding*2)/(x1-x0||1),(height-padding*2)/(y1-y0||1)));
  const tx=(width-scale*(x0+x1))/2,ty=(height-scale*(y0+y1))/2;
  return d3.geoTransform({point(x,y){[x,y]=displayPoint(x,y);const lat=Math.max(-85,Math.min(85,y));this.stream.point(tx+scale*x*Math.PI/180,ty-scale*Math.log(Math.tan(Math.PI/4+lat*Math.PI/360)));}});
 }
 render(){
  this.renderedSize=`${this.container.clientWidth}:${this.container.clientHeight}`;
  const width=this.container.clientWidth||260,height=this.container.clientHeight||235;this.svg.attr('viewBox',`0 0 ${width} ${height}`);
  const geoPath=d3.geoPath(this.projection(width,height)).pointRadius(4),contextual=this.mode==='context';
  const rows=contextual?this.features:this.features.map(feature=>({role:'data',feature}));
  const {minimum,maximum,color}=quantitativeScale(this.values);
  const paths=this.geometryLayer.selectAll('path').data(rows,row=>`${row.role}:${row.feature.properties.code}`).join(
   enter=>enter.append('path').attr('opacity',0),update=>update,exit=>exit.interrupt().remove()
  ).attr('class',row=>contextual?`scope-context-feature scope-layer-${row.role}${row.role==='scope'?' scope-target':''}`:'scope-feature').attr('d',row=>geoPath(row.feature))
   .attr('data-value-state',row=>contextual?null:hasMapValue(this.values?.get(row.feature.properties.code))?'data':'no-data')
   .attr('tabindex',!contextual&&this.select?0:null).attr('role',!contextual&&this.select?'button':'img').attr('aria-label',row=>`${row.feature.properties.name||row.feature.properties.code}${row.role==='scope'?' · current scope':''}`)
   .on('click',(_,row)=>{if(!contextual)this.select?.(row.feature.properties.code);})
   .on('keydown',(event,row)=>{if(!contextual&&this.select&&(event.key==='Enter'||event.key===' ')){event.preventDefault();this.select(row.feature.properties.code);}})
   .on('mousemove',(event,row)=>{const [x,y]=d3.pointer(event,this.container),value=this.values?.get(row.feature.properties.code);this.tooltip.style('display','block').style('left',`${Math.min(x+10,width-140)}px`).style('top',`${Math.max(0,y-35)}px`).text(`${row.feature.properties.name||row.feature.properties.code} (${row.feature.properties.code})${contextual?(row.role==='scope'?' · current scope':''):` · ${hasMapValue(value)?formatChartValue(value):'No data'}`}`);})
   .on('mouseleave',()=>this.tooltip.style('display','none'));
  paths.interrupt().style('fill',null).style('opacity',null).transition().duration(motionDuration('chart')).attr('opacity',1)
   .style('fill',row=>contextual?null:this.values?mapFeatureFill(row.feature.properties.code,this.values,color):null);
  paths.selectAll('title').data(row=>[row]).join('title').text(row=>this.featureTitle(row));
  const labelRows=contextual?rows.filter(row=>row.role===this.context.labelLayer||row.role==='scope'):[];
  const uniqueLabels=[...new Map(labelRows.map(row=>[`${row.role}:${row.feature.properties.code}`,row])).values()],showLabels=uniqueLabels.length<=8?uniqueLabels:uniqueLabels.filter(row=>row.role==='scope');
  this.labelLayer.selectAll('text').data(showLabels,row=>`${row.role}:${row.feature.properties.code}`).join('text').attr('class',row=>`scope-context-label${row.role==='scope'?' scope-target-label':''}`)
   .attr('x',row=>geoPath.centroid(row.feature)[0]).attr('y',row=>geoPath.centroid(row.feature)[1]).attr('text-anchor','middle').attr('dominant-baseline','middle').text(row=>row.feature.properties.name||row.feature.properties.code);
  this.updateLegend(height,minimum,maximum);
  this.svg.selectAll('text.empty-map').data(rows.length?[]:[1]).join('text').attr('class','empty-map').attr('x',width/2).attr('y',height/2).attr('text-anchor','middle').attr('fill','#7d8c78').attr('font-size',11).text('No boundary available');
  if(!contextual)this.updateSelection(this.selected);
 }
 reset(animate=true){const target=this.svg.interrupt();if(animate)target.transition().duration(220).call(this.zoom.transform,d3.zoomIdentity);else target.call(this.zoom.transform,d3.zoomIdentity);}
 zoomBy(factor){this.svg.transition().duration(180).call(this.zoom.scaleBy,factor);}
 destroy(){this.svg.on('.zoom',null);this.container.replaceChildren();}
}
