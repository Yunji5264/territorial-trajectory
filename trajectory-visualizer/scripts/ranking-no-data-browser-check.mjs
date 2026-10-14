import {chromium,expect} from '@playwright/test';

const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'});
const check=expect.configure({timeout:90000}),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const main=page.locator('.main-visual-instance'),mainChart=main.locator('#main-chart');
try{
 await page.goto(base);await check(page.locator('#status')).toContainText('TRAJ1 loaded');
 await main.click();await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I68');
 await check(mainChart.locator('.visual-no-data')).toHaveText('No observations in this state.');
 await check(mainChart.locator('svg')).toHaveCount(0);
 await check(main.locator('#chart-title')).toBeVisible();
 for(const label of ['Focus original visualization','Compare original visualization','Remove original visualization'])await check(main.getByRole('button',{name:label})).toBeVisible();

 await page.locator('#add-visualization-sidebar').click();
 await page.getByRole('button',{name:'Ranking visualization'}).click();
 const ranking=page.locator('#visual-gallery .visual-instance').last();
 await ranking.click();await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I68');
 const canvas=ranking.locator('.visual-canvas');
 await check(canvas.locator('.visual-no-data')).toHaveText('No observations in this state.');
 await check(canvas.locator('svg')).toHaveCount(0);
 await check(ranking.locator('.visual-instance-heading')).toBeVisible();

 await page.locator('#state-axis input[type=range]').fill('1');
 await check(mainChart.locator('rect.bar').first()).toBeVisible();
 await check(canvas.locator('rect.primary-bar').first()).toBeVisible();
 await check(mainChart.locator('.visual-no-data')).toHaveCount(0);
 await check(canvas.locator('.visual-no-data')).toHaveCount(0);
 await page.locator('#state-axis input[type=range]').fill('0');
 for(const chart of [mainChart,canvas]){
  await check(chart.locator('.visual-no-data')).toHaveText('No observations in this state.');
  await check(chart.locator('svg')).toHaveCount(0);
 }
 expect(errors).toEqual([]);
 await main.screenshot({path:'test-results/ranking-no-data.png'});
 console.log('Real TRAJ1 Ranking no-data browser check passed: 2018 empty, 2019 bars, 2018 empty again in main and added visuals.');
}finally{await browser.close();}
