import {code} from './model.mjs';
import {SPATIAL_BRANCHES} from './dashboard-model.mjs';

export function normalizedSpatialSelection(level,codes=[]){
 const spatialLevel=String(level||'').toLowerCase();
 return {spatialLevel,codes:[...new Set(codes.map(value=>code(value,spatialLevel)).filter(Boolean))]};
}

export function spatialSelectionActive(selection){return Boolean(selection?.spatialLevel&&selection.codes?.length);}

export function spatialLevelRelation(sourceLevel,targetLevel){
 if(sourceLevel===targetLevel)return 'same';
 if(SPATIAL_BRANCHES.some(branch=>branch.includes(sourceLevel)&&branch.includes(targetLevel)&&branch.indexOf(sourceLevel)>branch.indexOf(targetLevel)))return 'ancestor';
 if(SPATIAL_BRANCHES.some(branch=>branch.includes(sourceLevel)&&branch.includes(targetLevel)&&branch.indexOf(sourceLevel)<branch.indexOf(targetLevel)))return 'descendant';
 return 'unrelated';
}

// Canonical reference relationships, rather than names or code prefixes, govern
// both cross-highlighting and intersections with a visual's local member list.
export async function projectSpatialSelection(spatial,selection,targetLevel){
 if(!spatialSelectionActive(selection)||!targetLevel)return [];
 const source=normalizedSpatialSelection(selection.spatialLevel,selection.codes);
 const relation=spatialLevelRelation(source.spatialLevel,targetLevel);
 if(relation==='same')return source.codes;
 if(relation==='ancestor')return spatial.relatedIds(source.spatialLevel,source.codes,targetLevel);
 if(relation==='descendant')return spatial.descendants(targetLevel,source.spatialLevel,source.codes);
 return [];
}

export async function effectiveAnalyticalSelection(spatial,selection,visualLevel,localMembers=[]){
 const local=normalizedSpatialSelection(visualLevel,localMembers).codes;
 if(!spatialSelectionActive(selection))return {spatialLevel:visualLevel,codes:local,empty:false};
 const shared=normalizedSpatialSelection(selection.spatialLevel,selection.codes);
 if(!local.length)return {spatialLevel:shared.spatialLevel,codes:shared.codes,empty:false};
 const source={spatialLevel:visualLevel,codes:local};
 const projected=spatial.projectSelection?await spatial.projectSelection(source,shared.spatialLevel):await projectSpatialSelection(spatial,source,shared.spatialLevel);
 const allowed=new Set(projected),codes=shared.codes.filter(value=>allowed.has(value));
 return {spatialLevel:shared.spatialLevel,codes,empty:!codes.length};
}
