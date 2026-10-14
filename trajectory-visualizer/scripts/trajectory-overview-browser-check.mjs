import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const errors=[];page.on('pageerror',error=>errors.push(error.message));
try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:30000});
 const exportButton=page.locator('#synthetic-zone .zone-heading #export');
 await expect(exportButton).toHaveText('Export comparison CSV');
 if(await exportButton.evaluate(button=>button.textContent)!=='Export comparison CSV')throw new Error('Export button contains extra characters');
 const overview=page.locator('#trajectory-overview'),scope=page.locator('#trajectory-scope');
 await expect(overview).toContainText('Trajectory overview');await expect(scope).toBeVisible();
 await expect(page.locator('#trajectory-summary')).toContainText('ORDERED STATES');
 await expect(page.locator('#trajectory-summary')).toContainText('INDICATORS');
 await expect(page.locator('#trajectory-summary')).toContainText('SPATIAL CONTEXTS');
 await expect(page.locator('#trajectory-summary')).toContainText('THEMES');
 await expect(page.locator('#trajectory-scope-spatial')).toHaveText('Landes (40) · DEPARTEMENT');
 await expect(page.locator('#trajectory-scope-temporal')).toHaveText('YEAR · 2018–2022');
 await expect(page.locator('#trajectory-scope-thematic')).toHaveText('Education & Skills, Human Capital');
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});await scope.scrollIntoViewIfNeeded();
  const fits=await scope.evaluate(node=>{
   const box=node.getBoundingClientRect();return box.left>=-1&&box.right<=window.innerWidth+1&&node.scrollWidth<=node.clientWidth+1;
  });
  if(!fits)throw new Error(`Trajectory scope overflows at ${width}px`);
  await scope.screenshot({path:`test-results/trajectory-scope-${width}.png`});
 }
 if(errors.length)throw new Error(errors.join('\n'));
 console.log('Synthetic export and Trajectory scope browser check passed at 1440px and 390px.');
}finally{await browser.close();}
