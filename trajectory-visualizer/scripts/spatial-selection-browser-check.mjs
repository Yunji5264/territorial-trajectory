import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:1100},reducedMotion:'reduce'});
const errors=[],geometryRequests=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('request',request=>{if(request.url().endsWith('/geometry'))geometryRequests.push(request.url());});
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const add=async type=>{await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:`${type} visualization`}).click();};
const setCommune=async card=>{await card.click();await page.locator('#view-level').selectOption('commune');};

try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:30000});
 await expect(page.locator('.masthead .brandmark')).toHaveCount(0);
 await expect(page.locator('.masthead .local-tag')).toHaveText('Local workspace');
 await expect(page.locator('#trend-chart .synthetic-summary').first()).toBeVisible({timeout:90000});
 const initialKpi=await page.locator('#kpis .metric-card[data-indicator-id="TRAJ1-I2"] .metric-value').first().textContent();
 const synthetic=page.locator('#trend-chart .synthetic-summary[data-indicator-id="TRAJ1-I2"]');
 const syntheticKpi=page.locator('#synthetic-kpis .synthetic-kpi[data-indicator-id="TRAJ1-I2"] .metric-value');
 await expect(syntheticKpi).toHaveAttribute('data-value',/\d/,{timeout:90000});
 const initialSyntheticValue=await syntheticKpi.getAttribute('data-value');

 for(const type of ['Map','Dual bars','Ring','Trend'])await add(type);
 await page.locator('#dynamic-pagination [data-page-direction="previous"]').click();
 const main=page.locator('.main-visual-instance'),map=page.locator('#visual-gallery .visual-instance').nth(0),dual=page.locator('#visual-gallery .visual-instance').nth(1),ring=page.locator('#visual-gallery .visual-instance').nth(2),trend=page.locator('#visual-gallery .visual-instance').nth(3);
 await setCommune(main);await setCommune(map);await dual.click();await page.locator('#secondary').selectOption('TRAJ1-I1');await page.locator('#view-level').selectOption('commune');await setCommune(ring);
 await expect(map.locator('path.scope-feature[aria-label="Dax"]')).toBeVisible({timeout:90000});
 await expect(dual.locator('rect.primary-bar')).toHaveCount(10,{timeout:60000});
 await expect(dual.locator('rect.secondary-bar')).toHaveCount(10,{timeout:60000});
 await expect(ring.locator('path.ring-segment')).toHaveCount(10,{timeout:60000});
 await expect(page.locator('#trend-chart .synthetic-summary[data-indicator-id="TRAJ1-I1"]')).toHaveCount(1,{timeout:90000});
 const initialSyntheticIds=await page.locator('#trend-chart .synthetic-summary').evaluateAll(nodes=>nodes.map(node=>node.dataset.indicatorId));
 const rankingCount=await main.locator('rect.bar').count(),mapSvg=await map.locator('.visual-canvas svg').elementHandle(),mapCount=await map.locator('path.scope-feature').count(),geometryBefore=geometryRequests.length;
 await map.locator('path.scope-feature[aria-label="Dax"]').click();
 await expect(page.locator('#spatial-selection-context')).toBeVisible();
 await expect(page.locator('#spatial-selection-label')).toContainText('Dax',{timeout:15000});
 await expect.poll(()=>page.locator('#kpis .metric-card[data-indicator-id="TRAJ1-I2"] .metric-value').first().textContent(),{timeout:60000}).not.toBe(initialKpi);
 await expect.poll(()=>syntheticKpi.getAttribute('data-value'),{timeout:90000}).not.toBe(initialSyntheticValue);
 await expect(dual.locator('rect.primary-bar.spatial-selected')).toHaveCount(1,{timeout:30000});
 await expect(dual.locator('rect.secondary-bar.spatial-selected')).toHaveCount(1,{timeout:30000});
 await expect(ring.locator('path.ring-segment.spatial-selected')).toHaveCount(1,{timeout:30000});
 await expect(main.locator('rect.bar')).toHaveCount(rankingCount);
 await expect(map.locator('path.scope-feature')).toHaveCount(mapCount);
 expect(await mapSvg.evaluate(node=>node.isConnected)).toBe(true);expect(geometryRequests.length).toBe(geometryBefore);
 expect(new Set(await page.locator('#trend-chart .synthetic-summary').evaluateAll(nodes=>nodes.map(node=>node.dataset.indicatorId)))).toEqual(new Set(initialSyntheticIds));

 await page.locator('#dynamic-pagination [data-page-direction="next"]').click();
 await setCommune(trend);await expect(trend.locator('path')).toHaveCount(3,{timeout:90000});
 const selectedTrend=await trend.locator('path[fill="none"]').last().getAttribute('d');
 await page.locator('#state-axis input').fill('1');await expect(page.locator('#spatial-selection-context')).toBeVisible();
 await expect.poll(()=>synthetic.locator('.playback-marker').getAttribute('data-state-index'),{timeout:30000}).toBe('1');
 await page.locator('#spatial-selection-clear').click();await expect(page.locator('#spatial-selection-context')).toBeHidden();
 await expect.poll(()=>trend.locator('path[fill="none"]').last().getAttribute('d'),{timeout:90000}).not.toBe(selectedTrend);
 await expect.poll(()=>page.locator('#kpis .metric-card[data-indicator-id="TRAJ1-I2"] .metric-value').first().textContent(),{timeout:60000}).not.toBe(initialKpi);
 await page.locator('#dynamic-pagination [data-page-direction="previous"]').click();
 await map.locator('path.scope-feature[aria-label="Mont-de-Marsan"]').click();
 await expect(page.locator('#spatial-selection-label')).toContainText('Mont-de-Marsan',{timeout:15000});
 await page.locator('#spatial-selection-clear').click();
 expect(errors).toEqual([]);
 console.log('Spatial cross-visual browser check passed: map selection, bar/ring highlight, KPI and synthetic recomputation, playback persistence, Trend reset, no map geometry reload.');
}finally{await browser.close();}
