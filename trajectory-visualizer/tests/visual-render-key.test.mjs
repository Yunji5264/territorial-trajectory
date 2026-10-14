import test from 'node:test';
import assert from 'node:assert/strict';
import {visualRenderKey} from '../lib/visual-render-key.mjs';

const visual={id:'visual-7',type:'map',indicatorId:'population',spatialLevel:'commune',temporalLevel:'year',spatialAttribute:'name',selectedMembers:[]};
const time={temporalScopeLevel:'year',timePeriods:[{startTime:'2020',endTime:'2020'}]};
const filter={spatialLevel:'commune',codes:['40001']};
const key=(v=visual,cross=filter,index=0,temporal=time)=>visualRenderKey('TRAJ1',index,temporal,v,cross);

test('a visual render key ignores other visual settings and the selected editor',()=>{
 const before=key(),other={id:'visual-8',indicatorId:'A',topN:5};
 other.indicatorId='B';other.topN=10;other.type='racingbarv3-2';
 assert.equal(key(),before);
});

test('a visual render key changes for its own data and presentation dependencies',()=>{
 const before=key();
 for(const patch of [{indicatorId:'students'},{spatialLevel:'departement'},{temporalLevel:'month'},{spatialAttribute:'code'},{selectedMembers:['40002']},{type:'line'}]){
  assert.notEqual(key({...visual,...patch}),before,JSON.stringify(patch));
 }
});

test('only analytical Trend data keys depend on shared spatial selection',()=>{
 const before=key();
 assert.notEqual(key(visual,filter,1),before);
 assert.notEqual(key(visual,filter,0,{...time,timePeriods:[{startTime:'2021',endTime:'2021'}]}),before);
 assert.equal(key(visual,{spatialLevel:'commune',codes:['40002']}),before);
 assert.notEqual(key({...visual,type:'line'},filter),key({...visual,type:'line'},{spatialLevel:'commune',codes:['40002']}));
});
