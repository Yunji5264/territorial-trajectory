import {chromium,expect} from '@playwright/test';

const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'}),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const metric=(id,name,values,index)=>{
 const groups=values==null?[]:values.map(([code,value])=>({code,name:`Member ${code}`,level:'commune',value}));
 return {indicatorID:id,name,value:groups.length?groups.reduce((sum,row)=>sum+row.value,0):null,groups,aggregation:'sum',granularity:{spatialGranularity:'commune',temporalGranularity:'year'},availableSpatialLevels:['departement','commune'],availableTemporalLevels:['year'],finestReachableSpatialLevel:'commune',comparisonKey:id};
};
const expectSingleRowAlignment=async(canvas,legacy,series)=>{
 const barSelector=legacy?(series==='primary'?'rect.bar1':'rect.bar2'):(series==='primary'?'rect.primary-bar':'rect.secondary-bar');
 await expect.poll(()=>canvas.evaluate((node,{barSelector,legacy})=>{
  const bar=node.querySelector(barSelector),label=node.querySelector(legacy?'text.cat-label':'text.category');
  if(!bar||!label)return false;
  const barBox=bar.getBoundingClientRect(),labelBox=label.getBoundingClientRect();
  return Number.isFinite(Number(bar.getAttribute('y')))&&Math.abs((barBox.top+barBox.bottom-labelBox.top-labelBox.bottom)/2)<2;
 },{barSelector,legacy})).toBe(true);
};
try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:30000});
 const real=await (await page.request.get(`${base}/api/trajectory/TRAJ1`)).json(),primary=[['40001',10],['40002',6]],secondary=[['40001',8],['40003',7]];
 const fixture={...real,trajID:'TRAJ998',states:real.states.slice(0,4).map((state,index)=>({...state,stateID:`TRAJ998-S${index+1}`,index,label:String(2018+index),metrics:[
  metric('A','NB',[primary,primary,null,primary][index],index),metric('B','nombre_eleves_total',[secondary,null,secondary,secondary][index],index)
 ]}))};
 await page.route('**/api/catalog',route=>route.fulfill({json:{trajectories:[{trajID:'TRAJ998',type:'natural'}]}}));
 await page.route('**/api/trajectory/TRAJ998',route=>route.fulfill({json:fixture}));
 await page.route('**/api/trajectory/TRAJ998/indicator-view',route=>{const request=route.request().postDataJSON(),item=fixture.states[request.state].metrics.find(row=>row.indicatorID===request.indicatorId),selected=new Set(request.selectedCodes||[]),groups=item.groups.filter(row=>!selected.size||selected.has(row.code));route.fulfill({json:{...item,groups,value:groups.length?groups.reduce((sum,row)=>sum+row.value,0):null,spatialLevel:request.spatialLevel||'commune',temporalLevel:'year',availableLevels:['departement','commune'],availableTemporalLevels:['year']}});});
 await page.route('**/api/trajectory/TRAJ998/scope-context?*',route=>route.fulfill({json:{type:'ScopeContext',actualScopeLevel:'departement',actualScopeMemberIds:['40'],displayScopeLevel:'country',layers:[],frame:null,missing:[]}}));
 await page.reload();await expect(page.locator('#status')).toContainText('TRAJ998 loaded',{timeout:30000});

 await page.locator('.main-visual-instance').click();await page.getByRole('button',{name:'Dual bars visualization'}).click();await page.getByLabel('Secondary indicator',{exact:true}).selectOption('B');
 await page.getByLabel('Primary display name').fill('Primary alias');await page.getByLabel('Secondary display name').fill('Secondary alias');
  await expect(page.locator('#chart-title')).toHaveText('Primary alias / Secondary alias');await expect(page.locator('#chart-series-legend [data-series=primary]')).toHaveText('Primary alias');await expect(page.locator('#chart-series-legend [data-series=secondary]')).toHaveText('Secondary alias');await expect(page.locator('#main-chart .hdr1,#main-chart .hdr2,#main-chart .axis-bot')).toHaveCount(0);await expect(page.locator('#main-chart .axis-top')).toHaveCount(1);await expect(page.getByLabel('Primary indicator',{exact:true})).toHaveValue('A');await expect(page.getByLabel('Secondary indicator',{exact:true})).toHaveValue('B');
 await expect(page.locator('#main-chart .bar1')).toHaveCount(2);await expect(page.locator('#main-chart .bar2')).toHaveCount(2);
 await expect(page.locator('#chart-subtitle')).toContainText('2018');await expect(page.locator('#main-chart .year-wm')).toHaveCount(0);

 await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:'Dual bars visualization'}).click();const card=page.locator('#visual-gallery .visual-instance').last(),canvas=card.locator('.visual-canvas');
 await page.getByLabel('Secondary indicator',{exact:true}).selectOption('B');
 await page.getByLabel('Primary display name').fill('Card primary');
 await page.getByLabel('Secondary display name').fill('Card secondary');
 await expect(card.locator('.visual-instance-heading strong')).toHaveText('Card primary / Card secondary');
 await expect(card.locator('.dual-series-legend [data-series=primary]')).toHaveText('Card primary');
 await expect(card.locator('.dual-series-legend [data-series=secondary]')).toHaveText('Card secondary');
 await expect(canvas.locator('.value-axis')).toHaveCount(1);
 await expect(canvas.locator('.secondary-value-axis')).toHaveCount(0);
 await expect(page.getByLabel('Primary indicator',{exact:true})).toHaveValue('A');
 await expect(page.getByLabel('Secondary indicator',{exact:true})).toHaveValue('B');
 await expect(canvas).toHaveAttribute('data-visible-series','primary,secondary');
 await expect(canvas.locator('.primary-bar')).toHaveCount(2);await expect(canvas.locator('.secondary-bar')).toHaveCount(2);

 await page.getByRole('button',{name:'Next state',exact:true}).click();await expect(page.locator('#chart-subtitle')).toContainText('2019');await expect(canvas).toHaveAttribute('data-visible-series','primary');
 await expect(page.locator('#chart-title')).toContainText('Primary alias / Secondary alias');await expect(card.locator('.visual-instance-heading strong')).toContainText('Card primary / Card secondary');
 await expect(canvas.locator('.primary-bar')).toHaveCount(2);await expect(canvas.locator('.secondary-bar')).toHaveCount(0);await expect(page.locator('#main-chart .bar1')).toHaveCount(2);await expect(page.locator('#main-chart .bar2')).toHaveCount(0);await canvas.locator('.primary-bar').first().click();await expect(canvas.locator('.primary-bar').first()).toBeVisible();
 await expectSingleRowAlignment(canvas,false,'primary');await expectSingleRowAlignment(page.locator('#main-chart'),true,'primary');
 await page.locator('#clear-selection').click();await page.getByRole('button',{name:'Next state',exact:true}).click();await expect(canvas).toHaveAttribute('data-visible-series','secondary');
 await expect(canvas.locator('.primary-bar')).toHaveCount(0);await expect(canvas.locator('.secondary-bar')).toHaveCount(2);await expect(page.locator('#main-chart .bar1')).toHaveCount(0);await expect(page.locator('#main-chart .bar2')).toHaveCount(2);
 await expectSingleRowAlignment(canvas,false,'secondary');await expectSingleRowAlignment(page.locator('#main-chart'),true,'secondary');
 await page.getByRole('button',{name:'Next state',exact:true}).click();await expect(canvas).toHaveAttribute('data-visible-series','primary,secondary');await expect(page.locator('#main-chart .bar1')).toHaveCount(2);await expect(page.locator('#main-chart .bar2')).toHaveCount(2);

 await card.getByRole('button',{name:/Focus visualization/}).click();await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','focus');await expect(page.locator('.year-wm')).toHaveCount(0);
 await expect(card.locator('.visual-instance-heading strong')).toContainText('Card primary / Card secondary');
 await page.locator('#dynamic-back-grid').click();await page.locator('.main-visual-instance').getByRole('button',{name:/Compare original/}).click();await card.locator('.visual-instance-heading strong').click();await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','compare');await expect(page.locator('.year-wm')).toHaveCount(0);
 expect(errors).toEqual([]);console.log('Dual missing-value and watermark checks passed in Grid, Focus and Compare modes.');
}finally{await browser.close();}
