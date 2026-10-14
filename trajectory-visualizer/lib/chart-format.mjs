const compact=new Intl.NumberFormat('fr-FR',{notation:'compact',maximumFractionDigits:2});
const percentage=new Intl.NumberFormat('fr-FR',{minimumFractionDigits:1,maximumFractionDigits:2});

export function formatChartValue(value){return Number.isFinite(value)?compact.format(value):'—';}
export function formatChartPercent(value,total){return Number.isFinite(value)&&Number.isFinite(total)&&total>0?`${percentage.format(value/total*100)} %`:'0,0 %';}
