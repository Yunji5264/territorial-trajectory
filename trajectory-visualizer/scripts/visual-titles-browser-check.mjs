import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const title=page.locator('#chart-title');
try{
 await page.goto(process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173');
 await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:30000});
 await page.locator('.main-visual-instance').click();
 await page.getByLabel('Primary display name').fill('Population alias');
 await expect(title).toHaveText('Population alias');
 await expect(page.locator('#main-chart text.measure-hdr')).toHaveCount(0);
 await expect(page.locator('#main-chart .x-axis')).toHaveCount(1);
 for(const kind of ['Dual bars','Ring','Map','Trend','Ranking']){
  await page.getByRole('button',{name:`${kind} visualization`}).click();
  await expect(title).toHaveText(kind==='Dual bars'?/Population alias \/ .+/: 'Population alias');
  await expect(page.locator('#chart-subtitle')).not.toBeEmpty();
  if(kind==='Dual bars'){
   await expect(page.locator('#main-chart .axis-top')).toHaveCount(1);
   await expect(page.locator('#main-chart .axis-bot,#main-chart .hdr1,#main-chart .hdr2')).toHaveCount(0);
  }
 }
 await page.locator('#add-visualization-sidebar').click();
 await page.getByRole('button',{name:'Dual bars visualization'}).click();
 const dual=page.locator('#visual-gallery .visual-instance').last();
 await page.getByLabel('Primary display name').fill('Primary alias');
 await page.getByLabel('Secondary display name').fill('Secondary alias');
 await expect(dual.locator('.visual-instance-heading strong')).toHaveText('Primary alias / Secondary alias');
 await expect(dual.locator('.visual-canvas .value-axis')).toHaveCount(1,{timeout:60000});
 await expect(dual.locator('.visual-canvas .secondary-value-axis')).toHaveCount(0);
 await page.locator('#add-visualization-sidebar').click();
 await page.getByRole('button',{name:'KPI visualization'}).click();
 await page.getByLabel('Primary display name').fill('Revenue alias');
 await expect(page.locator('#kpis .metric-card.selected-visual .metric-label')).toHaveText('Revenue alias');
 await expect(page.locator('#kpis .metric-card.selected-visual .metric-label')).not.toContainText('KPI');
 expect(errors).toEqual([]);
 console.log('Titles passed: Ranking, Dual, Ring, Map, Trend and KPI; axes remain numeric-only.');
}finally{await browser.close();}
