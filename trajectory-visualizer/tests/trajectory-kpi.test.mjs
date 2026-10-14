import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeTrajectoryIndicator} from '../lib/trajectory-kpi.mjs';
import {createDashboardState} from '../lib/dashboard-model.mjs';
const series=values=>values.map((value,index)=>({index,state:{label:String(2018+index)},metric:{value,comparisonKey:'A',unit:'people'}}));
test('whole trajectory KPI uses first/last available values and ignores missing observations',()=>{
 const result=summarizeTrajectoryIndicator(series([null,100,null,120,null]));
 assert.equal(result.value,120);assert.equal(result.first.index,1);assert.equal(result.last.index,3);assert.equal(result.absoluteChange,20);assert.equal(result.trend.value,20);assert.equal(result.availableCount,2);
});
test('decrease, unchanged and zero baseline have honest signs and no invalid percentage',()=>{
 assert.equal(summarizeTrajectoryIndicator(series([100,80])).trend.direction,'down');
 assert.equal(summarizeTrajectoryIndicator(series([100,100])).trend.direction,'neutral');
 const zero=summarizeTrajectoryIndicator(series([0,10]));assert.equal(zero.trend.direction,'up');assert.equal(zero.trend.value,null);assert.equal(zero.absoluteChange,10);
});
test('single observation, all missing and non-finite observations do not invent a comparison',()=>{
 for(const values of [[null,7,null],[null,null],[NaN,Infinity,null]]){
  const result=summarizeTrajectoryIndicator(series(values));assert.equal(result.absoluteChange,null);assert.equal(result.trend.direction,'neutral');assert.equal(result.trend.display,null);
 }
 assert.equal(summarizeTrajectoryIndicator(series([null,null])).value,null);
 assert.equal(summarizeTrajectoryIndicator(series([null,0])).value,0);
});
test('customized ordering and incompatible contexts do not fabricate temporal statistics',()=>{
 const rows=series([100,200,90]);rows[0].state.label='2022';rows[1].state.label='2018';
 assert.equal(summarizeTrajectoryIndicator(rows).value,90);
 rows[1].metric.comparisonKey='other-scope';const result=summarizeTrajectoryIndicator(rows);
 assert.equal(result.comparable,false);assert.equal(result.absoluteChange,null);assert.equal('annualGrowth' in result,false);assert.equal('average' in result,false);
});
test('Synthetic coverage includes calculated/KPI bindings once and follows the last Dynamic use',()=>{
 const board=createDashboardState(),a=board.add({indicatorId:'TEMP-CALC'}),b=board.add({indicatorId:'TEMP-CALC',primaryLabelOverride:'Alias'});board.addKpi('SAVED-CALC');
 assert.deepEqual(board.state.dynamicIndicators,['SAVED-CALC','TEMP-CALC']);board.selectVisual(b.id);board.remove(a.id);assert.deepEqual(board.state.dynamicIndicators,['SAVED-CALC','TEMP-CALC']);board.remove(b.id);assert.deepEqual(board.state.dynamicIndicators,['SAVED-CALC']);
});
