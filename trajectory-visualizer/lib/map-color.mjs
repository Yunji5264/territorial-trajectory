export const MAP_NO_DATA_FILL='#d9dee2';

export const hasMapValue=value=>typeof value==='number'&&Number.isFinite(value);

export function numericMapValues(values){
 return [...(values?.values()||[])].filter(hasMapValue);
}

export function mapFeatureFill(code,values,color){
 const value=values?.get(code);
 return hasMapValue(value)?color(value):MAP_NO_DATA_FILL;
}
