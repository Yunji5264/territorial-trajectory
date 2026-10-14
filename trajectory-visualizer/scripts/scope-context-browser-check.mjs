import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'}),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const scopeRequests=[];
page.on('request',request=>{if(/\/scope(?:-context)?\?/.test(request.url()))scopeRequests.push(request.url());});

try{
 const healthResponse=await page.request.get(`${base}/api/health`);expect(healthResponse.status(),'Restart the server on the tested port: /api/health is missing').toBe(200);expect((await healthResponse.json()).capabilities).toContain('scope-context');
 await page.goto(base,{waitUntil:'domcontentloaded',timeout:30000});await expect(page.locator('#scope-map')).toHaveAttribute('data-display-scope-level','country',{timeout:90000});
 const response=await page.request.get(`${base}/api/trajectory/TRAJ1/scope-context?state=0&display=country`,{timeout:120000});expect(response.ok()).toBeTruthy();const context=await response.json();
 expect(context.layers.find(layer=>layer.id==='regions').features).toHaveLength(21);expect(context.layers.find(layer=>layer.id==='departements').features).toHaveLength(104);expect(context.frame.layer).toBe('regions');expect(context.frame.codes).toHaveLength(21);expect(context.layers.find(layer=>layer.id==='scope').features[0].properties).toMatchObject({code:'40',name:'Landes'});
 const map=page.locator('#scope-map'),zoomIn=page.locator('#scope-in'),zoomOut=page.locator('#scope-out'),fit=page.locator('#scope-reset');
 await expect(map).toHaveAttribute('data-actual-scope-level','departement',{timeout:90000});await expect(map).toHaveAttribute('data-display-scope-level','country');
 await expect.poll(()=>map.locator('.scope-layer-regions').count()).toBeGreaterThan(12);await expect(map.locator('.scope-target')).toHaveCount(1);
 await expect(page.locator('#scope-map-status')).not.toContainText('Context unavailable');
 const bounds=await map.evaluate(node=>{const paths=[...node.querySelectorAll('.scope-layer-regions')],boxes=paths.map(path=>path.getBBox()),target=node.querySelector('.scope-target').getBBox();return {contextWidth:Math.max(...boxes.map(b=>b.x+b.width))-Math.min(...boxes.map(b=>b.x)),targetWidth:target.width,width:node.clientWidth};});
 expect(bounds.contextWidth).toBeGreaterThan(bounds.width*.6);expect(bounds.contextWidth).toBeLessThanOrEqual(bounds.width);expect(bounds.targetWidth).toBeLessThan(bounds.contextWidth*.25);
 await map.screenshot({path:'test-results/scope-context-france.png'});
 expect(await map.locator('.scope-layer-regions').first().evaluate(node=>getComputedStyle(node).fill)).not.toBe(await map.locator('.scope-target').first().evaluate(node=>getComputedStyle(node).fill));
 await expect(zoomOut).toBeDisabled();await expect(zoomIn).toBeEnabled();await expect(fit).toContainText('Fit');
 expect(await zoomOut.innerText()).toBe('−');expect(await zoomIn.innerText()).toBe('+');expect(`${await zoomOut.innerText()} ${await zoomIn.innerText()} ${await fit.innerText()}`).not.toMatch(/Ã|â†|âˆ/);
 const analyticalScope=await map.getAttribute('data-scope-member-ids');
 const firstZoomResponse=page.waitForResponse(response=>{const url=new URL(response.url());return url.pathname==='/api/trajectory/TRAJ1/scope-context'&&url.searchParams.get('state')==='0'&&url.searchParams.get('display')==='region';});
 await zoomIn.click();await expect(map).toHaveAttribute('data-display-scope-level','region',{timeout:90000});await expect(map).toHaveAttribute('data-actual-scope-level','departement');await expect(map).toHaveAttribute('data-scope-member-ids',analyticalScope);await expect(map.locator('.scope-layer-departements')).toHaveCount(12);
 const regionResponse=await firstZoomResponse,regionContext=await regionResponse.json();expect(regionResponse.status()).toBe(200);
 expect(regionContext.displayScopeLevel).toBe('region');expect(regionContext.displayScopeAnchorId).toBe('75');expect(regionContext.actualScopeMemberIds).toEqual(['40']);expect(regionContext.frame).toMatchObject({layer:'regions',codes:['75']});
 await expect(map.locator('.empty-map')).toHaveCount(0);await expect(map.locator('.scope-target')).toHaveCount(1);await expect(page.locator('#scope-map-status')).not.toContainText('unavailable');
 const regionBounds=await map.evaluate(node=>{const region=[...node.querySelectorAll('.scope-layer-regions')].find(path=>path.__data__.feature.properties.code==='75'),target=node.querySelector('.scope-target'),r=region.getBBox(),t=target.getBBox();return {name:region.__data__.feature.properties.name,regionWidth:r.width,targetWidth:t.width,x:r.x,right:r.x+r.width,width:node.clientWidth};});
 expect(regionBounds.name).toBe('Nouvelle-Aquitaine');expect(regionBounds.regionWidth).toBeGreaterThan(regionBounds.targetWidth*1.5);expect(regionBounds.x).toBeGreaterThanOrEqual(0);expect(regionBounds.right).toBeLessThanOrEqual(regionBounds.width);
 console.log(JSON.stringify({firstZoomRequest:regionResponse.url(),status:regionResponse.status(),actualScope:regionContext.actualScopeMemberIds,anchor:regionContext.displayScopeAnchorId,frame:regionContext.frame,departements:regionContext.layers.find(layer=>layer.id==='departements').features.length}));
 await map.screenshot({path:'test-results/scope-context-region.png'});
 await expect(zoomOut).toBeEnabled();await expect(zoomIn).toBeEnabled();
 await zoomIn.click();await expect(map).toHaveAttribute('data-display-scope-level','departement',{timeout:90000});await expect(zoomIn).toBeDisabled();
 await expect(map.locator('.empty-map')).toHaveCount(0);await expect(map.locator('.scope-target')).toHaveCount(1);await expect(map).toHaveAttribute('data-scope-member-ids','40');
 await map.screenshot({path:'test-results/scope-context-departement.png'});
 await zoomOut.click();await expect(map).toHaveAttribute('data-display-scope-level','region',{timeout:90000});
 await zoomOut.click();await expect(map).toHaveAttribute('data-display-scope-level','country',{timeout:90000});await expect(zoomOut).toBeDisabled();
 await zoomIn.click();await expect(map).toHaveAttribute('data-display-scope-level','region',{timeout:90000});
 await zoomIn.click();await expect(map).toHaveAttribute('data-display-scope-level','departement',{timeout:90000});await fit.click();await expect(map).toHaveAttribute('data-display-scope-level','country',{timeout:90000});await expect(zoomOut).toBeDisabled();
 await page.screenshot({path:'test-results/scope-context-map.png',fullPage:true});expect(errors).toEqual([]);expect(scopeRequests.some(url=>url.includes('/scope-context?'))).toBeTruthy();expect(scopeRequests.some(url=>/\/scope\?/.test(url))).toBeFalsy();
 console.log('Scope context checks passed: France → region → departement, reverse zoom, fit, stable analytical scope, neutral context, highlighted target and clean controls.');
}finally{await browser.close();}
