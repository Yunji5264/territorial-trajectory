import test from 'node:test';
import assert from 'node:assert/strict';
import {createDashboardState,DASHBOARD_HISTORY_LIMIT} from '../lib/dashboard-model.mjs';

const trajectory={trajID:'T',states:[
 {scope:{temporalScope:{temporalScopeLevel:'year',timePeriods:[{startTime:'2018'}]}}},
 {scope:{temporalScope:{temporalScopeLevel:'year',timePeriods:[{startTime:'2019'}]}}},
]};
const boardWith=(...configs)=>{const board=createDashboardState();board.load(trajectory);const visuals=configs.map(config=>board.add(config));board.resetHistory();return {board,visuals};};

test('history starts empty and add/undo/redo preserves one stable visual ID',()=>{
 const {board}=boardWith();assert.equal(board.state.history.canUndo,false);assert.equal(board.state.history.canRedo,false);
 const visual=board.add({type:'map',indicatorId:'A',spatialLevel:'commune'});
 assert.deepEqual(board.state.history,{canUndo:true,canRedo:false,undoLabel:'Add visualization',redoLabel:null,undoCount:1,redoCount:0});
 assert.equal(board.undo(),true);assert.equal(board.state.activeVisualizations.length,0);assert.equal(board.state.history.canRedo,true);
 assert.equal(board.redo(),true);assert.equal(board.state.activeVisualizations[0].id,visual.id);
 assert.equal(board.state.activeVisualizations[0].spatialLevel,'commune');
});

test('removal undo restores full configuration, selection and order',()=>{
 const {board,visuals:[first,removed,last]}=boardWith(
  {type:'map',indicatorId:'A'},
  {type:'racingbarv3-2',indicatorId:'B',secondaryIndicatorId:'C',primaryLabelOverride:'Students',secondaryLabelOverride:'Population',spatialLevel:'commune',temporalLevel:'year',spatialAttribute:'code',selectedMembers:['40088'],topN:5,axisMode:'independent'},
  {type:'line',indicatorId:'D'});
 const original=structuredClone(removed);board.selectVisual(removed.id);board.remove(removed.id);
 assert.deepEqual(board.state.activeVisualizations.map(visual=>visual.id),[first.id,last.id]);
 board.undo();assert.deepEqual(board.state.activeVisualizations[1],original);
 assert.deepEqual(board.state.activeVisualizations.map(visual=>visual.id),[first.id,removed.id,last.id]);
 assert.equal(board.state.selectedVisualId,removed.id);
 board.redo();assert.deepEqual(board.state.activeVisualizations.map(visual=>visual.id),[first.id,last.id]);
});

test('type, bindings, aliases, granularity and settings undo in user action order',()=>{
 const {board,visuals:[visual]}=boardWith({type:'racingbarv2-2',indicatorId:'A'});
 board.update(visual.id,{indicatorId:'B',spatialLevel:null,selectedMembers:[]});
 board.update(visual.id,{primaryLabelOverride:'Nombre d’élèves'});
 board.update(visual.id,{type:'map'});
 board.update(visual.id,{spatialLevel:'commune',temporalLevel:'year',spatialAttribute:'code',selectedMembers:['40088'],topN:5,axisMode:'shared'});
 board.undo();assert.equal(board.state.activeVisualizations[0].spatialLevel,null);
 board.undo();assert.equal(board.state.activeVisualizations[0].type,'racingbarv2-2');
 board.undo();assert.equal(board.state.activeVisualizations[0].primaryLabelOverride,'');
 board.undo();assert.equal(board.state.activeVisualizations[0].indicatorId,'A');
 for(let i=0;i<4;i++)board.redo();
 assert.deepEqual([board.state.activeVisualizations[0].type,board.state.activeVisualizations[0].indicatorId,board.state.activeVisualizations[0].primaryLabelOverride,board.state.activeVisualizations[0].spatialLevel],['map','B','Nombre d’élèves','commune']);
});

test('live alias typing commits once; a new edit after Undo clears Redo',()=>{
 const {board,visuals:[visual]}=boardWith({indicatorId:'A'});
 board.beginCoalescedEdit(`${visual.id}:primaryLabelOverride`);
 for(const text of ['N','No','Nom'])board.update(visual.id,{primaryLabelOverride:text},{record:false});
 assert.equal(board.state.history.undoCount,0);board.commitCoalescedEdit();
 assert.equal(board.state.history.undoCount,1);board.undo();assert.equal(board.state.activeVisualizations[0].primaryLabelOverride,'');
 assert.equal(board.state.history.canRedo,true);
 board.update(visual.id,{topN:5});assert.equal(board.state.history.canRedo,false);
 assert.equal(board.redo(),false);
});

test('Focus and completed Compare are actions; unfinished selection and editor focus are transient',()=>{
 const {board,visuals:[a,b,c]}=boardWith({indicatorId:'A'},{indicatorId:'B'},{indicatorId:'C'});
 board.selectVisual(b.id);board.setPage('dynamic',1);board.setState(1);
 assert.equal(board.state.history.undoCount,0);
 board.beginComparison(a.id);assert.equal(board.state.history.undoCount,0);
 board.cancelComparison();assert.equal(board.state.history.undoCount,0);
 board.setLayout('dynamic','focus',[b.id]);assert.equal(board.state.history.undoCount,1);
 board.beginComparison(b.id);board.chooseComparisonPartner(c.id);
 assert.equal(board.state.history.undoCount,2);assert.deepEqual(board.state.dynamicFocusVisualIds,[b.id,c.id]);
 board.undo();assert.equal(board.state.dynamicLayoutMode,'focus');assert.deepEqual(board.state.dynamicFocusVisualIds,[b.id]);
 board.undo();assert.equal(board.state.dynamicLayoutMode,'grid');
 board.redo();board.redo();assert.equal(board.state.dynamicLayoutMode,'compare');assert.deepEqual(board.state.dynamicFocusVisualIds,[b.id,c.id]);
});

test('shared selection undo and redo update the one authoritative filter and derived indicator set',()=>{
 const {board,visuals:[map]}=boardWith({type:'map',indicatorId:'A'});
 board.select('commune','40088');assert.deepEqual(board.state.crossFilters.codes,['40088']);
 board.select('commune','40192');assert.deepEqual(board.state.crossFilters.codes,['40192']);
 board.undo();assert.deepEqual(board.state.crossFilters.codes,['40088']);
 board.undo();assert.deepEqual(board.state.crossFilters,{spatialLevel:null,codes:[]});
 board.redo();board.redo();assert.deepEqual(board.state.crossFilters.codes,['40192']);
 board.update(map.id,{indicatorId:'TEMP-CALC-1'});assert.deepEqual(board.state.dynamicIndicators,['TEMP-CALC-1']);
 board.undo();assert.deepEqual(board.state.dynamicIndicators,['A']);
 board.redo();assert.deepEqual(board.state.dynamicIndicators,['TEMP-CALC-1']);
});

test('KPI edits are history actions, while playback, pagination and auto capability resolution are not',()=>{
 const {board,visuals:[visual]}=boardWith({indicatorId:'A'});
 const kpi=board.addKpi('B');board.update(kpi.id,{indicatorId:'C'});board.removeKpi(kpi.id);
 board.setState(1);board.setPage('dynamic',0);board.selectVisual(visual.id);
 const count=board.state.history.undoCount;board.update(visual.id,{spatialLevel:'departement'},{record:false});
 assert.equal(board.state.history.undoCount,count);
 board.undo();assert.equal(board.state.kpiVisualizations[0].indicatorId,'C');
 board.undo();assert.equal(board.state.kpiVisualizations[0].indicatorId,'B');
 board.undo();assert.equal(board.state.kpiVisualizations.length,0);
 assert.equal(board.state.currentStateIndex,1);
});

test('history is bounded and does not copy trajectory observations into the public status',()=>{
 const {board,visuals:[visual]}=boardWith({indicatorId:'A'});
 for(let i=1;i<=DASHBOARD_HISTORY_LIMIT+15;i++)board.update(visual.id,{topN:10+i});
 assert.equal(board.state.history.undoCount,DASHBOARD_HISTORY_LIMIT);
 assert.equal('currentTrajectory' in board.state.history,false);
 for(let i=0;i<DASHBOARD_HISTORY_LIMIT;i++)assert.equal(board.undo(),true);
 assert.equal(board.undo(),false);
});
