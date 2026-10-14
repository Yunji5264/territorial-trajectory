import {array} from './model.mjs';

const available=value=>value!=null&&String(value).trim()!=='';
const unique=values=>[...new Set(values.filter(available).map(value=>String(value).trim()))];
const themeNames=state=>unique(array(state?.scope?.themes).map(theme=>typeof theme==='string'?theme:theme?.themeName));
const spatialKey=state=>{
 const scope=state?.scope?.spatialScope;
 return scope?.spatialScopeLevel?JSON.stringify([scope.spatialScopeLevel,unique(array(scope.spatialValue)).sort()]):null;
};
const temporalKey=state=>{
 const scope=state?.scope?.temporalScope;
 return scope?.temporalScopeLevel?JSON.stringify([scope.temporalScopeLevel,array(scope.timePeriods).map(period=>[period.startTime,period.endTime])]):null;
};

export function deriveTrajectoryScopeSummary(trajectory){
 const states=array(trajectory?.states),spatialKeys=unique(states.map(spatialKey)),isSpatialCommon=spatialKeys.length===1&&states.length>0&&states.every(state=>spatialKey(state)===spatialKeys[0]);
 let spatial='Not available';
 if(spatialKeys.length>1||spatialKeys.length&&states.some(state=>!spatialKey(state)))spatial='Multiple spatial scopes';
 else if(isSpatialCommon){
  const scope=states[0].scope.spatialScope,codes=array(scope.spatialValue),names=array(scope.spatialNames);
  const members=unique(codes.map((code,index)=>names[index]&&String(names[index])!==String(code)?`${names[index]} (${code})`:code));
  spatial=`${members.join(', ')||'Not available'} · ${String(scope.spatialScopeLevel).toUpperCase()}`;
 }

 const levels=unique(states.map(state=>state?.scope?.temporalScope?.temporalScopeLevel)),periods=states.flatMap(state=>array(state?.scope?.temporalScope?.timePeriods));
 const starts=unique(periods.map(period=>period?.startTime)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
 const ends=unique(periods.map(period=>period?.endTime??period?.startTime)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
 const first=starts[0],last=ends.at(-1),extent=first&&last?(first===last?first:`${first}–${last}`):null;
 const temporalKeys=unique(states.map(temporalKey)),isTemporalCommon=temporalKeys.length===1&&states.length>0;
 const level=levels.length===1?levels[0].toUpperCase():levels.length>1?'Multiple temporal levels':null;
 const qualifier=trajectory?.type==='customized'&&!isTemporalCommon&&temporalKeys.length>1?' (state-dependent contexts)':'';
 const temporal=extent&&level?`${level} · ${extent}${qualifier}`:extent||level||'Not available';

 const perStateThemes=states.map(themeNames),allThemes=unique(perStateThemes.flat()),themeKeys=unique(perStateThemes.map(names=>JSON.stringify([...names].sort())));
 const isThematicCommon=themeKeys.length===1&&states.length>0&&allThemes.length>0;
 const thematic=allThemes.length?(isThematicCommon?'':'Multiple thematic scopes: ')+allThemes.join(', '):'Not available';
 return {spatial,temporal,thematic,isSpatialCommon,isTemporalCommon,isThematicCommon};
}
