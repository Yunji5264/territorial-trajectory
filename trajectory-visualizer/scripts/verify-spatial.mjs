import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {feature} from 'topojson-client';
import assert from 'node:assert/strict';
import {LEVELS} from '../lib/spatial.mjs';

const root=path.resolve(process.env.TRAJECTORY_DATA_ROOT||fileURLToPath(new URL('../../',import.meta.url)));
const folder=path.join(root,'ref','ref_spatial_topojson');
const manifestBytes=await fs.readFile(path.join(folder,'manifest.json'));
const manifest=JSON.parse(manifestBytes);
let sourceBytes=0,outputBytes=manifestBytes.length,features=0;
for(const level of Object.keys(LEVELS).filter(level=>level!=='country')){
 const record=manifest.levels[level];assert.ok(record,`Missing layer: ${level}`);
 let count=0,bytes=0;const ids=new Set();
 for(const shard of record.shards){
  const buffer=await fs.readFile(path.join(folder,shard.path));
  assert.equal(buffer.length,shard.bytes,shard.path);
  const topology=JSON.parse(gunzipSync(buffer));assert.equal(topology.type,'Topology');
  const decoded=feature(topology,topology.objects.boundaries);
  assert.equal(decoded.features.length,shard.features,shard.path);
  for(const item of decoded.features){
   const id=item.properties.code;assert.ok(!ids.has(id),`Duplicate ${level}/${id}`);ids.add(id);
   assert.equal(record.index[id]?.shard,shard.path);
   assert.ok(item.geometry,`Missing geometry: ${level}/${id}`);
  }
  count+=decoded.features.length;bytes+=buffer.length;
 }
 assert.equal(count,record.features);assert.equal(count,Object.keys(record.index).length);
 assert.equal(bytes,record.compressedBytes);
 sourceBytes+=record.sourceBytes;outputBytes+=bytes;features+=count;
 console.log(`${level}: ${count} features, ${(bytes/1e6).toFixed(2)} MB verified`);
}
assert.ok(manifest.hierarchy,'Missing spatial membership index');
const hierarchy=await fs.readFile(path.join(folder,manifest.hierarchy.path));
assert.equal(hierarchy.length,manifest.hierarchy.compressedBytes);
assert.equal(Object.keys(JSON.parse(gunzipSync(hierarchy))).length,manifest.hierarchy.units);
console.log(JSON.stringify({features,geometrySourceMB:sourceBytes/1e6,geometryAndManifestMB:outputBytes/1e6,hierarchyMB:hierarchy.length/1e6,totalOutputMB:(outputBytes+hierarchy.length)/1e6},null,2));
