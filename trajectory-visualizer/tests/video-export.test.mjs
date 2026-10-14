import test from 'node:test';
import assert from 'node:assert/strict';
import {exportOrderedStates,recorderMimeType,videoFilename} from '../lib/video-export.mjs';
import {RenderCoordinator} from '../lib/render-coordinator.mjs';
import {createDashboardState} from '../lib/dashboard-model.mjs';

test('export traverses only real ordered states, waits for rendering, restores on success/failure/cancel',async()=>{
 for(const states of [[2018,2020,2023],['S1','S2','S3']]){
  const calls=[];await exportOrderedStates({states,apply:async i=>calls.push(states[i]),ready:async()=>calls.push('ready'),record:async()=>calls.push('frame'),restore:async()=>calls.push('restored')});
  assert.deepEqual(calls,states.flatMap(state=>[state,'ready','frame']).concat('restored'));
 }
 let restored=0;await assert.rejects(exportOrderedStates({states:[1],apply:async()=>{throw new Error('evaluation failed');},restore:async()=>restored++}),/evaluation failed/);assert.equal(restored,1);
 const controller=new AbortController();controller.abort();await assert.rejects(exportOrderedStates({states:[1],signal:controller.signal,restore:async()=>restored++}),{name:'AbortError'});assert.equal(restored,2);
});
test('unsupported recorders fail clearly and filenames use stable trajectory ID',()=>{
 assert.throws(()=>recorderMimeType(null),/MediaRecorder/);assert.throws(()=>recorderMimeType({isTypeSupported:()=>false}),/WebM/);
 assert.equal(recorderMimeType({isTypeSupported:type=>type==='video/webm;codecs=vp8'}),'video/webm;codecs=vp8');assert.equal(videoFilename('TRAJ1'),'TRAJ1_dynamic_visualization.webm');
});
test('render readiness includes asynchronous child renders and reports failures',async()=>{
 const renders=new RenderCoordinator();let done=false;
 renders.track(async()=>{await Promise.resolve();renders.track(async()=>{await Promise.resolve();done=true;});});
 await renders.settled();assert.equal(done,true);
 const checkpoint=renders.errors.length;await renders.track(async()=>{throw new Error('failed');}).catch(()=>{});
 await assert.rejects(renders.settled({after:checkpoint}),/failed/);
});
test('export session preserves selection, layout, IDs, ordering and Undo/Redo history',()=>{
 const store=createDashboardState();store.load({trajID:'TRAJ1',states:[{scope:{temporalScope:{temporalValue:['2018']}}},{scope:{temporalScope:{temporalValue:['2021']}}}]});
 const a=store.add({type:'map',indicatorId:'C',spatialLevel:'commune'}),b=store.add({type:'line',indicatorId:'A'});store.addKpi('C');store.select('commune','40088');store.setLayout('dynamic','compare',[a.id,b.id]);store.setState(1);
 const before=structuredClone(store.state),session=store.beginExportSession();store.setState(0);store.update(a.id,{spatialLevel:'departement'});session.restore();store.setState(session.index);
 assert.deepEqual(store.state,before);
});
