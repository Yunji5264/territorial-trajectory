import test from 'node:test';
import assert from 'node:assert/strict';
import {describeKpiChange,describeKpiDelta} from '../lib/kpi-delta.mjs';

const metric=(value,key='indicator-a')=>({value,comparisonKey:key});

test('positive KPI delta uses an upward indicator with an explicit plus sign',()=>{
 assert.deepEqual(describeKpiDelta(metric(100.2),metric(100)),{status:'comparable',direction:'up',className:'positive',display:'▲ (+0.2%)',value:.2});
});

test('negative KPI delta uses a downward indicator with a minus sign',()=>{
 assert.deepEqual(describeKpiDelta(metric(99.8),metric(100)),{status:'comparable',direction:'down',className:'negative',display:'▼ (-0.2%)',value:-.2});
});

test('zero and effectively unchanged KPI deltas remain neutral without an arrow',()=>{
 assert.deepEqual(describeKpiDelta(metric(100),metric(100)),{status:'comparable',direction:'neutral',className:'neutral',display:'(0.0%)',value:0});
 assert.equal(describeKpiDelta(metric(100.04),metric(100)).display,'(0.0%)');
});

test('missing or incompatible comparison values do not invent a direction',()=>{
 assert.equal(describeKpiDelta(metric(100),null).display,null);
 assert.equal(describeKpiDelta(metric(100,'a'),metric(90,'b')).direction,'neutral');
 assert.equal(describeKpiDelta(metric(100),metric(0)).status,'zero-base');
});

test('KPI change exposes the independently calculated absolute and percentage delta',()=>{
 const change=describeKpiChange(metric(19480.103677401486),metric(19446.2384252584));
 assert.equal(change.status,'comparable');assert.equal(change.direction,'up');
 assert.ok(Math.abs(change.absolute-33.86525214308407)<1e-9);assert.equal(change.value,.2);
});

test('zero baseline keeps absolute direction without producing Infinity',()=>{
 const change=describeKpiChange(metric(10),metric(0));
 assert.equal(change.status,'zero-base');assert.equal(change.absolute,10);assert.equal(change.value,null);assert.equal(change.direction,'up');
 assert.equal(String(change.display).includes('Infinity'),false);
});
