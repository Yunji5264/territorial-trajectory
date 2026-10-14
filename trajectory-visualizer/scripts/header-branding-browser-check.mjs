import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage();
try{
 await page.goto(process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173');
 await expect(page.locator('.masthead .eyebrow')).toHaveText('Visualization');
 await expect(page.locator('.masthead h1')).toHaveText('Territorial Trajectory');
 await expect(page.locator('.masthead .header-right select#trajectory-select')).toHaveCount(1);
 for(const width of [1500,390]){
  await page.setViewportSize({width,height:900});
  const fits=await page.locator('.masthead').evaluate(header=>{
   const title=header.querySelector('h1').getBoundingClientRect();
   const controls=header.querySelector('.header-right').getBoundingClientRect();
   return title.right<=window.innerWidth+1&&controls.right<=window.innerWidth+1&&!(title.bottom>controls.top&&title.top<controls.bottom&&title.right>controls.left);
  });
  if(!fits)throw new Error(`Header overlaps or overflows at ${width}px`);
 }
 console.log('Header branding fits at 1500px and 390px.');
}finally{await browser.close();}
