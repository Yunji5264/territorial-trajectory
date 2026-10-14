import test from 'node:test';
import assert from 'node:assert/strict';
import {MAP_NO_DATA_FILL,hasMapValue,mapFeatureFill,numericMapValues} from '../lib/map-color.mjs';

test('map values distinguish zero from missing or non-finite observations',()=>{
 const values=new Map([['zero',0],['positive',4],['null',null],['nan',NaN],['infinite',Infinity]]);
 assert.deepEqual(numericMapValues(values),[0,4]);
 assert.equal(hasMapValue(0),true);
 const color=value=>`data:${value}`;
 assert.equal(mapFeatureFill('zero',values,color),'data:0');
 assert.equal(mapFeatureFill('positive',values,color),'data:4');
 for(const code of ['null','nan','infinite','absent'])assert.equal(mapFeatureFill(code,values,color),MAP_NO_DATA_FILL);
});
