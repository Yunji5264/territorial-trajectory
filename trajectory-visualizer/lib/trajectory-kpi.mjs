import {describeKpiDelta} from './kpi-delta.mjs';

// Input is the same contextually evaluated state series used by Synthetic lines.
// No averaging of local measure values and no assumptions about regular time.
export function summarizeTrajectoryIndicator(series){
 const available=series.filter(row=>Number.isFinite(row.metric?.value));
 const first=available[0]||null,last=available.at(-1)||null;
 const comparable=available.length>1&&Boolean(first.metric.comparisonKey)&&available.every(row=>row.metric.comparisonKey===first.metric.comparisonKey&&row.metric.unit===first.metric.unit);
 let trend=describeKpiDelta(null,null),absoluteChange=null;
 if(comparable){
  absoluteChange=last.metric.value-first.metric.value;
  trend=describeKpiDelta(last.metric,first.metric);
  if(trend.status==='zero-base'&&absoluteChange!==0){const positive=absoluteChange>0;trend={...trend,direction:positive?'up':'down',className:positive?'positive':'negative'};}
 }
 return {first,last,value:last?.metric.value??null,availableCount:available.length,totalCount:series.length,comparable,absoluteChange,trend};
}
