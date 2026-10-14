import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {DataRepository} from '../lib/data.mjs';
import {CalculatedIndicatorService} from '../lib/calculated-service.mjs';

const workspace=fileURLToPath(new URL('../../',import.meta.url));
const root=path.join(workspace,'demo-data');

test('bundled TRAJ1 deployment package is self-contained and preserves analytical behavior',async()=>{
 const repo=new DataRepository(root),catalog=await repo.catalog();
 assert.deepEqual(catalog.map(item=>item.trajID),['TRAJ1']);
 const {payload}=await repo.load('TRAJ1');
 assert.equal(payload.states.length,5);
 assert.deepEqual(payload.states[0].scope.spatialScope.spatialNames,['Landes']);
 const geometry=await repo.mapGeometry('TRAJ1',0,'commune');
 assert.equal(geometry.features.length,327);
 const country=await repo.scopeContext('TRAJ1',0,'country');
 assert.equal(country.layers.find(layer=>layer.id==='regions').features.length,21);
 assert.equal(country.layers.find(layer=>layer.id==='departements').features.length,104);
 const region=await repo.scopeContext('TRAJ1',0,'region');
 assert.equal(region.displayScopeAnchorId,'75');
 assert.equal(region.layers.find(layer=>layer.id==='departements').features.length,12);
 const measure=payload.states[0].metrics.find(item=>item.name==='Population entre 11 et 14');
 const service=new CalculatedIndicatorService(root,repo);
 const evaluated=await service.evaluate('TRAJ1',measure.indicatorID,{state:0,spatialLevel:'commune'});
 assert.ok(evaluated.value>0);assert.equal(evaluated.groups.length,327);
 const sourceMetadata=await fs.stat(path.join(workspace,'analytical','TRAJ1.metadata.json'));
 const deployedMetadata=await fs.stat(path.join(root,'analytical','TRAJ1.metadata.json'));
 assert.ok(deployedMetadata.size<sourceMetadata.size);
});
