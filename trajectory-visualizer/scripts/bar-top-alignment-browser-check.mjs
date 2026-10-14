import {chromium,expect} from '@playwright/test';

const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'});
page.setDefaultTimeout(15000);
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const counts=[1,2,25];
const metric=(id,count)=>({indicatorID:id,name:`Indicator ${id}`,value:count*10,
 groups:Array.from({length:count},(_,i)=>({code:String(40001+i),name:`Member ${i+1}`,level:'commune',value:100-i+(id==='B'?10:0)})),
 aggregation:'sum',granularity:{spatialGranularity:'commune',temporalGranularity:'year'},
 availableSpatialLevels:['departement','commune'],availableTemporalLevels:['year'],finestReachableSpatialLevel:'commune',comparisonKey:id});
const check=async(canvas,dual,count,legacy=false)=>{
 const bars=legacy?(dual?'.bar1,.bar2':'rect.bar'):'.primary-bar,.secondary-bar';
 await expect(canvas.locator(bars)).toHaveCount(count*(dual?2:1));
 await expect.poll(()=>canvas.evaluate((node,{bars,dual,legacy,count})=>{
  const rows=[...node.querySelectorAll(bars)].map(bar=>bar.getBoundingClientRect());
  const axis=node.querySelector(legacy?(dual?'.axis-top .domain':'.x-axis .domain'):'.value-axis .domain');
  if(!axis||!rows.length)return {axisFound:false};
  const gap=Math.min(...rows.map(row=>row.top))-axis.getBoundingClientRect().bottom;
  const bottom=Math.max(...rows.map(row=>row.bottom)),box=node.getBoundingClientRect();
  const bounded=rows.every(row=>row.height<=(dual?18:34)+.5);
  return {bounded,gap,heights:rows.map(row=>row.height),nearAxis:gap>=-1&&gap<=12,withinPlot:bottom<=box.bottom+1,emptyBelow:count>2||box.bottom-bottom>gap};
},{bars,dual,legacy,count})).toMatchObject({bounded:true,nearAxis:true,withinPlot:true,emptyBelow:true});
 if(dual)await expect.poll(()=>canvas.evaluate((node,legacy)=>{
  const primary=[...node.querySelectorAll(legacy?'rect.bar1':'rect.primary-bar')],secondary=[...node.querySelectorAll(legacy?'rect.bar2':'rect.secondary-bar')];
  const labels=[...node.querySelectorAll(legacy?'text.cat-label':'text.category')];
  const center=element=>{const rect=element.getBoundingClientRect();return rect.top+rect.height/2;};
  const key=element=>legacy?element.__data__.category:element.__data__.code,secondByKey=new Map(secondary.map(element=>[key(element),element])),labelByKey=new Map(labels.map(element=>[key(element),element]));
  const gaps=primary.map(bar=>{const partner=secondByKey.get(key(bar));return partner?partner.getBoundingClientRect().top-bar.getBoundingClientRect().bottom:null;}).filter(gap=>gap!=null);
  const paired=primary.length===secondary.length&&primary.length===labels.length&&primary.every(bar=>{
   const partner=secondByKey.get(key(bar)),label=labelByKey.get(key(bar));if(!partner||!label)return false;
   const midpoint=(center(bar)+center(partner))/2;
   return Math.abs(center(label)-midpoint)<2&&Math.abs(bar.getBoundingClientRect().height-partner.getBoundingClientRect().height)<1;
  });
  return {axisCount:node.querySelectorAll(legacy?'g.axis-top':'g.value-axis').length,
   extraAxes:node.querySelectorAll(legacy?'g.axis-bot':'g.secondary-value-axis').length,
   paired,constantGap:gaps.every(gap=>Math.abs(gap-gaps[0])<1)};
 },legacy)).toMatchObject({axisCount:1,extraAxes:0,paired:true,constantGap:true});
};
const add=async name=>{await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:`${name} visualization`}).click();return page.locator('#visual-gallery .visual-instance').last();};
try{
 const response=await page.request.get(`${base}/api/trajectory/TRAJ1`);expect(response.ok()).toBe(true);
 const real=await response.json(),fixture={...real,trajID:'TRAJ998',states:real.states.slice(0,3).map((state,index)=>({...state,stateID:`TRAJ998-S${index+1}`,index,label:String(2018+index),metrics:[metric('A',counts[index]),metric('B',counts[index])]}))};
 await page.route('**/api/catalog',route=>route.fulfill({json:{trajectories:[{trajID:'TRAJ998',type:'natural'}]}}));
 await page.route('**/api/trajectory/TRAJ998',route=>route.fulfill({json:fixture}));
 await page.route('**/api/trajectory/TRAJ998/indicator-view',route=>{
  const request=route.request().postDataJSON(),item=fixture.states[request.state].metrics.find(row=>row.indicatorID===request.indicatorId);
  return route.fulfill({json:{...item,spatialLevel:request.spatialLevel||'commune',temporalLevel:'year',availableLevels:['departement','commune'],availableTemporalLevels:['year']}});
 });
 await page.route('**/api/trajectory/TRAJ998/scope-context?*',route=>route.fulfill({json:{type:'ScopeContext',actualScopeLevel:'departement',actualScopeMemberIds:['40'],displayScopeLevel:'country',layers:[],frame:null,missing:[]}}));
 await page.goto(base);await expect(page.locator('#main-chart')).toHaveAttribute('data-renderer','ranking-bars');
 const rankingId=await (await add('Ranking')).getAttribute('data-visual-id');
 const ranking=page.locator(`[data-visual-id="${rankingId}"].visual-instance`),rankingCanvas=ranking.locator('.visual-canvas');
 const dualId=await (await add('Dual bars')).getAttribute('data-visual-id');
 const dual=page.locator(`[data-visual-id="${dualId}"].visual-instance`),dualCanvas=dual.locator('.visual-canvas');
 await page.getByLabel('Secondary indicator',{exact:true}).selectOption('B');
 for(const count of counts){
  // Default Top N is 10: the dense fixture deliberately contains more than that.
  const visible=Math.min(count,10);
  await check(page.locator('#main-chart'),false,visible,true);
  await check(rankingCanvas,false,visible);await check(dualCanvas,true,visible);
  await page.locator('.main-visual-instance').click();await page.getByRole('button',{name:'Dual bars visualization'}).click();
  await page.getByLabel('Secondary indicator',{exact:true}).selectOption('B');await check(page.locator('#main-chart'),true,visible,true);
  if(count===2){await page.locator('#sort-dual').click();await check(page.locator('#main-chart'),true,visible,true);await page.locator('#sort-dual').click();}
  await page.getByRole('button',{name:'Ranking visualization'}).click();
  for(const card of [ranking,dual]){
   await card.getByRole('button',{name:/Focus visualization/}).click();
   await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','focus');
   await check(card.locator('.visual-canvas'),card===dual,visible);
   await page.locator('#dynamic-back-grid').click();
  }
  await ranking.click();await dual.getByRole('button',{name:/Compare visualization/}).click();
  await ranking.locator('.visual-instance-heading strong').click();
  await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','compare');
  await check(rankingCanvas,false,visible);await check(dualCanvas,true,visible);
  await page.screenshot({path:`test-results/bar-top-alignment-${count}.png`,fullPage:true});
  await page.locator('#dynamic-back-grid').click();
  if(count!==counts.at(-1))await page.getByRole('button',{name:'Next state',exact:true}).click();
 }
 expect(errors).toEqual([]);
 console.log('Top alignment passed: ranking/dual, original/additional renderers, 1/2/many rows, bounded thickness, Grid/Focus/Compare and playback.');
}finally{await browser.close();}
