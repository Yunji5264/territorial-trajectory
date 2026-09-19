import test from 'node:test';
import assert from 'node:assert/strict';
import {DataRepository} from '../lib/data.mjs';

test('existing indicator re-aggregates at department or selected communes using dimension names',async()=>{
 const source={selection:{spatial_granularity:'commune'},rows:[
  {CODGEO:'40001',value:4},{CODGEO:'40002',value:6},{CODGEO:'40002',value:2}]};
 const indicator={indicatorID:'A',name:'Population',formula:'SUM(pop[value])',sourceCandidateId:'population',aggregation:'sum'};
 const loaded={metadata:{states:[{stateScope:{spatialScope:{spatialScopeLevel:'departement'}},indicators:[indicator]}]},
  contexts:[new Map([['population',source]])],tables:new Map([['dim_spatial',[
   {spatial_level:'departement',spatial_code:'40',spatial_name:'Landes'},
   {spatial_level:'commune',spatial_code:'40001',spatial_name:'Aire-sur-l’Adour'},
   {spatial_level:'commune',spatial_code:'40002',spatial_name:'Amou'},
  ]]])};
 const repo=Object.create(DataRepository.prototype);
 repo.load=async()=>loaded;repo.spatial={hierarchy:async()=>new Map(),names:async()=>new Map()};
 const department=await repo.indicatorView('TRAJ9',0,'A','departement');
 assert.equal(department.value,12);assert.deepEqual(department.availableLevels,['departement','commune']);
 assert.equal(department.groups[0].name,'Landes');
 const communes=await repo.indicatorView('TRAJ9',0,'A','commune',['40002']);
 assert.equal(communes.value,8);assert.deepEqual(communes.groups,[{code:'40002',name:'Amou',level:'commune',value:8}]);
 await assert.rejects(repo.indicatorView('TRAJ9',0,'A','iris'),/Unsupported spatial view level/);
});

test('department observations aggregate to a region through reference parents only',async()=>{
 const indicator={indicatorID:'B',name:'Count',formula:'SUM(source[value])',sourceCandidateId:'source',aggregation:'sum'};
 const source={selection:{spatial_granularity:'departement'},rows:[{DEP:'40',value:4},{DEP:'33',value:6}]};
 const parents=(commune,department)=>new Map([
  ['commune',new Set([commune])],['departement',new Set([department])],['region',new Set(['75'])],
 ]);
 const hierarchy=new Map([['commune:40001',parents('40001','40')],['commune:33001',parents('33001','33')]]);
 const loaded={metadata:{states:[{stateScope:{spatialScope:{spatialScopeLevel:'region'}},indicators:[indicator]}]},
  contexts:[new Map([['source',source]])],tables:new Map([['dim_spatial',[{spatial_level:'region',spatial_code:'75',spatial_name:'Nouvelle-Aquitaine'}]]])};
 const repo=Object.create(DataRepository.prototype);repo.load=async()=>loaded;
 repo.spatial={hierarchy:async()=>hierarchy,names:async()=>new Map()};
 const region=await repo.indicatorView('TRAJ9',0,'B','region');
 assert.equal(region.value,10);assert.equal(region.groups[0].name,'Nouvelle-Aquitaine');
 assert.deepEqual(region.availableLevels,['region','departement']);
 await assert.rejects(repo.indicatorView('TRAJ9',0,'B','commune'),/Unsupported spatial view level/);
});
