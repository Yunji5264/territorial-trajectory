import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {CalculatedIndicatorService} from '../lib/calculated-service.mjs';
import {createServer} from '../server.mjs';

test('visualization creates temporary measure, previews, saves definition, reloads and deduplicates',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'trajectory-measure-'));
 const state={stateID:'TRAJ9-S1',stateScope:{spatialScope:{spatialScopeLevel:'departement',spatialValue:['40']},temporalScope:{temporalScopeLevel:'year',timePeriods:[{startTime:'2020',endTime:'2020'}]},themes:[]},indicatorIds:['TRAJ9-I1']};
 const later={...state,stateID:'TRAJ9-S2',indicatorIds:[]};
 const original={trajID:'TRAJ9',type:'natural',states:[state,later],indicators:[{indicatorID:'TRAJ9-I1',name:'value',sourceCandidateId:'p',formula:'SUM(pop[value])'}],calculatedIndicators:[]};
 await fs.mkdir(path.join(root,'analytical'));await fs.writeFile(path.join(root,'analytical','TRAJ9.metadata.json'),JSON.stringify(original));
 await fs.writeFile(path.join(root,'catalog.json'),JSON.stringify({analytical:{trajectories:[{trajID:'TRAJ9',type:'natural'}]}}));
 const rows=[{CODGEO:'40001',year:'2020',value:4},{CODGEO:'40002',year:'2020',value:6}];
 const source={candidateId:'p',selection:{formula_table_name:'pop',spatial_granularity:'commune',temporal_granularity:'year'},rows};
 const repository={loaded:new Map(),spatial:{names:async()=>new Map(),hierarchy:async()=>new Map(),features:async(level,codes)=>codes.map(code=>({type:'Feature',properties:{code},geometry:{type:'Polygon',coordinates:[]}}))},
  async load(id){if(!this.loaded.has(id)){const metadata=JSON.parse(await fs.readFile(path.join(root,'analytical',`${id}.metadata.json`),'utf8'));
   this.loaded.set(id,{metadata,sources:[source],contexts:[new Map([['p',{...source,rows}]]),new Map([['p',{...source,rows:[]}]])],payload:{states:[]}});}return this.loaded.get(id);},
  async catalog(){return [{trajID:'TRAJ9',type:'natural'}];}};
 const service=new CalculatedIndicatorService(root,repository,{python:process.env.TRAJECTORY_PYTHON||path.join(path.dirname(root),'nonexistent-python')});
 // Production uses TRAJECTORY_PYTHON or the workspace test runtime.
 service.python=process.env.TRAJECTORY_PYTHON||path.resolve('..','.test-runtime','python','python.exe');
 const server=createServer(repository,service);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${server.address().port}/api/trajectory/TRAJ9/calculated-indicators`;
 const post=async(url,body={})=>{const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {status:response.status,body:await response.json()};};
 try{
  const created=await post(base,{name:'Local measure',formula:'SUM(pop[value])',sourceIndicatorIds:['TRAJ9-I1']});
  assert.equal(created.status,201);const definition=created.body;
  assert.equal(definition.persistenceStatus,'temporary');assert.equal(definition.finestReachableSpatialLevel,'commune');
  assert.deepEqual(definition.applicableStateIds,['TRAJ9-S1']);
  assert.equal((await post(base,{name:'Invalid context',formula:'SUM(pop[value])',sourceIndicatorIds:['TRAJ9-I1'],stateIndex:1})).status,400);
  assert.deepEqual(definition.sourceIndicatorIds,['TRAJ9-I1']);
  assert.equal((await fs.readFile(path.join(root,'analytical','TRAJ9.metadata.json'),'utf8')).includes(definition.indicatorID),false);
  const byCommune=await post(`${base}/${definition.indicatorID}/evaluate`,{state:0,spatialLevel:'commune',temporalLevel:'year'});
  assert.equal(byCommune.status,200);assert.deepEqual(byCommune.body.groups.map(g=>g.value),[4,6]);
  const byDept=await post(`${base}/${definition.indicatorID}/evaluate`,{state:0,spatialLevel:'departement',temporalLevel:'year'});
  assert.equal(byDept.body.value,10);assert.equal(byDept.body.groups.length,1);
  const viewBase=`http://127.0.0.1:${server.address().port}/api/trajectory/TRAJ9/indicator-view`;
  const temporaryView=await post(viewBase,{state:0,indicatorId:definition.indicatorID,spatialLevel:'commune'});
  assert.equal(temporaryView.status,200);
  assert.deepEqual(temporaryView.body.groups.map(group=>group.code),['40001','40002']);
  assert.deepEqual(temporaryView.body.availableLevels.at(-1),'commune');
  const filtered=await post(`${base}/${definition.indicatorID}/evaluate`,{state:0,spatialLevel:'commune',temporalLevel:'year',selectedCodes:['40001']});
  assert.equal(filtered.body.value,4);
  const unsupported=await post(`${base}/${definition.indicatorID}/evaluate`,{state:0,spatialLevel:'iris',temporalLevel:'year'});
  assert.equal(unsupported.status,400);
  const saved=await post(`${base}/${definition.indicatorID}/save`);assert.equal(saved.status,200);
  const metadata=JSON.parse(await fs.readFile(path.join(root,'analytical','TRAJ9.metadata.json'),'utf8'));
  assert.equal(metadata.calculatedIndicators.length,1);assert.equal(metadata.indicators.at(-1).indicatorID,definition.indicatorID);
  assert.deepEqual(metadata.calculatedIndicators[0].sourceIndicatorIds,['TRAJ9-I1']);
  assert.equal(metadata.calculatedIndicators[0].persistenceStatus,'saved');
  assert.deepEqual(metadata.states[0].indicatorIds,['TRAJ9-I1',definition.indicatorID]);
  assert.deepEqual(metadata.states[1].indicatorIds,[]);
  const catalog=JSON.parse(await fs.readFile(path.join(root,'catalog.json')));assert.deepEqual(catalog.analytical.trajectories[0].calculatedIndicatorIds,[definition.indicatorID]);
  const reused=await post(base,{name:'Local measure',formula:'SUM(pop[value])',sourceIndicatorIds:['TRAJ9-I1']});
  assert.equal(reused.body.indicatorID,definition.indicatorID);assert.equal(reused.body.persistenceStatus,'saved');
  await Promise.all([post(`${base}/${definition.indicatorID}/save`),post(`${base}/${definition.indicatorID}/save`)]);
  assert.equal(JSON.parse(await fs.readFile(path.join(root,'analytical','TRAJ9.metadata.json'))).calculatedIndicators.length,1);
  assert.equal((await post(`${base}/${definition.indicatorID}/evaluate`,{state:0,spatialLevel:'commune',temporalLevel:'year'})).body.value,10);
  assert.equal((await post(viewBase,{state:0,indicatorId:definition.indicatorID,spatialLevel:'departement'})).body.value,10);
 }finally{server.close();await fs.rm(root,{recursive:true,force:true});}
});
