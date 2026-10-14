import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {DataRepository} from '../lib/data.mjs';
import {CalculatedIndicatorService} from '../lib/calculated-service.mjs';
import {SpatialRepository} from '../lib/spatial.mjs';
import {createServer} from '../server.mjs';

const workspace=fileURLToPath(new URL('../../',import.meta.url));
const root=path.join(workspace,'demo-data');

test('bundled TRAJ1 deployment package is self-contained and preserves analytical behavior',async()=>{
 const repo=new DataRepository(root),catalog=await repo.catalog();
 assert.deepEqual(catalog.map(item=>item.trajID),['TRAJ1']);
 const {payload}=await repo.load('TRAJ1');
 assert.equal(payload.states.length,5);
 assert.deepEqual(payload.states[0].scope.spatialScope.spatialNames,['Landes']);
 const geometry=await repo.mapGeometry('TRAJ1',0,'commune');
 assert.equal(geometry.features.length,327);
 const country=await repo.scopeContext('TRAJ1',0,'country');
 assert.equal(country.layers.find(layer=>layer.id==='regions').features.length,21);
 assert.equal(country.layers.find(layer=>layer.id==='departements').features.length,104);
 const region=await repo.scopeContext('TRAJ1',0,'region');
 assert.equal(region.displayScopeAnchorId,'75');
 assert.equal(region.layers.find(layer=>layer.id==='departements').features.length,12);
 const measure=payload.states[0].metrics.find(item=>item.name==='Population entre 11 et 14');
 const service=new CalculatedIndicatorService(root,repo);
 const evaluated=await service.evaluate('TRAJ1',measure.indicatorID,{state:0,spatialLevel:'commune'});
 assert.ok(evaluated.value>0);assert.equal(evaluated.groups.length,327);
 const deployedMetadata=await fs.stat(path.join(root,'analytical','TRAJ1.metadata.json'));
 assert.ok(deployedMetadata.size<250000);
});

test('prepared scope boundaries equal live resolution and load without expanding topology shards',async()=>{
 const prepared=new SpatialRepository(path.join(root,'ref')),live=new SpatialRepository(path.join(root,'ref'));
 live.topology.context=async()=>null;
 prepared.readFeatures=async()=>{throw new Error('Scope locator must not expand detailed topologies');};
 const scope={spatialScopeLevel:'departement',spatialValue:['40']};
 for(const display of ['country','region','departement']){
  assert.deepEqual(await prepared.context(scope,display),await live.context(scope,display));
 }
 assert.equal(prepared.topology.shards.size,0);
 assert.equal(await prepared.topology.context('departement',['33'],'country'),null);
});

test('deployed API calculates school coverage across real years and keeps 2018 unavailable',async t=>{
 const repo=new DataRepository(root),service=new CalculatedIndicatorService(root,repo);
 const server=createServer(repo,service);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{server.closeAllConnections();server.close();});
 const base=`http://127.0.0.1:${server.address().port}/api/trajectory/TRAJ1`;
 let workers=0,active=0,peak=0;const execute=service.executeWorker.bind(service);
 service.executeWorker=async request=>{workers++;peak=Math.max(peak,++active);try{return await execute(request);}finally{active--;}};
 const request=async state=>{
  const response=await fetch(`${base}/calculated-indicators/TRAJ1-I69/evaluate`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({state,spatialLevel:'departement',temporalLevel:'year'})});
  return {status:response.status,body:await response.json()};
 };
 const results=await Promise.all([1,2,3,4,1].map(request));
 const expected=[0.9933725364330962,0.9953956974849489,0.9879601144762274,0.9882100162254315,0.9933725364330962];
 results.forEach((result,index)=>{assert.equal(result.status,200);assert.ok(Math.abs(result.body.value-expected[index])<1e-10);});
 assert.equal(peak,1);assert.equal(workers,4);
 assert.equal((await request(0)).status,400);
 const response=await fetch(`${base}/scope-context?state=0&display=region`);
 assert.equal(response.status,200);assert.equal((await response.json()).displayScopeAnchorId,'75');
});
