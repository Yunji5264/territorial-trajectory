import fs from 'node:fs/promises';
import path from 'node:path';
import {asyncBufferFromFile,parquetReadObjects} from 'hyparquet';
import {compressors} from 'hyparquet-compressors';
import {array,normalize,normalizeTrajectory,code,withinPeriod,aggregate,numeric,timeLabel,comparisonKey,pruneThemes} from './model.mjs';
import {evaluateFormula} from './formula.mjs';
import {derivedGroups,storedDerivedGroups} from './derived.mjs';
import {SpatialRepository,expandHierarchy} from './spatial.mjs';
import {readThematicFramework} from './themes.mjs';
import {availableSpatialLevels} from './dashboard-model.mjs';

const aliases={commune:['CODGEO','Code commune','commune_code','COM'],departement:['Code département','DEP'],region:['Code région Insee','REG'],iris:['IRIS','CODE_IRIS'],epci:['EPCI','Code EPCI']};
function fieldFor(selection,rows,level,kind='spatial') {
  const keys=Object.keys(rows[0]||{}),props=selection.attribute_property_map||selection.attributePropertyMap||{};
  const known=keys.filter(k=>props[k]?.[`${kind}Level`]===level);
  const codes=known.filter(k=> /code|codgeo|insee/i.test(k));
  if(codes.length)return codes[0];
  const alias=(aliases[level]||[]).find(a=>keys.includes(a));if(alias)return alias;
  if(known.length)return known[0];
  if(kind==='temporal')return keys.find(k=>['year','annee','rentree scolaire','date','month','quarter'].includes(normalize(k)));
  return null;
}
export function scopedRows(selection,rows,state,hierarchy=null) {
  const scope=state.stateScope,level=scope.spatialScope.spatialScopeLevel;
  const temporal=fieldFor(selection,rows,scope.temporalScope.temporalScopeLevel,'temporal');
  if(!temporal)return {rows:[],warning:'No temporal field can be mapped to the state.'};
  const spatial=fieldFor(selection,rows,level),commune=fieldFor(selection,rows,'commune');
  const values=new Set(array(scope.spatialScope.spatialValue).map(v=>code(v,level)));
  let match;
  if(spatial)match=r=>values.has(code(r[spatial],level));
  else if(level==='departement' && commune)match=r=>{const c=code(r[commune],'commune');return values.has(c.startsWith('97')||c.startsWith('98')?c.slice(0,3):c.slice(0,2));};
  else if(level==='country' && [...values].every(v=>['FR','FRA','FRANCE','250'].includes(v.toUpperCase())))match=()=>true;
  else if(hierarchy){
    const sourceLevel=['iris','arrondissement_communal','commune'].find(l=>fieldFor(selection,rows,l));
    const sourceField=sourceLevel&&fieldFor(selection,rows,sourceLevel);
    if(!sourceField || ['iris','arrondissement_communal'].includes(level))return {rows:[],warning:`Cannot disaggregate source observations into ${level}.`};
    match=r=>{const parents=hierarchy.get(`${sourceLevel}:${code(r[sourceField],sourceLevel)}`)?.get(level);return parents?.size && [...parents].every(v=>values.has(v));};
  }
  else return {rows:[],warning:`No ${level} field or supported spatial relationship; no values aggregated.`};
  return {rows:rows.filter(r=>match(r) && withinPeriod(r[temporal],scope.temporalScope))};
}
export class DataRepository {
  constructor(root){this.root=root;this.spatial=new SpatialRepository(path.join(root,'ref'));this.loaded=new Map();this.views=new Map();}
  async dimensionNames(loaded,level){const names=await this.spatial.names(level);
    const dimension=loaded.tables.get('dim_spatial')||[];
    return new Map([...names,...dimension.filter(row=>row.spatial_level===level&&row.spatial_name&&row.spatial_code)
      .map(row=>[code(row.spatial_code,level),row.spatial_name])]);
  }
  async catalog(){
    const c=JSON.parse(await fs.readFile(path.join(this.root,'catalog.json'),'utf8'));
    const records=c.analytical?.trajectories||c.trajectories||[];
    const files=(await fs.readdir(path.join(this.root,'analytical'))).filter(n=>/^TRAJ\d+\.metadata\.json$/.test(n));
    const byId=new Map(records.map(r=>[r.trajID,r]));
    for(const file of files){const id=file.replace('.metadata.json','');if(!byId.has(id))byId.set(id,{trajID:id});}
    return [...byId.values()].filter(r=>files.includes(`${r.trajID}.metadata.json`)).map(r=>({trajID:r.trajID,type:r.type||'unknown'}));
  }
  async load(id){
    if(!/^TRAJ\d+$/.test(id))throw new Error('Invalid trajectory ID');
    if(this.loaded.has(id))return this.loaded.get(id);
    const promise=this.read(id);this.loaded.set(id,promise);try{return await promise;}catch(e){this.loaded.delete(id);throw e;}
  }
  async indicatorView(id,index,indicatorId,requestedLevel,selectedCodes=[],requestedTemporalLevel=null){
    const loaded=await this.load(id),state=loaded.metadata.states[index];
    if(!state)throw new Error('Unknown state');
    const indicator=state.indicators.find(item=>item.indicatorID===indicatorId);
    if(!indicator)throw new Error('Unknown indicator in state');
    if(indicator.evaluationMode==='contextual')throw new Error('Contextual indicators use the calculated indicator service');
    const scopeLevel=state.stateScope.spatialScope.spatialScopeLevel;
    const scopeTemporal=state.stateScope.temporalScope?.temporalScopeLevel;
    const declaredTemporal=(indicator.availableTemporalLevels?.length?indicator.availableTemporalLevels:
      [indicator.finestReachableTemporalLevel||indicator.granularity?.temporalGranularity||scopeTemporal]).filter(Boolean);
    const temporalLevel=requestedTemporalLevel||(scopeTemporal&&declaredTemporal.includes(scopeTemporal)?scopeTemporal:declaredTemporal[0])||null;
    if(requestedTemporalLevel&&!declaredTemporal.includes(requestedTemporalLevel))throw new Error(`Unsupported temporal view level ${requestedTemporalLevel}`);
    if(indicator.derived&&!indicator.sourceCandidateId){
      const metric=loaded.payload.states[index].metrics.find(item=>item.indicatorID===indicatorId);
      const groupLevel=metric.groups.length&&metric.groups.every(group=>group.level===metric.groups[0].level)?metric.groups[0].level:null;
      const levels=groupLevel&&groupLevel!=='state'?availableSpatialLevels(scopeLevel,groupLevel).filter(level=>level===scopeLevel||level===groupLevel):[scopeLevel];
      const spatialLevel=requestedLevel||levels[0];
      if(!levels.includes(spatialLevel))throw new Error(`Unsupported spatial view level ${spatialLevel}`);
      const groups=spatialLevel===groupLevel?metric.groups:
        metric.value==null?[]:array(state.stateScope.spatialScope.spatialValue).map(value=>({code:code(value,scopeLevel),name:String(value),level:scopeLevel,value:metric.value}));
      const names=await this.dimensionNames(loaded,spatialLevel),selected=new Set(selectedCodes.map(value=>code(value,spatialLevel)));
      const filtered=groups.filter(group=>!selected.size||selected.has(group.code)).map(group=>({...group,name:names.get(group.code)||group.name}));
      return {indicatorID,name:indicator.name,spatialLevel,availableLevels:levels,temporalLevel,availableTemporalLevels:declaredTemporal,groups:filtered,
        value:filtered.length?(spatialLevel===scopeLevel?metric.value:
          ['sum','count'].includes(normalize(metric.aggregation))?filtered.reduce((sum,group)=>sum+group.value,0):null):null,
        aggregation:metric.aggregation,warning:metric.warning};
    }
    const source=loaded.contexts[index].get(indicator.sourceCandidateId);
    if(!source)throw new Error('Source candidate is unavailable at this state');
    const nativeLevel=source.selection.spatial_granularity||source.selection.spatialGranularity||indicator.granularity?.spatialGranularity;
    const possible=availableSpatialLevels(scopeLevel,nativeLevel);
    const nativeField=fieldFor(source.selection,source.rows,nativeLevel);
    if(!nativeField)throw new Error('Source spatial code is unavailable');
    const hierarchy=await this.spatial.hierarchy();
    const nativeIds=[...new Set(source.rows.map(row=>code(row[nativeField],nativeLevel)))];
    if(nativeIds.some(id=>!hierarchy.has(`${nativeLevel}:${id}`)))expandHierarchy(hierarchy,nativeLevel,nativeIds);
    const mapCode=(row,level)=>{
      const direct=fieldFor(source.selection,[row],level);
      if(direct)return code(row[direct],level);
      const child=code(row[nativeField],nativeLevel);
      const explicit=source.selection.spatial_parent_maps?.[level]||source.selection.spatialParentMaps?.[level];
      if(explicit?.[child])return code(explicit[child],level);
      const parents=hierarchy.get(`${nativeLevel}:${child}`)?.get(level);
      if(parents?.size===1)return [...parents][0];
      if(level==='departement'&&nativeLevel==='commune')return child.startsWith('97')||child.startsWith('98')?child.slice(0,3):child.slice(0,2);
      return null;
    };
    const availableLevels=possible.filter(level=>source.rows.length&&source.rows.every(row=>mapCode(row,level)));
    const spatialLevel=requestedLevel||availableLevels[0];
    if(!availableLevels.includes(spatialLevel))throw new Error(`Unsupported spatial view level ${spatialLevel}`);
    const field=indicator.formula?.match(/\[([^\]]+)\]/)?.[1]||indicator.name;
    const aggregation=indicator.aggregation||source.selection.indicator_aggregation_map?.[field]||source.selection.indicatorAggregationMap?.[field];
    const selected=new Set(selectedCodes.map(value=>code(value,spatialLevel)));
    const buckets=new Map(),values=[];
    for(const row of source.rows){const member=mapCode(row,spatialLevel);if(selected.size&&!selected.has(member))continue;
      if(!buckets.has(member))buckets.set(member,[]);buckets.get(member).push(row[field]);values.push(row[field]);}
    const names=await this.dimensionNames(loaded,spatialLevel);
    const groups=[...buckets].map(([member,items])=>({code:member,name:names.get(member)||member,level:spatialLevel,value:aggregate(items,aggregation)})).filter(group=>group.value!==null);
    return {indicatorID:indicatorId,name:indicator.name,spatialLevel,availableLevels,temporalLevel,availableTemporalLevels:declaredTemporal,groups,value:aggregate(values,aggregation),aggregation};
  }
  async read(id){
    const metadata=normalizeTrajectory(JSON.parse(await fs.readFile(path.join(this.root,'analytical',`${id}.metadata.json`),'utf8')));
    const tables=new Map(),warnings=[];
    await Promise.all(Object.entries(metadata.analyticalObjects||{}).map(async([name,key])=>{
      const filename=path.basename(key.replaceAll('\\','/'));
      const locations=[path.join(this.root,id,filename),path.join(this.root,'analytical',id,filename)];
      let file;for(const p of locations){try{await fs.access(p);file=p;break;}catch{}}
      if(!file){warnings.push(`Missing analytical table: ${name}`);return;}
      const rows=await parquetReadObjects({file:await asyncBufferFromFile(file),compressors});tables.set(name,rows);
    }));
    let frameworkFile=path.join(this.root,'thematic-framework.json');
    try{await fs.access(frameworkFile);}catch{
      // Full local workspaces keep using the original reference.py. The bundled
      // GitHub/Render data package carries only the public thematic dictionary.
      frameworkFile=path.join(this.root,'metadata-capture','reference.py');
    }
    const framework=await readThematicFramework(frameworkFile);
    const sources=array(metadata.candidateSelections).map(selection=>{
      const candidateId=selection.candidate_id||selection.candidateId;
      const rows=[...tables.entries()].find(([k,v])=>k.startsWith('fact_') && v[0]?.candidate_id===candidateId)?.[1]||[];
      return {selection,candidateId,rows};
    });
    const needsHierarchy=metadata.states.some(s=>!['departement','country'].includes(s.stateScope.spatialScope.spatialScopeLevel) && sources.some(source=>!fieldFor(source.selection,source.rows,s.stateScope.spatialScope.spatialScopeLevel)));
    const hierarchy=needsHierarchy?await this.spatial.hierarchy():null;
    const names=await this.dimensionNames({tables},'commune');
    const contexts=[];
    const states=metadata.states.map(state=>{
      const frames=new Map(),scoped=new Map(),stateWarnings=[];
      for(const source of sources){
        const applicable=source.selection.applicable_states??source.selection.applicableStateIds;
        const bridge=tables.get('bridge_candidate_state');
        const associated=(!applicable || applicable.includes(state.stateID)) && (!bridge || bridge.some(r=>r.candidate_id===source.candidateId && Number(r.state_no)===state.index+1));
        const result=associated?scopedRows(source.selection,source.rows,state,hierarchy):{rows:[]};
        if(result.warning)stateWarnings.push(result.warning);
        scoped.set(source.candidateId,{...source,rows:result.rows});
        const table=source.selection.formula_table_name||source.selection.formulaTableName;
        for(const alias of array(source.selection.formula_table_aliases||source.selection.formulaTableAliases||table))frames.set(alias,result.rows);
      }
      contexts.push(scoped);
      const metrics=state.indicators.map(indicator=>{
        let value=null,groups=[],warning=null,provenance='Local Parquet',aggregation=indicator.aggregation;
        if(indicator.derived&&indicator.evaluationMode==='contextual'){
          provenance='Contextual calculation · select an indicator and view level';
        }else if(indicator.derived){
          const matches=r=>(r.state_id===state.stateID||Number(r.state_no)===state.index+1) && r.indicator_name===indicator.name && (!r.formula||r.formula===indicator.formula);
          const facts=(tables.get('fact_derived_indicators')||[]).filter(matches);
          const observations=facts.filter(r=>r.spatial_level&&r.spatial_value!=null);
          const fact=tables.get('fact_derived_indicator_totals')?.find(matches)||facts.find(r=>!r.spatial_level);
          value=numeric(fact?.indicator_value);
          if(value===null){try{value=evaluateFormula(indicator.formula,frames);provenance='Recomputed from state-filtered facts (stored result missing)';}catch(e){warning=e.message;}}
          else {try{const recomputed=evaluateFormula(indicator.formula,frames);if(recomputed!==null && Math.abs(value-recomputed)>Math.max(1e-8,Math.abs(recomputed)*1e-8))warning=`Stored result ${value} differs from local formula check ${recomputed}. Stored value retained.`;}catch{/* Stored results remain usable for unsupported formulas. */}}
          const stored=observations.length?storedDerivedGroups(observations,names):null;
          if(stored!==null){groups=stored;provenance+='; stored derived observations';}
          else {
            try{const detail=derivedGroups(indicator,scoped,fieldFor,names);groups=detail.groups;provenance+='; spatial breakdown recomputed from source facts';if(detail.warning)warning=[warning,detail.warning].filter(Boolean).join(' ');}
            catch(e){warning=[warning,`Spatial breakdown unavailable: ${e.message}`].filter(Boolean).join(' ');if(value!==null)groups=[{code:state.stateID,name:array(state.stateScope.spatialScope.spatialValue).join(', '),value,level:'state'}];}
          }
        }else {
          const source=scoped.get(indicator.sourceCandidateId);
          if(!source)warning='Source candidate is unavailable.';
          else {
            const field=indicator.formula?.match(/\[([^\]]+)\]/)?.[1]||indicator.name;
            aggregation ||= source.selection.indicator_aggregation_map?.[field]||source.selection.indicatorAggregationMap?.[field];
            value=aggregate(source.rows.map(r=>r[field]),aggregation);
            if(!['sum','mean','average','avg','min','max','count'].includes(normalize(aggregation)))warning='Aggregation is not defined or supported; value left empty.';
            const level=indicator.granularity?.spatialGranularity || source.selection.spatial_granularity || source.selection.spatialGranularity;
            const spatial=fieldFor(source.selection,source.rows,level);
            if(spatial){const buckets=new Map();for(const row of source.rows){const id=code(row[spatial],level);if(!buckets.has(id))buckets.set(id,[]);buckets.get(id).push(row[field]);}
              groups=[...buckets].map(([id,values])=>({code:id,name:level==='commune'?(names.get(id)||id):id,value:aggregate(values,aggregation),level})).filter(g=>g.value!==null);
            }
          }
        }
        if(value===null && !warning&&indicator.evaluationMode!=='contextual')warning='No numeric observations in this state.';
        return {...indicator,value,groups,aggregation,warning,provenance,comparisonKey:comparisonKey(state,{...indicator,aggregation})};
      });
      const spatialScope={...state.stateScope.spatialScope};
      const scopeNames=new Map(array(spatialScope.spatialScopeZone).map(member=>[String(member.spatialValue),member.spatialName]).filter(([,name])=>name));
      spatialScope.spatialNames=array(spatialScope.spatialValue).map(value=>scopeNames.get(String(value))||null);
      delete spatialScope.spatialScopeZone;
      return {stateID:state.stateID,index:state.index,label:timeLabel(state),scope:{...state.stateScope,spatialScope},
        themeTree:pruneThemes(framework,state.stateScope.themes),metrics,warnings:[...new Set(stateWarnings)]};
    });
    return {metadata,tables,sources,contexts,payload:{trajID:metadata.trajID,type:metadata.type,states,warnings,sources:sources.map(s=>({id:s.candidateId,name:s.selection.candidate_name||s.selection.candidateName||s.candidateId})),
      source:{metadata:`analytical/${id}.metadata.json`,data:id,catalog:'catalog.json',themes:'metadata-capture/reference.py'}}};
  }
  async geometry(id,index){const {metadata}=await this.load(id);const state=metadata.states[index];if(!state)throw new Error('Unknown state');return this.spatial.scope(state.stateScope.spatialScope);}
  async mapGeometry(id,index,level){
    const {metadata}=await this.load(id),state=metadata.states[index];if(!state)throw new Error('Unknown state');
    const scope=state.stateScope.spatialScope,scopeLevel=scope.spatialScopeLevel;
    if(!availableSpatialLevels(scopeLevel,level).includes(level))throw new Error(`Unsupported map spatial level ${level}`);
    const geometrySource='analytical-scope';
    if(level==='country')return {...await this.spatial.scope(scope),geometrySource};
    const scopeCodes=await this.spatial.canonicalIds(scopeLevel,array(scope.spatialValue));
    let codes=level===scopeLevel?scopeCodes:scopeLevel==='country'?[...(await this.spatial.names(level)).keys()]:await this.spatial.descendants(level,scopeLevel,scopeCodes);
    if(!codes.length)return {type:'FeatureCollection',level,geometrySource,features:[],missing:[]};
    const features=await this.spatial.features(level,codes),found=new Set(features.map(feature=>feature.properties.code));
    return {type:'FeatureCollection',level,geometrySource,features,missing:codes.filter(value=>!found.has(value))};
  }
  async scopeContext(id,index,displayScopeLevel){const {metadata}=await this.load(id);const state=metadata.states[index];if(!state)throw new Error('Unknown state');return this.spatial.context(state.stateScope.spatialScope,displayScopeLevel);}
  async metricGeometry(id,index,metricId){const {payload}=await this.load(id);const metric=payload.states[index]?.metrics.find(m=>m.indicatorID===metricId);if(!metric)throw new Error('Unknown indicator');
    const levels=new Set(metric.groups.map(g=>g.level));if(levels.size!==1||levels.has('state'))return {type:'FeatureCollection',features:[],missing:[],message:'This indicator is available only for the complete state scope.'};
    const level=[...levels][0],codes=metric.groups.map(g=>g.code),features=await this.spatial.features(level,codes),found=new Set(features.map(f=>f.properties.code));return {type:'FeatureCollection',features,level,missing:codes.filter(c=>!found.has(c))};
  }
}
