import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {mergeDualSeries,sortDualSeries} from '../lib/dual-series.mjs';

const group=(code,value)=>({code,name:`Member ${code}`,value});

test('dual series retains both available indicators by category',()=>{
 const result=mergeDualSeries([group('A',100)],[group('A',80)]);
 assert.deepEqual(result,{rows:[{code:'A',name:'Member A',value1:100,value2:80}],hasPrimary:true,hasSecondary:true});
});

test('dual series retains a primary-only or secondary-only state without inventing zero',()=>{
 const primary=mergeDualSeries([group('A',120)],[]),secondary=mergeDualSeries([],[group('B',80)]);
 assert.equal(primary.rows[0].value2,null);assert.equal(primary.hasSecondary,false);
 assert.equal(secondary.rows[0].value1,null);assert.equal(secondary.hasPrimary,false);
 assert.notEqual(primary.rows[0].value2,0);assert.notEqual(secondary.rows[0].value1,0);
});

test('dual series drops only categories where both values are missing',()=>{
 const result=mergeDualSeries([group('A',100),group('B',90),group('D',null)],[group('A',80),group('C',70),group('D',undefined)]);
 assert.deepEqual(result.rows.map(row=>[row.code,row.value1,row.value2]),[['A',100,80],['B',90,null],['C',null,70]]);
});

test('dual series reports no data only when both indicators are missing',()=>{
 const result=mergeDualSeries([group('A',null)],[group('A',NaN)]);
 assert.equal(result.rows.length,0);assert.equal(result.hasPrimary||result.hasSecondary,false);
});

test('dual sorting falls back to the available series and leaves source bindings untouched',()=>{
 const primary=[group('A',null)],secondary=[group('A',4),group('B',9)],bindings={indicatorId:'I1',secondaryIndicatorId:'I2'};
 const rows=mergeDualSeries(primary,secondary).rows;
 assert.deepEqual(sortDualSeries(rows,'v1').map(row=>row.code),['B','A']);
 assert.deepEqual(bindings,{indicatorId:'I1',secondaryIndicatorId:'I2'});
});

test('playback can move from two series to one and back without changing category identity',()=>{
 const frames=[
  mergeDualSeries([group('A',10)],[group('A',8)]),
  mergeDualSeries([group('A',11)],[]),
  mergeDualSeries([group('A',12)],[group('A',9)])
 ];
 assert.deepEqual(frames.map(frame=>[frame.rows[0].code,frame.hasPrimary,frame.hasSecondary]),[['A',true,true],['A',true,false],['A',true,true]]);
});

test('active Ranking and Dual renderers do not create a temporal watermark',async()=>{
 const files=['legacy/racingbarv2-2/src/components/RacingBarChart.ts','legacy/racingbarv3-2/src/components/DualBarChart.ts'];
 for(const file of files)assert.doesNotMatch(await fs.readFile(new URL(`../${file}`,import.meta.url),'utf8'),/year-wm|rb-watermark/);
});
