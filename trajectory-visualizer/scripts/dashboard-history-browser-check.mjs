import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'});
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const errors=[];let geometryRequests=0;
page.on('pageerror',error=>errors.push(error.message));
page.on('request',request=>{if(request.url().endsWith('/geometry'))geometryRequests++;});
const add=async type=>{await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:`${type} visualization`}).click();const id=await page.locator('#visual-gallery .visual-instance').last().getAttribute('data-visual-id');return page.locator(`#visual-gallery .visual-instance[data-visual-id="${id}"]`);};
const undo=page.locator('#dashboard-undo'),redo=page.locator('#dashboard-redo'),grid=page.locator('#dynamic-visual-grid');

try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:30000});
 await expect(undo).toBeDisabled({timeout:30000});await expect(redo).toBeDisabled();
 const ranking=await add('Ranking'),rankingId=await ranking.getAttribute('data-visual-id');
 await expect(undo).toBeEnabled();await undo.click();await expect(page.locator(`[data-visual-id="${rankingId}"]`)).toHaveCount(0);
 await redo.click();await expect(page.locator(`[data-visual-id="${rankingId}"].visual-instance`)).toHaveCount(1);
 await ranking.locator('.visual-instance-heading strong').click();
 const originalName=await ranking.locator('.visual-instance-heading strong').textContent();
 const alias=page.locator('#primary-label-override');await alias.fill('Population scolaire');
 await expect(undo).toHaveAttribute('title','Undo: Add visualization');
 await page.locator('#dynamic-workspace-heading').click();
 await expect(undo).toHaveAttribute('title','Undo: Rename indicator');
 await expect(ranking.locator('.visual-instance-heading strong')).toHaveText('Population scolaire');
 const beforeAliasUndoGeometry=geometryRequests;await undo.click();
 await expect(ranking.locator('.visual-instance-heading strong')).toHaveText(originalName);
 expect(geometryRequests).toBe(beforeAliasUndoGeometry);
 await redo.click();await expect(ranking.locator('.visual-instance-heading strong')).toHaveText('Population scolaire');

 const map=await add('Map'),mapId=await map.getAttribute('data-visual-id');
 await page.locator('#view-level').selectOption('commune');
 await expect(map.locator('path.scope-feature').first()).toBeVisible({timeout:60000});
 const daxIndex=await map.locator('path.scope-feature').evaluateAll(nodes=>nodes.findIndex(node=>node.__data__?.feature?.properties?.code==='40088'));
 expect(daxIndex).toBeGreaterThanOrEqual(0);
 const summary=page.locator('#synthetic-kpis');await expect(summary.locator('.synthetic-kpi').first()).toBeVisible({timeout:60000});
 const broadText=await summary.innerText();
 await map.locator('path.scope-feature').nth(daxIndex).click();
 await expect(page.locator('#spatial-selection-label')).toContainText('Dax',{timeout:30000});
 await expect.poll(()=>summary.innerText(),{timeout:60000}).not.toBe(broadText);
 const daxText=await summary.innerText();
 await undo.click();await expect(page.locator('#spatial-selection-context')).toBeHidden();
 await expect.poll(()=>summary.innerText(),{timeout:60000}).toBe(broadText);
 await redo.click();await expect(page.locator('#spatial-selection-label')).toContainText('Dax',{timeout:30000});
 await expect.poll(()=>summary.innerText(),{timeout:60000}).toBe(daxText);

 await map.getByRole('button',{name:/Focus visualization/}).click();await expect(grid).toHaveAttribute('data-layout-mode','focus');
 await map.getByRole('button',{name:/Compare visualization/}).click();await expect(undo).toHaveAttribute('title','Undo: Focus dynamic visualizations');
 await ranking.locator('.visual-instance-heading strong').click();await expect(grid).toHaveAttribute('data-layout-mode','compare');
 await expect(grid.locator('.visual-instance:not([hidden])')).toHaveCount(2);
 await undo.click();await expect(grid).toHaveAttribute('data-layout-mode','focus');await expect(map).toBeVisible();
 await undo.click();await expect(grid).toHaveAttribute('data-layout-mode','grid');
 await redo.click();await redo.click();await expect(grid).toHaveAttribute('data-layout-mode','compare');
 await expect(map).toBeVisible();await expect(ranking).toBeVisible();

 await ranking.getByRole('button',{name:/Remove visualization/}).click();await expect(grid).toHaveAttribute('data-layout-mode','focus');
 await page.locator('body').click({position:{x:5,y:5}});await page.keyboard.press('Control+z');
 await expect(page.locator(`[data-visual-id="${rankingId}"].visual-instance`)).toHaveCount(1);
 await expect(grid).toHaveAttribute('data-layout-mode','compare');
 await page.keyboard.press('Control+y');await expect(page.locator(`[data-visual-id="${rankingId}"].visual-instance`)).toHaveCount(0);
 await expect(redo).toBeDisabled();
 expect(errors).toEqual([]);
 console.log('Dashboard history browser check passed: stable visual IDs, alias coalescing, Dynamic/Synthetic selection restore, Focus/Compare, removal and keyboard shortcuts.');
}finally{await browser.close();}
