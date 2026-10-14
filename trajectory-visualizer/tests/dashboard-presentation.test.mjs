import test from 'node:test';
import assert from 'node:assert/strict';
import {createDashboardState} from '../lib/dashboard-model.mjs';
import {readDashboardPresentation,writeDashboardPresentation} from '../lib/dashboard-presentation.mjs';
const trajectory={trajID:'TEST',states:[{scope:{temporalScope:{temporalScopeLevel:'year'}}}]};
const setup=()=>{const board=createDashboardState();board.load(trajectory);return board;};
test('reload restores ordered configurations and stable identity without persisting observations or history',()=>{
 const board=setup(),a=board.add({role:'main',indicatorId:'A'}),b=board.add({type:'map',indicatorId:'B',spatialLevel:'commune',primaryLabelOverride:'Alias',selectedMembers:['40088']}),c=board.add({type:'racingbarv3-2',indicatorId:'C',secondaryIndicatorId:'D'});
 const k1=board.addKpi('A'),k2=board.addKpi('K');board.reorder('dynamic',c.id,b.id);board.reorder('kpi',k2.id,k1.id);board.selectVisual(b.id);
 const values=new Map(),storage={setItem:(key,value)=>values.set(key,value),getItem:key=>values.get(key)};
 assert.equal(writeDashboardPresentation(board.presentation(),storage),true);
 const restored=setup();assert.equal(restored.restorePresentation(readDashboardPresentation('TEST',storage)),true);
 assert.deepEqual(restored.state.activeVisualizations,board.state.activeVisualizations);assert.deepEqual(restored.state.kpiVisualizations,board.state.kpiVisualizations);
 assert.equal(restored.state.selectedVisualId,b.id);assert.deepEqual(restored.state.dynamicIndicators,board.state.dynamicIndicators);assert.equal(restored.state.history.undoCount,0);
 assert.equal('currentTrajectory' in restored.presentation(),false);assert.equal('history' in restored.presentation(),false);
 const added=restored.add({indicatorId:'NEW'});assert.ok(![a.id,b.id,c.id,k1.id,k2.id].includes(added.id));
});
test('missing, corrupted, foreign-trajectory and duplicate identities do not replace the current dashboard',()=>{
 const board=setup();board.add({indicatorId:'A'});const original=board.presentation();
 assert.equal(board.restorePresentation(null),false);assert.equal(board.restorePresentation({...original,trajectoryId:'OTHER'}),false);
 assert.equal(board.restorePresentation({...original,activeVisualizations:[...original.activeVisualizations,...original.activeVisualizations]}),false);
 assert.equal(readDashboardPresentation('TEST',{getItem:()=>'{broken'}),null);
 assert.equal(writeDashboardPresentation(original,{setItem:()=>{throw Error('Storage blocked');}}),false);
 assert.deepEqual(board.presentation(),original);
});
test('global accessible moves reveal the new page and Undo restores both order and page',()=>{
 const board=setup(),visuals=Array.from({length:6},(_,index)=>board.add({indicatorId:`I${index}`}));board.setPage('dynamic',1);board.resetHistory();
 board.move('dynamic',visuals[4].id,-1);assert.equal(board.state.activeVisualizations[3].id,visuals[4].id);assert.equal(board.state.dynamicPage,0);assert.equal(board.state.history.undoCount,1);
 board.undo();assert.equal(board.state.activeVisualizations[4].id,visuals[4].id);assert.equal(board.state.dynamicPage,1);
 board.redo();assert.equal(board.state.dynamicPage,0);
});
