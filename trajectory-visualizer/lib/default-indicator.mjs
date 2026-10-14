export const DEFAULT_PRIMARY_INDICATOR_ID='TRAJ1-I2';
const DEFAULT_PRIMARY_INDICATOR_NAME='Population entre 11 et 14';

export function defaultPrimaryIndicatorId(metrics,trajectoryId){
 const available=metrics||[];
 if(trajectoryId==='TRAJ1'){
  const preferred=available.find(metric=>metric.indicatorID===DEFAULT_PRIMARY_INDICATOR_ID);
  if(preferred)return preferred.indicatorID;
 }
 return available.find(metric=>metric.name===DEFAULT_PRIMARY_INDICATOR_NAME)?.indicatorID||available[0]?.indicatorID||null;
}
