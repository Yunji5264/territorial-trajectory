import test from 'node:test';
import assert from 'node:assert/strict';
import {dualBarLayout,dualBarRow,measureChartContainer,rankingBarLayout} from '../lib/bar-layout.mjs';

test('chart measurement uses the inner container dimensions',()=>{
 const container={clientWidth:400,clientHeight:250,getBoundingClientRect:()=>({width:812.4,height:476.7})};
 assert.deepEqual(measureChartContainer(container),{width:812,height:477});
 const small={clientWidth:180,clientHeight:120,getBoundingClientRect:()=>({width:180,height:120})};
 assert.deepEqual(measureChartContainer(small),{width:180,height:120});
});

test('ranking geometry responds to both container height and member count',()=>{
 const compact=rankingBarLayout(700,300,10),tall=rankingBarLayout(700,600,10),many=rankingBarLayout(700,600,20);
 assert.ok(tall.plotHeight>compact.plotHeight);
 assert.ok(tall.rowStep>compact.rowStep);
 assert.ok(many.rowStep<tall.rowStep);
 assert.equal(many.rowStep*many.rows,many.plotHeight);
 assert.ok(tall.rowStep*tall.rows<=tall.plotHeight);
});

test('ranking bars cap one and two member thickness while anchoring rows below the axis',()=>{
 const one=rankingBarLayout(900,700,1),two=rankingBarLayout(900,700,2),many=rankingBarLayout(900,700,25);
 assert.ok(one.barHeight<=34);assert.ok(two.barHeight<=34);assert.ok(one.rowOffset<=8);
 assert.equal(one.rowOffset,two.rowOffset);assert.equal(one.rowStep,two.rowStep);
 assert.ok(two.rowOffset>0);assert.ok(many.barHeight<many.maximumBarHeight);
});

test('dual bars have independent paired-series geometry with unused height below',()=>{
 const ranking=rankingBarLayout(900,620,5),dual=dualBarLayout(900,620,5);
 assert.equal(dual.kind,'dual');
 assert.notDeepEqual(dual.margin,ranking.margin);
 assert.ok(dual.subHeight*2+dual.pairGap<dual.rowStep);
 assert.ok(dual.rowStep*dual.rows<dual.plotHeight);
 assert.ok(dual.rowOffset>=0);
});

test('dual geometry grows after a container resize instead of retaining a fixed height',()=>{
 const grid=dualBarLayout(600,260,10),focus=dualBarLayout(1100,640,10);
 assert.ok(focus.plotHeight>grid.plotHeight*2);
 assert.ok(focus.rowStep>grid.rowStep*2);
 assert.ok(focus.plotWidth>grid.plotWidth);
});

test('dual gutter follows measured label width while keeping a usable numeric plot',()=>{
 for(const width of [380,800]){
  const baseline=dualBarLayout(width,500,10),longLabels=dualBarLayout(width,500,10,190);
  assert.ok(longLabels.margin.left>=202);
  assert.ok(longLabels.margin.left>baseline.margin.left);
  assert.ok(longLabels.plotWidth>=80);
  assert.equal(longLabels.rowStep,baseline.rowStep);
  assert.equal(dualBarRow(longLabels,0,{primary:true,secondary:true}).center,dualBarRow(baseline,0,{primary:true,secondary:true}).center);
 }
});

test('dual bars cap single-category group thickness without constraining many rows',()=>{
 const one=dualBarLayout(900,700,1),two=dualBarLayout(900,700,2),many=dualBarLayout(900,700,25);
 assert.ok(one.subHeight<=18);assert.ok(one.pairHeight<=43);assert.ok(one.singleHeight<=34);assert.ok(one.rowOffset<=7);
 assert.equal(one.rowOffset,two.rowOffset);assert.equal(one.rowStep,two.rowStep);
 assert.ok(two.subHeight<=18);assert.ok(many.subHeight<one.subHeight);assert.ok(many.rowStep<two.rowStep);
});

test('dual category centers and paired bars remain symmetric at every row count',()=>{
 for(const count of [1,2,10,25])for(const width of [420,900]){
  const layout=dualBarLayout(width,480,count),centers=[];
  for(let index=0;index<count;index++){
   const row=dualBarRow(layout,index,{primary:true,secondary:true});centers.push(row.center);
   assert.ok(row.primaryY>=0);
   assert.equal(row.primaryHeight,row.secondaryHeight);
   assert.ok(Math.abs((row.primaryY+row.primaryHeight/2+row.secondaryY+row.secondaryHeight/2)/2-row.center)<1e-9);
   assert.ok(Math.abs(row.secondaryY-row.primaryY-row.primaryHeight-layout.pairGap)<1e-9);
   assert.ok(row.secondaryY+row.secondaryHeight<=(index+1)*layout.rowStep);
  }
  for(let index=1;index<centers.length;index++)assert.ok(Math.abs(centers[index]-centers[index-1]-layout.rowStep)<1e-9);
 }
});

test('dual missing-series bars stay centered and sorting reverses only paired slots',()=>{
 const layout=dualBarLayout(900,500,3),pair=dualBarRow(layout,1,{primary:true,secondary:true}),reversed=dualBarRow(layout,1,{primary:true,secondary:true,secondaryFirst:true});
 assert.equal(pair.primaryY,reversed.secondaryY);assert.equal(pair.secondaryY,reversed.primaryY);
 const primary=dualBarRow(layout,1,{primary:true,secondary:false}),secondary=dualBarRow(layout,1,{primary:false,secondary:true});
 assert.equal(primary.center,secondary.center);
 assert.equal(primary.primaryY+primary.primaryHeight/2,primary.center);
 assert.equal(secondary.secondaryY+secondary.secondaryHeight/2,secondary.center);
 assert.equal(primary.secondaryY,null);assert.equal(secondary.primaryY,null);
});

for(const [name,layout] of [['ranking',rankingBarLayout],['dual',dualBarLayout]]){
 test(`${name}: sparse rows stay near the axis across compact/wide and grid/focus heights`,()=>{
  for(const width of [400,900])for(const count of [1,2]){
   const short=layout(width,300,count),tall=layout(width,900,count);
   assert.equal(short.rowStep,tall.rowStep);
   assert.equal(short.rowOffset,tall.rowOffset);
   assert.ok(tall.rowOffset>0&&tall.rowOffset<=8);
   const groupHeight=tall.barHeight??tall.pairHeight;
   const bottom=(count-1)*tall.rowStep+tall.rowOffset+groupHeight;
   assert.ok(bottom<tall.plotHeight/2,'unused height remains below the bars');
   if(name==='dual')assert.ok((tall.rowStep-tall.singleHeight)/2<=12,'missing-series rows also stay near axis');
  }
 });
 test(`${name}: dense rows still use available height without overlapping`,()=>{
  for(const width of [400,900]){
   const dense=layout(width,400,25),groupHeight=dense.barHeight??dense.pairHeight;
   assert.equal(dense.rowStep*dense.rows,dense.plotHeight);
   assert.ok(groupHeight<dense.rowStep);
   assert.ok((dense.rows-1)*dense.rowStep+dense.rowOffset+groupHeight<=dense.plotHeight);
  }
 });
}
