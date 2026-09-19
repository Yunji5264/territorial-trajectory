import test from 'node:test';
import assert from 'node:assert/strict';
import {DYNAMIC_PAGE_SIZE,availableSpatialLevels,createDashboardState,getDynamicIndicatorIds,indicatorSpatialLevels,indicatorTemporalLevels,temporalLabel} from '../lib/dashboard-model.mjs';

const trajectory={trajID:'TRAJ9',states:[
 {scope:{temporalScope:{temporalScopeLevel:'year',timePeriods:[{startTime:'2018',endTime:'2018'}]}}},
 {scope:{temporalScope:{temporalScopeLevel:'year',timePeriods:[{startTime:'2020',endTime:'2020'}]}}},
]};

test('independent visual instances share trajectory time and compatible spatial selection',()=>{
 const board=createDashboardState();board.load(trajectory);
 const map=board.add({type:'map',indicatorId:'A',spatialLevel:'commune'});
 const otherMap=board.add({type:'map',indicatorId:'B',spatialLevel:'departement'});
 const bars=board.add({type:'map',indicatorId:'A',spatialLevel:'commune'});
 board.setKpis(['C','A']);
 assert.equal(new Set([map.id,otherMap.id,bars.id]).size,3);
 assert.deepEqual(board.state.dynamicIndicators,['A','B','C']);
 board.select('commune','40001');assert.deepEqual(board.state.crossFilters,{spatialLevel:'commune',codes:['40001']});
 board.setState(1);assert.equal(board.state.currentStateIndex,1);
 assert.deepEqual(board.state.currentTemporalContext,trajectory.states[1].scope.temporalScope);
 board.remove(otherMap.id);assert.deepEqual(board.state.activeVisualizations.map(v=>v.id),[map.id,bars.id]);
 assert.deepEqual(board.state.dynamicIndicators,['A','C']);
 assert.deepEqual(board.state.crossFilters.codes,['40001']);
});

test('spatial choices stop at the indicator capability and respect hierarchy branches',()=>{
 assert.deepEqual(availableSpatialLevels('departement','commune'),['departement','arrondissement_departemental','canton','commune']);
 assert.deepEqual(availableSpatialLevels('departement','departement'),['departement']);
 assert.deepEqual(availableSpatialLevels('commune','departement'),[]);
 assert.deepEqual(availableSpatialLevels('epci','commune'),['epci','commune']);
 const state={scope:{spatialScope:{spatialScopeLevel:'departement'}}};
 assert.deepEqual(indicatorSpatialLevels(state,{granularity:{spatialGranularity:'commune'}}),
  ['departement','arrondissement_departemental','canton','commune']);
 assert.deepEqual(indicatorSpatialLevels(state,{evaluationMode:'contextual',finestReachableSpatialLevel:'commune',availableSpatialLevels:['departement','commune']}),
  ['departement','commune']);
});

test('temporal choices come from analytical indicator capabilities',()=>{
 const state={scope:{temporalScope:{temporalScopeLevel:'year'}}};
 assert.deepEqual(indicatorTemporalLevels(state,{granularity:{temporalGranularity:'month'}}),['month']);
 assert.deepEqual(indicatorTemporalLevels(state,{finestReachableTemporalLevel:'month',availableTemporalLevels:['year','quarter','month']}),['year','quarter','month']);
 assert.deepEqual(indicatorTemporalLevels(state,{}),['year']);
});

test('sparse Natural temporal contexts retain only real states and format month and quarter labels',()=>{
 const board=createDashboardState();board.load({...trajectory,states:[
  {label:'2018',scope:{temporalScope:{temporalScopeLevel:'year'}}},
  {label:'2020',scope:{temporalScope:{temporalScopeLevel:'year'}}},
  {label:'2023',scope:{temporalScope:{temporalScopeLevel:'year'}}},
 ]});
 board.setState(2);assert.equal(temporalLabel(board.state.currentTrajectory.states[board.state.currentStateIndex]),'2023');
 assert.equal(board.state.currentTrajectory.states.length,3);
 assert.equal(temporalLabel({label:'2020-02',scope:{temporalScope:{temporalScopeLevel:'month'}}}),'Feb 2020');
 assert.equal(temporalLabel({label:'2020-Q2',scope:{temporalScope:{temporalScopeLevel:'quarter'}}}),'Q2 2020');
});

test('visual selection follows adds, explicit selection, and independent configuration',()=>{
 const board=createDashboardState();board.load(trajectory);
 const map=board.add({type:'map',indicatorId:'population',spatialLevel:'commune'});
 assert.equal(board.state.selectedVisualId,map.id);
 const bars=board.add({type:'racingbarv2-2',indicatorId:'unemployment',spatialLevel:'departement'});
 assert.equal(board.state.selectedVisualId,bars.id);
 board.selectVisual(map.id);board.update(map.id,{spatialLevel:'departement',indicatorId:'students'});
 assert.equal(board.state.selectedVisualId,map.id);
 assert.deepEqual({level:bars.spatialLevel,indicator:bars.indicatorId},{level:'departement',indicator:'unemployment'});
 assert.deepEqual({level:map.spatialLevel,indicator:map.indicatorId},{level:'departement',indicator:'students'});
});

test('removing visuals preserves or safely replaces the selected visual',()=>{
 const board=createDashboardState();board.load(trajectory);
 const first=board.add({type:'map'}),second=board.add({type:'map'}),third=board.add({type:'line'});
 board.selectVisual(second.id);board.remove(first.id);
 assert.equal(board.state.selectedVisualId,second.id);
 board.remove(second.id);assert.equal(board.state.selectedVisualId,third.id);
 board.remove(third.id);assert.equal(board.state.selectedVisualId,null);
 assert.equal(board.selectVisual('missing'),undefined);
});

test('same-type visuals retain separate fields and added visuals receive stable unique IDs',()=>{
 const board=createDashboardState();board.load(trajectory);
 const first=board.add({type:'map',indicatorId:'A'}),second=board.add({type:'map',indicatorId:'B'});
 board.update(second.id,{spatialLevel:'commune',spatialAttribute:'code'});
 assert.notEqual(first.id,second.id);assert.equal(first.indicatorId,'A');assert.equal(first.spatialLevel,null);
 assert.deepEqual({indicator:second.indicatorId,level:second.spatialLevel,attribute:second.spatialAttribute},{indicator:'B',level:'commune',attribute:'code'});
});

test('changing a visual type in place preserves identity and independent bindings',()=>{
 const board=createDashboardState();board.load(trajectory);
 const visual=board.add({type:'map',indicatorId:'A',spatialLevel:'commune',temporalLevel:'year',spatialAttribute:'code',selectedMembers:['40001']});
 const count=board.state.activeVisualizations.length;board.update(visual.id,{type:'line'});
 assert.equal(board.state.activeVisualizations.length,count);assert.equal(board.state.selectedVisualId,visual.id);
 assert.deepEqual(board.state.activeVisualizations[0],{...visual,type:'line'});
});

test('dynamic pagination uses a fixed four-visual page capacity',()=>{
 assert.equal(DYNAMIC_PAGE_SIZE,4);const board=createDashboardState();board.load(trajectory);
 Array.from({length:4},(_,index)=>board.add({indicatorId:`I${index}`}));assert.equal(board.state.dynamicPage,0);
 board.add({indicatorId:'I4'});assert.equal(board.state.dynamicPage,1);
 board.setPage('dynamic',0);assert.equal(board.state.dynamicPage,0);
});

test('dynamic indicator coverage is distinct, stable-ID based, and independent of selectedVisualId',()=>{
 const board=createDashboardState();board.load(trajectory);
 const map=board.add({type:'map',indicatorId:'A'}),duplicate=board.add({type:'racingbarv2-2',indicatorId:'A'}),dual=board.add({type:'racingbarv3-2',indicatorId:'B',secondaryIndicatorId:'TEMP-CALC-1'});
 assert.deepEqual(board.state.dynamicIndicators,['A','B','TEMP-CALC-1']);
 board.selectVisual(map.id);assert.deepEqual(board.state.dynamicIndicators,['A','B','TEMP-CALC-1']);
 board.update(dual.id,{indicatorId:'C'});assert.deepEqual(board.state.dynamicIndicators,['A','C','TEMP-CALC-1']);
 board.remove(map.id);assert.deepEqual(board.state.dynamicIndicators,['A','C','TEMP-CALC-1']);
 board.remove(duplicate.id);assert.deepEqual(board.state.dynamicIndicators,['C','TEMP-CALC-1']);
 board.update(dual.id,{secondaryIndicatorId:'PERSISTED-CALC-1'});assert.deepEqual(board.state.dynamicIndicators,['C','PERSISTED-CALC-1']);
});

test('dynamic indicator selector includes active KPI fields and ignores unused secondary bindings',()=>{
 assert.deepEqual(getDynamicIndicatorIds([
  {type:'map',indicatorId:'A',secondaryIndicatorId:'unused'},
  {type:'racingbarv3-2',indicatorId:'B',secondaryIndicatorId:'C'},
  {type:'line',indicatorId:'A'},
 ],['K','C']),['A','B','C','K']);
});

test('KPI cards are stable selectable visual instances separate from full charts',()=>{
 const board=createDashboardState();board.load(trajectory);board.setKpis(['A','B','C']);
 assert.equal(board.state.kpiVisualizations.length,3);const ids=board.state.kpiVisualizations.map(visual=>visual.id);assert.equal(new Set(ids).size,3);
 board.selectVisual(ids[1]);assert.equal(board.state.selectedVisualId,ids[1]);board.update(ids[1],{indicatorId:'D'});assert.deepEqual(board.state.kpiIndicatorIds,['A','D','C']);
 board.removeKpi(ids[1]);assert.equal(board.state.kpiVisualizations.length,2);assert.notEqual(board.state.selectedVisualId,ids[1]);
});

test('dynamic grid, focus, compare, pagination and removal keep independent layout state',()=>{
 const board=createDashboardState();board.load(trajectory);const visuals=Array.from({length:7},(_,index)=>board.add({type:index%2?'map':'line',indicatorId:`I${index}`}));
 assert.equal(board.state.dynamicLayoutMode,'grid');assert.equal(board.state.dynamicPage,1);
 board.setLayout('dynamic','focus',[visuals[0].id]);assert.deepEqual([board.state.dynamicLayoutMode,board.state.dynamicFocusVisualIds],['focus',[visuals[0].id]]);
 board.setLayout('dynamic','compare',[visuals[0].id,visuals[1].id,visuals[2].id]);assert.deepEqual(board.state.dynamicFocusVisualIds,[visuals[0].id,visuals[1].id]);
 board.selectVisual(visuals[1].id);assert.equal(board.state.dynamicLayoutMode,'compare');assert.deepEqual(board.state.dynamicFocusVisualIds,[visuals[0].id,visuals[1].id]);
 board.remove(visuals[1].id);assert.equal(board.state.dynamicLayoutMode,'focus');assert.deepEqual(board.state.dynamicFocusVisualIds,[visuals[0].id]);
 board.remove(visuals[0].id);assert.equal(board.state.dynamicLayoutMode,'grid');assert.deepEqual(board.state.dynamicFocusVisualIds,[]);
});

test('Synthetic layout remains independent from Dynamic focus and safely follows indicator removal',()=>{
 const board=createDashboardState();board.load(trajectory);const first=board.add({indicatorId:'A'}),second=board.add({indicatorId:'B'});
 board.setLayout('dynamic','focus',[first.id]);board.setLayout('synthetic','compare',['A','B']);
 assert.equal(board.state.dynamicLayoutMode,'focus');assert.equal(board.state.syntheticLayoutMode,'compare');
 board.selectVisual(second.id);assert.equal(board.state.syntheticLayoutMode,'compare');board.remove(second.id);
 assert.equal(board.state.syntheticLayoutMode,'focus');assert.deepEqual(board.state.syntheticFocusVisualIds,['A']);assert.equal(board.state.dynamicLayoutMode,'focus');
});
