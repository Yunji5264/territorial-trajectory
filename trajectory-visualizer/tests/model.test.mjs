import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTrajectory,withinPeriod,aggregate,comparisonKey,pruneThemes,code} from '../lib/model.mjs';
import {evaluateFormula} from '../lib/formula.mjs';
import {parseGeometry} from '../lib/spatial.mjs';
import {scopedRows} from '../lib/data.mjs';
const state={stateID:'TRAJ9-S1',stateScope:{spatialScope:{spatialScopeLevel:'commune',spatialValue:['01001']},temporalScope:{temporalScopeLevel:'year',timePeriods:[{startTime:'2020',endTime:'2020'}]},themes:[{themeName:'Education'}]},indicatorIds:['I1']};
test('normalized and legacy metadata resolve indicators without changing state order',()=>{
 const m=normalizeTrajectory({trajID:'TRAJ9',type:'customized',indicators:[{indicatorID:'I1',name:'Population'}],states:[state,{...state,stateID:'TRAJ9-S2'}]});
 assert.equal(m.states[0].indicators[0].name,'Population');assert.equal(m.states[1].stateID,'TRAJ9-S2');
 assert.throws(()=>normalizeTrajectory({trajID:'TRAJ9',type:'natural',states:[state]}),/Unresolved/);
});
test('null, blank and nonnumeric observations never become zero',()=>{
 assert.equal(aggregate([null,'','x'],'sum'),null);assert.equal(aggregate(['2','3',null],'sum'),5);assert.equal(aggregate([0],'sum'),0);assert.equal(aggregate([2,4],'mean'),3);assert.equal(aggregate([2,4],undefined),null);
});
test('temporal filtering handles year, month and exact day scopes',()=>{
 assert.equal(withinPeriod('2020',state.stateScope.temporalScope),true);assert.equal(withinPeriod('2019',state.stateScope.temporalScope),false);
 assert.equal(withinPeriod('2020-02',{timePeriods:[{startTime:'2020-01',endTime:'2020-03'}]}),true);
 assert.equal(withinPeriod(null,state.stateScope.temporalScope),false);
});
test('synthetic comparability preserves scope, definition and duration differences',()=>{
 const metric={name:'Population',formula:'SUM(p[n])',aggregation:'sum',granularity:{spatialGranularity:'commune',temporalGranularity:'year'}};
 const later=structuredClone(state);later.stateScope.temporalScope.timePeriods=[{startTime:'2021',endTime:'2021'}];
 assert.equal(comparisonKey(state,metric),comparisonKey(later,metric));later.stateScope.spatialScope.spatialValue=['40001'];
 assert.notEqual(comparisonKey(state,metric),comparisonKey(later,metric));
 assert.notEqual(comparisonKey(state,metric),comparisonKey(state,{...metric,aggregation:'mean'}));
});
test('theme tree contains selected branches and ancestors only',()=>{
 const tree=pruneThemes({'Well-being':{'Current':{Education:{},Health:{}},Future:{Capital:{}}}},[{themeName:'Education',themeDescription:'Well-being / Current / Education'}]);
 assert.equal(tree.children[0].children[0].children[0].name,'Education');assert.equal(tree.children[0].children.length,1);assert.ok(!JSON.stringify(tree).includes('Health'));
});
test('safe derived formula evaluation supports real trajectory functions',()=>{
 const frames=new Map([['p',[{age:'10',n:'8'},{age:'11',n:'12'},{age:'14',n:'5'},{age:'15',n:'3'}]],['school',[{n:'8'}]]]);
 assert.equal(evaluateFormula('CALCULATE(SUM(p[n]), p[age] >= 11, p[age] < 15)',frames),17);
 assert.equal(evaluateFormula('DIVIDE(SUM(school[n]),CALCULATE(SUM(p[n]), p[age] >= 11,p[age] < 15),0)',frames),8/17);
 assert.throws(()=>evaluateFormula('process.exit()',frames));assert.equal(evaluateFormula('SUM(p[n])',new Map([['p',[]]])),null);
});
test('geometry parsing preserves polygon holes, multipolygons and leading-zero codes',()=>{
 const p=parseGeometry('POLYGON ((0 0, 2 0, 2 2, 0 0),(1 1, 1.1 1, 1 1.1, 1 1))');assert.equal(p.coordinates.length,2);
 const m=parseGeometry('MULTIPOLYGON (((0 0,1 0,1 1,0 0)),((2 2,3 2,3 3,2 2)))');assert.equal(m.coordinates.length,2);assert.equal(m.type,'MultiPolygon');
 assert.equal(code(1001,'commune'),'01001');assert.equal(code('2A','departement'),'2A');
});
test('customized states filter each scope independently and never disaggregate coarse observations',()=>{
 const rows=[{CODGEO:'40088',Year:'2020',NB:'4'},{CODGEO:'40088',Year:'2021',NB:'8'},{CODGEO:'40192',Year:'2020',NB:'10'}];
 const customized=structuredClone(state);customized.stateScope.spatialScope.spatialValue=['40088'];
 assert.equal(scopedRows({},rows,customized).rows.length,1);
 customized.stateScope.spatialScope={spatialScopeLevel:'region',spatialValue:['75']};
 const hierarchy=new Map([['commune:40088',new Map([['region',new Set(['75'])]])],['commune:40192',new Map([['region',new Set(['84'])]])]]);
 assert.equal(scopedRows({},rows,customized,hierarchy).rows.length,1);
 customized.stateScope.spatialScope={spatialScopeLevel:'iris',spatialValue:['400880101']};
 assert.match(scopedRows({},rows,customized,hierarchy).warning,/Cannot disaggregate/);
});
