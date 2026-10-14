import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'});
page.setDefaultTimeout(30000);
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const primaryId='TRAJ1-I2',name='Population entre 11 et 14';
const create=async type=>{
 await page.locator('#add-visualization-sidebar').click();
 await page.getByRole('button',{name:`${type} visualization`}).click();
};
try{
 await page.goto(process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173');
 await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:60000});
 await expect(page.locator('#chart-title')).toHaveText(name);
 await expect(page.getByLabel('Primary indicator',{exact:true})).toHaveValue(primaryId);
 await expect(page.locator('#kpis .metric-card').first()).toHaveAttribute('data-indicator-id',primaryId);
 await expect(page.locator('#primary option[value="TRAJ1-I1"]')).toHaveText('NB');

 // Changing an existing visual must not change the default binding for later visuals.
 await page.locator('.main-visual-instance').click();
 await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I1');
 await expect(page.locator('#chart-title')).toHaveText('NB',{timeout:30000});
 for(const type of ['Ranking','Map','Ring','Trend','Dual bars']){
  await create(type);
  const card=page.locator('#visual-gallery .visual-instance').last();
  await expect(page.getByLabel('Primary indicator',{exact:true})).toHaveValue(primaryId);
  await expect(card.locator('.visual-instance-heading strong')).toContainText(name);
  await expect(page.getByLabel('Primary display name',{exact:true})).toHaveValue('');
  if(type==='Dual bars')await expect(page.getByLabel('Secondary indicator',{exact:true})).toHaveValue('');
  await card.getByRole('button',{name:/Remove visualization/}).click();
 }
 await expect(page.locator('#chart-title')).toHaveText('NB');
 await create('KPI');
 const kpi=page.locator('#kpis .metric-card.selected-visual');
 await expect(kpi).toHaveAttribute('data-indicator-id',primaryId);
 await expect(kpi.locator('.metric-label')).toHaveText(name);
 await expect(page.getByLabel('Primary display name',{exact:true})).toHaveValue('');
 expect(errors).toEqual([]);
 console.log('TRAJ1-I2 defaults passed for initial Ranking/KPI and new Ranking, Map, Ring, Trend, Dual bars and KPI; NB remains selectable.');
}finally{await browser.close();}
