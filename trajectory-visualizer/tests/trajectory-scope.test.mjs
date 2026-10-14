import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveTrajectoryScopeSummary} from '../lib/trajectory-scope.mjs';

const state=(code,name,year,themes,level='departement')=>({label:String(year),scope:{
 spatialScope:{spatialScopeLevel:level,spatialValue:[code],spatialNames:[name]},
 temporalScope:{temporalScopeLevel:'year',timePeriods:[{startTime:String(year),endTime:String(year)}]},
 themes:themes.map(themeName=>({themeName})),
}});

test('Natural trajectory shows a genuinely common spatial/thematic scope and real temporal extent',()=>{
 const result=deriveTrajectoryScopeSummary({type:'natural',states:[state('40','Landes',2018,['Education & Skills','Human Capital']),state('40','Landes',2020,['Education & Skills','Human Capital']),state('40','Landes',2022,['Education & Skills','Human Capital'])]});
 assert.equal(result.spatial,'Landes (40) · DEPARTEMENT');assert.equal(result.temporal,'YEAR · 2018–2022');
 assert.equal(result.thematic,'Education & Skills, Human Capital');assert.equal(result.isSpatialCommon,true);assert.equal(result.isThematicCommon,true);
});

test('Customized heterogeneous scopes retain their distinct spatial and thematic meanings',()=>{
 const result=deriveTrajectoryScopeSummary({type:'customized',states:[state('40','Landes',2018,['Education & Skills']),state('33','Gironde',2024,['Jobs & Earnings'])]});
 assert.equal(result.spatial,'Multiple spatial scopes');assert.equal(result.temporal,'YEAR · 2018–2024 (state-dependent contexts)');
 assert.equal(result.thematic,'Multiple thematic scopes: Education & Skills, Jobs & Earnings');assert.equal(result.isSpatialCommon,false);assert.equal(result.isThematicCommon,false);
});

test('missing scope metadata has controlled fallbacks',()=>{
 assert.deepEqual(deriveTrajectoryScopeSummary({type:'natural',states:[]}),{spatial:'Not available',temporal:'Not available',thematic:'Not available',isSpatialCommon:false,isTemporalCommon:false,isThematicCommon:false});
 const result=deriveTrajectoryScopeSummary({type:'customized',states:[{scope:{spatialScope:{spatialScopeLevel:'region',spatialValue:['75']},temporalScope:{temporalScopeLevel:'year'},themes:[]}}]});
 assert.equal(result.spatial,'75 · REGION');assert.equal(result.temporal,'YEAR');assert.equal(result.thematic,'Not available');
});
