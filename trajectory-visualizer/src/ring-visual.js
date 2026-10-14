import * as d3 from 'd3';
import {formatChartValue,formatChartPercent} from '../lib/chart-format.mjs';
import {fitRingCenterLabel,ringCallouts,ringResponsiveLayout} from '../lib/ring-layout.mjs';
import {getSpatialMemberColor} from '../lib/spatial-member-color.mjs';
import {getCategoryColor} from '../lib/categorical-colors.mjs';

export function renderRing(container,segments,{name='',select,spatialLevel=null,dimensionKey='ring-category'}={}){
 container.replaceChildren();container.dataset.renderer='ring';
 const values=segments.filter(item=>Number.isFinite(item.value)&&item.value>=0).map(item=>({...item,
  color:spatialLevel&&item.code!=null?getSpatialMemberColor({level:spatialLevel,memberId:item.code}):getCategoryColor(dimensionKey,item.categoryId??item.code??item.name)})),total=d3.sum(values,item=>item.value);
 if(!values.length||total<=0){const message=document.createElement('p');message.className='small-note ring-no-data';message.textContent='No additive observations for this selection.';container.append(message);return;}
 const geometry=ringResponsiveLayout(container.clientWidth||500,container.clientHeight||260,values.length);
 const layout=document.createElement('div');layout.className='ring-layout';layout.dataset.position=geometry.legendPosition;layout.dataset.layout=geometry.focus?'focus':'compact';
 layout.style.setProperty('--ring-legend-width',`${geometry.legendWidth}px`);layout.style.setProperty('--ring-legend-columns',String(geometry.legendColumns));layout.style.setProperty('--ring-layout-gap',`${geometry.gap}px`);layout.style.setProperty('--ring-label-font',`${geometry.labelFontSize}px`);layout.style.setProperty('--ring-legend-font',`${geometry.legendFontSize}px`);
 const plot=document.createElement('div');plot.className='ring-plot';plot.style.height=`${geometry.plotHeight}px`;
 const legend=document.createElement('div');legend.className='ring-legend';legend.setAttribute('role','list');legend.setAttribute('aria-label',`${name} categories`);
 layout.append(plot,legend);container.append(layout);
 const svg=d3.select(plot).append('svg').attr('viewBox',`0 0 ${geometry.plotWidth} ${geometry.plotHeight}`).attr('role','img').attr('aria-label',`${name} composition`).attr('data-radius',geometry.radius);
 const pie=d3.pie().value(item=>item.value).sort(null)(values),arc=d3.arc().innerRadius(geometry.innerRadius).outerRadius(geometry.radius);
 const ring=svg.append('g').attr('transform',`translate(${geometry.cx},${geometry.cy})`);
 const tooltip=document.createElement('div');tooltip.className='ring-tooltip';tooltip.hidden=true;container.append(tooltip);
 const paths=ring.selectAll('path.ring-segment').data(pie).join('path').attr('class','ring-segment slice')
  .attr('d',arc).attr('fill',item=>item.data.color).attr('stroke','#fff').attr('stroke-width',1.5)
  .style('cursor',select?'pointer':null).on('click',(_,item)=>{if(item.data.code!=null)select?.(item.data.code);})
  .on('mousemove',(event,item)=>{tooltip.hidden=false;tooltip.textContent=`${item.data.name}: ${formatChartValue(item.data.value)} (${formatChartPercent(item.data.value,total)})`;const bounds=container.getBoundingClientRect();tooltip.style.left=`${Math.max(4,Math.min(event.clientX-bounds.left+10,bounds.width-tooltip.offsetWidth-4))}px`;tooltip.style.top=`${Math.max(4,Math.min(event.clientY-bounds.top+10,bounds.height-tooltip.offsetHeight-4))}px`;}).on('mouseleave',()=>{tooltip.hidden=true;});
 paths.append('title').text(item=>`${item.data.name}: ${formatChartValue(item.data.value)} (${formatChartPercent(item.data.value,total)})`);
 const callouts=ringCallouts(pie,{...geometry,width:geometry.plotWidth,height:geometry.plotHeight});
 const labelLayer=svg.append('g').attr('class','ring-callouts').attr('pointer-events','none');
 labelLayer.selectAll('polyline').data(callouts).join('polyline').attr('class','ring-callout-line').attr('fill','none').attr('points',item=>`${item.startX},${item.startY} ${item.bendX},${item.bendY} ${item.endX},${item.y}`);
 const calloutLabels=labelLayer.selectAll('text').data(callouts).join('text').attr('class','ring-callout-label').attr('x',item=>item.labelX).attr('y',item=>item.y).attr('text-anchor',item=>item.side==='right'?'start':'end');
 if(geometry.twoLine)calloutLabels.each(function(item){const text=d3.select(this);text.append('tspan').attr('x',item.labelX).attr('dy','-0.15em').text(formatChartValue(item.arc.data.value));text.append('tspan').attr('x',item.labelX).attr('dy','1.15em').text(`(${formatChartPercent(item.arc.data.value,total)})`);});
 else calloutLabels.attr('dominant-baseline','middle').text(item=>`${formatChartValue(item.arc.data.value)} (${formatChartPercent(item.arc.data.value,total)})`);
 const center=svg.append('g').attr('class','ring-center-label').attr('transform',`translate(${geometry.cx},${geometry.cy})`).attr('text-anchor','middle').attr('pointer-events','none');
 center.append('text').attr('class','ring-center-name').attr('y',-4).text(fitRingCenterLabel(name,geometry.innerRadius,geometry.focus?12:10)).append('title').text(name);center.append('text').attr('class','ring-center-count').attr('y',15).text(`${values.length} members`);
 const labels=d3.select(legend).selectAll('div.ring-legend-item').data(values).join('div').attr('class','ring-legend-item').attr('role','listitem');
 labels.append('span').attr('class','ring-legend-swatch').style('background-color',item=>item.color);labels.append('span').attr('class','ring-legend-name').text(item=>item.name);
}

export class RingChart{
 constructor(container){this.container=container;}
 render(frame,name){renderRing(this.container,frame.slices.map(item=>({...item,name:item.category})),{name,spatialLevel:frame.spatialLevel,dimensionKey:frame.dimensionKey});}
 destroy(){this.container.replaceChildren();}
}
