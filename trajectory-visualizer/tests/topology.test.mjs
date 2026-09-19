import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import {topology} from 'topojson-server';
import {SpatialRepository} from '../lib/spatial.mjs';
test('TopoJSON shards supply shapes, names and hierarchy without original CSV files',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'trajectory-topology-test-'));try{
  const out=path.join(root,'ref_spatial_topojson');await fs.mkdir(out);
  const geo={type:'FeatureCollection',features:[{type:'Feature',properties:{code:'01001',name:'Test commune',level:'commune'},geometry:{type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,0]]]}}]};
  await fs.writeFile(path.join(out,'test.topojson.gz'),gzipSync(JSON.stringify(topology({boundaries:geo},1e6))));
  await fs.writeFile(path.join(out,'hierarchy.json.gz'),gzipSync(JSON.stringify({'commune:01001':{departement:['01']}})));
  await fs.writeFile(path.join(out,'manifest.json'),JSON.stringify({levels:{commune:{index:{'01001':{name:'Test commune',shard:'test.topojson.gz'}}}},hierarchy:{path:'hierarchy.json.gz'}}));
  const repo=new SpatialRepository(root);assert.equal((await repo.names('commune')).get('01001'),'Test commune');
  const collection=await repo.scope({spatialScopeLevel:'commune',spatialValue:['01001']});assert.equal(collection.features.length,1);assert.equal(collection.features[0].geometry.type,'Polygon');
  assert.deepEqual([...(await repo.hierarchy()).get('commune:01001').get('departement')],['01']);
 }finally{const resolved=path.resolve(root);assert.ok(resolved.startsWith(path.resolve(os.tmpdir())+path.sep));await fs.rm(resolved,{recursive:true,force:true});}
});
