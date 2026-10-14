import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'});
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const errors=[];page.on('pageerror',error=>errors.push(error.message));

const inspect=async(canvas,legacy=false)=>canvas.evaluate((node,legacy)=>{
 const box=element=>{const rect=element.getBoundingClientRect();return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,centerY:(rect.top+rect.bottom)/2,height:rect.height};};
 const geometry=element=>Object.fromEntries(['x','y','width','height'].map(name=>[name,element.getAttribute(name)]));
 const key=element=>legacy?element.__data__.category:element.__data__.code;
 const primary=new Map([...node.querySelectorAll(legacy?'rect.bar1':'rect.primary-bar')].map(element=>[key(element),element]));
 const secondary=new Map([...node.querySelectorAll(legacy?'rect.bar2':'rect.secondary-bar')].map(element=>[key(element),element]));
 const labels=[...node.querySelectorAll(legacy?'text.cat-label':'text.category')];
 const rows=labels.map(label=>{const id=key(label),first=primary.get(id),second=secondary.get(id);
  return {id,name:label.textContent,label:box(label),labelY:label.getAttribute('y'),first:first&&box(first),firstGeometry:first&&geometry(first),second:second&&box(second),secondGeometry:second&&geometry(second)};});
 const axis=node.querySelector(legacy?'.axis-top .domain':'.value-axis .domain');
 return {container:box(node),axis:axis&&box(axis),axisCount:node.querySelectorAll(legacy?'g.axis-top':'g.value-axis').length,
  extraAxes:node.querySelectorAll(legacy?'g.axis-bot,.secondary-value-axis':'g.secondary-value-axis').length,rows};
},legacy);

const assertAligned=snapshot=>{
 expect(snapshot.axisCount).toBe(1);expect(snapshot.extraAxes).toBe(0);expect(snapshot.rows.length).toBeGreaterThan(1);
 const pairGaps=[];
 for(const row of snapshot.rows){
  expect(row.label.left).toBeGreaterThanOrEqual(snapshot.container.left+0.5);
  expect(row.first||row.second).toBeTruthy();
  const bar=row.first||row.second;
  expect(row.label.right).toBeLessThanOrEqual(bar.left-3);
  const center=row.first&&row.second?(row.first.centerY+row.second.centerY)/2:bar.centerY;
  expect(Math.abs(row.label.centerY-center)).toBeLessThan(0.6);
  if(row.first&&row.second){
   pairGaps.push(row.second.top-row.first.bottom);
   expect(Math.abs(row.first.left-row.second.left)).toBeLessThan(0.6);
   expect(Math.abs(row.first.height-row.second.height)).toBeLessThan(0.5);
  }
  expect(bar.height).toBeLessThanOrEqual(18.5);
 }
 expect(Math.max(...pairGaps)-Math.min(...pairGaps)).toBeLessThan(0.5);
 const firstBar=Math.min(...snapshot.rows.flatMap(row=>[row.first?.top,row.second?.top].filter(Number.isFinite)));
 expect(firstBar-snapshot.axis.bottom).toBeGreaterThanOrEqual(-1);
 expect(firstBar-snapshot.axis.bottom).toBeLessThanOrEqual(12);
};

const geometry=snapshot=>snapshot.rows.map(row=>({id:row.id,labelY:row.labelY,first:row.firstGeometry,second:row.secondGeometry}));

try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:30000});
 await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:'Dual bars visualization'}).click();
 const card=page.locator('#visual-gallery .visual-instance').last(),canvas=card.locator('.visual-canvas');
 await page.locator('#secondary').selectOption({label:'NB'});
 await page.locator('#view-level').selectOption('commune');
 await expect(canvas.locator('rect.primary-bar')).toHaveCount(10,{timeout:60000});
 await expect(canvas.locator('rect.secondary-bar')).toHaveCount(10);
 const before=await inspect(canvas);assertAligned(before);
 expect(before.rows.some(row=>row.name==='Mont-de-Marsan')).toBe(true);
 expect(before.rows.some(row=>row.name==='Dax')).toBe(true);
 expect(before.rows.some(row=>row.name==='Saint-Paul-lès-Dax')).toBe(true);
 await canvas.locator('rect.primary-bar').first().click();
 await expect(canvas.locator('rect.primary-bar.spatial-selected')).toHaveCount(1);
 await expect(canvas.locator('rect.primary-bar.spatial-muted')).toHaveCount(9);
 const selected=await inspect(canvas);assertAligned(selected);expect(geometry(selected)).toEqual(geometry(before));
 await page.locator('#clear-selection').click();
 await expect(canvas.locator('rect.primary-bar.spatial-selected,rect.primary-bar.spatial-muted')).toHaveCount(0);
 const cleared=await inspect(canvas);assertAligned(cleared);expect(geometry(cleared)).toEqual(geometry(before));
 await card.getByRole('button',{name:/Focus visualization/}).click();await page.waitForTimeout(500);assertAligned(await inspect(canvas));
 await page.locator('#dynamic-back-grid').click();
 await page.locator('.main-visual-instance').getByRole('button',{name:'Compare original visualization'}).click();
 await card.locator('.visual-instance-heading strong').click();
 await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','compare');await page.waitForTimeout(500);assertAligned(await inspect(canvas));
 await page.locator('#dynamic-back-grid').click();
 await page.locator('.main-visual-instance #chart-title').click();await page.getByRole('button',{name:'Dual bars visualization'}).click();
 await page.locator('#secondary').selectOption({label:'NB'});await page.locator('#view-level').selectOption('commune');
 const original=page.locator('#main-chart');await expect(original.locator('rect.bar1')).toHaveCount(10,{timeout:60000});
 await expect(original.locator('rect.bar2')).toHaveCount(10);const originalBefore=await inspect(original,true);assertAligned(originalBefore);
 await original.locator('rect.bar1').first().click();await expect(page.locator('#selection-summary')).toContainText('1 spatial units selected');
 await page.waitForTimeout(250);const originalSelected=await inspect(original,true);assertAligned(originalSelected);expect(geometry(originalSelected)).toEqual(geometry(originalBefore));
 await page.locator('#clear-selection').click();await page.waitForTimeout(250);
 const originalCleared=await inspect(original,true);assertAligned(originalCleared);expect(geometry(originalCleared)).toEqual(geometry(originalBefore));
 await page.locator('#state-axis input').fill('1');await expect(page.locator('.temporal-current')).toHaveText('2019');
 await expect(canvas.locator('rect.primary-bar')).toHaveCount(10,{timeout:60000});assertAligned(await inspect(canvas));
 await expect(original.locator('rect.bar1')).toHaveCount(10);assertAligned(await inspect(original,true));
 expect(errors).toEqual([]);
 console.log('Dual alignment passed: real commune labels, paired centers, gutter, one axis, top alignment, selection invariance, Grid/Focus/Compare and playback.');
}finally{await browser.close();}
