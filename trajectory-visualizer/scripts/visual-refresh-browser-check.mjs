import {chromium,expect} from '@playwright/test';

const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1550,height:1100},reducedMotion:'reduce'});
page.setDefaultTimeout(30000);
const errors=[],geometryRequests=[],indicatorRequests=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('request',request=>{if(request.url().endsWith('/api/trajectory/TRAJ1/geometry'))geometryRequests.push(request.postDataJSON());});
page.on('request',request=>{if(request.url().endsWith('/api/trajectory/TRAJ1/indicator-view'))indicatorRequests.push(request.postDataJSON());});
const add=async type=>{await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:`${type} visualization`}).click();const id=await page.locator('#visual-gallery .visual-instance').last().getAttribute('data-visual-id');return page.locator(`#visual-gallery .visual-instance[data-visual-id="${id}"]`);};
const state=async index=>{await page.locator('#state-axis input[type=range]').fill(String(index));await expect(page.locator('.temporal-current')).toHaveText(String(2018+index));};
try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:60000});
 const ranking=await add('Ranking');await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I3');await page.getByLabel('View spatial granularity').selectOption('commune');
 const dual=await add('Dual bars');await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I3');await page.getByLabel('Secondary indicator',{exact:true}).selectOption('TRAJ1-I4');await page.getByLabel('View spatial granularity').selectOption('commune');
 const map=await add('Map');await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I3');await page.getByLabel('View spatial granularity').selectOption('commune');
 const rankCanvas=ranking.locator('.visual-canvas'),dualCanvas=dual.locator('.visual-canvas'),mapCanvas=map.locator('.visual-canvas');
 for(const canvas of [rankCanvas,dualCanvas])await expect(canvas.locator('.visual-no-data')).toContainText('No observations in this state.');
 await expect(mapCanvas.locator('path.scope-feature[data-value-state="no-data"]')).toHaveCount(327);
 await state(1);
 await expect(rankCanvas.locator('rect.primary-bar')).toHaveCount(10);
 await expect(dualCanvas.locator('rect.primary-bar')).toHaveCount(10);
 await expect(dualCanvas.locator('rect.secondary-bar')).toHaveCount(10);
 await expect(mapCanvas.locator('svg path.scope-feature').first()).toBeVisible();
 await expect(mapCanvas.locator('.visual-no-data')).toHaveCount(0);
 await expect(map.locator('.visual-caption')).toContainText('2019');
 await page.waitForTimeout(700);
 await mapCanvas.locator('svg').evaluate(svg=>{svg.dataset.testIdentity='persistent-map';});
 const initialGeometryCount=geometryRequests.length;
 await state(0);
 for(const canvas of [rankCanvas,dualCanvas])await expect(canvas.locator('.visual-no-data')).toContainText('No observations in this state.');
 await expect(mapCanvas.locator('path.scope-feature[data-value-state="no-data"]')).toHaveCount(327);
 await state(1);
 await expect(rankCanvas.locator('rect.primary-bar')).toHaveCount(10);
 await expect(dualCanvas.locator('rect.secondary-bar')).toHaveCount(10);
 await expect(mapCanvas.locator('.visual-no-data')).toHaveCount(0);
 await expect(mapCanvas.locator('svg')).toHaveAttribute('data-test-identity','persistent-map');
 expect(geometryRequests.length).toBe(initialGeometryCount);

 // Editing another visual must not touch the map's SVG, viewport or geometry.
 await page.waitForTimeout(700);
 await mapCanvas.locator('svg').evaluate(svg=>svg.dispatchEvent(new WheelEvent('wheel',{deltaY:-450,bubbles:true,cancelable:true,clientX:svg.getBoundingClientRect().left+100,clientY:svg.getBoundingClientRect().top+100})));
 await expect.poll(()=>mapCanvas.locator('svg > g').getAttribute('transform'),{timeout:15000}).not.toBe('translate(0,0) scale(1)');
 const zoomBefore=await mapCanvas.locator('svg > g').getAttribute('transform');
 await mapCanvas.locator('svg').evaluate(svg=>{window.__mapMutations=0;window.__mapObserver=new MutationObserver(records=>window.__mapMutations+=records.length);window.__mapObserver.observe(svg,{attributes:true,childList:true,subtree:true,characterData:true});});
 await ranking.click();
 await page.getByLabel('Primary display name').fill('Ranking alias');
 await page.getByLabel('Top N',{exact:true}).selectOption('5');
 await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I4');
 await page.getByRole('button',{name:'Dual bars visualization'}).click();
 await page.getByLabel('Secondary indicator',{exact:true}).selectOption('TRAJ1-I4');
 await page.getByRole('button',{name:'Ranking visualization'}).click();
 await expect(mapCanvas.locator('svg')).toHaveAttribute('data-test-identity','persistent-map');
 expect(geometryRequests.length).toBe(initialGeometryCount);
 await page.waitForTimeout(500);
 const unrelatedMutations=await page.evaluate(()=>{window.__mapObserver.disconnect();return window.__mapMutations;});
 expect(unrelatedMutations).toBe(0);
 expect(await mapCanvas.locator('svg > g').getAttribute('transform')).toBe(zoomBefore);

 await mapCanvas.locator('path.scope-feature').first().dispatchEvent('click');
 await expect(mapCanvas.locator('path.scope-feature')).toHaveCount(327);
 await expect(mapCanvas.locator('path.scope-feature.spatial-selected')).toHaveCount(1);
 const selectedGeometryCount=geometryRequests.length;
 await ranking.click();await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I3');
 await expect(mapCanvas.locator('path.scope-feature')).toHaveCount(327);
 expect(geometryRequests.length).toBe(selectedGeometryCount);
 await page.locator('#clear-selection').click();
 await expect(mapCanvas.locator('path.scope-feature.spatial-selected')).toHaveCount(0);
 await expect(mapCanvas.locator('path.scope-feature')).toHaveCount(327);

 const gridViewBox=await mapCanvas.locator('svg').getAttribute('viewBox'),beforeResizeGeometry=geometryRequests.length;
 await map.getByRole('button',{name:/Focus visualization/}).click();
 await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','focus');
 await expect.poll(()=>mapCanvas.locator('svg').getAttribute('viewBox')).not.toBe(gridViewBox);
 expect(geometryRequests.length).toBe(beforeResizeGeometry);
 expect(await mapCanvas.locator('svg > g').getAttribute('transform')).toBe(zoomBefore);
 await page.locator('#dynamic-back-grid').click();
 await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','grid');
 await expect.poll(()=>mapCanvas.locator('svg').getAttribute('viewBox')).toBe(gridViewBox);
 expect(geometryRequests.length).toBe(beforeResizeGeometry);
 expect(await mapCanvas.locator('svg > g').getAttribute('transform')).toBe(zoomBefore);
 await map.getByRole('button',{name:/Compare visualization/}).click();
 await ranking.locator('.compare-candidate-action').click();
 await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','compare');
 await expect.poll(()=>mapCanvas.locator('svg').getAttribute('viewBox')).not.toBe(gridViewBox);
 expect(geometryRequests.length).toBe(beforeResizeGeometry);
 expect(await mapCanvas.locator('svg > g').getAttribute('transform')).toBe(zoomBefore);
 await page.locator('#dynamic-back-grid').click();
 await expect.poll(()=>mapCanvas.locator('svg').getAttribute('viewBox')).toBe(gridViewBox);

 // A real State change updates values; geometry remains cached when members match.
 const previousColors=await mapCanvas.locator('path.scope-feature').evaluateAll(paths=>Object.fromEntries(paths.map(path=>[path.__data__.feature.properties.code,path.style.fill])));
 await mapCanvas.locator('path.scope-feature[data-value-state="data"]').first().dispatchEvent('mousemove',{clientX:100,clientY:100});const previousTooltip=await mapCanvas.locator('.map-tooltip').textContent();
 await state(2);await expect(map.locator('.visual-caption')).toContainText('2020',{timeout:30000});
 await expect(mapCanvas.locator('svg')).toHaveAttribute('data-test-identity','persistent-map');
 await expect(mapCanvas.locator('path.scope-feature').first()).toBeVisible();
 await expect.poll(async()=>{await mapCanvas.locator('path.scope-feature[data-value-state="data"]').first().dispatchEvent('mousemove',{clientX:100,clientY:100});return mapCanvas.locator('.map-tooltip').textContent();},{timeout:20000}).not.toBe(previousTooltip);
 await expect.poll(async()=>{const newColors=await mapCanvas.locator('path.scope-feature').evaluateAll(paths=>Object.fromEntries(paths.map(path=>[path.__data__.feature.properties.code,path.style.fill])));return Object.keys(newColors).some(code=>previousColors[code]&&previousColors[code]!==newColors[code]);},{timeout:15000}).toBe(true);

 await map.click();await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I4');
 await expect(map.locator('.visual-instance-heading strong')).toContainText('3emes_garcons');
 await expect.poll(()=>indicatorRequests.some(request=>request.indicatorId==='TRAJ1-I4'&&request.state===2)).toBe(true);
 await page.getByLabel('View spatial granularity').selectOption('departement');
 await expect(map.locator('.visual-caption')).toContainText('DEPARTEMENT',{timeout:30000});
 await expect.poll(()=>geometryRequests.some(request=>request.level==='departement')).toBe(true);
 expect(errors).toEqual([]);
 console.log(JSON.stringify({s1:'no observations',s2:'34 commune observations available for TRAJ1-I3',geometryRequests:geometryRequests.length,mapSvgPreserved:true,stateColorsChanged:true,unrelatedMutations,zoomPreserved:true}));
}finally{await browser.close();}
