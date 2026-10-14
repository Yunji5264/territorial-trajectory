import test from 'node:test';
import assert from 'node:assert/strict';
import {effectiveAnalyticalSelection,normalizedSpatialSelection,projectSpatialSelection} from '../lib/spatial-selection.mjs';
import {DataRepository} from '../lib/data.mjs';
import {CalculatedIndicatorService} from '../lib/calculated-service.mjs';
import {createServer} from '../server.mjs';
import {fileURLToPath} from 'node:url';

const spatial={
 async relatedIds(sourceLevel,codes,targetLevel){
  assert.equal(sourceLevel,'commune');
  return targetLevel==='departement'?codes.map(()=> '40'):targetLevel==='region'?codes.map(()=> '75'):[];
 },
 async descendants(targetLevel,sourceLevel,codes){
  assert.equal(targetLevel,'commune');assert.equal(sourceLevel,'departement');
  return codes.includes('40')?['40088','40192']:[];
 },
};

test('canonical spatial IDs project through reference ancestors and descendants',async()=>{
 const selection=normalizedSpatialSelection('commune',['40088','40088']);
 assert.deepEqual(selection,{spatialLevel:'commune',codes:['40088']});
 assert.deepEqual(await projectSpatialSelection(spatial,selection,'commune'),['40088']);
 assert.deepEqual(await projectSpatialSelection(spatial,selection,'departement'),['40']);
 assert.deepEqual(await projectSpatialSelection(spatial,selection,'region'),['75']);
 assert.deepEqual(await projectSpatialSelection(spatial,{spatialLevel:'departement',codes:['40']},'commune'),['40088','40192']);
});

test('analytical selection respects local members without changing their configuration',async()=>{
 const shared={spatialLevel:'commune',codes:['40088']},local=['40'];
 assert.deepEqual(await effectiveAnalyticalSelection(spatial,shared,'departement',local),{spatialLevel:'commune',codes:['40088'],empty:false});
 assert.deepEqual(local,['40']);
 assert.deepEqual(await effectiveAnalyticalSelection(spatial,shared,'commune',['40192']),{spatialLevel:'commune',codes:[],empty:true});
 assert.deepEqual(await effectiveAnalyticalSelection(spatial,null,'commune',['40192']),{spatialLevel:'commune',codes:['40192'],empty:false});
});

const root=fileURLToPath(new URL('../../',import.meta.url));
const repo=new DataRepository(root),measures=new CalculatedIndicatorService(root,repo);

test('real reference maps Dax to Landes and Nouvelle-Aquitaine without altering the selected commune',async()=>{
 const selection={spatialLevel:'commune',codes:['40088']};
 assert.deepEqual(await projectSpatialSelection(repo.spatial,selection,'departement'),['40']);
 assert.deepEqual(await projectSpatialSelection(repo.spatial,selection,'region'),['75']);
 const descendants=await projectSpatialSelection(repo.spatial,{spatialLevel:'departement',codes:['40']},'commune');
 assert.ok(descendants.includes('40088'));assert.ok(descendants.includes('40192'));
});

test('selected existing and calculated observations are re-evaluated per state and missing remains null',async()=>{
 const whole=await repo.indicatorView('TRAJ1',0,'TRAJ1-I1','commune');
 const selected=await repo.indicatorView('TRAJ1',0,'TRAJ1-I1','commune',['40088']);
 assert.equal(selected.groups.length,1);assert.equal(selected.groups[0].code,'40088');assert.equal(selected.value,selected.groups[0].value);assert.ok(selected.value<whole.value);
 const selectedSeries=await Promise.all(Array.from({length:5},(_,state)=>measures.evaluate('TRAJ1','TRAJ1-I2',{state,spatialLevel:'commune',selectedCodes:['40088'],selectionLevel:'commune'})));
 assert.equal(selectedSeries.length,5);assert.ok(selectedSeries.every(view=>view.groups.length===1&&view.groups[0].code==='40088'&&Number.isFinite(view.value)));
 const missing=await measures.evaluate('TRAJ1','TRAJ1-I2',{state:0,spatialLevel:'commune',selectedCodes:['99999'],selectionLevel:'commune'});
 assert.equal(missing.value,null);assert.deepEqual(missing.groups,[]);
});

test('spatial-selection API resolves canonical members and their analytical parent',async()=>{
 const server=createServer(repo,measures);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{const base=`http://127.0.0.1:${server.address().port}`;
  const request=async targetLevel=>{const response=await fetch(`${base}/api/trajectory/TRAJ1/spatial-selection/resolve`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({spatialLevel:'commune',codes:['40088'],targetLevel})});assert.equal(response.status,200);return response.json();};
  const commune=await request('commune'),department=await request('departement');
  assert.deepEqual(commune.members,[{code:'40088',name:'Dax'}]);assert.deepEqual(department.members,[{code:'40',name:'Landes'}]);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
