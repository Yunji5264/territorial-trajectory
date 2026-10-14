export function describeKpiDelta(current,previous,{digits=1}={}){
 if(!current||!previous||current.comparisonKey!==previous.comparisonKey||!Number.isFinite(current.value)||!Number.isFinite(previous.value)){
  return {status:'unavailable',direction:'neutral',className:'neutral',display:null,value:null};
 }
 if(previous.value===0)return {status:'zero-base',direction:'neutral',className:'neutral',display:null,value:null};
 const raw=(current.value-previous.value)/Math.abs(previous.value)*100;
 const rounded=Number(raw.toFixed(digits));
 if(rounded===0)return {status:'comparable',direction:'neutral',className:'neutral',display:`(${(0).toFixed(digits)}%)`,value:0};
 const positive=rounded>0,formatted=Math.abs(rounded).toFixed(digits);
 return {status:'comparable',direction:positive?'up':'down',className:positive?'positive':'negative',display:`${positive?'▲':'▼'} (${positive?'+':'-'}${formatted}%)`,value:rounded};
}

export function describeKpiChange(current,previous,options={}){
 const trend=describeKpiDelta(current,previous,options);
 if(!current||!previous||current.comparisonKey!==previous.comparisonKey||!Number.isFinite(current.value)||!Number.isFinite(previous.value))return {...trend,absolute:null};
 const absolute=current.value-previous.value;
 if(trend.status==='zero-base'){
  const direction=absolute>0?'up':absolute<0?'down':'neutral';
  return {...trend,absolute,direction,className:direction==='up'?'positive':direction==='down'?'negative':'neutral'};
 }
 return {...trend,absolute};
}
