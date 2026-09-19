import {chromium,expect} from '@playwright/test';
import {SpatialRepository} from '../lib/spatial.mjs';
import {comparisonKey} from '../lib/model.mjs';
import {fileURLToPath} from 'node:url';
const spatial=new SpatialRepository(fileURLToPath(new URL('../../ref',import.meta.url)));
// Explicit synthetic UI fixture; no downloaded metadata or Parquet is changed.
const scopes=[{spatialScopeLevel:'departement',spatialValue:['40']},{spatialScopeLevel:'commune',spatialValue:['40088']},{spatialScopeLevel:'commune',spatialValue:['40192']}];
const maps=await Promise.all(scopes.map(scope=>spatial.scope(scope)));
const states=scopes.map((spatialScope,i)=>{
 const scope={spatialScope,temporalScope:{temporalScopeLevel:'year',timePeriods:[{startTime:String(2020-i),endTime:String(2020-i)}]},themes:[{themeName:i===2?'Health':'Education & Skills'}]};
 const metric={indicatorID:'FIXTURE-I1',name:'Synthetic test indicator',formula:'SUM(test[value])',aggregation:'sum',granularity:{spatialGranularity:'commune',temporalGranularity:'year'},value:100+i*20,groups:[{code:spatialScope.spatialValue[0],name:'Test unit',value:100+i*20,level:spatialScope.spatialScopeLevel}],provenance:'Synthetic UI test fixture'};
 metric.comparisonKey=comparisonKey({stateScope:scope},metric);
 return {stateID:`TRAJ999-S${i+1}`,index:i,label:String(2020-i),scope,metrics:i===1?[]:[metric],warnings:[],themeTree:{name:'Framework',children:[{name:i===2?'Health':'Education & Skills',selected:true,children:[]}]}};
});
const payload={trajID:'TRAJ999',type:'customized',states,warnings:[],source:{metadata:'Synthetic test fixture',data:'Mocked only in browser',catalog:'Fixture'}};
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1100},reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.route('**/api/catalog',r=>r.fulfill({json:{trajectories:[{trajID:'TRAJ999',type:'customized'}]}}));
 await page.route('**/api/trajectory/TRAJ999',r=>r.fulfill({json:payload}));
 await page.route('**/api/trajectory/TRAJ999/scope?*',r=>r.fulfill({json:maps[Number(new URL(r.request().url()).searchParams.get('state'))]}));
 await page.goto(process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173');await expect(page.locator('#axis-label')).toHaveText('State sequence');await expect(page.locator('#temporal-panel')).toBeVisible();
 expect(await page.locator('#state-axis button').allTextContents()).toEqual(['S1','S2','S3']);
 await expect(page.locator('#state-id')).toHaveCount(0);await expect(page.locator('#state-title')).toHaveCount(0);
 await expect(page.locator('#scope-label')).toContainText('Landes');
 const oldPath=await page.locator('#scope-map path').first().getAttribute('d');
 await expect(page.locator('.synthetic-summary[data-indicator-id="FIXTURE-I1"] .series-point')).toHaveCount(2);await expect(page.locator('#state-table tbody tr').nth(1).locator('td').nth(2)).toHaveText('—');
 await page.getByRole('button',{name:'Next state',exact:true}).click();await expect(page.locator('#state-axis button.active')).toHaveText('S2');await expect(page.locator('#scope-label')).toContainText('Dax');
 const newPath=await page.locator('#scope-map path').first().getAttribute('d');expect(newPath).not.toEqual(oldPath);await expect(page.locator('#temporal-value')).toContainText('2019');
 expect(await page.locator('#state-table').innerText()).toContain('Not comparable');
 await page.getByRole('button',{name:'Next state',exact:true}).click();await expect(page.locator('#theme-tree')).toContainText('Health');await expect(page.locator('#theme-tree')).not.toContainText('Education');
 await expect(page.locator('#scope-label')).toContainText('Mont-de-Marsan');await page.screenshot({path:'test-results/customized.png',fullPage:true});
 expect(errors).toEqual([]);console.log('Customized fixture passed: state order, changing spatial extent, temporal sidebar, thematic branch replacement, incomparable states.');
}finally{await browser.close();}
