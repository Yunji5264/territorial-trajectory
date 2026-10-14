import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {code} from './model.mjs';
import {expandHierarchy} from './spatial.mjs';

const cli=fileURLToPath(new URL('../../trajectory construction/calculated_indicator_cli.py',import.meta.url));
const workspaceRoot=fileURLToPath(new URL('../../',import.meta.url));
const encode=value=>JSON.stringify(value,(_,v)=>typeof v==='bigint'?String(v):v);
export class CalculatedIndicatorService {
 constructor(root,repository,{python=process.env.TRAJECTORY_PYTHON}={}){
  // The data root may be the bundled demo package; the local Python runtime is
  // a workspace tool and deliberately stays outside that public data package.
  this.root=root;this.repository=repository;this.python=python||path.join(workspaceRoot,'.test-runtime','python','python.exe');this.temporary=new Map();this.saving=new Map();
  this.workerTail=Promise.resolve();this.evaluationCaches=new WeakMap();
 }
 execute(request){
  // One Python/pandas process at a time, shared by all dashboard requests.
  // Serialize input only when its turn starts, not while it waits in the queue.
  const job=this.workerTail.then(()=>this.executeWorker(request));
  this.workerTail=job.then(()=>undefined,()=>undefined);
  return job;
 }
 async executeWorker(request){
  try{await fs.access(this.python);}catch{if(!process.env.TRAJECTORY_PYTHON)this.python=process.platform==='win32'?'python':'python3';}
  const input=encode(request);
  return new Promise((resolve,reject)=>{
   const child=spawn(this.python,['-s',cli],{windowsHide:true,cwd:path.dirname(cli)});let output='',error='',inputError=null;
   // An early Python exit closes stdin while a large context may still be writing.
   // The pipe emits its own error, independently of the ChildProcess error event.
   // Wait for close so the Python diagnostic remains available to this request.
   child.stdin.on('error',cause=>{inputError=cause;});
   child.stdout.setEncoding('utf8').on('data',chunk=>output+=chunk);
   child.stderr.setEncoding('utf8').on('data',chunk=>error+=chunk);
   child.stdout.on('error',reject);child.stderr.on('error',reject);
   child.on('error',reject);child.on('close',(status,signal)=>{if(status!==0){let detail=error;try{detail=JSON.parse(error).error||error;}catch{}reject(new Error(detail||`Measure service exited ${status??signal}; check server memory and runtime logs`));}
    else if(inputError)reject(new Error(`Measure input stream closed: ${inputError.code||inputError.message}`));
    else try{resolve(JSON.parse(output));}catch(e){reject(e);}});
   child.stdin.end(input);
  });
 }
 async context(id,index){const loaded=await this.repository.load(id),state=loaded.metadata.states[index];if(!state)throw new Error('Unknown state');return {loaded,state};}
 definitions(loaded,id){return [...(loaded.metadata.calculatedIndicators||[]),...(this.temporary.get(id)?.values()||[])];}
 find(loaded,id,indicatorId){return this.definitions(loaded,id).find(d=>d.indicatorID===indicatorId);}
 sources(loaded,index,withRows=false){return loaded.sources.map(source=>({
  candidateId:source.candidateId,formulaTableName:source.selection.formula_table_name||source.selection.formulaTableName,
  formulaTableAliases:source.selection.formula_table_aliases||source.selection.formulaTableAliases||[],
  spatialGranularity:source.selection.spatial_granularity||source.selection.spatialGranularity,
  temporalGranularity:source.selection.temporal_granularity||source.selection.temporalGranularity,
  attributePropertyMap:source.selection.attribute_property_map||source.selection.attributePropertyMap||{},
  spatialParentMaps:source.selection.spatial_parent_maps||source.selection.spatialParentMaps||{},
  columns:Object.keys(source.rows[0]||{}),rows:withRows?loaded.contexts[index].get(source.candidateId).rows:[],
 }));}
 async enrichSources(loaded,index,withRows=false){
  const sources=this.sources(loaded,index,withRows),hierarchy=await this.repository.spatial.hierarchy();
  for(const source of sources){
   const native=source.spatialGranularity,rows=loaded.contexts[index].get(source.candidateId).rows;
   const fields={commune:['CODGEO','Code commune','commune_code','COM'],iris:['IRIS','CODE_IRIS'],departement:['DEP','Code département'],region:['REG']};
   const field=(fields[native]||[]).find(key=>source.columns.includes(key));if(!field)continue;
   const ids=[...new Set(rows.map(row=>code(row[field],native)).filter(Boolean))];
   if(ids.some(id=>!hierarchy.has(`${native}:${id}`)))expandHierarchy(hierarchy,native,ids);
   for(const id of ids){const parents=hierarchy.get(`${native}:${id}`);if(!parents)continue;
   for(const [level,values] of parents){if(values.size!==1||level===native)continue;
     const map=source.spatialParentMaps[level]||={};map[id]=[...values][0];}
   }
   for(const [level,map] of Object.entries(source.spatialParentMaps))if(ids.some(id=>!map[id]))delete source.spatialParentMaps[level];
  }
  return sources;
 }
 async create(id,{name,formula,description='',sourceIndicatorIds=[],stateIndex=0}){
  const {loaded}=await this.context(id,0);const indicators=loaded.metadata.indicators||loaded.metadata.states.flatMap(s=>s.indicators||[]);
  const sources=sourceIndicatorIds.map(key=>indicators.find(i=>i.indicatorID===key));
  if(!sources.length||sources.some(s=>!s||s.derived))throw new Error('Select existing source indicators');
  const applicableStateIds=loaded.metadata.states.filter(state=>sourceIndicatorIds.every(key=>
    (state.indicatorIds||state.indicators?.map(i=>i.indicatorID)||[]).includes(key))).map(state=>state.stateID);
  if(!applicableStateIds.length)throw new Error('Source indicators have no common state');
  if(!applicableStateIds.includes(loaded.metadata.states[stateIndex]?.stateID))throw new Error('Source indicators are not all available in the current state');
  const reference=[...formula.matchAll(/\b(?:sum|average|avg|min|max|count)\s*\(\s*([\w-]+)\[([^\]]+)\]/gi)];
  if(!reference.length)throw new Error('Formula must aggregate at least one source indicator');
  const selections=await this.enrichSources(loaded,0);
  for(const [,table,field] of reference){const matching=selections.find(s=>[s.formulaTableName,...s.formulaTableAliases].some(alias=>alias?.toLowerCase()===table.toLowerCase()));
   if(!matching||!sources.some(m=>m.sourceCandidateId===matching.candidateId&&m.name===field))throw new Error(`Select the source indicator used by ${table}[${field}]`);
  }
  const lineage=[...new Map(sources.map(s=>[s.indicatorID,{indicatorId:s.indicatorID,candidateId:s.sourceCandidateId}])).values()];
  const thematicScope=[...new Set(sources.flatMap(s=>s.thematicScope||[]).map(t=>typeof t==='string'?t:t.themeName).filter(Boolean))];
  const definition=await this.execute({action:'create',trajectoryId:id,name,formula,description,sourceIndicatorIds,sources:selections,lineage,thematicScope,applicableStateIds});
  const existing=this.find(loaded,id,definition.indicatorID);if(existing)return existing;
  if(!this.temporary.has(id))this.temporary.set(id,new Map());this.temporary.get(id).set(definition.indicatorID,definition);return definition;
 }
 async evaluate(id,indicatorId,{state=0,spatialLevel,temporalLevel,selectedCodes=[],selectionLevel}={}){
  const {loaded}=await this.context(id,state),definition=this.find(loaded,id,indicatorId);
  if(!definition)throw new Error('Unknown calculated indicator');
  if(definition.applicableStateIds?.length&&!definition.applicableStateIds.includes(loaded.metadata.states[state].stateID))throw new Error('Unsupported indicator context: calculated indicator is unavailable in this state');
  const scope=loaded.metadata.states[state].stateScope;
  spatialLevel ||= scope.spatialScope.spatialScopeLevel;temporalLevel ||= scope.temporalScope.temporalScopeLevel;
  if(!Array.isArray(selectedCodes)||selectedCodes.length>100000)throw new Error('Invalid spatial selection');
  const codes=[...new Set(selectedCodes.map(c=>code(c,selectionLevel||spatialLevel)))].sort();
  const key=encode([definition,state,spatialLevel,temporalLevel,codes,codes.length?selectionLevel||spatialLevel:null]);
  // Loading new metadata (including after save) creates a fresh cache. Results
  // never cross trajectory versions, states, formulas, grains or selections.
  if(!this.evaluationCaches.has(loaded))this.evaluationCaches.set(loaded,new Map());
  const cache=this.evaluationCaches.get(loaded);
  if(!cache.has(key)){
   const pending=(async()=>{
    const result=await this.execute({action:'evaluate',definition,spatialLevel,temporalLevel,
     selectedCodes:codes,selectionLevel,sources:await this.enrichSources(loaded,state,true)});
    const names=await (this.repository.dimensionNames?.(loaded,spatialLevel)||this.repository.spatial.names(spatialLevel));
    result.groups=result.groups.filter(g=>g.value!==null).map(g=>({...g,name:names.get(g.code)||g.code}));
    return result;
   })();
   cache.set(key,pending);
   pending.then(()=>{while(cache.size>64)cache.delete(cache.keys().next().value);},()=>{if(cache.get(key)===pending)cache.delete(key);});
  }
  return structuredClone(await cache.get(key));
 }
 async save(id,indicatorId){const previous=this.saving.get(id)||Promise.resolve();const current=previous.catch(()=>{}).then(()=>this.persist(id,indicatorId));this.saving.set(id,current);
  try{return await current;}finally{if(this.saving.get(id)===current)this.saving.delete(id);}}
 async persist(id,indicatorId){
  const loaded=await this.repository.load(id),definition=this.find(loaded,id,indicatorId);
  if(!definition)throw new Error('Unknown calculated indicator');
  const filename=path.join(this.root,'analytical',`${id}.metadata.json`),metadata=JSON.parse(await fs.readFile(filename,'utf8'));
  metadata.calculatedIndicators ||= [];metadata.indicators ||= [];
  const saved={...definition,persistenceStatus:'saved'};
  if(!metadata.calculatedIndicators.some(d=>d.indicatorID===indicatorId))metadata.calculatedIndicators.push(saved);
  if(!metadata.indicators.some(d=>d.indicatorID===indicatorId))metadata.indicators.push(saved);
  for(const state of metadata.states){if(saved.applicableStateIds?.length&&!saved.applicableStateIds.includes(state.stateID))continue;
   if(Array.isArray(state.indicatorIds)){if(!state.indicatorIds.includes(indicatorId))state.indicatorIds.push(indicatorId);}
   else {state.indicators||=[];if(!state.indicators.some(d=>d.indicatorID===indicatorId))state.indicators.push(saved);}}
  const temp=`${filename}.${process.pid}.tmp`;await fs.writeFile(temp,JSON.stringify(metadata,null,2));await fs.rename(temp,filename);
  const catalogPath=path.join(this.root,'catalog.json');let catalog=JSON.parse(await fs.readFile(catalogPath,'utf8'));
  catalog.analytical ||= {trajectories:[]};catalog.analytical.trajectories ||= [];
  let entry=catalog.analytical.trajectories.find(t=>t.trajID===id);
  if(!entry){entry={trajID:id,type:metadata.type,datasetZone:'analytical',metadataPath:`analytical/${id}.metadata.json`};catalog.analytical.trajectories.push(entry);}
  entry.calculatedIndicatorIds=[...new Set([...(entry.calculatedIndicatorIds||[]),indicatorId])];
  const catalogTemp=`${catalogPath}.${process.pid}.tmp`;await fs.writeFile(catalogTemp,JSON.stringify(catalog,null,2));await fs.rename(catalogTemp,catalogPath);
  this.temporary.get(id)?.delete(indicatorId);this.repository.loaded.delete(id);return saved;
 }
}
