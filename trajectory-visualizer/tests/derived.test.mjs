import test from 'node:test';
import assert from 'node:assert/strict';
import {derivedGroups,storedDerivedGroups} from '../lib/derived.mjs';

const fieldFor=(s,rows,level)=>({commune:'CODGEO',departement:'DEP'}[level] in (rows[0]||{})?{commune:'CODGEO',departement:'DEP'}[level]:null);
const source=(id,rows,level='commune')=>({candidateId:id,rows,selection:{formula_table_name:id,spatial_granularity:level}});
test('legacy derived rates compute each commune, preserving missing sources',()=>{
 const sources=new Map([['a',source('a',[{CODGEO:'40001',value:5},{CODGEO:'40002',value:20}])],['b',source('b',[{CODGEO:'40001',value:10},{CODGEO:'40002',value:100},{CODGEO:'40003',value:20}])]]);
 const result=derivedGroups({formula:'DIVIDE(SUM(a[value]), SUM(b[value]), 0)'},sources,fieldFor,new Map());
 assert.equal(result.level,'commune');assert.deepEqual(result.groups.map(g=>g.value),[.5,.2]);assert.match(result.warning,/1 spatial units/);
});
test('mixed source grains aggregate at the common department',()=>{
 const sources=new Map([['a',source('a',[{CODGEO:'40001',value:4},{CODGEO:'40002',value:6}])],['b',source('b',[{DEP:'40',value:20}],'departement')]]);
 const result=derivedGroups({formula:'DIVIDE(SUM(a[value]), SUM(b[value]))'},sources,fieldFor,new Map());
 assert.equal(result.level,'departement');assert.equal(result.groups.length,1);assert.equal(result.groups[0].value,.5);
});
test('stored derived cells preserve leading zeros; repeated periods cannot be summed',()=>{
 const row={spatial_value:'01001',spatial_level:'commune',indicator_value:.5,temporal_value:'2020'};
 assert.equal(storedDerivedGroups([row],new Map())[0].code,'01001');
 assert.equal(storedDerivedGroups([row,{...row,temporal_value:'2021'}],new Map()),null);
 assert.deepEqual(storedDerivedGroups([{...row,indicator_value:null}],new Map()),[]);
});
