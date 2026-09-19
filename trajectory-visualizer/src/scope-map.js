import * as d3 from 'd3';
import {motionDuration} from './motion.js';
export class ScopeMap {
  constructor(container,{select=null}={}){
    this.container=container;this.select=select;this.features=[];
    this.svg=d3.select(container).append('svg').attr('role','img').attr('aria-label','Territorial scope boundaries');
    this.layer=this.svg.append('g');
    this.tooltip=d3.select(container).append('div').attr('class','map-tooltip');
    this.zoom=d3.zoom().scaleExtent([0.6,24]).on('zoom',event=>this.layer.attr('transform',event.transform));
    this.svg.call(this.zoom);
  }
  setData(collection,values=null,selected=new Set()){
    const next=collection.features||[],key=next.map(feature=>feature.properties.code).join('|'),changed=this.featureKey!==key;
    this.featureKey=key;
    this.features=next;this.values=values;this.selected=selected;this.render();if(changed)this.reset();
  }
  render(){
    const width=this.container.clientWidth||260,height=this.container.clientHeight||235;
    this.svg.attr('viewBox',`0 0 ${width} ${height}`);
    // Explicit planar Mercator avoids GeoJSON winding-dependent spherical clipping.
    const mercator=d3.geoTransform({point(x,y){this.stream.point(x*Math.PI/180,-Math.log(Math.tan(Math.PI/4+Math.max(-85,Math.min(85,y))*Math.PI/360)));}});
    const collection={type:'FeatureCollection',features:this.features};const rawPath=d3.geoPath(mercator);
    const [[x0,y0],[x1,y1]]=this.features.length?rawPath.bounds(collection):[[0,0],[1,1]];
    const scale=Math.min((width-28)/(x1-x0||1),(height-30)/(y1-y0||1));
    const tx=(width-scale*(x0+x1))/2,ty=(height-scale*(y0+y1))/2;
    const projection=d3.geoTransform({point(x,y){const lat=Math.max(-85,Math.min(85,y));this.stream.point(tx+scale*x*Math.PI/180,ty-scale*Math.log(Math.tan(Math.PI/4+lat*Math.PI/360)));}});
    const geoPath=d3.geoPath(projection).pointRadius(4);
    const maximum=d3.max([...(this.values?.values()||[])])||1,color=d3.scaleSequential(d3.interpolateBlues).domain([0,maximum]);
    const paths=this.layer.selectAll('path').data(this.features,f=>f.properties.code).join('path').attr('class','scope-feature').attr('d',geoPath)
      .attr('tabindex',this.select?0:null).attr('role',this.select?'button':null).attr('aria-label',d=>d.properties.name||d.properties.code)
      .on('click',(_,d)=>this.select?.(d.properties.code))
      .on('keydown',(e,d)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();this.select?.(d.properties.code);}})
      .on('mousemove',(e,d)=>{const [x,y]=d3.pointer(e,this.container);const val=this.values?.get(d.properties.code);this.tooltip.style('display','block').style('left',`${Math.min(x+10,width-140)}px`).style('top',`${Math.max(0,y-35)}px`).text(`${d.properties.name} (${d.properties.code})${val!=null?' · '+d3.format(',.2f')(val):''}`);})
      .on('mouseleave',()=>this.tooltip.style('display','none'));
    paths.interrupt().transition().duration(motionDuration('chart'))
      .style('fill',d=>this.values ? this.values.has(d.properties.code)?color(this.values.get(d.properties.code)):'#d9e0d5':null)
      .style('opacity',d=>this.selected?.size&&!this.selected.has(d.properties.code)?0.25:1);
    paths.selectAll('title').data(d=>[d]).join('title').text(d=>`${d.properties.name} · ${d.properties.code}`);
    this.svg.selectAll('text.map-legend').data(this.values?[1]:[]).join('text').attr('class','map-legend').attr('x',12).attr('y',height-8).text(`Light → dark: 0 – ${d3.format(',.1f')(maximum)}`);
    this.svg.selectAll('text.empty-map').data(this.features.length?[]:[1]).join('text').attr('class','empty-map').attr('x',width/2).attr('y',height/2).attr('text-anchor','middle').attr('fill','#7d8c78').attr('font-size',11).text('No boundary available');
  }
  reset(){this.svg.interrupt().call(this.zoom.transform,d3.zoomIdentity);}
  zoomBy(factor){this.svg.transition().duration(180).call(this.zoom.scaleBy,factor);}
  destroy(){this.svg.on('.zoom',null);this.container.replaceChildren();}
}
