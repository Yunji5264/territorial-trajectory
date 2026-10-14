const usable=value=>Number.isFinite(value);

export function mergeDualSeries(primaryGroups=[],secondaryGroups=[]){
 const rows=new Map();
 for(const group of primaryGroups){
  const code=String(group.code);if(!rows.has(code))rows.set(code,{code,name:group.name||code,value1:null,value2:null});
  if(usable(group.value))rows.get(code).value1=group.value;
 }
 for(const group of secondaryGroups){
  const code=String(group.code);if(!rows.has(code))rows.set(code,{code,name:group.name||code,value1:null,value2:null});
  const row=rows.get(code);if(!row.name&&group.name)row.name=group.name;if(usable(group.value))row.value2=group.value;
 }
 const values=[...rows.values()].filter(row=>usable(row.value1)||usable(row.value2));
 return {
  rows:values,
  hasPrimary:values.some(row=>usable(row.value1)),
  hasSecondary:values.some(row=>usable(row.value2))
 };
}

export function sortDualSeries(rows,sortBy='v1'){
 const requested=sortBy==='v2'?'value2':'value1',fallback=requested==='value1'?'value2':'value1';
 const hasRequested=rows.some(row=>usable(row[requested])),key=hasRequested?requested:fallback;
 return [...rows].sort((a,b)=>{
  const av=usable(a[key])?a[key]:-Infinity,bv=usable(b[key])?b[key]:-Infinity;
  return bv-av||String(a.name).localeCompare(String(b.name));
 });
}

export const hasUsableValue=usable;
