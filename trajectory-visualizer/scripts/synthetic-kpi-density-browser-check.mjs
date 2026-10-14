import {chromium,expect} from '@playwright/test';

const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:1000},reducedMotion:'reduce'});
const check=expect.configure({timeout:90000}),errors=[],analyticalRequests=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('request',request=>{if(/\/indicator-view|\/evaluate/.test(request.url()))analyticalRequests.push(request.url());});
const cards=page.locator('#synthetic-kpis .synthetic-kpi');
const layout=()=>page.locator('#synthetic-kpis').evaluate(host=>{
 const nodes=[...host.querySelectorAll('.synthetic-kpi')],rects=nodes.map(node=>node.getBoundingClientRect());
 return {columns:getComputedStyle(host).gridTemplateColumns.split(' ').length,
  firstRow:rects.filter(rect=>Math.abs(rect.top-rects[0].top)<2).length,
  ids:nodes.map(node=>node.dataset.indicatorId),
  overflow:nodes.some(node=>node.scrollWidth>node.clientWidth+1),
  contentVisible:nodes.every(node=>node.querySelector('.metric-value')?.textContent&&node.querySelector('.metric-delta')?.textContent)};
});
try{
 await page.goto(base);
 await check(page.locator('#status')).toContainText('TRAJ1 loaded');
 await check(cards).toHaveCount(3);
 await check(cards.first().locator('.metric-value')).not.toHaveText('—');
 const originalIds=await cards.evaluateAll(nodes=>nodes.map(node=>node.dataset.indicatorId));
 const originalContents=await cards.allTextContents();
 const desktop=await layout();expect([5,6]).toContain(desktop.columns);
 await page.locator('#synthetic-kpis').evaluate(host=>{
  for(let index=0;index<4;index++){
   const clone=host.firstElementChild.cloneNode(true);
   clone.dataset.indicatorId=`layout-example-${index+1}`;
   const title=clone.querySelector('.metric-label');title.textContent=`Long calculated indicator title for layout example ${index+1}`;title.title=title.textContent;
   host.append(clone);
  }
 });
 const expectedIds=[...originalIds,...Array.from({length:4},(_,index)=>`layout-example-${index+1}`)];
 const requestsBefore=analyticalRequests.length;
 for(const [width,columns] of [[1440,6],[1160,5],[940,4],[720,3],[520,2],[360,1]]){
  await page.locator('#synthetic-kpi-area').evaluate((node,value)=>node.style.width=`${value}px`,width);
  const result=await layout();
  expect(result.columns).toBe(columns);expect(result.firstRow).toBe(columns);
  expect(result.ids).toEqual(expectedIds);expect(result.overflow).toBe(false);expect(result.contentVisible).toBe(true);
 }
 expect(analyticalRequests.length).toBe(requestsBefore);
 await page.locator('#synthetic-kpi-area').evaluate(node=>node.style.removeProperty('width'));
 expect((await cards.allTextContents()).slice(0,3)).toEqual(originalContents);
 await page.locator('#synthetic-kpis').evaluate(host=>host.querySelectorAll('[data-indicator-id^="layout-example-"]').forEach(node=>node.remove()));
 expect(await cards.evaluateAll(nodes=>nodes.map(node=>node.dataset.indicatorId))).toEqual(originalIds);
 expect(errors).toEqual([]);
 await page.locator('#synthetic-kpi-area').screenshot({path:'test-results/synthetic-kpi-density.png'});
 console.log(`Synthetic KPI density browser check passed: ${desktop.columns} columns at 1600px viewport; 6/5/4/3/2/1 by container width, stable order/content and no analytical reload.`);
}finally{await browser.close();}
