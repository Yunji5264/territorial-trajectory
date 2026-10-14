import test from 'node:test';
import assert from 'node:assert/strict';
import {createScopeDisplayState,moveScopeDisplay,resetScopeDisplay,scopeDisplayControls,validateScopeContext,franceContextCoordinate} from '../lib/scope-context.mjs';
import {SpatialRepository} from '../lib/spatial.mjs';
import {createServer} from '../server.mjs';

test('region scope defaults to France and zooms to the region context',()=>{
 const initial=createScopeDisplayState('region',['75']);
 assert.equal(initial.displayScopeLevel,'country');
 assert.equal(moveScopeDisplay(initial,'in').displayScopeLevel,'region');
 assert.equal(resetScopeDisplay(moveScopeDisplay(initial,'in')).displayScopeLevel,'country');
});

test('departement scope follows France to region to departement without changing analytical scope',()=>{
 const initial=createScopeDisplayState('departement',['40']),region=moveScopeDisplay(initial,'in'),department=moveScopeDisplay(region,'in');
 assert.deepEqual([initial.displayScopeLevel,region.displayScopeLevel,department.displayScopeLevel],['country','region','departement']);
 assert.equal(department.actualScopeLevel,'departement');assert.deepEqual(department.actualScopeMemberIds,['40']);
 assert.equal(moveScopeDisplay(department,'out').displayScopeLevel,'region');
 assert.equal(resetScopeDisplay(department).displayScopeLevel,'country');
});

test('lower scope defaults to its departement context and can descend or zoom out',()=>{
 const initial=createScopeDisplayState('commune',['40088']);
 assert.equal(initial.displayScopeLevel,'departement');
 assert.equal(moveScopeDisplay(initial,'in').displayScopeLevel,'commune');
 assert.equal(moveScopeDisplay(initial,'out').displayScopeLevel,'region');
 assert.equal(resetScopeDisplay(moveScopeDisplay(initial,'in')).displayScopeLevel,'departement');
});

test('scope controls expose valid hierarchy boundaries',()=>{
 const initial=createScopeDisplayState('departement',['40']),end=moveScopeDisplay(moveScopeDisplay(initial,'in'),'in');
 assert.deepEqual(scopeDisplayControls(initial),{canZoomOut:false,canZoomIn:true,atDefault:true});
 assert.deepEqual(scopeDisplayControls(end),{canZoomOut:true,canZoomIn:false,atDefault:false});
});

test('missing precise local geometry falls back to a non-empty parent context',async()=>{
 const repo=new SpatialRepository('unused');
 repo.canonicalIds=async(level,values)=>values;repo.names=async level=>level==='region'?new Map([['75','Nouvelle-Aquitaine']]):new Map();
 repo.scope=async()=>({features:[],missing:['40088']});
 repo.relatedIds=async(sourceLevel,values,targetLevel)=>targetLevel==='region'?['75']:targetLevel==='departement'?['40']:[];
 repo.descendants=async(level,parentLevel)=>level==='departement'?['40','33']:level==='commune'?['40088','40001']:[];
 repo.features=async(level,ids)=>level==='commune'?[]:ids.map(id=>({type:'Feature',properties:{code:id,name:id==='40'?'Landes':id,level},geometry:{type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,0]]]}}));
 const result=await repo.context({spatialScopeLevel:'commune',spatialValue:['40088']},'departement');
 assert.equal(result.fallbackLevel,'departement');assert.match(result.notice,/broader context/i);assert.equal(result.layers.find(layer=>layer.id==='scope').features[0].properties.code,'40');
 assert.ok(result.layers.some(layer=>layer.features.length));assert.deepEqual(result.actualScopeMemberIds,['40088']);
});

test('France context requires Region framing and a Département overlay',()=>{
 const feature=(code,level)=>({type:'Feature',properties:{code,name:code,level},geometry:{type:'Polygon',coordinates:[]}});
 const valid={type:'ScopeContext',actualScopeLevel:'departement',actualScopeMemberIds:['40'],displayScopeLevel:'country',layers:[{id:'regions',features:[feature('75','region'),feature('76','region')]},{id:'departements',features:[feature('40','departement')]},{id:'scope',features:[feature('40','departement')]}],frame:{layer:'regions',codes:['75','76']}};
 assert.equal(validateScopeContext(valid,'country'),valid);
 assert.throws(()=>validateScopeContext({...valid,layers:valid.layers.filter(layer=>layer.id!=='regions')},'country'),/Region topology collection/);
 assert.throws(()=>validateScopeContext({...valid,frame:{layer:'scope',codes:['40']}},'country'),/framed by the Region topology collection/);
});

test('France context projection preserves mainland coordinates and places overseas regions in insets',()=>{
 assert.deepEqual(franceContextCoordinate(2.3,46.5),[2.3,46.5]);
 for(const [longitude,latitude] of [[-53.2,3.9],[-61,14.65],[-61.55,16.2],[55.53,-21.13],[45.16,-12.82],[-56.28,46.9],[-62.95,18.02]]){
  const [x,y]=franceContextCoordinate(longitude,latitude);assert.ok(x>=-5&&x<=8);assert.ok(y>=38&&y<=41);
 }
});

test('required context topology failures are not converted to an isolated scope',async()=>{
 const repo=new SpatialRepository('unused');
 repo.canonicalIds=async(_level,values)=>values;repo.names=async level=>level==='region'?new Map([['75','Nouvelle-Aquitaine']]):new Map();
 repo.scope=async()=>({features:[{type:'Feature',properties:{code:'40',name:'Landes',level:'departement'},geometry:{type:'Polygon',coordinates:[]}}],missing:[]});
 repo.relatedIds=async(_source,_values,target)=>target==='region'?['75']:[];repo.descendants=async()=>['40'];repo.features=async()=>[];
 await assert.rejects(repo.context({spatialScopeLevel:'departement',spatialValue:['40']},'country'),/no region features/);
});

test('scope-context API route resolves through the application server',async t=>{
 const expected={type:'ScopeContext',actualScopeLevel:'departement',actualScopeMemberIds:['40'],displayScopeLevel:'country',layers:[],frame:{layer:'regions',codes:[]}};
 const calls=[],repo={scopeContext:async(...args)=>{calls.push(args);return expected;}};
 const server=createServer(repo,{});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const address=server.address(),response=await fetch(`http://127.0.0.1:${address.port}/api/trajectory/TRAJ1/scope-context?state=0&display=country`);
 assert.equal(response.status,200);assert.deepEqual(await response.json(),expected);assert.deepEqual(calls,[['TRAJ1',0,'country']]);
});
