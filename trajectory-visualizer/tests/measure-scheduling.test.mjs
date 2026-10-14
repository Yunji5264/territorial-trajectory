import test from 'node:test';
import assert from 'node:assert/strict';
import {CalculatedIndicatorService} from '../lib/calculated-service.mjs';

test('worker queue survives a failed calculation and never overlaps Python work',async()=>{
 const service=new CalculatedIndicatorService('.',{}),events=[];
 let release;
 service.executeWorker=async request=>{
  events.push(request);
  if(request==='first')await new Promise(resolve=>{release=resolve;});
  if(request==='bad')throw new Error('Invalid formula');
  return request;
 };
 const first=service.execute('first'),bad=service.execute('bad'),last=service.execute('last');
 const rejected=assert.rejects(bad,/Invalid formula/);
 await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(events,['first']);
 release();assert.equal(await first,'first');await rejected;assert.equal(await last,'last');
 assert.deepEqual(events,['first','bad','last']);
});

test('measure cache isolates time, grain, selection and metadata reload and retries errors',async()=>{
 let loaded={metadata:{states:[0,1].map(index=>({stateID:`S${index}`,stateScope:{spatialScope:{spatialScopeLevel:'departement'},temporalScope:{temporalScopeLevel:'year'}}})),calculatedIndicators:[{indicatorID:'measure',formula:'SUM(pop[value])'}]}};
 const repository={load:async()=>loaded,spatial:{names:async()=>new Map()}},service=new CalculatedIndicatorService('.',repository);
 service.enrichSources=async()=>[];
 let count=0,fail=false;
 service.executeWorker=async request=>{count++;if(fail)throw new Error('Worker failed');return {value:count,groups:[{code:'40',value:count}],spatialLevel:request.spatialLevel};};
 const run=options=>service.evaluate('TRAJ1','measure',options);
 const [a,b]=await Promise.all([run({}),run({})]);assert.equal(count,1);assert.deepEqual(a,b);
 a.groups[0].value=-1;assert.notEqual((await run({})).groups[0].value,-1);
 await run({state:1});await run({spatialLevel:'commune'});assert.equal(count,3);
 await run({selectedCodes:['40088','40001']});await run({selectedCodes:['40001','40088','40088']});assert.equal(count,4);
 loaded=structuredClone(loaded);await run({});assert.equal(count,5);
 fail=true;await assert.rejects(run({state:1}),/Worker failed/);
 fail=false;await run({state:1});assert.equal(count,7);
});
