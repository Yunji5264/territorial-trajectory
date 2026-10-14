import fs from 'node:fs/promises';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {feature} from 'topojson-client';
import {code} from './model.mjs';
export const scopeContextKey=(level,ids,display)=>JSON.stringify([level,[...new Set(ids)].sort(),display]);
export class TopologyStore {
 constructor(root){this.rootCandidates=[root,path.join(root,'ref_spatial_topojson'),path.join(root,'ref','ref_spatial_topojson')].filter((item,index,list)=>list.indexOf(item)===index);this.rootPromise=null;this.manifestPromise=null;this.shards=new Map();}
 async resolvedRoot(){if(!this.rootPromise)this.rootPromise=(async()=>{for(const candidate of this.rootCandidates){try{await fs.access(path.join(candidate,'manifest.json'));return candidate;}catch{}}return this.rootCandidates[1];})();return this.rootPromise;}
 async manifest(){if(!this.manifestPromise)this.manifestPromise=this.resolvedRoot().then(root=>fs.readFile(path.join(root,'manifest.json'),'utf8')).then(JSON.parse).then(manifest=>{for(const [level,record] of Object.entries(manifest.levels))record.index=Object.fromEntries(Object.entries(record.index).map(([id,entry])=>[code(id,level),entry]));return manifest;}).catch(e=>{if(e.code==='ENOENT')return null;throw e;});return this.manifestPromise;}
 async read(relative){const root=await this.resolvedRoot(),file=path.resolve(root,relative);if(!file.startsWith(path.resolve(root)+path.sep))throw new Error('Invalid TopoJSON manifest path');return JSON.parse(gunzipSync(await fs.readFile(file)).toString('utf8'));}
 async features(level,codes){
  const manifest=await this.manifest(),record=manifest?.levels[level==='country'?'region':level];if(!record)return null;
  const wanted=codes.size?codes:new Set(Object.keys(record.index)),paths=new Set([...wanted].map(c=>record.index[c]?.shard).filter(Boolean));const result=[];
  for(const shard of paths){if(!this.shards.has(shard)){const promise=this.read(shard).then(t=>feature(t,t.objects.boundaries).features.map(f=>({...f,properties:{...f.properties,code:code(f.properties.code,f.properties.level)}}))).catch(error=>{this.shards.delete(shard);throw error;});this.shards.set(shard,promise);if(this.shards.size>24)this.shards.delete(this.shards.keys().next().value);}
    for(const item of await this.shards.get(shard))if(wanted.has(item.properties.code))result.push(item);
  }return result;
 }
 async hierarchy(){const manifest=await this.manifest();if(!manifest?.hierarchy)return null;const data=await this.read(manifest.hierarchy.path);return new Map(Object.entries(data).map(([key,parents])=>[key,new Map(Object.entries(parents).map(([level,ids])=>[level,new Set(ids)]))]));}
 async context(level,ids,display){
  const manifest=await this.manifest(),key=scopeContextKey(level,ids,display),relative=manifest?.scopeContexts?.[key];
  if(!relative)return null;
  this.contexts ||= new Map();
  if(!this.contexts.has(key)){
   const pending=this.read(relative).catch(error=>{this.contexts.delete(key);throw error;});
   this.contexts.set(key,pending);
  }
  return this.contexts.get(key);
 }
 async names(level){const manifest=await this.manifest(),record=manifest?.levels[level];return record?new Map(Object.entries(record.index).map(([code,value])=>[code,value.name])):null;}
}
