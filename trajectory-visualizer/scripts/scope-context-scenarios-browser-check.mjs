import {chromium,expect} from '@playwright/test';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SpatialRepository} from '../lib/spatial.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url)),spatial=new SpatialRepository(path.join(root,'ref'));
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173',real=await (await fetch(`${base}/api/trajectory/TRAJ1`)).json();
const definitions={
 region:{level:'region',id:'75',contexts:{country:await spatial.context({spatialScopeLevel:'region',spatialValue:['75']},'country'),region:await spatial.context({spatialScopeLevel:'region',spatialValue:['75']},'region')}},
 commune:{level:'commune',id:'40088',contexts:{country:await spatial.context({spatialScopeLevel:'commune',spatialValue:['40088']},'country'),region:await spatial.context({spatialScopeLevel:'commune',spatialValue:['40088']},'region'),departement:await spatial.context({spatialScopeLevel:'commune',spatialValue:['40088']},'departement'),commune:await spatial.context({spatialScopeLevel:'commune',spatialValue:['40088']},'commune')}}
};
let current=definitions.region;
const fixture=()=>({...real,states:real.states.map(state=>({...state,scope:{...state.scope,spatialScope:{...state.scope.spatialScope,spatialScopeLevel:current.level,spatialValue:[current.id]}}}))});
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'}),errors=[];page.on('pageerror',error=>errors.push(error.message));
await page.route('**/api/trajectory/TRAJ1',route=>route.fulfill({json:fixture()}));
await page.route('**/api/trajectory/TRAJ1/scope-context?*',route=>{const display=new URL(route.request().url()).searchParams.get('display');return route.fulfill({json:current.contexts[display]});});
try{
 await page.goto(base);const map=page.locator('#scope-map'),zoomIn=page.locator('#scope-in'),fit=page.locator('#scope-reset');
 await expect(map).toHaveAttribute('data-actual-scope-level','region',{timeout:90000});await expect(map).toHaveAttribute('data-display-scope-level','country');await expect.poll(()=>map.locator('.scope-layer-regions').count()).toBeGreaterThan(12);await expect(map.locator('.scope-target')).toHaveCount(1);
 await zoomIn.click();await expect(map).toHaveAttribute('data-display-scope-level','region');await map.screenshot({path:'test-results/scope-context-region-scope.png'});await fit.click();await expect(map).toHaveAttribute('data-display-scope-level','country');
 current=definitions.commune;await page.reload();await expect(map).toHaveAttribute('data-actual-scope-level','commune',{timeout:90000});await expect(map).toHaveAttribute('data-display-scope-level','departement');await expect(map.locator('.scope-layer-local')).toHaveCount(327);await expect(map.locator('.scope-target')).toHaveCount(1);
 await zoomIn.click();await expect(map).toHaveAttribute('data-display-scope-level','commune');await map.screenshot({path:'test-results/scope-context-commune-scope.png'});await fit.click();await expect(map).toHaveAttribute('data-display-scope-level','departement');expect(errors).toEqual([]);
 console.log('Scope scenarios passed: region defaults to France and commune defaults to its departement; both descend and Fit restores the required contextual frame.');
}finally{await browser.close();}
