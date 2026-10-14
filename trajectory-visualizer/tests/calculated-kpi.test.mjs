import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {CalculatedIndicatorService} from '../lib/calculated-service.mjs';
import {describeKpiChange} from '../lib/kpi-delta.mjs';
import {comparisonKey,metricFromIndicatorView} from '../lib/model.mjs';

test('temporary and persisted calculated indicators evaluate current and preceding states independently',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'trajectory-kpi-measure-'));
 const scope=year=>({spatialScope:{spatialScopeLevel:'departement',spatialValue:['40']},temporalScope:{temporalScopeLevel:'year',timePeriods:[{startTime:String(year),endTime:String(year)}]},themes:['Education']});
 const metadata={trajID:'TRAJ-KPI',type:'natural',states:[
  {stateID:'S1',stateScope:scope(2018),indicatorIds:['A','B']},
  {stateID:'S2',stateScope:scope(2019),indicatorIds:['A','B']},
  {stateID:'S3',stateScope:scope(2020),indicatorIds:['A']},
 ],indicators:[
  {indicatorID:'A',name:'value',sourceCandidateId:'students',formula:'SUM(students[value])'},
  {indicatorID:'B',name:'value',sourceCandidateId:'population',formula:'SUM(population[value])'},
 ],calculatedIndicators:[]};
 const source=(candidateId,table)=>({candidateId,selection:{formula_table_name:table,spatial_granularity:'commune',temporal_granularity:'year'},rows:[{CODGEO:'40001',year:'2018',value:1}]});
 const sources=[source('students','students'),source('population','population')];
 const rows=(year,students,population)=>new Map([
  ['students',{...sources[0],rows:students.map(([CODGEO,value])=>({CODGEO,year:String(year),value}))}],
  ['population',{...sources[1],rows:(population||[]).map(([CODGEO,value])=>({CODGEO,year:String(year),value}))}],
 ]);
 const contexts=[rows(2018,[['40001',10],['40002',90]],[['40001',100],['40002',300]]),rows(2019,[['40001',20],['40002',100]],[['40001',100],['40002',300]]),rows(2020,[['40001',30]],null)];
 await fs.mkdir(path.join(root,'analytical'));await fs.writeFile(path.join(root,'analytical','TRAJ-KPI.metadata.json'),JSON.stringify(metadata));await fs.writeFile(path.join(root,'catalog.json'),JSON.stringify({analytical:{trajectories:[{trajID:'TRAJ-KPI'}]}}));
 const parents=new Map([['commune:40001',new Map([['commune',new Set(['40001'])],['departement',new Set(['40'])]])],['commune:40002',new Map([['commune',new Set(['40002'])],['departement',new Set(['40'])]])]]);
 const repository={loaded:new Map(),spatial:{hierarchy:async()=>parents,names:async()=>new Map([['40','Landes']])},dimensionNames:async()=>new Map([['40','Landes']]),
  async load(id){if(!this.loaded.has(id)){const current=JSON.parse(await fs.readFile(path.join(root,'analytical',`${id}.metadata.json`),'utf8'));this.loaded.set(id,{metadata:current,sources,contexts,payload:{states:[]}});}return this.loaded.get(id);}};
 const service=new CalculatedIndicatorService(root,repository,{python:process.env.TRAJECTORY_PYTHON||path.resolve('..','.test-runtime','python','python.exe')});
 try{
  const definition=await service.create('TRAJ-KPI',{name:'Coverage',formula:'DIVIDE(SUM(students[value]), SUM(population[value]))',sourceIndicatorIds:['A','B'],stateIndex:0});
  assert.equal(definition.persistenceStatus,'temporary');assert.deepEqual(definition.applicableStateIds,['S1','S2']);
  const previous=await service.evaluate('TRAJ-KPI',definition.indicatorID,{state:0,spatialLevel:'departement',temporalLevel:'year'});
  const current=await service.evaluate('TRAJ-KPI',definition.indicatorID,{state:1,spatialLevel:'departement',temporalLevel:'year'});
  assert.equal(previous.value,.25);assert.equal(current.value,.3); // ratio of sums, not mean of commune rates
  // The current state's base metric may already have been warmed by another
  // renderer while the preceding state's base metric is still untouched.
  const base={...definition,evaluationMode:'contextual',aggregation:null,granularity:null};
  const warmed={...base,aggregation:'contextual',granularity:{spatialGranularity:'departement',temporalGranularity:'year'}};
  const spatialScope=scope(2019).spatialScope;
  assert.notEqual(comparisonKey({stateScope:scope(2019)},warmed),comparisonKey({stateScope:scope(2018)},base));
  const currentMetric=metricFromIndicatorView(warmed,current,scope(2019),spatialScope);
  const previousMetric=metricFromIndicatorView(base,previous,scope(2018),spatialScope);
  assert.equal(currentMetric.comparisonKey,previousMetric.comparisonKey);
  const change=describeKpiChange(currentMetric,previousMetric);
  assert.ok(Math.abs(change.absolute-.05)<1e-12);assert.equal(change.value,20);assert.equal(change.direction,'up');
  const selectedPrevious=await service.evaluate('TRAJ-KPI',definition.indicatorID,{state:0,spatialLevel:'commune',temporalLevel:'year',selectedCodes:['40001'],selectionLevel:'commune'});
  const selectedCurrent=await service.evaluate('TRAJ-KPI',definition.indicatorID,{state:1,spatialLevel:'commune',temporalLevel:'year',selectedCodes:['40001'],selectionLevel:'commune'});
  const selectedScope={spatialScopeLevel:'commune',spatialValue:['40001']};
  const selectedChange=describeKpiChange(metricFromIndicatorView(warmed,selectedCurrent,scope(2019),selectedScope),metricFromIndicatorView(base,selectedPrevious,scope(2018),selectedScope));
  assert.equal(selectedPrevious.value,.1);assert.equal(selectedCurrent.value,.2);
  assert.equal(selectedChange.absolute,.1);assert.equal(selectedChange.value,100);
  await assert.rejects(()=>service.evaluate('TRAJ-KPI',definition.indicatorID,{state:2,spatialLevel:'departement',temporalLevel:'year'}),/unavailable/);
  const saved=await service.save('TRAJ-KPI',definition.indicatorID);assert.equal(saved.persistenceStatus,'saved');
  assert.equal((await service.evaluate('TRAJ-KPI',definition.indicatorID,{state:1,spatialLevel:'departement',temporalLevel:'year'})).value,.3);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
