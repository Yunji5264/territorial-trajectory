import test from 'node:test';
import assert from 'node:assert/strict';
import {expandHierarchy} from '../lib/spatial.mjs';

test('reference hierarchy resolves source departments upward without disaggregating downward',()=>{
 const index=new Map([['commune:40001',new Map([
  ['commune',new Set(['40001'])],['departement',new Set(['40'])],['region',new Set(['75'])],
 ])]]);
 expandHierarchy(index,'departement',['40']);
 assert.deepEqual([...index.get('departement:40').get('region')],['75']);
 assert.equal(index.get('departement:40').has('commune'),false);
 assert.equal(index.has('region:75'),false);
});
