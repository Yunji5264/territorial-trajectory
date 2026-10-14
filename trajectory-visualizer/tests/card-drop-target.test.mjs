import test from 'node:test';
import assert from 'node:assert/strict';
import {cardDropTarget} from '../lib/card-drop-target.mjs';
import {createDashboardState} from '../lib/dashboard-model.mjs';

const rect=(id,left,top,width=200,height=150)=>({id,left,top,width,height,right:left+width,bottom:top+height});
const cards=[rect('a',0,0),rect('b',212,0),rect('c',0,162),rect('d',212,162)];
const resolve=(x,y,sourceId='d')=>cardDropTarget({x,y,sourceId,cards,bounds:{left:0,top:0,right:412,bottom:312}});
test('2x2 grid insertion accepts card interiors and horizontal/vertical gutters',()=>{
 assert.deepEqual([resolve(207,30).id,resolve(207,30).after],['b',false]);
 assert.deepEqual([resolve(220,30).id,resolve(220,30).after],['b',false]);
 assert.deepEqual([resolve(300,157).id,resolve(300,157).after],['c',true]);
 assert.equal(resolve(-1,30),null);assert.equal(resolve(100,320),null);
});
test('single-column and KPI row layouts resolve insertion using their actual geometry',()=>{
 const vertical=[rect('a',0,0),rect('b',0,162),rect('c',0,324)];
 const drop=cardDropTarget({x:80,y:30,sourceId:'c',cards:vertical,bounds:{left:0,top:0,right:200,bottom:474}});
 assert.equal(drop.id,'a');assert.equal(drop.after,false);assert.equal(drop.horizontal,false);
 const kpis=[rect('a',0,0,100,80),rect('b',112,0,100,80),rect('c',224,0,100,80)];
 assert.equal(cardDropTarget({x:105,y:20,sourceId:'c',cards:kpis,bounds:{left:0,top:0,right:324,bottom:80}}).id,'b');
});
test('hit testing never commits state; one resolved drop is one reorder history action',()=>{
 const board=createDashboardState();const items=cards.map(card=>board.add({id:card.id,indicatorId:card.id}));board.resetHistory();
 for(let x=410;x>200;x--)resolve(x,30);
 assert.equal(board.state.history.undoCount,0);
 const slot=resolve(207,30);board.reorder('dynamic',items[3].id,slot.id,slot.after);
 assert.deepEqual(board.state.activeVisualizations.map(item=>item.id),['a','d','b','c']);assert.equal(board.state.history.undoCount,1);
 board.undo();assert.deepEqual(board.state.activeVisualizations.map(item=>item.id),['a','b','c','d']);
 board.redo();assert.deepEqual(board.state.activeVisualizations.map(item=>item.id),['a','d','b','c']);
});
