import {code,numeric} from './model.mjs';
import {evaluateFormula} from './formula.mjs';

const branches=[['country','region','academie','departement','arrondissement_departemental','canton','commune','arrondissement_communal','iris'],['country','epci','commune','arrondissement_communal','iris']];
const ancestors=level=>new Set([level,...branches.flatMap(b=>b.includes(level)?b.slice(0,b.indexOf(level)):[])]);

// Re-evaluate each spatial context from underlying facts. In particular, rates
// are never summed across finer observations or across periods.
export function derivedGroups(indicator,sources,fieldFor,names){
 const references=[...indicator.formula.matchAll(/([A-Za-z_][A-Za-z0-9_-]*)\s*\[([^\]]+)\]/g)];
 const dependencies=new Map();
 for(const [,table] of references){
  const source=[...sources.values()].find(s=>(s.selection.formula_table_aliases||s.selection.formulaTableAliases||[s.selection.formula_table_name||s.selection.formulaTableName]).some(a=>a.toLowerCase()===table.toLowerCase()));
  if(!source)throw new Error(`Missing derived source ${table}`);
  if(!dependencies.has(source.candidateId))dependencies.set(source.candidateId,{source,aliases:[]});
  dependencies.get(source.candidateId).aliases.push(table);
 }
 if(!dependencies.size)throw new Error('No derived dependencies');
 const bindings=[...dependencies.values()].map(binding=>{
  const {source}=binding,native=source.selection.spatial_granularity||source.selection.spatialGranularity;
  if(!native||native==='mixed')throw new Error('Unknown derived source granularity');
  const options=new Map();
  for(const level of ancestors(native)){
   const field=fieldFor(source.selection,source.rows,level);
   if(field)options.set(level,r=>code(r[field],level));
   else if(level==='departement'&&native==='commune'){
    const commune=fieldFor(source.selection,source.rows,'commune');
    if(commune)options.set(level,r=>{const c=code(r[commune],'commune');return c.slice(0,c.startsWith('97')||c.startsWith('98')?3:2);});
   }
  }
  return {...binding,options};
 });
 const common=[...bindings[0].options.keys()].filter(l=>bindings.every(b=>b.options.has(l)));
 const finest=common.filter(l=>!common.some(other=>other!==l&&ancestors(other).has(l)));
 if(finest.length!==1)throw new Error('No unique reachable common spatial grain');
 const level=finest[0],ids=new Set();
 const buckets=bindings.map(b=>{
  const groups=new Map();
  for(const row of b.source.rows){const id=b.options.get(level)(row);if(!id)throw new Error('Missing derived spatial code');if(!groups.has(id))groups.set(id,[]);groups.get(id).push(row);ids.add(id);}
  return {...b,groups};
 });
 const groups=[];let missing=0;
 for(const id of ids){
  if(buckets.some(b=>!b.groups.has(id))){missing++;continue;}
  const frames=new Map(buckets.flatMap(b=>b.aliases.map(a=>[a,b.groups.get(id)])));
  const value=numeric(evaluateFormula(indicator.formula,frames));
  if(value!==null)groups.push({code:id,name:level==='commune'?(names.get(id)||id):id,value,level});
 }
 return {groups,level,warning:missing?`${missing} spatial units have incomplete derived sources; values left missing.`:null};
}

export function storedDerivedGroups(facts,names){
 const groups=new Map();
 for(const fact of facts){
  const key=`${fact.spatial_level}:${code(fact.spatial_value,fact.spatial_level)}`;
  if(groups.has(key))return null; // Multiple periods require formula re-evaluation.
  groups.set(key,{code:code(fact.spatial_value,fact.spatial_level),name:fact.spatial_level==='commune'?(names.get(code(fact.spatial_value,'commune'))||fact.spatial_value):fact.spatial_value,value:numeric(fact.indicator_value),level:fact.spatial_level});
 }
 return [...groups.values()].filter(g=>g.value!==null);
}
