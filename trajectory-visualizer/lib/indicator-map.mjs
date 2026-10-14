import {code} from './model.mjs';
import {hasMapValue} from './map-color.mjs';

// Geometry identity never depends on observations, labels or shared selections.
export function indicatorGeometryKey(trajectoryId,scope,level){
 return JSON.stringify([trajectoryId,scope.spatialScopeLevel,[].concat(scope.spatialValue||[]).map(value=>code(value,scope.spatialScopeLevel)).sort(),level]);
}
export function validateIndicatorGeometry(collection){
 if(collection?.geometrySource!=='analytical-scope')throw new Error('The running server uses an older map API. Restart the visualization server (npm start), then reload this page.');
 if(!Array.isArray(collection.features))throw new Error('Invalid indicator map geometry response.');
 return collection;
}
export function indicatorMapModel(collection,groups=[],attribute='name'){
 const level=collection.level,observations=new Map(groups.map(group=>[code(group.code,level),group.value]));
 const features=collection.features.map(feature=>({...feature,properties:{...feature.properties,code:code(feature.properties.code,level),name:attribute==='code'?code(feature.properties.code,level):feature.properties.name||feature.properties.code}}));
 const values=new Map(features.map(feature=>{const id=feature.properties.code,value=observations.get(id);return [id,hasMapValue(value)?value:null];}));
 return {features,values,codes:features.map(feature=>feature.properties.code)};
}
