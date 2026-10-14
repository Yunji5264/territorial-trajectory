import {chromium,expect} from '@playwright/test';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:1100},reducedMotion:'reduce'}),errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto(process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173');await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:30000});
 await expect(page.getByRole('complementary',{name:'Visualization tools and data'})).toBeVisible();
 await page.getByRole('button',{name:'Next state',exact:true}).click();
 await page.locator('.main-visual-instance').click();
 await page.getByLabel('Search data fields').fill('nombre_eleves_total');
 await expect(page.locator('.data-field')).toHaveCount(1);
 await page.getByRole('button',{name:'Assign nombre_eleves_total',exact:true}).click();
 await expect(page.locator('#chart-title')).toContainText('nombre_eleves_total');
 await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:'Dual bars visualization'}).click();
 const dual=page.locator('.visual-instance').last();await expect(dual).toHaveClass(/selected-visual/);await expect(page.locator('#secondary').locator('..')).toBeVisible();
 await page.getByLabel('Search data fields').fill('6èmes total');
 await page.locator('.data-field').dragTo(page.locator('.field-well[data-role="secondary"]'));
 await expect(page.getByLabel('Secondary indicator',{exact:true})).toHaveValue('TRAJ1-I62');
 await expect(page.getByLabel('Secondary indicator',{exact:true})).toHaveValue('TRAJ1-I62');await expect(page.getByLabel('Axis mode')).toBeVisible();
 await page.getByLabel('Axis mode').selectOption('independent');await expect(dual.locator('.value-axis')).toHaveCount(1);await expect(dual.locator('.secondary-value-axis')).toHaveCount(0);await expect(dual.locator('.dual-series-legend [data-series=secondary]')).toContainText('own scale');
 await page.getByLabel('Axis mode').selectOption('shared');await expect(dual.locator('.value-axis')).toHaveCount(1);await expect(dual.locator('.secondary-value-axis')).toHaveCount(0);
 await page.getByLabel('Search data fields').fill('');await page.screenshot({path:'test-results/workbench.png',fullPage:true});
 const dualId=await dual.getAttribute('data-visual-id');await page.getByRole('button',{name:'Trend visualization'}).click();await expect(dual).toHaveAttribute('data-visual-id',dualId);await expect(page.getByLabel('Secondary indicator',{exact:true}).locator('..')).toBeHidden();
 // Separate synthetic fixture to reproduce the reported exact maxima in the browser.
 const real=await (await page.request.get(`${process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173'}/api/trajectory/TRAJ1`)).json();
 const fixture={...real,trajID:'TRAJ999',states:real.states.slice(0,3).map((s,i)=>({...s,stateID:`TRAJ999-S${i+1}`,index:i,
  metrics:[{indicatorID:'A',name:'A',value:[980,1002,980][i],aggregation:'sum',granularity:{spatialGranularity:'commune'},groups:[{code:'40088',name:'Dax',level:'commune',value:[980,1002,980][i]}],comparisonKey:'A'},
  {indicatorID:'B',name:'B',value:40,aggregation:'sum',granularity:{spatialGranularity:'commune'},groups:[{code:'40088',name:'Dax',level:'commune',value:40}],comparisonKey:'B'}]}))};
 await page.route('**/api/catalog',r=>r.fulfill({json:{trajectories:[{trajID:'TRAJ999'}]}}));
 await page.route('**/api/trajectory/TRAJ999',r=>r.fulfill({json:fixture}));
 await page.route('**/api/trajectory/TRAJ999/indicator-view',r=>{const request=r.request().postDataJSON(),metric=fixture.states[request.state].metrics.find(item=>item.indicatorID===request.indicatorId);r.fulfill({json:{indicatorID:metric.indicatorID,name:metric.name,value:metric.value,groups:metric.groups,spatialLevel:request.spatialLevel||'commune',availableLevels:['departement','commune']}});});
 await page.route('**/api/trajectory/TRAJ999/scope?*',r=>r.fulfill({json:{type:'FeatureCollection',features:[],missing:[]}}));
 await page.reload();await expect(page.locator('#status')).toContainText('TRAJ999 loaded');
 await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:'Dual bars visualization'}).click();
 const fixtureDual=page.locator('.visual-instance').last();await page.getByLabel('Secondary indicator',{exact:true}).selectOption('B');
 await expect(fixtureDual.locator('.visual-canvas')).toHaveAttribute('data-axis-mode','independent');
 await expect(fixtureDual.locator('.visual-canvas')).toHaveAttribute('data-axis-max1','1000');
 await page.getByRole('button',{name:'Next state',exact:true}).click();await expect(fixtureDual.locator('.visual-canvas')).toHaveAttribute('data-axis-max1','1050');
 await page.getByRole('button',{name:'Next state',exact:true}).click();await expect(fixtureDual.locator('.visual-canvas')).toHaveAttribute('data-axis-max1','1000');
 await page.getByLabel('Axis mode').selectOption('shared');await expect(fixtureDual.locator('.visual-canvas')).toHaveAttribute('data-axis-max2','1000');
 expect(errors).toEqual([]);console.log('Workbench passed: field search/click/drop, visual selection, synthetic target, and per-visual automatic/manual axes with 1000 → 1050 → 1000.');
}finally{await browser.close();}
