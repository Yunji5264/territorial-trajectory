export const MOTION={fast:160,chart:400,playback:450};

export function motionDuration(kind='chart',maximum=null){
 const reduced=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
 if(reduced)return 0;
 const base=MOTION[kind]??MOTION.chart;
 return maximum==null?base:Math.min(base,Math.max(0,maximum));
}
