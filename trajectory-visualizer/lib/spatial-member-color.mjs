import {code} from './model.mjs';
import {categoricalColor} from './categorical-colors.mjs';

// Color is a property of the reference member, independent of its current rank,
// indicator, visual instance, and display label.
export function spatialMemberColorKey(level,memberId){
 const normalizedLevel=String(level??'').trim().toLowerCase();
 return `${normalizedLevel}:${code(memberId,normalizedLevel)}`;
}

export function getSpatialMemberColor({level,memberId}){
 return categoricalColor(spatialMemberColorKey(level,memberId));
}
