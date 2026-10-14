import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const add=async name=>{await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:`${name} visualization`}).click();};
const dimensions=async canvas=>canvas.evaluate(node=>{
 const svg=node.querySelector('svg'),box=node.getBoundingClientRect(),svgBox=svg?.getBoundingClientRect(),viewBox=svg?.viewBox?.baseVal;
 const bars=[...node.querySelectorAll('.primary-bar,.secondary-bar')].map(bar=>({y:Number(bar.getAttribute('y')),height:Number(bar.getAttribute('height'))}));
 return {canvasWidth:box.width,canvasHeight:box.height,svgWidth:svgBox?.width||0,svgHeight:svgBox?.height||0,viewWidth:viewBox?.width||0,viewHeight:viewBox?.height||0,plotWidth:Number(node.dataset.plotWidth),plotHeight:Number(node.dataset.plotHeight),rowStep:Number(node.dataset.rowStep),members:Number(node.dataset.memberCount),barBottom:bars.length?Math.max(...bars.map(bar=>bar.y+bar.height)):0};
});

try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:30000});
 await expect(page.locator('#main-chart')).toHaveAttribute('data-renderer','ranking-bars',{timeout:30000});
 expect(Number(await page.locator('#main-chart rect.bar').first().getAttribute('height'))).toBeLessThanOrEqual(34);

 await add('Dual bars');
 const dualId=await page.locator('#visual-gallery .visual-instance').last().getAttribute('data-visual-id');
 const dual=page.locator(`#visual-gallery .visual-instance[data-visual-id="${dualId}"]`),dualCanvas=dual.locator('.visual-canvas');
 await expect(dualCanvas).toHaveAttribute('data-renderer','dual-bars',{timeout:30000});
 const primaryValue=await page.getByLabel('Primary indicator',{exact:true}).inputValue();
 const secondaryValues=await page.getByLabel('Secondary indicator',{exact:true}).locator('option').evaluateAll(options=>options.map(option=>option.value).filter(Boolean));
 const secondaryValue=secondaryValues.find(value=>value!==primaryValue)||secondaryValues[0];
 if(secondaryValue)await page.getByLabel('Secondary indicator',{exact:true}).selectOption(secondaryValue);
 const spatialValues=await page.getByLabel('Spatial view').locator('option').evaluateAll(options=>options.map(option=>option.value));
 if(spatialValues.includes('commune'))await page.getByLabel('Spatial view').selectOption('commune');
 await expect(dualCanvas.locator('.secondary-bar').first()).toBeVisible({timeout:30000});
 expect(Number(await dualCanvas.locator('.primary-bar').first().getAttribute('height'))).toBeLessThanOrEqual(18);expect(Number(await dualCanvas.locator('.secondary-bar').first().getAttribute('height'))).toBeLessThanOrEqual(18);
 const twoVisuals=await dimensions(dualCanvas);
 expect(Math.abs(twoVisuals.canvasHeight-twoVisuals.svgHeight)).toBeLessThanOrEqual(2);
 expect(Math.abs(twoVisuals.canvasWidth-twoVisuals.svgWidth)).toBeLessThanOrEqual(2);
 expect(twoVisuals.plotHeight).toBeGreaterThan(twoVisuals.canvasHeight*.65);

 await add('Ranking');
 const rankingId=await page.locator('#visual-gallery .visual-instance').last().getAttribute('data-visual-id');
 const ranking=page.locator(`#visual-gallery .visual-instance[data-visual-id="${rankingId}"]`),rankingCanvas=ranking.locator('.visual-canvas');
 await expect(rankingCanvas).toHaveAttribute('data-renderer','ranking-bars',{timeout:30000});
 const gridDual=await dimensions(dualCanvas),gridRanking=await dimensions(rankingCanvas);
 expect(gridDual.canvasHeight).toBeLessThan(twoVisuals.canvasHeight*.7);
 expect(gridDual.plotHeight).toBeLessThan(twoVisuals.plotHeight);
 expect(gridRanking.plotHeight).toBeGreaterThan(gridRanking.canvasHeight*.65);

 await dual.getByRole('button',{name:/Focus visualization/}).click();
 await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','focus');
 const focusDual=await dimensions(dualCanvas);
 expect(focusDual.canvasHeight).toBeGreaterThan(gridDual.canvasHeight*1.6);
 expect(focusDual.plotHeight).toBeGreaterThan(gridDual.plotHeight*1.6);
 expect(Math.abs(focusDual.canvasHeight-focusDual.svgHeight)).toBeLessThanOrEqual(2);

 await page.locator('#dynamic-back-grid').click();await dual.click();await ranking.getByRole('button',{name:/Compare visualization/}).click();
 await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','compare');
 await expect(dual).toBeVisible();await expect(ranking).toBeVisible();
 const compareDual=await dimensions(dualCanvas),compareRanking=await dimensions(rankingCanvas);
 expect(compareDual.canvasHeight).toBeGreaterThan(gridDual.canvasHeight*1.6);
 expect(Math.abs(compareDual.canvasHeight-compareDual.svgHeight)).toBeLessThanOrEqual(2);
 expect(Math.abs(compareRanking.canvasHeight-compareRanking.svgHeight)).toBeLessThanOrEqual(2);

 await dual.click();await page.getByLabel('Top N').selectOption('5');await expect(dualCanvas).toHaveAttribute('data-member-count',/^[1-5]$/);
 const topFive=await dimensions(dualCanvas);
 if(spatialValues.includes('commune')){
  await page.getByLabel('Top N').selectOption('10');
  await expect.poll(async()=>Number(await dualCanvas.getAttribute('data-member-count'))).toBeGreaterThan(topFive.members);
  const topTen=await dimensions(dualCanvas);expect(topTen.rowStep).toBeLessThan(topFive.rowStep);
 }

 const beforeWidth=(await dimensions(dualCanvas)).plotWidth;
 await page.setViewportSize({width:1120,height:900});
 await expect.poll(async()=>Math.round((await dimensions(dualCanvas)).plotWidth)).not.toBe(Math.round(beforeWidth));
 const resized=await dimensions(dualCanvas);expect(Math.abs(resized.canvasHeight-resized.svgHeight)).toBeLessThanOrEqual(2);
 await page.screenshot({path:'test-results/bar-sizing-compare.png',fullPage:true});

 await dualCanvas.locator('.primary-bar').first().click();await expect(dualCanvas.locator('.primary-bar').first()).toBeVisible();
 const captionBefore=await dual.locator('.visual-caption').textContent();await page.getByRole('button',{name:'Next state',exact:true}).click();await expect(dual.locator('.visual-caption')).not.toHaveText(captionBefore||'');
 expect(errors).toEqual([]);
 console.log('Bar sizing checks passed: inner-container measurement, ResizeObserver updates, separate dual/ranking geometry, Grid/Focus/Compare occupancy, Top N, resize, selection and playback.');
}finally{await browser.close();}
