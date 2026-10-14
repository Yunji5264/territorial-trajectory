import test from 'node:test';
import assert from 'node:assert/strict';
import {createDashboardState,DYNAMIC_PAGE_SIZE,getDynamicIndicatorIds} from '../lib/dashboard-model.mjs';

const trajectory={trajID:'TEST',states:[{scope:{temporalScope:{temporalScopeLevel:'year'}}}]};
const setup=()=>{const board=createDashboardState();board.load(trajectory);return board;};
const ids=board=>board.state.activeVisualizations.map(item=>item.id);
const kpis=board=>board.state.kpiVisualizations.map(item=>item.id);

test('full visuals move by stable ID, preserve configuration, selection and shared filters, and undo once',()=>{
 const board=setup(),a=board.add({type:'map',indicatorId:'A',spatialLevel:'commune'}),b=board.add({type:'racingbarv3-2',indicatorId:'B',secondaryIndicatorId:'C'}),c=board.add({type:'line',indicatorId:'D'});
 board.selectVisual(c.id);board.select('commune','40088');board.resetHistory();const original=[...board.state.activeVisualizations];
 assert.equal(board.reorder('dynamic',c.id,a.id),true);
 assert.deepEqual(ids(board),[c.id,a.id,b.id]);assert.strictEqual(board.state.activeVisualizations[1],a);assert.deepEqual(board.state.activeVisualizations.map(v=>v.indicatorId),['D','A','B']);
 assert.equal(board.state.selectedVisualId,c.id);assert.deepEqual(board.state.crossFilters.codes,['40088']);assert.equal(board.state.history.undoCount,1);
 assert.deepEqual(board.state.dynamicIndicators,['D','A','B','C']);
 board.undo();assert.deepEqual(ids(board),original.map(v=>v.id));assert.deepEqual(board.state.dynamicIndicators,['A','B','C','D']);
 board.redo();assert.deepEqual(ids(board),[c.id,a.id,b.id]);
 assert.equal(board.reorder('dynamic',c.id,c.id),false);assert.equal(board.state.history.undoCount,1);
});

test('KPI order is separate and controls the first occurrences in Synthetic',()=>{
 const board=setup(),a=board.add({indicatorId:'A'}),b=board.add({indicatorId:'B'}),kA=board.addKpi('K'),kB=board.addKpi('B'),kC=board.addKpi('C');board.resetHistory();
 assert.deepEqual(board.state.dynamicIndicators,['K','B','C','A']);
 assert.equal(board.reorder('kpi',kC.id,kA.id),true);assert.deepEqual(kpis(board),[kC.id,kA.id,kB.id]);assert.deepEqual(ids(board),[a.id,b.id]);
 assert.deepEqual(board.state.dynamicIndicators,['C','K','B','A']);assert.equal(board.state.history.undoLabel,'Reorder KPI cards');
 board.undo();assert.deepEqual(kpis(board),[kA.id,kB.id,kC.id]);assert.deepEqual(board.state.dynamicIndicators,['K','B','C','A']);
});

test('Dual bindings, aliases and calculated IDs deduplicate in first visible occurrence order',()=>{
 const board=setup();board.addKpi('TEMP-CALC');board.add({indicatorId:'A',primaryLabelOverride:'Alias'});
 board.add({type:'racingbarv3-2',indicatorId:'B',secondaryIndicatorId:'TEMP-CALC'});board.add({indicatorId:'A',primaryLabelOverride:'Another alias'});
 assert.deepEqual(board.state.dynamicIndicators,['TEMP-CALC','A','B']);
 assert.deepEqual(getDynamicIndicatorIds([{type:'racingbarv3-2',indicatorId:'X',secondaryIndicatorId:'Y'},{type:'map',indicatorId:'Y'}]),['X','Y']);
});

test('remove and binding changes update derived order without duplicating remaining indicators',()=>{
 const board=setup(),a=board.add({indicatorId:'A'}),b=board.add({indicatorId:'B'}),duplicate=board.add({indicatorId:'A'});board.resetHistory();
 board.remove(a.id);assert.deepEqual(board.state.dynamicIndicators,['B','A']);
 board.update(b.id,{indicatorId:'C'});assert.deepEqual(board.state.dynamicIndicators,['C','A']);
 board.remove(duplicate.id);assert.deepEqual(board.state.dynamicIndicators,['C']);
});

test('pagination slices reordered global list; Focus and Compare cannot reorder',()=>{
 const board=setup(),visuals=Array.from({length:6},(_,index)=>board.add({indicatorId:`I${index}`}));board.resetHistory();
 assert.equal(DYNAMIC_PAGE_SIZE,4);board.reorder('dynamic',visuals[4].id,visuals[1].id);assert.deepEqual(ids(board).slice(0,4),[visuals[0].id,visuals[4].id,visuals[1].id,visuals[2].id]);
 board.setLayout('dynamic','focus',[visuals[0].id]);const before=ids(board);assert.equal(board.reorder('dynamic',visuals[5].id,visuals[0].id),false);assert.deepEqual(ids(board),before);
 board.setLayout('dynamic','compare',[visuals[0].id,visuals[1].id]);assert.equal(board.reorder('dynamic',visuals[5].id,visuals[0].id),false);assert.deepEqual(ids(board),before);
 board.setLayout('dynamic','grid');board.move('dynamic',visuals[5].id,-1);assert.equal(board.state.history.undoLabel,'Reorder visualizations');
});

test('shared spatial selection changes values but never indicator presentation order',()=>{
 const board=setup();board.addKpi('K');board.add({indicatorId:'A'});const before=[...board.state.dynamicIndicators];
 board.select('commune','40088');assert.deepEqual(board.state.dynamicIndicators,before);
});
