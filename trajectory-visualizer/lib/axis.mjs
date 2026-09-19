// A 1/2/5 step near one twentieth of the current maximum avoids discontinuities
// at powers of ten: 980 and 1002 both use a 50-unit step.
export function axisLimit(maximum) {
  const value=Number(maximum);
  if(!Number.isFinite(value)||value<0)throw new Error('Axis maximum must be finite and nonnegative');
  if(value===0)return {maximum:1,step:0.05};
  const target=value/20,decade=10**Math.floor(Math.log10(target)),mantissa=target/decade;
  const step=(mantissa<1.5?1:mantissa<3.5?2:mantissa<7.5?5:10)*decade;
  const quotient=value/step,nearest=Math.round(quotient);
  // Tolerate floating-point representations of exact decimal multiples.
  const normalized=Math.abs(quotient-nearest)<1e-10?nearest:quotient;
  let maximumRounded=Number(((Math.floor(normalized)+1)*step).toPrecision(14));
  if(maximumRounded<=value)maximumRounded=Number((maximumRounded+step).toPrecision(14));
  return {maximum:maximumRounded,step:Number(step.toPrecision(14))};
}
export function dualAxes(max1,max2,mode='auto') {
  if(!['auto','shared','independent'].includes(mode))throw new Error('Unknown axis mode');
  const first=axisLimit(max1),second=axisLimit(max2);
  const nonzero=[max1,max2].filter(x=>x>0),ratio=nonzero.length<2?1:Math.max(...nonzero)/Math.min(...nonzero);
  const resolved=mode==='auto'?(ratio<10?'shared':'independent'):mode;
  const shared=axisLimit(Math.max(max1,max2));
  return {mode:resolved,requested:mode,ratio,first:resolved==='shared'?shared:first,second:resolved==='shared'?shared:second};
}
export function endTicks(ticks,maximum){return [...ticks.filter(t=>t===0||t<maximum-maximum*0.08),maximum];}
