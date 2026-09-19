import test from 'node:test';
import assert from 'node:assert/strict';
import {axisLimit,dualAxes} from '../lib/axis.mjs';
test('axis tracks 980 → 1002 → 980 in both directions with a stable step',()=>{
 assert.deepEqual([980,1002,980].map(x=>axisLimit(x)),[{maximum:1000,step:50},{maximum:1050,step:50},{maximum:1000,step:50}]);
});
test('upper bound is the first step multiple strictly above the observation',()=>{
 for(const value of [0.00098,0.001002,0.98,1,9.8,10.02,98,100,980,1000,1002,123456789]){
  const {maximum,step}=axisLimit(value);assert.ok(maximum>value);assert.ok(maximum-step<=value+step*1e-9);assert.ok(Math.abs(maximum/step-Math.round(maximum/step))<1e-7);
 }
 assert.deepEqual(axisLimit(0),{maximum:1,step:0.05});
});
test('automatic and manual shared/independent modes',()=>{
 assert.equal(dualAxes(980,1002).mode,'shared');assert.equal(dualAxes(40,3000).mode,'independent');assert.equal(dualAxes(100,1000).mode,'independent');
 assert.equal(dualAxes(40,3000,'shared').first.maximum,dualAxes(40,3000,'shared').second.maximum);
 assert.equal(dualAxes(980,1002,'independent').mode,'independent');assert.equal(dualAxes(0,0).mode,'shared');
 assert.throws(()=>axisLimit(NaN));assert.throws(()=>axisLimit(-1));
});
