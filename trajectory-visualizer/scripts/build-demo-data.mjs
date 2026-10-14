import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync,gzipSync} from 'node:zlib';
import {readThematicFramework} from '../lib/themes.mjs';
import {SpatialRepository} from '../lib/spatial.mjs';
import {scopeContextKey} from '../lib/topology-store.mjs';
import {array} from '../lib/model.mjs';

const visualizerRoot=fileURLToPath(new URL('../',import.meta.url));
const repositoryRoot=path.resolve(visualizerRoot,'..');
const sourceTopologyRoot=path.join(repositoryRoot,'ref','ref_spatial_topojson');
const targetRoot=path.join(repositoryRoot,'demo-data');

if(path.dirname(targetRoot)!==repositoryRoot||path.basename(targetRoot)!=='demo-data')
  throw new Error(`Refusing to replace unexpected output path: ${targetRoot}`);

const readJson=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const writeJson=async(file,value)=>{
  await fs.mkdir(path.dirname(file),{recursive:true});
  await fs.writeFile(file,`${JSON.stringify(value,null,2)}\n`);
};
const copy=async(source,target)=>{
  await fs.mkdir(path.dirname(target),{recursive:true});
  await fs.copyFile(source,target);
};

await fs.rm(targetRoot,{recursive:true,force:true});
await fs.mkdir(targetRoot,{recursive:true});

for(const name of await fs.readdir(path.join(repositoryRoot,'TRAJ1')))
  if(name.endsWith('.parquet'))await copy(path.join(repositoryRoot,'TRAJ1',name),path.join(targetRoot,'TRAJ1',name));

const metadata=await readJson(path.join(repositoryRoot,'analytical','TRAJ1.metadata.json'));
for(const state of metadata.states||[])
  for(const zone of state.stateScope?.spatialScope?.spatialScopeZone||[])delete zone.geometry;
await writeJson(path.join(targetRoot,'analytical','TRAJ1.metadata.json'),metadata);

const fullCatalog=await readJson(path.join(repositoryRoot,'catalog.json'));
const trajectory=fullCatalog.analytical?.trajectories?.find(item=>item.trajID==='TRAJ1');
if(!trajectory)throw new Error('TRAJ1 is missing from catalog.json');
await writeJson(path.join(targetRoot,'catalog.json'),{
  catalogVersion:fullCatalog.catalogVersion,
  generatedAt:fullCatalog.updatedAt||fullCatalog.generatedAt,
  deploymentProfile:'TRAJ1 public demo',
  analytical:{trajectoryCount:1,trajectories:[trajectory]},
});

const themes=await readThematicFramework(path.join(repositoryRoot,'metadata-capture','reference.py'));
await writeJson(path.join(targetRoot,'thematic-framework.json'),themes);

const manifest=await readJson(path.join(sourceTopologyRoot,'manifest.json'));
const hierarchy=JSON.parse(gunzipSync(await fs.readFile(path.join(sourceTopologyRoot,manifest.hierarchy.path))).toString('utf8'));
const landesHierarchy=new Set();
const representativeByDepartement=new Map();
for(const [key,parents] of Object.entries(hierarchy)){
  if(!key.startsWith('commune:'))continue;
  const departements=parents.departement||[];
  if(departements.includes('40'))landesHierarchy.add(key);
  for(const departement of departements)if(!representativeByDepartement.has(departement))representativeByDepartement.set(departement,key);
}
const hierarchyKeys=new Set([...landesHierarchy,...representativeByDepartement.values()]);
const reducedHierarchy=Object.fromEntries([...hierarchyKeys].sort().map(key=>[key,hierarchy[key]]));

const topologyTarget=path.join(targetRoot,'ref','ref_spatial_topojson');
await fs.mkdir(topologyTarget,{recursive:true});
const levels={};
const copiedShards=new Set();
for(const level of ['region','departement','commune']){
  const source=manifest.levels[level];
  const index=level==='commune'
    ? Object.fromEntries(Object.entries(source.index).filter(([code])=>landesHierarchy.has(`commune:${code}`)))
    : source.index;
  const paths=new Set(Object.values(index).map(entry=>entry.shard));
  const shards=source.shards.filter(shard=>paths.has(shard.path));
  levels[level]={...source,features:Object.keys(index).length,
    compressedBytes:shards.reduce((sum,shard)=>sum+Number(shard.bytes||0),0),shards,index};
  for(const relative of paths){
    if(copiedShards.has(relative))continue;
    copiedShards.add(relative);
    await copy(path.join(sourceTopologyRoot,relative),path.join(topologyTarget,relative));
  }
}
const hierarchyBuffer=gzipSync(Buffer.from(JSON.stringify(reducedHierarchy)),{level:9});
await fs.writeFile(path.join(topologyTarget,'hierarchy.json.gz'),hierarchyBuffer);
await writeJson(path.join(topologyTarget,'manifest.json'),{
  version:manifest.version,format:manifest.format,
  deploymentProfile:'France context plus Landes commune detail',levels,
  updatedAt:manifest.updatedAt,
  hierarchy:{path:'hierarchy.json.gz',compressedBytes:hierarchyBuffer.length,units:Object.keys(reducedHierarchy).length},
});

// Resolve the static scope locator once during packaging. Serving these exact
// already-simplified boundaries avoids expanding France's full topology on a
// small web instance. Detailed indicator-map shards above remain unchanged.
const spatial=new SpatialRepository(path.join(targetRoot,'ref')),scopeContexts={};
await fs.mkdir(path.join(topologyTarget,'contexts'),{recursive:true});
for(const state of metadata.states){
 const scope=state.stateScope.spatialScope;
 const ids=await spatial.canonicalIds(scope.spatialScopeLevel,array(scope.spatialValue));
 for(const display of ['country','region','departement']){
  const key=scopeContextKey(scope.spatialScopeLevel,ids,display);
  if(scopeContexts[key])continue;
  const context=await spatial.context(scope,display);
  const relative=`contexts/${Object.keys(scopeContexts).length}.json.gz`;
  await fs.writeFile(path.join(topologyTarget,relative),gzipSync(Buffer.from(JSON.stringify(context)),{level:9}));
  scopeContexts[key]=relative;
 }
}
const finalManifest=await readJson(path.join(topologyTarget,'manifest.json'));
await writeJson(path.join(topologyTarget,'manifest.json'),{...finalManifest,scopeContexts});

const files=[];
async function inventory(folder){
  for(const entry of await fs.readdir(folder,{withFileTypes:true})){
    const file=path.join(folder,entry.name);
    if(entry.isDirectory())await inventory(file);
    else files.push({path:path.relative(targetRoot,file).replaceAll('\\','/'),bytes:(await fs.stat(file)).size});
  }
}
await inventory(targetRoot);
const totalBytes=files.reduce((sum,item)=>sum+item.bytes,0);
await writeJson(path.join(targetRoot,'README.json'),{
  purpose:'Self-contained public TRAJ1 visualization data package',
  source:'Generated from the full local analytical and spatial references; source files remain unchanged.',
  contents:{trajectories:['TRAJ1'],spatialCoverage:'France region/departement context and Landes communes'},
  totalBytesBeforeInventory:totalBytes,files:files.length,
  regenerate:'cd trajectory-visualizer && npm run build:demo-data',
});
console.log(`Built ${files.length+1} files in ${targetRoot} (${((totalBytes)/1024/1024).toFixed(2)} MiB).`);
