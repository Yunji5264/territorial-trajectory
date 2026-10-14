import test from 'node:test';
import assert from 'node:assert/strict';
import {createDashboardState} from '../lib/dashboard-model.mjs';
import {getVisualIndicatorLabel,getVisualIndicatorTitle,getSyntheticIndicatorLabel} from '../lib/indicator-label.mjs';

test('card titles contain resolved indicator labels without chart type suffixes',()=>{
 const visual={type:'racingbarv3-2',primaryLabelOverride:'Primary alias',secondaryLabelOverride:'Secondary alias'};
 const primary=getVisualIndicatorLabel(visual,'primary',{name:'Population'}),secondary=getVisualIndicatorLabel(visual,'secondary',{name:'Students'});
 assert.equal(getVisualIndicatorTitle(primary),'Primary alias');
 assert.equal(getVisualIndicatorTitle(primary,secondary),'Primary alias / Secondary alias');
 visual.type='map';assert.equal(getVisualIndicatorTitle(getVisualIndicatorLabel(visual,'primary',{name:'Population'})),'Primary alias');
});

const indicator=Object.freeze({indicatorID:'A',name:'Canonical',formula:'SUM(source[value])'});
test('visual aliases resolve independently without mutating indicator metadata',()=>{
 const board=createDashboardState(),a=board.add({indicatorId:'A'}),b=board.add({indicatorId:'A'});
 assert.equal(getVisualIndicatorLabel(a,'primary',indicator),'Canonical');
 board.update(a.id,{primaryLabelOverride:' Custom A '});board.update(b.id,{primaryLabelOverride:'Custom B'});
 assert.equal(getVisualIndicatorLabel(a,'primary',indicator),'Custom A');assert.equal(getVisualIndicatorLabel(b,'primary',indicator),'Custom B');
 assert.equal(indicator.name,'Canonical');assert.equal(indicator.formula,'SUM(source[value])');assert.equal(a.indicatorId,'A');
 assert.deepEqual(board.state.dynamicIndicators,['A']);assert.equal(getSyntheticIndicatorLabel(board.state.activeVisualizations,indicator),'Canonical');
 board.update(b.id,{primaryLabelOverride:''});assert.equal(getVisualIndicatorLabel(b,'primary',indicator),'Canonical');assert.equal(getSyntheticIndicatorLabel(board.state.activeVisualizations,indicator),'Custom A');
});
test('primary/secondary aliases reset only when their binding changes',()=>{
 const board=createDashboardState(),visual=board.add({type:'racingbarv3-2',indicatorId:'A',secondaryIndicatorId:'B',primaryLabelOverride:'First',secondaryLabelOverride:'Second'});
 assert.equal(getVisualIndicatorLabel(visual,'secondary',{name:'Original second'}),'Second');
 board.update(visual.id,{indicatorId:'C'});assert.equal(visual.primaryLabelOverride,'');assert.equal(visual.secondaryLabelOverride,'Second');
 board.update(visual.id,{secondaryIndicatorId:'C'});assert.equal(visual.secondaryLabelOverride,'');
});
test('aliases survive playback, filtering, layout and compatible type changes for all indicator sources',()=>{
 for(const id of ['A','TEMP-CALC','SAVED-CALC']){
  const board=createDashboardState();board.load({states:[{scope:{temporalScope:{year:2018}}},{scope:{temporalScope:{year:2022}}}]});
  const visual=board.add({indicatorId:id,primaryLabelOverride:'Label'});
  board.setState(1);board.select('commune','40001');board.setLayout('dynamic','focus',[visual.id]);board.setLayout('dynamic','grid');board.setPage('dynamic',0);
  board.update(visual.id,{type:'map',spatialLevel:'commune',temporalLevel:'year'});
  assert.equal(visual.primaryLabelOverride,'Label');assert.equal(visual.indicatorId,id);
  const kpi=board.addKpi(id);board.update(kpi.id,{primaryLabelOverride:'KPI Label'});assert.equal(getVisualIndicatorLabel(kpi,'primary',indicator),'KPI Label');
 }
});
