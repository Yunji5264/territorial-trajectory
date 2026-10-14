import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_PRIMARY_INDICATOR_ID,defaultPrimaryIndicatorId} from '../lib/default-indicator.mjs';

test('TRAJ1 prefers the stable school-age population ID while NB remains available',()=>{
 const metrics=[{indicatorID:'TRAJ1-I1',name:'NB'},{indicatorID:'OTHER-ALIAS',name:'Population entre 11 et 14'},{indicatorID:'TRAJ1-I2',name:'Population entre 11 et 14'}];
 assert.equal(defaultPrimaryIndicatorId(metrics,'TRAJ1'),DEFAULT_PRIMARY_INDICATOR_ID);
 assert.equal(metrics[0].name,'NB');
 assert.equal(metrics[0].indicatorID,'TRAJ1-I1');
});

test('other trajectories use their own matching indicator ID or retain first-available fallback',()=>{
 const metrics=[{indicatorID:'OTHER-I1',name:'NB'},{indicatorID:'OTHER-I7',name:'Population entre 11 et 14'}];
 assert.equal(defaultPrimaryIndicatorId(metrics,'OTHER'),'OTHER-I7');
 assert.equal(defaultPrimaryIndicatorId(metrics.slice(0,1),'OTHER'),'OTHER-I1');
 assert.equal(defaultPrimaryIndicatorId([],'OTHER'),null);
});
