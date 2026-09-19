import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {parse} from 'csv-parse/sync';
import {topology} from 'topojson-server';
import {presimplify,simplify} from 'topojson-simplify';
import {quantize,feature} from 'topojson-client';
import {LEVELS,parseGeometry,SpatialRepository} from '../lib/spatial.mjs';

const root=path.resolve(process.env.TRAJECTORY_DATA_ROOT||fileURLToPath(new URL('../../',import.meta.url)));
const ref=path.join(root,'ref'),output=path.join(ref,'ref_spatial_topojson');
const area=Number(process.env.TOPO_MIN_AREA||5e-9),quantization=1e6;
if(!Number.isFinite(area)||area<0)throw new Error('TOPO_MIN_AREA must be a nonnegative number');
await fsp.mkdir(output,{recursive:true});
const manifestPath=path.join(output,'manifest.json');
let manifest={version:1,format:'TopoJSON + gzip',levels:{}};
try{manifest=JSON.parse(await fsp.readFile(manifestPath,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
const commit=async()=>{manifest.updatedAt=new Date().toISOString();await fsp.writeFile(manifestPath+'.tmp',JSON.stringify(manifest,null,2));await fsp.rename(manifestPath+'.tmp',manifestPath);};
const countPoints=geometry=>{
 let count=0;const visit=c=>{if(typeof c[0]==='number'){count++;return;}for(const child of c)visit(child);};
 if(geometry.coordinates)visit(geometry.coordinates);return count;
};
const wanted=process.argv.slice(2);
for(const [level,def] of Object.entries(LEVELS)){
 if(level==='country'||(wanted.length&&!wanted.includes(level)))continue;
 const input=path.join(ref,'ref_spatial_geometry',`${def.file}_geometry.csv`),stat=await fsp.stat(input);
 const signature=createHash('sha256').update(JSON.stringify([stat.size,stat.mtimeMs,area,quantization,1])).digest('hex').slice(0,16);
 if(manifest.levels[level]?.signature===signature){console.log(`${level}: existing conversion is current`);continue;}
 const record={signature,source:path.relative(ref,input).replaceAll('\\','/'),sourceBytes:stat.size,sourceMtime:stat.mtimeMs,minTriangleArea:area,quantization,features:0,compressedBytes:0,shards:[],index:{}};
 const folder=path.join(output,level,signature);await fsp.mkdir(folder,{recursive:true});
 let batch=[],points=0;
 async function flush(){
  if(!batch.length)return;
  const original=topology({boundaries:{type:'FeatureCollection',features:batch}},quantization);
  const compact=quantize(simplify(presimplify(original),area),quantization);
  const decoded=feature(compact,compact.objects.boundaries);
  if(decoded.features.length!==batch.length)throw new Error(`Lost features in ${level}`);
  const filename=`${String(record.shards.length).padStart(4,'0')}.topojson.gz`;
  const relative=`${level}/${signature}/${filename}`,bytes=gzipSync(JSON.stringify(compact),{level:9});
  await fsp.writeFile(path.join(folder,filename),bytes);
  for(const item of batch){const id=item.properties.code;if(record.index[id])throw new Error(`Duplicate ${level} code ${id}`);record.index[id]={shard:relative,name:item.properties.name};}
  record.shards.push({path:relative,features:batch.length,bytes:bytes.length});record.features+=batch.length;record.compressedBytes+=bytes.length;
  batch=[];points=0;
 }
 const stream=fs.createReadStream(input,{encoding:'utf8',highWaterMark:1024*1024}),lines=readline.createInterface({input:stream,crlfDelay:Infinity});
 console.log(`${level}: converting ${(stat.size/1e6).toFixed(1)} MB`);
 try{for await(const line of lines){if(!line.trim()||line.startsWith('code,'))continue;const [row]=parse(line,{skip_empty_lines:true});if(!row?.[2])continue;
  const geometry=parseGeometry(row[2]);if(!geometry)continue;
  batch.push({type:'Feature',properties:{code:row[0],name:row[1],level},geometry});points+=countPoints(geometry);
  if(points>=250000||batch.length>=128)await flush();
 }}finally{lines.close();stream.destroy();}
 await flush();manifest.levels[level]=record;await commit();
 console.log(`${level}: ${record.features} features; ${(record.compressedBytes/1e6).toFixed(2)} MB (${(100*(1-record.compressedBytes/stat.size)).toFixed(1)}% smaller)`);
}
if(!wanted.length){
 const source=await fsp.stat(path.join(ref,'ref_spatial','ref_spatial_complet.csv'));
 if(manifest.hierarchy?.sourceBytes!==source.size||manifest.hierarchy?.sourceMtime!==source.mtimeMs){
  console.log('Building compact spatial membership index…');
  const repository=new SpatialRepository(ref),hierarchy=await repository.readHierarchy(false);
  const data=Object.fromEntries([...hierarchy].map(([key,parents])=>[key,Object.fromEntries([...parents].map(([level,ids])=>[level,[...ids]]))]));
  const bytes=gzipSync(JSON.stringify(data),{level:9});await fsp.writeFile(path.join(output,'hierarchy.json.gz'),bytes);
  manifest.hierarchy={path:'hierarchy.json.gz',sourceBytes:source.size,sourceMtime:source.mtimeMs,compressedBytes:bytes.length,units:hierarchy.size};await commit();
 }
}
const all=Object.values(manifest.levels),sourceBytes=all.reduce((s,l)=>s+l.sourceBytes,0),compressedBytes=all.reduce((s,l)=>s+l.compressedBytes,0)+(await fsp.stat(manifestPath)).size;
console.log(JSON.stringify({levels:all.length,features:all.reduce((s,l)=>s+l.features,0),sourceBytes,compressedBytes,manifest:manifestPath},null,2));
