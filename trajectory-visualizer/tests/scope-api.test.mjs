import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {createServer,root,repository} from '../server.mjs';
import {CalculatedIndicatorService} from '../lib/calculated-service.mjs';
import {validateScopeContext} from '../lib/scope-context.mjs';

test('country/France aliases use one context route; API misses never enter static lookup',async t=>{
 const calls=[],repo={scopeContext:async(...args)=>{calls.push(args);return {displayScopeLevel:args[2]};}};
 const server=createServer(repo,{});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{server.closeAllConnections();server.close();});const base=`http://127.0.0.1:${server.address().port}`;
 for(const display of ['country','COUNTRY','france','FRANCE',' France ']){
  const response=await fetch(`${base}/api/trajectory/TRAJ1/scope-context?state=0&display=${encodeURIComponent(display)}`);
  assert.equal(response.status,200);assert.equal((await response.json()).displayScopeLevel,'country');
 }
 assert.ok(calls.every(args=>JSON.stringify(args)===JSON.stringify(['TRAJ1',0,'country'])));
 const invalid=await fetch(`${base}/api/trajectory/TRAJ1/scope-context?display=__proto__`);assert.equal(invalid.status,400);
 const missing=await fetch(`${base}/api/trajectory/TRAJ1/unknown-context`);assert.equal(missing.status,404);assert.equal((await missing.json()).code,'API_ROUTE_NOT_FOUND');
 repo.scopeContext=async()=>{throw Object.assign(new Error('Missing shard'),{code:'ENOENT',path:path.join(root,'ref','ref_spatial_topojson','missing.topojson.gz')});};
 const resource=await fetch(`${base}/api/trajectory/TRAJ1/scope-context?display=country`),body=await resource.json();
 assert.equal(resource.status,404);assert.equal(body.code,'LOCAL_RESOURCE_NOT_FOUND');assert.match(body.error,/missing\.topojson\.gz/);
});

test('real TRAJ1 context API works when server starts outside its directory', {timeout:120000},async t=>{
 const serverFile=fileURLToPath(new URL('../server.mjs',import.meta.url));
 const child=spawn(process.execPath,[serverFile],{cwd:os.tmpdir(),env:{...process.env,PORT:'0',TRAJECTORY_DATA_ROOT:'..'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 t.after(async()=>{if(child.exitCode===null){const closed=once(child,'exit');child.kill();await closed;}});
 let stderr='';child.stderr.on('data',data=>stderr+=data);
 const base=await new Promise((resolve,reject)=>{let output='';const timeout=setTimeout(()=>reject(new Error(`Server startup timed out: ${stderr}`)),15000);child.once('error',error=>{clearTimeout(timeout);reject(error);});child.once('exit',code=>{clearTimeout(timeout);reject(new Error(`Server exited ${code}: ${stderr}`));});child.stdout.on('data',data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timeout);resolve(match[0]);}});});
 const health=await (await fetch(`${base}/api/health`)).json();
 const expectedRoot=fileURLToPath(new URL('../../',import.meta.url));
 assert.equal(path.resolve(health.dataRoot),path.resolve(expectedRoot));assert.equal(health.serverFile,serverFile);
 assert.equal(health.topologyRoot,path.join(path.resolve(expectedRoot),'ref','ref_spatial_topojson'));assert.ok(health.capabilities.includes('scope-context'));
 const response=await fetch(`${base}/api/trajectory/TRAJ1/scope-context?state=0&display=country`,{signal:AbortSignal.timeout(100000)});
 assert.equal(response.status,200);const context=validateScopeContext(await response.json(),'country');
 assert.equal(context.actualScopeLevel,'departement');assert.deepEqual(context.actualScopeMemberIds,['40']);
 const regions=context.layers.find(l=>l.id==='regions').features,departments=context.layers.find(l=>l.id==='departements').features;
 assert.equal(regions.length,21);assert.equal(departments.length,104);
 assert.equal(departments.find(f=>f.properties.code==='40').properties.name,'Landes');
 assert.equal(regions.find(f=>f.properties.code==='75').properties.name,'Nouvelle-Aquitaine');
 assert.equal(context.frame.layer,'regions');assert.deepEqual(new Set(context.frame.codes),new Set(regions.map(f=>f.properties.code)));
 const regionResponse=await fetch(`${base}/api/trajectory/TRAJ1/scope-context?state=0&display=REGION`);
 assert.equal(regionResponse.status,200);const region=await regionResponse.json();assert.equal(region.displayScopeAnchorId,'75');assert.deepEqual(region.actualScopeMemberIds,['40']);
 assert.equal(region.frame.layer,'regions');assert.deepEqual(region.frame.codes,['75']);
 assert.equal(region.layers.find(l=>l.id==='departements').features.length,12);
 assert.equal(region.layers.find(l=>l.id==='scope').features[0].properties.name,'Landes');
});

test('early measure subprocess exit does not take down France to Region zoom', {timeout:120000},async t=>{
 // Node rejects the Python -s argument and exits before consuming a large input.
 // This recreates the closed stdin pipe that previously terminated the HTTP server.
 const failedWorker=new CalculatedIndicatorService(root,repository,{python:process.execPath});
 const server=createServer(repository,{create:()=>failedWorker.execute({data:'x'.repeat(8*1024*1024)})});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{server.closeAllConnections();server.close();});
 const base=`http://127.0.0.1:${server.address().port}`,contextURL=`${base}/api/trajectory/TRAJ1/scope-context?state=0&display=`;
 const country=await fetch(contextURL+'country');assert.equal(country.status,200);await country.json();
 const failure=await fetch(`${base}/api/trajectory/TRAJ1/calculated-indicators`,{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
 assert.equal(failure.status,500);assert.match((await failure.json()).error,/bad option: -s/);
 for(const level of ['region','departement','region','country']){
  const response=await fetch(contextURL+level);assert.equal(response.status,200);
  const context=validateScopeContext(await response.json(),level);
  assert.equal(context.actualScopeLevel,'departement');assert.deepEqual(context.actualScopeMemberIds,['40']);
  assert.equal(context.layers.find(l=>l.id==='scope').features[0].properties.code,'40');
  if(level==='region'){
   assert.equal(context.displayScopeAnchorId,'75');assert.deepEqual(context.frame.codes,['75']);
   const anchor=context.layers.find(l=>l.id==='regions').features.find(f=>f.properties.code==='75');
   assert.equal(anchor.properties.name,'Nouvelle-Aquitaine');assert.ok(anchor.geometry.coordinates.length);
   assert.equal(context.layers.find(l=>l.id==='departements').features.length,12);
  }
 }
});
