import test from 'node:test';
import assert from 'node:assert/strict';
import {indicatorGeometryKey,indicatorMapModel,validateIndicatorGeometry} from '../lib/indicator-map.mjs';
import {numericMapValues} from '../lib/map-color.mjs';
import {code} from '../lib/model.mjs';
const geometry={geometrySource:'analytical-scope',level:'commune',features:['40001','40088','40100'].map(code=>({properties:{code,name:code},geometry:{type:'Polygon',coordinates:[]}}))};
test('in-scope map geometry survives empty observations and joins only finite canonical values',()=>{
 const model=indicatorMapModel(geometry,[{code:40001,value:0},{code:'40088',value:NaN},{code:'33063',value:999}]);
 assert.equal(model.features.length,3);assert.equal(model.values.get('40001'),0);assert.equal(model.values.get('40088'),null);assert.equal(model.values.get('40100'),null);
 assert.deepEqual(numericMapValues(model.values),[0]);assert.equal(indicatorMapModel(geometry).features.length,3);
});
test('indicator geometry identity ignores labels and observations; stale backend fails explicitly',()=>{
 assert.equal(code('040','departement'),'40');assert.equal(code('971','departement'),'971');assert.equal(code(1001,'commune'),'01001');
 assert.equal(indicatorGeometryKey('TRAJ1',{spatialScopeLevel:'departement',spatialValue:[40]},'commune'),indicatorGeometryKey('TRAJ1',{spatialScopeLevel:'departement',spatialValue:['40'],spatialNames:['Landes']},'commune'));
 assert.equal(validateIndicatorGeometry(geometry),geometry);assert.throws(()=>validateIndicatorGeometry({features:[]}),/Restart the visualization server/);
});
