import test from 'node:test';
import assert from 'node:assert/strict';
import {getSpatialMemberColor,spatialMemberColorKey} from '../lib/spatial-member-color.mjs';
import {TABLEAU10,getCategoryColor} from '../lib/categorical-colors.mjs';

const color=(level,memberId)=>getSpatialMemberColor({level,memberId});

test('member colors use canonical level and code, independently of display names and view state',()=>{
 assert.equal(spatialMemberColorKey('COMMUNE','40'),'commune:00040');
 assert.equal(spatialMemberColorKey('commune','00040'),'commune:00040');
 assert.equal(color('COMMUNE','40'),color('commune','00040'));
 const first=['40100','40192','40046'].map(id=>color('commune',id));
 assert.deepEqual(['40046','40100','40192'].map(id=>color('commune',id)),[first[2],first[0],first[1]]);
 for(const id of ['40100','40192','40046'])assert.ok(TABLEAU10.includes(color('commune',id)));
 assert.notEqual(spatialMemberColorKey('commune','40'),spatialMemberColorKey('departement','40'));
});

test('spatial and non-spatial categories use the restored, identity-stable Tableau palette',()=>{
 assert.deepEqual(TABLEAU10,[
  '#4E79A7','#F28E2B','#E15759','#76B7B2','#59A14F',
  '#EDC948','#B07AA1','#FF9DA7','#9C755F','#BAB0AC',
 ]);
 const colors=Array.from({length:120},(_,offset)=>color('commune',String(40000+offset)));
 assert.ok(new Set(colors).size>5);
 assert.ok(colors.every(value=>TABLEAU10.includes(value)));
 assert.deepEqual(colors,Array.from({length:120},(_,offset)=>color('COMMUNE',String(40000+offset))));
 const before=['A','B','C'].map(id=>getCategoryColor('school-level',id));
 assert.deepEqual(['C','A','B'].map(id=>getCategoryColor('school-level',id)),[before[2],before[0],before[1]]);
 assert.ok(before.every(value=>TABLEAU10.includes(value)));
 assert.equal(getCategoryColor('school-level','A'),getCategoryColor('school-level','A'));
});
