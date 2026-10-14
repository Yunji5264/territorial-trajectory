import test from 'node:test';
import assert from 'node:assert/strict';
import {formatChartValue,formatChartPercent} from '../lib/chart-format.mjs';
import {fitRingCenterLabel,ringCallouts,ringResponsiveLayout} from '../lib/ring-layout.mjs';

test('legend and callout numbers are compact, finite and percentage-safe',()=>{
 assert.equal(formatChartValue(0),'0');assert.match(formatChartValue(12500),/12,5\s*k/i);
 assert.equal(formatChartValue(NaN),'—');assert.match(formatChartPercent(1,3),/33,33\s*%/);
 for(const [value,total] of [[0,0],[1,0],[NaN,10],[Infinity,10]])assert.equal(formatChartPercent(value,total),'0,0 %');
});

test('dense outside callouts stay within the plot and are spaced on each side',()=>{
 const arcs=Array.from({length:10},(_,index)=>({startAngle:.2+index*.025,endAngle:.21+index*.025,data:{name:`segment-${index}`,value:1}}));
 const labels=ringCallouts(arcs,{cx:200,cy:120,radius:70,width:400,height:240});
 assert.equal(labels.length,10);assert(labels.every(label=>label.side==='right'&&label.labelX>label.startX));
 const ys=labels.map(label=>label.y).sort((a,b)=>a-b);
 assert(ys.every(y=>y>=12&&y<=228));assert(ys.slice(1).every((y,index)=>y-ys[index]>=17));
});

test('ring callouts use angle-based sides, stable columns and adjusted leader endpoints',()=>{
 const arcs=[
  {startAngle:.1,endAngle:.4,data:{value:1}},
  {startAngle:1.1,endAngle:1.5,data:{value:1}},
  {startAngle:3.6,endAngle:4,data:{value:1}},
  {startAngle:5.2,endAngle:5.7,data:{value:1}}
 ];
 const labels=ringCallouts(arcs,{cx:300,cy:180,radius:110,width:600,height:360,labelColumnWidth:135,labelFontSize:12});
 const left=labels.filter(label=>label.side==='left'),right=labels.filter(label=>label.side==='right');
 assert(left.length>0&&right.length>0);
 assert.equal(new Set(left.map(label=>label.labelX)).size,1);assert.equal(new Set(right.map(label=>label.labelX)).size,1);
 assert(left.every(label=>label.labelX<300&&label.endX>label.labelX));
 assert(right.every(label=>label.labelX>300&&label.endX<label.labelX));
 assert(labels.every(label=>label.y>=0&&label.y<=360));
 for(const side of [left,right]){
  const ordered=[...side].sort((a,b)=>a.desiredY-b.desiredY);
  assert.deepEqual(ordered.map(item=>item.index),[...side].sort((a,b)=>a.y-b.y).map(item=>item.index));
 }
});

test('responsive ring layout enlarges Focus and adapts legend and typography',()=>{
 const grid=ringResponsiveLayout(510,250,10),focus=ringResponsiveLayout(1120,580,10),compare=ringResponsiveLayout(560,560,10);
 assert.equal(grid.legendPosition,'below');assert.equal(compare.legendPosition,'below');assert.equal(focus.legendPosition,'right');
 assert(focus.radius>grid.radius);assert(focus.radius>compare.radius);
 assert(focus.labelFontSize>=12&&focus.labelFontSize>grid.labelFontSize);
 assert(focus.legendWidth>=190);assert.equal(focus.legendColumns,1);assert(compare.legendColumns>=2);
 assert(focus.twoLine);assert(!grid.twoLine);
});

test('two-line Focus labels preserve responsive minimum spacing and chart bounds',()=>{
 const arcs=Array.from({length:10},(_,index)=>({startAngle:.15+index*.035,endAngle:.17+index*.035,data:{value:index+1}}));
 const geometry=ringResponsiveLayout(980,540,10),labels=ringCallouts(arcs,{...geometry,width:geometry.plotWidth,height:geometry.plotHeight});
 const ys=labels.map(label=>label.y).sort((a,b)=>a-b),minimum=geometry.labelFontSize*2.6-.001;
 assert(ys.every(y=>y>0&&y<geometry.plotHeight));assert(ys.slice(1).every((y,index)=>y-ys[index]>=minimum));
 assert(labels.every(label=>label.endX!==label.bendX&&Number.isFinite(label.endX)));
});

test('extreme category counts keep a complete legend model but cap outside labels to readable capacity',()=>{
 const arcs=Array.from({length:30},(_,index)=>({startAngle:.1+index*.008,endAngle:.105+index*.008,data:{value:30-index}}));
 const labels=ringCallouts(arcs,{cx:180,cy:75,radius:45,width:360,height:150,labelColumnWidth:88,labelFontSize:10});
 assert(labels.length<arcs.length);assert(labels.length>0);
 const ys=labels.map(label=>label.y).sort((a,b)=>a-b);
 assert(ys.slice(1).every((y,index)=>y-ys[index]>=16.999));
 assert(labels.every(label=>label.y>0&&label.y<150));
});

test('center labels fit the responsive donut hole without losing the full short label',()=>{
 assert.equal(fitRingCenterLabel('Population',120,12),'Population');
 assert.match(fitRingCenterLabel('nombre_eleves_total',28,10),/…$/);
 assert(fitRingCenterLabel('nombre_eleves_total',28,10).length<10);
});
