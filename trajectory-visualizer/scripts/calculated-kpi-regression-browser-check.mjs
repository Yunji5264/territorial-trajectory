import {chromium,expect} from '@playwright/test';

const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:1100},reducedMotion:'reduce'});
page.setDefaultTimeout(120000);
const check=expect.configure({timeout:120000});
const errors=[],evaluations=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('request',request=>{
 if(request.url().includes('/calculated-indicators/TRAJ1-I2/evaluate'))evaluations.push(request.postDataJSON());
});
const kpi=page.locator('#kpis .metric-card[data-indicator-id="TRAJ1-I2"]');
const year=async(index,expectedValue,expectedDelta)=>{
 await page.locator('#state-axis input[type=range]').fill(String(index));
 await check(kpi.locator('.metric-value')).toHaveText(expectedValue);
 await check(kpi.locator('.metric-delta')).toContainText(expectedDelta);
 await check(kpi.locator('.metric-delta')).not.toContainText('No comparable preceding state');
};
try{
 await page.goto(base);
 await check(page.locator('#status')).toContainText('TRAJ1 loaded');
 await year(2,/19[\s\u202f]760/,'+279,9 (+1.4%)');
 await year(3,/19[\s\u202f]983,6/,'+223,6 (+1.1%)');
 await year(1,/19[\s\u202f]480,1/,'+33,9 (+0.2%)');
 await year(2,/19[\s\u202f]760/,'+279,9 (+1.4%)');

 await page.locator('#add-visualization-sidebar').click();
 await page.getByRole('button',{name:'Map visualization'}).click();
 const map=page.locator('#visual-gallery .visual-instance').last();
 await map.click();await page.locator('#view-level').selectOption('commune');
 await check(map.locator('path.scope-feature[aria-label="Dax"]')).toBeVisible();
 await map.locator('path.scope-feature[aria-label="Dax"]').click();
 await check(page.locator('#spatial-selection-label')).toContainText('Dax');
 await check(kpi.locator('.metric-value')).toHaveText(/683,4/);
 await check(kpi.locator('.metric-delta')).toContainText('-19,2 (-2.7%)');
 await check(kpi.locator('.metric-delta')).toHaveAttribute('data-direction','down');
 await year(3,/708,3/,'+24,9 (+3.6%)');
 await page.locator('#spatial-selection-clear').click();
 await check(kpi.locator('.metric-value')).toHaveText(/19[\s\u202f]983,6/);
 await check(kpi.locator('.metric-delta')).toContainText('+223,6 (+1.1%)');
 expect(errors).toEqual([]);
 expect(evaluations.some(request=>request.state===1)).toBe(true);
 expect(evaluations.some(request=>request.state===2)).toBe(true);
 console.log('Calculated KPI regression browser check passed: 2019–2021 playback and Dax spatial selection.');
}finally{await browser.close();}
