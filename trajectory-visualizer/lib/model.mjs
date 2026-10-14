export const array = value => value == null ? [] : Array.isArray(value) ? value : [value];
export const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
export function code(value, level = '') {
  const s = String(value ?? '').trim().replace(/\.0$/, '');
  const widths = {region:2, departement:2, commune:5, iris:9, academie:2};
  return /^\d+$/.test(s) && widths[level] ? s.replace(/^0+(?=\d)/,'').padStart(widths[level], '0') : s;
}
export function normalizeTrajectory(raw) {
  if (!raw?.trajID || !Array.isArray(raw.states) || !raw.states.length) throw new Error('Trajectory requires trajID and states.');
  if (!['natural','customized'].includes(raw.type)) throw new Error('Unsupported trajectory type.');
  const indicators = new Map(array(raw.indicators).map(i => [i.indicatorID, i]));
  const attributes = new Map(array(raw.attributes).map(i => [i.attributeID, i]));
  const states = raw.states.map((s,index) => {
    if (!s.stateScope?.spatialScope || !s.stateScope?.temporalScope) throw new Error(`Missing scope in ${s.stateID}`);
    const defs = s.indicatorIds ? s.indicatorIds.map(id => {
      if (!indicators.has(id)) throw new Error(`Unresolved indicator ${id}`);
      return indicators.get(id);
    }) : array(s.indicators);
    return {...s, index, indicators:defs.map(i=>({...i, indicatorID:i.indicatorID || `${i.sourceCandidateId || 'derived'}:${i.name}`})),
      attributes:s.attributeIds ? s.attributeIds.map(id=>attributes.get(id)).filter(Boolean) : array(s.attributes)};
  });
  return {...raw, states};
}
export function timeLabel(state) {
  return array(state.stateScope.temporalScope.timePeriods).map(p=>p.startTime === p.endTime ? String(p.startTime) : `${p.startTime} – ${p.endTime}`).join(', ');
}
function dateRange(value) {
  const s=String(value ?? '').trim();
  if (/^\d{4}$/.test(s)) return [`${s}-01-01`,`${s}-12-31`];
  if (/^\d{4}-\d{2}$/.test(s)) return [`${s}-01`,`${s}-31`];
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return [s.slice(0,10),s.slice(0,10)];
  return [s,s];
}
export function withinPeriod(value, temporal) {
  if (value == null || value === '') return false;
  const [start,end]=dateRange(value instanceof Date ? value.toISOString() : value);
  return array(temporal.timePeriods).some(p=>start >= dateRange(p.startTime)[0] && end <= dateRange(p.endTime)[1]);
}
export function numeric(value) {
  if (value == null || typeof value === 'boolean' || String(value).trim() === '') return null;
  const n=Number(value); return Number.isFinite(n) ? n : null;
}
export function aggregate(values, op) {
  const nums=values.map(numeric).filter(v=>v!==null);
  if (!nums.length) return null;
  switch (normalize(op)) {
    case 'sum': return nums.reduce((a,b)=>a+b,0);
    case 'average': case 'mean': case 'avg': return nums.reduce((a,b)=>a+b,0)/nums.length;
    case 'min': return nums.reduce((a,b)=>Math.min(a,b),Infinity);
    case 'max': return nums.reduce((a,b)=>Math.max(a,b),-Infinity);
    case 'count': return nums.length;
    default: return null;
  }
}
export function scopeSignature(state) {
  const s=state.stateScope;
  return JSON.stringify({spatial:[s.spatialScope.spatialScopeLevel,[...array(s.spatialScope.spatialValue)].map(String).sort()],
    temporal:[s.temporalScope.temporalScopeLevel,s.temporalScope.timeInterval || null,array(s.temporalScope.timePeriods).map(p=>{
      const a=Date.parse(dateRange(p.startTime)[0]),b=Date.parse(dateRange(p.endTime)[1]);
      // Equal year/month periods have equal analytical duration, including leap years.
      return p.startTime===p.endTime ? 'single-period' : b-a;
    })], themes:array(s.themes).map(t=>typeof t==='string'?t:t.themeDescription||t.themeName).sort()});
}
export function comparisonKey(state, indicator) {
  return JSON.stringify([scopeSignature(state),indicator.name,indicator.formula,indicator.aggregation,
    indicator.granularity,indicator.sourceCandidateId,indicator.unit ?? indicator.format ?? null]);
}
export function metricFromIndicatorView(base,view,stateScope,spatialScope){
  const metric={...base,...view,
    aggregation:base.evaluationMode==='contextual'?'contextual':view.aggregation??base.aggregation,
    granularity:{spatialGranularity:view.spatialLevel,temporalGranularity:view.temporalLevel},
    warning:view.warning||null};
  metric.comparisonKey=comparisonKey({stateScope:{...stateScope,spatialScope}},metric);
  return metric;
}
export function pruneThemes(framework, themes) {
  const paths=[]; const unresolved=[];
  const walk=(obj,path=[])=>{ for(const [name,children] of Object.entries(obj)){const p=[...path,name];paths.push(p);walk(children,p);} };
  walk(framework);
  for(const theme of array(themes)) {
    const name=typeof theme==='string'?theme:theme.themeName;
    const hint=typeof theme==='string'?theme:theme.themeDescription||name;
    const parts=hint.split(/\s*[>/]\s*/).filter(Boolean);
    const matches=paths.filter(p=>parts.length>1 ? normalize(p.join(' > '))===normalize(parts.join(' > ')) : normalize(p.at(-1))===normalize(name));
    if(!matches.length) unresolved.push(name);
    for(const p of matches) p.selected=true;
  }
  const root={name:'Thematic framework',children:[]};
  for(const p of paths.filter(p=>p.selected)) {
    let node=root;
    for(const name of p){let next=node.children.find(c=>c.name===name);if(!next){next={name,children:[]};node.children.push(next);}node=next;}
    node.selected=true;
  }
  for(const name of unresolved) root.children.push({name,selected:true,unresolved:true,children:[]});
  return root;
}
