import {chromium,expect as baseExpect} from '@playwright/test';
const expect=baseExpect.configure({timeout:60000});
import fs from 'node:fs/promises';
import path from 'node:path';
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1100},acceptDownloads:true});page.setDefaultTimeout(60000);
const directory=path.resolve('test-results/video-export');await fs.mkdir(directory,{recursive:true});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded');await expect(page.locator('#export-video')).toBeEnabled();
 await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:'Map visualization',exact:true}).click();
 const map=page.locator('#visual-gallery .visual-instance').last();
 await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I3');await page.getByLabel('View spatial granularity').selectOption('commune');
 await expect(map.locator('path.scope-feature')).toHaveCount(327);await expect(map.locator('[data-value-state="no-data"]')).toHaveCount(327);
 await map.locator('path.scope-feature[aria-label="Dax"]').dispatchEvent('click');
 await expect(page.locator('#spatial-selection-label')).toContainText('Dax');
 await page.locator('#state-axis input').fill('3');await expect(page.locator('.temporal-current')).toHaveText('2021');
 await expect(page.locator('#kpis')).not.toHaveAttribute('aria-busy','true');
 await page.getByLabel('Playback speed').selectOption('2000');
 const selected=await map.getAttribute('data-visual-id'),history=await page.locator('#dashboard-undo').getAttribute('title');
 const geometryRequests=[];page.on('request',request=>{if(request.url().endsWith('/geometry'))geometryRequests.push(request.url());});
 await page.locator('#dynamic-zone').screenshot({path:path.join(directory,'dashboard-before.png')});
 const downloaded=page.waitForEvent('download',{timeout:240000});
 await page.locator('#export-video').click();await expect(page.locator('#export-video')).toBeDisabled();await page.locator('#export-video').dispatchEvent('click');
 const seen=new Set();const observing=setInterval(async()=>{const index=await page.locator('#dynamic-zone').getAttribute('data-export-state').catch(()=>null);if(index!=null)seen.add(Number(index));},200);
 let download;try{download=await Promise.race([downloaded,(async()=>{await page.locator('#video-export-status[data-error="true"]').waitFor({timeout:240000});throw new Error(await page.locator('#video-export-status').textContent());})()]);}finally{clearInterval(observing);}
 expect(download.suggestedFilename()).toBe('TRAJ1_dynamic_visualization.webm');const file=path.join(directory,download.suggestedFilename());await download.saveAs(file);
 const stat=await fs.stat(file);expect(stat.size).toBeGreaterThan(10000);
 await expect(page.locator('.temporal-current')).toHaveText('2021');await expect(page.locator('#spatial-selection-label')).toContainText('Dax');
 await expect(map).toHaveAttribute('aria-selected','true');expect(await map.getAttribute('data-visual-id')).toBe(selected);expect(await page.locator('#dashboard-undo').getAttribute('title')).toBe(history);
 await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','grid');expect(geometryRequests.length).toBe(0);expect([...seen].sort()).toEqual([0,1,2,3,4]);
 const report=JSON.parse(await page.locator('#dynamic-zone').getAttribute('data-export-result'));console.log(JSON.stringify({...report,path:file,restored:true,geometryRequests:geometryRequests.length}));
 const playback=await browser.newPage({viewport:{width:1500,height:1200}});
 await playback.route('**/verified-export.webm',async route=>route.fulfill({body:await fs.readFile(file),contentType:'video/webm'}));
 await playback.route('**/video-verification',route=>route.fulfill({contentType:'text/html',body:'<video controls muted style="width:100%;height:auto" src="/verified-export.webm"></video>'}));
 await playback.goto(`${base}/video-verification`);
 await playback.locator('video').evaluate(async video=>{await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=reject;if(video.readyState>=2)resolve();});await video.play();});
 await expect.poll(()=>playback.locator('video').evaluate(video=>video.currentTime)).toBeGreaterThan(.3);
 await playback.locator('video').evaluate(video=>video.pause());
 await playback.locator('video').screenshot({path:path.join(directory,'video-first-frame.png')});
 const pixels=await playback.locator('video').evaluate(video=>{const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;const context=canvas.getContext('2d');context.drawImage(video,0,0);const data=context.getImageData(0,0,canvas.width,canvas.height).data;let dark=0,gray=0,blue=0;for(let i=0;i<data.length;i+=4){if(data[i]<100&&data[i+1]<130&&data[i+2]<140)dark++;if(Math.abs(data[i]-217)<10&&Math.abs(data[i+1]-222)<10&&Math.abs(data[i+2]-226)<10)gray++;if(data[i+2]>data[i]+15&&data[i+1]>data[i]+5)blue++;}return {width:canvas.width,height:canvas.height,dark,gray,blue};});
 expect(pixels.dark).toBeGreaterThan(300);expect(pixels.gray).toBeGreaterThan(100);console.log(JSON.stringify({playable:true,pixels}));
 // Decode real mid/end frames too: a download alone is not evidence of a valid movie.
 for(const [name,time] of [['middle',4.8],['end',8.8]]){
  await playback.locator('video').evaluate(async(video,time)=>{await new Promise(resolve=>{video.onseeked=resolve;video.currentTime=time;});},time);
  await playback.locator('video').evaluate(video=>{video.controls=false;});
  await playback.locator('video').screenshot({path:path.join(directory,`video-${name}-frame.png`)});
 }
 await playback.locator('video').evaluate(async video=>{await video.play();await new Promise(resolve=>{video.onended=resolve;if(video.ended)resolve();});});
 await playback.locator('video').screenshot({path:path.join(directory,'video-last-frame.png')});
 console.log(JSON.stringify({decodedDuration:await playback.locator('video').evaluate(video=>video.duration),playedToEnd:true}));
 await playback.close();
 await map.getByRole('button',{name:/Focus visualization/}).click();
 await page.locator('#export-video').click();await expect(page.locator('#cancel-video-export')).toBeVisible();await page.locator('#cancel-video-export').click();
 await expect(page.locator('#export-video')).toBeEnabled();await expect(page.locator('#video-export-status')).toHaveText('Video export cancelled.');await expect(page.locator('.temporal-current')).toHaveText('2021');await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','focus');await expect(page.locator('#spatial-selection-label')).toContainText('Dax');
 console.log('Cancel restored the original temporal state, Dax selection and Focus layout.');
 expect(errors).toEqual([]);
}finally{await browser.close();}
