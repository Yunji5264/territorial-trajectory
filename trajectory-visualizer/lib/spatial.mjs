import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { parse } from 'csv-parse/sync';
import { code, array } from './model.mjs';
import {TopologyStore} from './topology-store.mjs';
import {SPATIAL_BRANCHES} from './dashboard-model.mjs';

export const LEVELS = {
  country:{label:'Country',file:'region',ref:null},
  region:{label:'Région',file:'region',ref:'reg'},
  academie:{label:'Académie',file:'academie',ref:'academie'},
  departement:{label:'Département',file:'departement',ref:'dep'},
  arrondissement_departemental:{label:'Arrondissement départemental',file:'arrondissement_departemental',ref:'arr_dep'},
  epci:{label:'EPCI',file:'epci',ref:'epci'},
  canton:{label:'Canton',file:'canton',ref:'canton'},
  commune:{label:'Commune',file:'commune',ref:'com'},
  arrondissement_communal:{label:'Arrondissement communal',file:'commune_arrondissement_municipal',ref:'com_arr'},
  iris:{label:'IRIS',file:'iris',ref:'iris'},
  bassin_vie_2022:{label:'Bassin de vie 2022',file:'bassin_vie_2022'},
  zone_emploi_2020:{label:"Zone d’emploi 2020",file:'zone_emploi_2020'},
  zone_emploi_2010:{label:"Zone d’emploi 2010",file:'zone_emploi_2010'},
  ept:{label:'EPT',file:'ept'}, grand_quartier:{label:'Grand quartier',file:'grand_quartier'},
};
const normalizedName=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('fr').replace(/[^a-z0-9]+/g,' ').trim();
export function parseGeometry(input) {
  if (!input) return null;
  if (typeof input==='object') return input.type==='Feature'?input.geometry:input;
  const text=input.trim();
  if(text.startsWith('{')) return parseGeometry(JSON.parse(text));
  const match=text.match(/^(?:SRID=4326;)?(MULTIPOLYGON|POLYGON|MULTILINESTRING|LINESTRING|MULTIPOINT|POINT)\s*(?:Z|M|ZM)?\s*(\(.*\))$/is);
  if(!match) throw new Error('Unsupported geometry encoding or CRS');
  const tokens=match[2].match(/[()]|,|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g);
  let index=0;
  function group(){index++;const items=[];while(index<tokens.length && tokens[index]!==')'){
    if(tokens[index]===','){index++;continue;}
    if(tokens[index]==='(')items.push(group());
    else {const point=[];while(index<tokens.length && !['(',')',','].includes(tokens[index]))point.push(Number(tokens[index++]));items.push(point.slice(0,2));}
  }index++;return items;}
  let coordinates=group(); const type={MULTIPOLYGON:'MultiPolygon',POLYGON:'Polygon',MULTILINESTRING:'MultiLineString',LINESTRING:'LineString',MULTIPOINT:'MultiPoint',POINT:'Point'}[match[1].toUpperCase()];
  if(type==='Point')coordinates=coordinates[0];
  if(type==='MultiPoint' && Array.isArray(coordinates[0]?.[0]))coordinates=coordinates.map(x=>x[0]);
  return {type,coordinates};
}
function simplifyLine(points,tolerance=0.00012) {
  if(points.length<8)return points;
  const kept=new Set([0,points.length-1]), stack=[[0,points.length-1]];
  while(stack.length){const [a,b]=stack.pop();const [x,y]=points[a],dx=points[b][0]-x,dy=points[b][1]-y;let far=-1,max=tolerance*tolerance;
    for(let i=a+1;i<b;i++){const t=dx||dy?Math.max(0,Math.min(1,((points[i][0]-x)*dx+(points[i][1]-y)*dy)/(dx*dx+dy*dy))):0;const d=(points[i][0]-x-t*dx)**2+(points[i][1]-y-t*dy)**2;if(d>max){max=d;far=i;}}
    if(far!==-1){kept.add(far);stack.push([a,far],[far,b]);}
  }
  const result=[...kept].sort((a,b)=>a-b).map(i=>points[i]);return result.length<4?points:result;
}
export function simplifyGeometry(g,tolerance=0.00012) {
  if(!g)return g;
  if(g.type==='Polygon')return {...g,coordinates:g.coordinates.map(r=>simplifyLine(r,tolerance))};
  if(g.type==='MultiPolygon')return {...g,coordinates:g.coordinates.map(p=>p.map(r=>simplifyLine(r,tolerance)))};
  if(g.type==='GeometryCollection')return {...g,geometries:g.geometries.map(item=>simplifyGeometry(item,tolerance))};
  return g;
}
export function expandHierarchy(index,sourceLevel,sourceCodes){
  const wanted=new Set(sourceCodes),additions=new Map();
  for(const [,parents] of index){const sourceIds=parents.get(sourceLevel);if(!sourceIds)continue;
    for(const id of sourceIds){if(!wanted.has(id))continue;const key=`${sourceLevel}:${id}`;
      if(!additions.has(key))additions.set(key,new Map());const targets=additions.get(key);
      for(const [candidate,values] of parents){
        if(!SPATIAL_BRANCHES.some(branch=>branch.includes(candidate)&&branch.includes(sourceLevel)&&branch.indexOf(candidate)<=branch.indexOf(sourceLevel)))continue;
        if(!targets.has(candidate))targets.set(candidate,new Set());
        for(const value of values)targets.get(candidate).add(value);
      }
    }
  }
  for(const [key,parents] of additions){if(!index.has(key))index.set(key,new Map());const target=index.get(key);
    for(const [level,values] of parents){if(!target.has(level))target.set(level,new Set());for(const value of values)target.get(level).add(value);}}
  return index;
}
export class SpatialRepository {
  constructor(root){this.root=root;this.topology=new TopologyStore(root);this.cache=new Map();this.namesCache=new Map();this.pending=new Map();this.hierarchyPromise=null;this.relationCache=new Map();}
  async hierarchy(){
    if(this.hierarchyPromise)return this.hierarchyPromise;
    this.hierarchyPromise=this.readHierarchy();return this.hierarchyPromise;
  }
  async readHierarchy(preferCompact=true){
    if(preferCompact){const compact=await this.topology.hierarchy();if(compact)return compact;}
    const columns={region:'Code Officiel Région',departement:'Code Officiel Département',academie:'Code Officiel Académie',commune:'Code Officiel Commune',iris:'Code Officiel IRIS',epci:'Code Officiel EPCI',canton:'Code Officiel Canton',arrondissement_departemental:'Code Officiel Arrondissement départemental',arrondissement_communal:'Code Officiel Commune / Arrondissement Municipal',ept:'Code Officiel EPT',grand_quartier:'Code Grand Quartier',zone_emploi_2020:'Code Officiel Zone emploi 2020',bassin_vie_2022:'Code Officiel Bassin vie 2022'};
    const file=path.join(this.root,'ref_spatial','ref_spatial_complet.csv');const index=new Map();
    if(!fs.existsSync(file))return index;
    const stream=fs.createReadStream(file,{encoding:'utf8',highWaterMark:1024*1024});const lines=readline.createInterface({input:stream,crlfDelay:Infinity});let header=null;
    try{for await(const line of lines){if(!line.trim())continue;const [row]=parse(line);if(!header){header=row;continue;}
      const codes=Object.fromEntries(Object.entries(columns).map(([level,col])=>[level,code(row[header.indexOf(col)]||'',level)]));
      // Fine units can be filtered by their referenced parent memberships. Store no geometry.
      for(const level of ['commune','arrondissement_communal','iris']){if(!codes[level])continue;const key=`${level}:${codes[level]}`;if(!index.has(key))index.set(key,new Map());const parents=index.get(key);
        for(const [target,id] of Object.entries(codes)){if(!id)continue;if(!parents.has(target))parents.set(target,new Set());parents.get(target).add(id);}
      }
    }}finally{lines.close();stream.destroy();}
    return index;
  }
  async names(level){
    if(this.namesCache.has(level))return this.namesCache.get(level);
    const compact=await this.topology.names(level);if(compact){this.namesCache.set(level,compact);return compact;}
    const ref=LEVELS[level]?.ref; let records=[];
    if(ref){try{records=parse(await fsp.readFile(path.join(this.root,'ref_spatial',`${ref}.csv`),'utf8'),{columns:true,bom:true,skip_empty_lines:true});}catch(e){if(e.code!=='ENOENT')throw e;}}
    const result=new Map(records.map(r=>[code(r.code,level),r.nom]));this.namesCache.set(level,result);return result;
  }
  async canonicalIds(level,values){
    const raw=array(values).filter(value=>value!=null&&String(value).trim()),direct=raw.map(value=>code(value,level));
    if(level==='country')return direct.map(value=>['FRA','FRANCE','250'].includes(value.toUpperCase())?'FR':value);
    const names=await this.names(level),byName=new Map([...names].map(([id,name])=>[normalizedName(name),id]));
    return direct.map((id,index)=>names.has(id)?id:byName.get(normalizedName(raw[index]))||id);
  }
  async features(level,values){
    const def=LEVELS[level];if(!def) return [];
    const wanted=new Set(await this.canonicalIds(level,values));const key=level+':'+[...wanted].sort().join(',');
    if(this.pending.has(key))return this.pending.get(key);
    const promise=this.readFeatures(level,wanted,def);this.pending.set(key,promise);
    try{return await promise;}catch(e){this.pending.delete(key);throw e;}
  }
  async relatedIds(sourceLevel,sourceValues,targetLevel){
    const sources=[...new Set(sourceValues.map(value=>code(value,sourceLevel)).filter(Boolean))];
    if(sourceLevel===targetLevel)return sources;
    const cacheKey=`${sourceLevel}:${sources.sort().join(',')}->${targetLevel}`;
    if(this.relationCache.has(cacheKey))return this.relationCache.get(cacheKey);
    const hierarchy=await this.hierarchy(),sourceSet=new Set(sources),result=new Set();
    for(const source of sources){const direct=hierarchy.get(`${sourceLevel}:${source}`)?.get(targetLevel);if(direct)for(const value of direct)result.add(value);}
    for(const parents of hierarchy.values()){
      const represented=parents.get(sourceLevel);if(!represented||![...represented].some(value=>sourceSet.has(value)))continue;
      for(const value of parents.get(targetLevel)||[])result.add(value);
    }
    const values=[...result];this.relationCache.set(cacheKey,values);return values;
  }
  async descendants(level,parentLevel,parentValues){
    const normalized=parentValues.map(value=>code(value,parentLevel)).filter(Boolean),cacheKey=`${parentLevel}:${normalized.sort().join(',')}=>${level}`;
    if(this.relationCache.has(cacheKey))return this.relationCache.get(cacheKey);
    const parentsWanted=new Set(normalized),result=new Set(),hierarchy=await this.hierarchy();
    if(!parentsWanted.size)return [];
    for(const parents of hierarchy.values()){
      const memberships=parents.get(parentLevel);if(!memberships||![...memberships].some(value=>parentsWanted.has(value)))continue;
      for(const value of parents.get(level)||[])result.add(value);
    }
    const values=[...result];this.relationCache.set(cacheKey,values);return values;
  }
  async context(scope,displayScopeLevel){
    const actualScopeLevel=scope.spatialScopeLevel,actualScopeMemberIds=await this.canonicalIds(actualScopeLevel,array(scope.spatialValue));
    // Optional deployment boundary cache contains the exact renderer geometry,
    // never observations. Full local references retain the existing resolver.
    const prepared=await this.topology.context(actualScopeLevel,actualScopeMemberIds,displayScopeLevel);
    if(prepared)return prepared;
    const actual=await this.scope({...scope,spatialValue:actualScopeMemberIds}),parentRegionIds=actualScopeLevel==='country'?[]:await this.relatedIds(actualScopeLevel,actualScopeMemberIds,'region');
    const parentDepartementIds=['country','region'].includes(actualScopeLevel)?[]:await this.relatedIds(actualScopeLevel,actualScopeMemberIds,'departement');
    const regionNames=await this.names('region'),regionIds=[...regionNames.keys()];for(const id of parentRegionIds)if(!regionIds.includes(id))regionIds.push(id);
    const contextFeatures=(features,level)=>{const tolerance=level==='region' ? .05 : level==='departement' ? .02 : .003;return features.map(feature=>({...feature,geometry:simplifyGeometry(feature.geometry,tolerance)}));};
    const load=async(level,ids,{required=false}={})=>{const features=contextFeatures(await this.features(level,ids),level);if(required&&ids.length&&!features.length)throw new Error(`Context topology returned no ${level} features for ${ids.join(', ')}`);return features;};
    const regions=await load('region',regionIds,{required:true});
    let departementIds=[];
    if(displayScopeLevel==='country'&&actualScopeLevel==='departement')departementIds=await this.descendants('departement','region',regionIds);
    else if(displayScopeLevel!=='country')departementIds=parentRegionIds.length?await this.descendants('departement','region',parentRegionIds):parentDepartementIds;
    const departements=departementIds.length?await load('departement',departementIds,{required:actualScopeLevel==='departement'||displayScopeLevel!=='country'}):[];
    const belowDepartement=!['country','region','academie','departement'].includes(actualScopeLevel);
    let local=[];
    if(belowDepartement&&parentDepartementIds.length&&!['country','region'].includes(displayScopeLevel)){
      const localIds=await this.descendants(actualScopeLevel,'departement',parentDepartementIds);
      if(localIds.length&&localIds.length<=1500)local=await load(actualScopeLevel,localIds);
    }
    let frameLayer='regions',frameCodes=regions.map(feature=>feature.properties.code),displayScopeAnchorId='FR';
    if(displayScopeLevel==='region'){
      frameCodes=parentRegionIds;displayScopeAnchorId=parentRegionIds[0]||actualScopeMemberIds[0]||'FR';
    }else if(displayScopeLevel==='departement'){
      const ids=actualScopeLevel==='departement'?actualScopeMemberIds:parentDepartementIds;
      frameLayer='departements';frameCodes=ids;displayScopeAnchorId=ids[0]||parentRegionIds[0]||'FR';
    }else if(!['country','region','departement'].includes(displayScopeLevel)){
      frameLayer='scope';frameCodes=actualScopeMemberIds;displayScopeAnchorId=actualScopeMemberIds[0]||parentDepartementIds[0]||'FR';
    }
    let scopeFeatures=contextFeatures(actual.features,actualScopeLevel),scopeFeatureLevel=actualScopeLevel,fallbackLevel=null;
    if(!scopeFeatures.length){const fallbackIds=parentDepartementIds.length?parentDepartementIds:parentRegionIds;fallbackLevel=parentDepartementIds.length?'departement':parentRegionIds.length?'region':null;if(fallbackLevel){scopeFeatures=await load(fallbackLevel,fallbackIds);scopeFeatureLevel=fallbackLevel;}}
    if(frameLayer==='regions'&&!frameCodes.length&&regions.length)frameCodes=regions.map(feature=>feature.properties.code);
    if(frameLayer==='departements'&&!departements.some(feature=>frameCodes.includes(feature.properties.code))){frameLayer=regions.length?'regions':'departements';frameCodes=regions.length?(parentRegionIds.length?parentRegionIds:regions.map(feature=>feature.properties.code)):departements.map(feature=>feature.properties.code);}
    const labelLayer=displayScopeLevel==='country'?'regions':displayScopeLevel==='region'||actualScopeLevel==='departement'?'departements':local.length&&local.length<=40?'local':'scope';
    const contextCount=regions.length+departements.length+local.length,notice=actual.missing.length&&contextCount?'Precise local boundary unavailable; showing broader context.':null;
    return {type:'ScopeContext',actualScopeLevel,actualScopeMemberIds,displayScopeLevel,displayScopeAnchorId,
      layers:[{id:'regions',level:'region',features:regions},{id:'departements',level:'departement',features:departements},{id:'local',level:actualScopeLevel,features:local},{id:'scope',level:scopeFeatureLevel,features:scopeFeatures}],
      frame:{layer:frameLayer,codes:frameCodes,padding:displayScopeLevel==='country'?18:displayScopeLevel==='region'?48:62},labelLayer,missing:actual.missing,notice,fallbackLevel,source:'Administrative TopoJSON layers and spatial reference hierarchy'};
  }
  async readFeatures(level,wanted,def){
    const compact=await this.topology.features(level,wanted);if(compact!==null)return compact;
    const file=path.join(this.root,'ref_spatial_geometry',`${def.file}_geometry.csv`);
    if(!fs.existsSync(file))return [];
    const result=[];const missing=new Set(wanted);
    for(const id of wanted){const item=this.cache.get(`${level}:${id}`);if(item){result.push(item);missing.delete(id);}}
    if(wanted.size && !missing.size)return result;
    const stream=fs.createReadStream(file,{encoding:'utf8',highWaterMark:1024*1024});
    const lines=readline.createInterface({input:stream,crlfDelay:Infinity});
    try{for await(const line of lines){
      const id=code(line.slice(0,line.indexOf(',')).replaceAll('"',''),level);
      if(id==='code' || !line.trim() || (wanted.size && !missing.has(id)))continue;
      const [row]=parse(line,{skip_empty_lines:true});if(!row?.[2])continue;
      const geometry=simplifyGeometry(parseGeometry(row[2]));
      const feature={type:'Feature',properties:{code:id,name:row[1],level},geometry};
      result.push(feature);this.cache.set(`${level}:${id}`,feature);missing.delete(id);
      if(wanted.size && !missing.size)break;
    }}finally{lines.close();stream.destroy();}
    return result;
  }
  async scope(scope){
    const level=scope.spatialScopeLevel;const values=await this.canonicalIds(level,array(scope.spatialValue));
    // Country geometry is assembled from the available French region reference.
    const validCountry=level==='country' && values.every(v=>['FR','FRA','FRANCE','250'].includes(v.toUpperCase()));
    const features=await this.features(level,validCountry?[]:values);
    const found=new Set(features.map(f=>f.properties.code));
    const zones=array(scope.spatialScopeZone);
    for(const z of zones){if(!z || typeof z!=='object')continue;const id=code(z.spatialValue??z.code,level);if(found.has(id))continue;
      const g=parseGeometry(z.geometry ?? (z.type ? z : null));if(g){features.push({type:'Feature',properties:{code:id,name:z.spatialName||id,level},geometry:simplifyGeometry(g)});found.add(id);}}
    const missing=values.filter(v=>!found.has(v));
    if(missing.length && LEVELS[level]){for(const f of await this.fallbackFeatures(level,missing)){features.push(f);found.add(f.properties.code);}}
    return {type:'FeatureCollection',features,missing:validCountry?[]:values.filter(v=>!found.has(v)),level,source:'Local spatial reference / trajectory geometry'};
  }
  async fallbackFeatures(level,values){
    const columns={region:'Région',departement:'Département',academie:'Académie',commune:'Commune',iris:'IRIS',epci:'EPCI',canton:'Canton',arrondissement_departemental:'Arrondissement départemental',arrondissement_communal:'Commune / Arrondissement Municipal',ept:'EPT',zone_emploi_2020:'Zone emploi 2020',bassin_vie_2022:'Bassin vie 2022'};
    if(!columns[level])return [];
    const file=path.join(this.root,'ref_spatial','ref_spatial_complet.csv');if(!fs.existsSync(file))return [];
    const wanted=new Set(values),result=new Map(),seen=new Set();let header=null,codeCol=-1,nameCol=-1,shapeCol=-1,irisCol=-1;
    const stream=fs.createReadStream(file,{encoding:'utf8',highWaterMark:1024*1024});const lines=readline.createInterface({input:stream,crlfDelay:Infinity});
    try{for await(const line of lines){if(!line.trim())continue;const [row]=parse(line);if(!header){header=row;codeCol=header.indexOf(`Code Officiel ${columns[level]}`);nameCol=header.indexOf(`Nom Officiel ${columns[level]}`);shapeCol=header.indexOf('Geo Shape');irisCol=header.indexOf('Code Officiel IRIS');if(codeCol<0||shapeCol<0)break;continue;}
      const id=code(row[codeCol],level);if(!wanted.has(id))continue;const identity=`${id}:${row[irisCol]||row[shapeCol]}`;if(seen.has(identity))continue;seen.add(identity);
      if(!result.has(id))result.set(id,{type:'Feature',properties:{code:id,name:row[nameCol]||id,level},geometry:{type:'GeometryCollection',geometries:[]}});
      const geometry=parseGeometry(row[shapeCol]);if(geometry)result.get(id).geometry.geometries.push(simplifyGeometry(geometry));
    }}finally{lines.close();stream.destroy();}
    const features=[...result.values()].filter(f=>f.geometry.geometries.length);for(const f of features)this.cache.set(`${level}:${f.properties.code}`,f);return features;
  }
}
