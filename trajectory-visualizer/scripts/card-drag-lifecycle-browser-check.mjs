import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:1250},reducedMotion:'reduce',hasTouch:true});
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const errors=[];page.on('pageerror',error=>errors.push(error.message));
let geometryRequests=0,analyticalRequests=0;
page.on('request',request=>{if(request.url().endsWith('/geometry'))geometryRequests++;if(/indicator-view|calculated-indicators|\/geometry/.test(request.url()))analyticalRequests++;});
const card=id=>page.locator(`.visual-instance[data-visual-id="${id}"]`);
const order=()=>page.locator('#dynamic-visual-grid .visual-instance').evaluateAll(nodes=>nodes.filter(node=>!node.hidden).sort((a,b)=>Number(a.style.order)-Number(b.style.order)).map(node=>node.dataset.visualId));
const add=async type=>{await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:`${type} visualization`}).click();return page.locator('#visual-gallery .visual-instance').last().getAttribute('data-visual-id');};
const begin=async id=>{const handle=card(id).getByRole('button',{name:'Move visualization',exact:true});await handle.scrollIntoViewIfNeeded();const box=await handle.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();};
const persisted=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('territorial-trajectory:dashboard:v1:TRAJ1')));
const synthetic=()=>page.locator('#trend-chart .synthetic-summary').evaluateAll(nodes=>nodes.map(node=>node.dataset.indicatorId));
const syntheticKpis=()=>page.locator('#synthetic-kpis .synthetic-kpi').evaluateAll(nodes=>nodes.map(node=>node.dataset.indicatorId));
const expectedSynthetic=p=>[...new Set([...p.kpiVisualizations.map(v=>v.indicatorId),...p.activeVisualizations.flatMap(v=>v.type.startsWith('racingbarv3')?[v.indicatorId,v.secondaryIndicatorId]:[v.indicatorId])].filter(Boolean))];
try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:60000});
 await expect(page.locator('#export-video')).toBeEnabled({timeout:90000});
 const a=await page.locator('.main-visual-instance').getAttribute('data-visual-id'),b=await add('Dual bars'),c=await add('Map'),d=await add('Trend');
 const initial=await persisted(),used=new Set(expectedSynthetic(initial));
 const extra=await page.locator('#primary option').evaluateAll(options=>options.map(option=>option.value).filter(Boolean));
 const different=extra.filter(id=>!used.has(id));
 await card(b).locator('.visual-instance-heading strong').click();await page.locator('#secondary').selectOption(different[0]);
 await card(d).locator('.visual-instance-heading strong').click();await page.locator('#primary').selectOption(different[1]);
 await card(c).locator('.visual-instance-heading strong').click();await page.locator('#view-level').selectOption('commune');
 await expect(card(c).locator('.visual-canvas svg')).toHaveCount(1,{timeout:60000});
 await expect(card(c).locator('path.scope-feature[aria-label="Dax"]')).toBeVisible({timeout:90000});
 await card(c).locator('path.scope-feature[aria-label="Dax"]').click();
 await expect(page.locator('#spatial-selection-label')).toContainText('Dax',{timeout:30000});
 const mapSvg=await card(c).locator('.visual-canvas svg').elementHandle();
 await card(c).locator('.visual-canvas svg').evaluate(svg=>{const box=svg.getBoundingClientRect();svg.dispatchEvent(new WheelEvent('wheel',{deltaY:-200,bubbles:true,cancelable:true,clientX:box.left+box.width/2,clientY:box.top+box.height/2}));});
 await expect.poll(()=>mapSvg.evaluate(svg=>svg.__zoom?.k||1)).toBeGreaterThan(1);
 await page.waitForLoadState('networkidle',{timeout:90000});
 const before=await persisted(),geometryBefore=geometryRequests,mapTransform=await card(c).locator('.visual-canvas svg > g').getAttribute('transform');
 await begin(d);
 const target=await card(b).boundingBox();
 // The visible insertion gap belongs to the grid, not to either card.
 const requestsBefore=analyticalRequests,historyBefore=await page.locator('#dashboard-undo').getAttribute('title');
 await page.mouse.move(target.x-5,target.y+30,{steps:12});
 await expect(page.locator('.card-drag-preview')).toBeVisible();await expect(page.locator('.card-drop-indicator')).toBeVisible();
 expect(analyticalRequests).toBe(requestsBefore);expect(await page.locator('#dashboard-undo').getAttribute('title')).toBe(historyBefore);
 await page.mouse.up();
 await expect.poll(order).toEqual([a,d,b,c]);
 const after=await persisted();expect(after.selectedVisualId).toBe(before.selectedVisualId);
 for(const visual of before.activeVisualizations)expect(after.activeVisualizations.find(v=>v.id===visual.id)).toEqual(visual);
 await expect.poll(synthetic).toEqual(expectedSynthetic(after));await expect.poll(syntheticKpis).toEqual(expectedSynthetic(after));
 expect(geometryRequests).toBe(geometryBefore);expect(await mapSvg.evaluate(node=>node.isConnected)).toBe(true);
 expect(await card(c).locator('.visual-canvas svg > g').getAttribute('transform')).toBe(mapTransform);
 await expect(page.locator('#spatial-selection-label')).toContainText('Dax');
 await page.locator('#dashboard-undo').click();await expect.poll(order).toEqual([a,b,c,d]);
 await page.locator('#dashboard-redo').click();await expect.poll(order).toEqual([a,d,b,c]);

 // Escape cancels even over a valid target and must not create another action.
 await begin(d);const destination=await card(a).boundingBox();await page.mouse.move(destination.x+10,destination.y+30,{steps:8});
 await page.keyboard.press('Escape');await page.mouse.up();await expect.poll(order).toEqual([a,d,b,c]);await expect(page.locator('.card-drag-preview')).toHaveCount(0);
 await page.locator('#dashboard-undo').click();await expect.poll(order).toEqual([a,b,c,d]);await page.locator('#dashboard-redo').click();

 // Touch uses the same pointer controller and one state transaction.
 const touch=await page.context().newCDPSession(page),handle=card(d).getByRole('button',{name:'Move visualization',exact:true});await handle.scrollIntoViewIfNeeded();
 const start=await handle.boundingBox(),end=await card(a).boundingBox();
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start.x+start.width/2,y:start.y+start.height/2}]});
 await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:end.x+12,y:end.y+30}]});
 await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await expect.poll(order).toEqual([d,a,b,c]);await page.locator('#dashboard-undo').click();await expect.poll(order).toEqual([a,d,b,c]);

 const e=await add('Ranking'),f=await add('Ring');await expect.poll(order).toEqual([e,f]);
 const cellBefore=await card(e).boundingBox();await card(e).getByRole('button',{name:'Move visualization',exact:true}).press('ArrowLeft');
 await expect.poll(order).toEqual([a,d,b,e]);const cellAfter=await card(e).boundingBox();expect(Math.abs(cellBefore.height-cellAfter.height)).toBeLessThan(2);
 const saved=await persisted();await page.reload();await expect(page.locator('#export-video')).toBeEnabled({timeout:90000});
 expect((await persisted()).activeVisualizations).toEqual(saved.activeVisualizations);
 expect((await persisted()).kpiVisualizations).toEqual(saved.kpiVisualizations);
 await expect.poll(synthetic).toEqual(expectedSynthetic(saved));await expect.poll(syntheticKpis).toEqual(expectedSynthetic(saved));
 expect(errors).toEqual([]);
 console.log('Card drag lifecycle passed: gutter insertion, no requests/history during movement, exact configs/selection, Map identity/zoom/cache, Synthetic order, Escape, touch, Undo/Redo, cross-page movement, 2x2 sizing and reload restoration.');
}finally{await browser.close();}
