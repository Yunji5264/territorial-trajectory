import {chromium,expect as baseExpect} from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
const expect=baseExpect.configure({timeout:60000}),base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true}),page=await browser.newPage({viewport:{width:1500,height:1100},acceptDownloads:true});page.setDefaultTimeout(60000);
try{
 const payload=await (await page.request.get(`${base}/api/trajectory/TRAJ1`)).json();
 // Retain real observations/API contexts, changing only the trajectory controller type.
 await page.route('**/api/trajectory/TRAJ1',route=>route.fulfill({json:{...payload,type:'customized'}}));
 await page.goto(base);await expect(page.locator('#export-video')).toBeEnabled();
 await expect(page.locator('#state-axis button')).toHaveText(['S1','S2','S3','S4','S5']);
 await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:'Map visualization',exact:true}).click();
 const map=page.locator('#visual-gallery .visual-instance').last();await page.getByLabel('View spatial granularity').selectOption('commune');
 await page.getByLabel('Primary display name').fill('School-age population');await page.getByLabel('Primary display name').press('Tab');
 await page.locator('#compare-main-visual').click();await map.locator('.compare-candidate-action').click();await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','compare');
 await page.locator('#state-axis button').nth(2).click();await page.getByLabel('Playback speed').selectOption('2000');
 const history=await page.locator('#dashboard-undo').getAttribute('title');
 const downloadPromise=page.waitForEvent('download',{timeout:240000});await page.locator('#export-video').click();
 const download=await downloadPromise,directory=path.resolve('test-results/video-export');await fs.mkdir(directory,{recursive:true});const file=path.join(directory,'customized-'+download.suggestedFilename());await download.saveAs(file);
 expect((await fs.stat(file)).size).toBeGreaterThan(10000);await expect(page.locator('#state-axis button[aria-current="step"]')).toHaveText('S3');await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','compare');await expect(map.locator('.visual-instance-heading strong')).toHaveText('School-age population');expect(await page.locator('#dashboard-undo').getAttribute('title')).toBe(history);
 console.log(JSON.stringify({customized:true,compare:true,restored:'S3',file}));
 const playback=await browser.newPage({viewport:{width:1500,height:1200}});
 await playback.route('**/verified-customized.webm',async route=>route.fulfill({body:await fs.readFile(file),contentType:'video/webm'}));
 await playback.route('**/video-verification',route=>route.fulfill({contentType:'text/html',body:'<video muted style="width:100%" src="/verified-customized.webm"></video>'}));
 await playback.goto(`${base}/video-verification`);
 await playback.locator('video').evaluate(async video=>{await video.play();await new Promise((resolve,reject)=>{video.onended=resolve;video.onerror=reject;});});
 await playback.locator('video').screenshot({path:path.join(directory,'customized-last-frame.png')});
 console.log(JSON.stringify({customizedPlayable:true,duration:await playback.locator('video').evaluate(video=>video.duration)}));await playback.close();
 // An unsupported browser must fail visibly without moving the dashboard.
 await page.evaluate(()=>{window.MediaRecorder=undefined;});await page.locator('#export-video').click();await expect(page.locator('#video-export-status')).toContainText('MediaRecorder support');await expect(page.locator('#state-axis button[aria-current="step"]')).toHaveText('S3');await expect(page.locator('#export-video')).toBeEnabled();
}finally{await browser.close();}
