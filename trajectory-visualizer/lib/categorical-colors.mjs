// Identity colors for categorical data. Order and chart instance never enter the key.
export const TABLEAU10=Object.freeze([
 '#4E79A7','#F28E2B','#E15759','#76B7B2','#59A14F',
 '#EDC948','#B07AA1','#FF9DA7','#9C755F','#BAB0AC',
]);

export function categoricalColor(key){
 let hash=2166136261;
 for(const char of String(key)){hash^=char.codePointAt(0);hash=Math.imul(hash,16777619);}
 return TABLEAU10[(hash>>>0)%TABLEAU10.length];
}

export function getCategoryColor(dimensionKey,categoryId){
 return categoricalColor(`category:${String(dimensionKey)}:${String(categoryId)}`);
}
