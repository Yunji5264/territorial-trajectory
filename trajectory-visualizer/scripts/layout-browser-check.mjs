import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const cards=()=>page.locator('#dynamic-visual-grid .visual-instance');
const visibleCards=()=>page.locator('#dynamic-visual-grid .visual-instance:not([hidden])');
const add=async name=>{await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:`${name} visualization`}).click();};

try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:30000});
 await expect(page.locator('.inspector')).toBeVisible();
 await expect(page.locator('.add-visual-row, #new-visual-type, #add-visualization, #add-kpi, #chart-type')).toHaveCount(0);
 await expect(page.locator('#add-visualization-sidebar')).toBeVisible();
 await expect(page.locator('#create-indicator')).toBeVisible();
 await expect(cards().locator('select, input')).toHaveCount(0);
 await expect(page.locator('#kpis .metric-card select')).toHaveCount(0);
 await expect(page.locator('#dynamic-pagination button').first()).toHaveText('←');
 await expect(page.locator('#dynamic-pagination button').last()).toHaveText('→');
 expect(await page.locator('body').innerText()).not.toMatch(/â€¹|â€º/);

 // Without pagination the grid adapts to the total full-visual count.
 await expect(cards()).toHaveCount(1);await expect(page.locator('#dynamic-pagination')).toBeHidden();await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-pagination-active','false');
 const oneBox=await visibleCards().first().boundingBox();
 await add('Map');await expect(cards()).toHaveCount(2);await expect(visibleCards()).toHaveCount(2);await expect(page.locator('#dynamic-pagination')).toBeHidden();
 const twoBoxes=await visibleCards().evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y),width:Math.round(b.width),height:Math.round(b.height)};}));
 expect(new Set(twoBoxes.map(box=>box.x)).size).toBe(2);expect(new Set(twoBoxes.map(box=>box.y)).size).toBe(1);expect(oneBox.width).toBeGreaterThan(twoBoxes[0].width*1.8);expect(Math.abs(oneBox.height-twoBoxes[0].height)).toBeLessThanOrEqual(3);
 await add('Trend');await expect(cards()).toHaveCount(3);await expect(visibleCards()).toHaveCount(3);const threeBoxes=await visibleCards().evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y)};}));expect(new Set(threeBoxes.map(box=>box.x)).size).toBe(2);expect(new Set(threeBoxes.map(box=>box.y)).size).toBe(2);
 await add('Ring');await expect(cards()).toHaveCount(4);await expect(visibleCards()).toHaveCount(4);await expect(page.locator('#dynamic-pagination')).toBeHidden();
 await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-page-capacity','');await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-pagination-active','false');
 const firstPageBoxes=await visibleCards().evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y),width:Math.round(b.width),height:Math.round(b.height)};}));
 expect(new Set(firstPageBoxes.map(box=>box.x)).size).toBe(2);expect(new Set(firstPageBoxes.map(box=>box.y)).size).toBe(2);

 const generated=page.locator('#visual-gallery .visual-instance');
 const map=generated.nth(0),trend=generated.nth(1),ring=generated.nth(2);
 await expect(map.locator('.visual-instance-heading strong')).not.toHaveText('Visualization',{timeout:30000});await expect(trend.locator('.visual-instance-heading strong')).not.toHaveText('Visualization',{timeout:30000});await expect(ring.locator('.visual-instance-heading strong')).not.toHaveText('Visualization',{timeout:30000});
 await map.click();await expect(map).toHaveClass(/selected-visual/);await expect(page.locator('#view-level-label')).toBeVisible();
 const mapId=await map.getAttribute('data-visual-id');
 const levelValues=await page.locator('#view-level option').evaluateAll(options=>options.map(option=>option.value));expect(levelValues.length).toBeGreaterThan(0);
 const chosenLevel=levelValues.includes('commune')?'commune':await page.locator('#view-level').inputValue();
 await page.locator('#view-level').selectOption(chosenLevel);await page.locator('#view-attribute').selectOption('code');
 const indicator=await page.locator('#primary').inputValue(),temporal=await page.locator('#view-time-level').inputValue();

 await page.getByRole('button',{name:'Ranking visualization'}).click();
 await expect(map).toHaveAttribute('data-visual-id',mapId);await expect(cards()).toHaveCount(4);
 await expect(page.locator('#primary')).toHaveValue(indicator);await expect(page.locator('#view-level')).toHaveValue(chosenLevel);await expect(page.locator('#view-attribute')).toHaveValue('code');await expect(page.locator('#view-time-level')).toHaveValue(temporal);
 await page.getByRole('button',{name:'Map visualization'}).click();await expect(map).toHaveAttribute('data-visual-id',mapId);

 await trend.click();await expect(trend).toHaveClass(/selected-visual/);await expect(page.getByRole('button',{name:'Trend visualization'})).toHaveClass(/active/);
 await ring.click();await expect(ring).toHaveClass(/selected-visual/);await expect(page.getByRole('button',{name:'Ring visualization'})).toHaveClass(/active/);
 await expect(cards().locator('select, input')).toHaveCount(0);

 await add('Dual bars');await expect(cards()).toHaveCount(5);await expect(page.locator('#dynamic-pagination span')).toHaveText('2 / 2');await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-pagination-active','true');await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-page-capacity','4');await expect(visibleCards()).toHaveCount(1);
 const fifth=visibleCards().first(),fifthId=await fifth.getAttribute('data-visual-id'),fifthBox=await fifth.boundingBox();expect(fifthId).not.toBe(mapId);
 await expect(fifth).toHaveClass(/selected-visual/);await expect(page.locator('#selected-visual-caption')).toContainText(fifthId);
 await page.getByRole('button',{name:'Previous visualization page'}).click();await expect(visibleCards()).toHaveCount(4);
 const pagedFirstBox=await visibleCards().first().boundingBox();expect(Math.abs(fifthBox.width-pagedFirstBox.width)).toBeLessThanOrEqual(3);expect(Math.abs(fifthBox.height-pagedFirstBox.height)).toBeLessThanOrEqual(3);
 await page.getByRole('button',{name:'Next visualization page'}).click();await page.locator(`.visual-instance[data-visual-id="${fifthId}"] .remove-visual`).click();await expect(cards()).toHaveCount(4);await expect(page.locator('#dynamic-pagination')).toBeHidden();await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-pagination-active','false');
 await add('Dual bars');await expect(cards()).toHaveCount(5);await expect(page.locator('#dynamic-pagination span')).toHaveText('2 / 2');

 // Six visuals keep two normal cells on page 2; eight fill two identical pages; a ninth uses one normal cell on page 3.
 await add('Ranking');await expect(cards()).toHaveCount(6);await expect(page.locator('#dynamic-pagination span')).toHaveText('2 / 2');await expect(visibleCards()).toHaveCount(2);
 const sixthPageBoxes=await visibleCards().evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect()));for(const box of sixthPageBoxes){expect(Math.abs(box.width-pagedFirstBox.width)).toBeLessThanOrEqual(3);expect(Math.abs(box.height-pagedFirstBox.height)).toBeLessThanOrEqual(3);}
 for(const name of ['Map','Trend'])await add(name);
 await expect(cards()).toHaveCount(8);await expect(page.locator('#dynamic-pagination span')).toHaveText('2 / 2');await expect(visibleCards()).toHaveCount(4);
 const secondPageBoxes=await visibleCards().evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect();return {width:Math.round(b.width),height:Math.round(b.height)};}));
 for(const box of secondPageBoxes){expect(Math.abs(box.width-pagedFirstBox.width)).toBeLessThanOrEqual(3);expect(Math.abs(box.height-pagedFirstBox.height)).toBeLessThanOrEqual(3);}
 await add('Ring');await expect(cards()).toHaveCount(9);await expect(page.locator('#dynamic-pagination span')).toHaveText('3 / 3');await expect(visibleCards()).toHaveCount(1);
 const ninthBox=await visibleCards().first().boundingBox();expect(Math.abs(ninthBox.width-pagedFirstBox.width)).toBeLessThanOrEqual(3);expect(Math.abs(ninthBox.height-pagedFirstBox.height)).toBeLessThanOrEqual(3);
 await page.getByRole('button',{name:'Previous visualization page'}).click();await page.getByRole('button',{name:'Previous visualization page'}).click();await expect(page.locator('#dynamic-pagination span')).toHaveText('1 / 3');

 await map.getByRole('button',{name:/Focus visualization/}).click();await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','focus');await expect(visibleCards()).toHaveCount(1);
 await page.locator('#dynamic-back-grid').click();await trend.getByRole('button',{name:/Compare visualization/}).click();await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','compare');
 await page.locator('#dynamic-back-grid').click();

 await add('KPI');await expect(page.locator('#kpis .metric-card')).toHaveCount(4);await expect(page.locator('#kpis .metric-card').last()).toHaveClass(/selected-visual/);await expect(page.locator('#kpis .metric-card select')).toHaveCount(0);
 await expect(page.locator('#primary').locator('..')).toBeVisible();await expect(page.locator('#view-level-label')).toBeHidden();await expect(page.locator('#view-time-level-label')).toBeVisible();

 // Removing visuals leaves pagination at four, enlarges two to a 1x2 row, then one to full workspace; KPI count is irrelevant.
 await page.getByRole('button',{name:'Next visualization page'}).click();await page.getByRole('button',{name:'Next visualization page'}).click();
 for(let index=0;index<5;index++)await visibleCards().locator('.remove-visual').last().click();
 await expect(cards()).toHaveCount(4);await expect(page.locator('#dynamic-pagination')).toBeHidden();await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-pagination-active','false');
 await visibleCards().locator('.remove-visual').last().click();await visibleCards().locator('.remove-visual').last().click();await expect(cards()).toHaveCount(2);await expect(visibleCards()).toHaveCount(2);
 const enlargedTwo=await visibleCards().first().boundingBox();expect(Math.abs(enlargedTwo.width-pagedFirstBox.width)).toBeLessThanOrEqual(3);expect(enlargedTwo.height).toBeGreaterThan(pagedFirstBox.height*1.8);
 await map.click();await expect(page.locator('#primary')).toHaveValue(indicator);await expect(page.locator('#view-attribute')).toHaveValue('code');
 await map.getByRole('button',{name:/Remove visualization/}).click();await expect(cards()).toHaveCount(1);const finalOne=await visibleCards().first().boundingBox();expect(finalOne.width).toBeGreaterThan(enlargedTwo.width*1.8);expect(Math.abs(finalOne.height-enlargedTwo.height)).toBeLessThanOrEqual(3);await expect(page.locator('#kpis .metric-card')).toHaveCount(4);

 expect(errors).toEqual([]);await page.screenshot({path:'test-results/layout-dashboard.png',fullPage:true});
 console.log('Layout checks passed: adaptive 1/2/3/4 visual grids, fixed paginated 2x2 geometry, removal resizing, focus/compare, inspector editing and KPI isolation.');
}finally{await browser.close();}
