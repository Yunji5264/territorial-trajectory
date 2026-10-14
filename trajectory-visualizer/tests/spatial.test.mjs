import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {LEVELS,SpatialRepository} from '../lib/spatial.mjs';
import {TopologyStore} from '../lib/topology-store.mjs';
test('TopoJSON resolver accepts either the project root or ref root',async()=>{
 const projectRoot=fileURLToPath(new URL('../../',import.meta.url)),refRoot=path.join(projectRoot,'ref');
 for(const root of [projectRoot,refRoot]){const features=await new TopologyStore(root).features('departement',new Set(['40']));assert.equal(features[0].properties.code,'40');assert.equal(features[0].properties.name,'Landes');}
});
test('every populated local administrative geometry level resolves a real boundary',async()=>{
 const root=fileURLToPath(new URL('../../ref',import.meta.url)),repo=new SpatialRepository(root);
 for(const [level,def] of Object.entries(LEVELS)){
  if(level==='country')continue;
  const file=path.join(root,'ref_spatial_geometry',`${def.file}_geometry.csv`);const stat=await fs.stat(file);
  if(stat.size<10){assert.deepEqual(await repo.features(level,['missing']),[]);continue;}
  const handle=await fs.open(file,'r'),buffer=Buffer.alloc(500);await handle.read(buffer,0,500,0);await handle.close();
  const first=buffer.toString('utf8').split('\n')[1],id=first.slice(0,first.indexOf(','));
  const result=await repo.features(level,[id]);assert.equal(result.length,1,level);assert.ok(result[0].geometry.coordinates,level);
 }
});
test('ref_spatial Geo Shape is used when the dedicated geometry file is absent',async()=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'trajectory-spatial-test-'));
 try{await fs.mkdir(path.join(tmp,'ref_spatial'));const shape=JSON.stringify({type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,0]]]}).replaceAll('"','""');
  await fs.writeFile(path.join(tmp,'ref_spatial','ref_spatial_complet.csv'),`Code Officiel Commune,Nom Officiel Commune,Code Officiel IRIS,Geo Shape\n01001,Example,010010000,"${shape}"\n`);
  const repo=new SpatialRepository(tmp),result=await repo.scope({spatialScopeLevel:'commune',spatialValue:['01001']});assert.equal(result.features.length,1);assert.equal(result.features[0].geometry.type,'GeometryCollection');assert.deepEqual(result.missing,[]);
 }finally{const resolved=path.resolve(tmp);assert.ok(resolved.startsWith(path.resolve(os.tmpdir())+path.sep));await fs.rm(resolved,{recursive:true,force:true});}
});
