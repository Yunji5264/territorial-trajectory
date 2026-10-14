import {chromium,expect} from '@playwright/test';

const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1100},reducedMotion:'reduce'});
page.setDefaultTimeout(30000);
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const rows={
 A:[[[10,20],[11,24]],[],[[10,25],[11,26]],[],[[10,30],[11,31]]],
 B:[[[10,8],[11,9]],[],[],[[10,12],[11,15]],[[10,16],[11,17]]],
 C:[[],[],[[10,0],[11,.3]],[],[[10,.4],[11,.5]]],
};
const geometry=code=>({type:'Feature',properties:{code,name:`Member ${code}`,level:'commune'},geometry:{type:'Polygon',coordinates:[[[Number(code)-10,44],[Number(code)-9.5,44],[Number(code)-9.5,44.5],[Number(code)-10,44.5],[Number(code)-10,44]]]}});
const indicator=(id,name,index)=>({indicatorID:id,name,formula:id==='C'?'DIVIDE(SUM(source[value]), SUM(source[population]))':`SUM(source[${name}])`,derived:id==='C',evaluationMode:id==='C'?'contextual':undefined,
 value:id==='C'?null:rows[id][index]?.reduce((sum,[,value])=>sum+value,0)??null,
 groups:id==='C'?[]:(rows[id][index]||[]).map(([code,value])=>({code:String(code),name:`Member ${code}`,level:'commune',value})),
 aggregation:id==='C'?'contextual':'sum',granularity:{spatialGranularity:'commune',temporalGranularity:'year'},finestReachableSpatialLevel:'commune',finestReachableTemporalLevel:'year',availableSpatialLevels:['departement','commune'],availableTemporalLevels:['year'],sourceIndicatorIds:id==='C'?['A','B']:undefined,comparisonKey:id});
const response=(id,index,level='commune',selectedCodes=[])=>{
 const chosen=(rows[id][index]||[]).filter(([code])=>!selectedCodes.length||selectedCodes.includes(String(code)));
 const total=chosen.length?chosen.reduce((sum,[,value])=>sum+value,0):null;
 const groups=level==='departement'?(total==null?[]:[{code:'40',name:'Landes',level,value:total}]):chosen.map(([code,value])=>({code:String(code),name:`Member ${code}`,level:'commune',value}));
 return {indicatorID:id,name:id==='C'?'Calculated coverage':id==='A'?'NB':'nombre_eleves_total',value:total,groups,spatialLevel:level,temporalLevel:'year',availableLevels:['departement','commune'],availableTemporalLevels:['year']};
};
const add=async type=>{await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:`${type} visualization`}).click();const id=await page.locator('#visual-gallery .visual-instance').last().getAttribute('data-visual-id');return page.locator(`#visual-gallery .visual-instance[data-visual-id="${id}"]`);};
const state=async index=>{await page.locator('#state-axis input[type=range]').fill(String(index));await expect(page.locator('.temporal-current')).toHaveText(String(2018+index));};

try{
 const real=await (await page.request.get(`${base}/api/trajectory/TRAJ1`)).json();
 const fixture={...real,trajID:'TRAJ998',states:real.states.map((original,index)=>({...original,stateID:`TRAJ998-S${index+1}`,index,label:String(2018+index),metrics:[
  ...(['A','B'].filter(id=>rows[id][index].length).map(id=>indicator(id,id==='A'?'NB':'nombre_eleves_total',index))),indicator('C','Calculated coverage',index)
 ]}))};
 await page.route('**/api/catalog',route=>route.fulfill({json:{trajectories:[{trajID:'TRAJ998',type:'natural'}]}}));
 await page.route('**/api/trajectory/TRAJ998',route=>route.fulfill({json:fixture}));
 await page.route('**/api/trajectory/TRAJ998/indicator-view',route=>{const body=route.request().postDataJSON();return route.fulfill({json:response(body.indicatorId,body.state,body.spatialLevel,body.selectedCodes||[])});});
 await page.route('**/api/trajectory/TRAJ998/calculated-indicators/C/evaluate',route=>{const body=route.request().postDataJSON();return route.fulfill({json:response('C',body.state,body.spatialLevel,body.selectedCodes||[])});});
 await page.route('**/api/trajectory/TRAJ998/geometry',route=>{const body=route.request().postDataJSON(),codes=body.level==='commune'?['10','11']:['40'];return route.fulfill({json:{type:'FeatureCollection',geometrySource:'analytical-scope',level:body.level,features:codes.map(geometry)}});});
 await page.route('**/api/trajectory/TRAJ998/spatial-selection/resolve',route=>{const body=route.request().postDataJSON();return route.fulfill({json:{spatialLevel:body.targetLevel,codes:body.codes,members:body.codes.map(code=>({code,name:`Member ${code}`}))}});});
 await page.route('**/api/trajectory/TRAJ998/scope-context?*',route=>{const square=code=>geometry(code),level=route.request().url().split('display=')[1]||'country';return route.fulfill({json:{type:'ScopeContext',actualScopeLevel:'departement',actualScopeMemberIds:['40'],displayScopeLevel:level,layers:[{id:'regions',features:[square('10'),square('11')]},{id:'departements',features:[square('40')]},{id:'scope',features:[square('40')]}],frame:{layer:'regions',codes:['10','11']},labelLayer:'scope',missing:[]}});});

 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ998 loaded',{timeout:60000});
 const ranking=await add('Ranking');await page.getByLabel('Primary indicator',{exact:true}).selectOption('A');await page.getByLabel('View spatial granularity').selectOption('commune');
 const dual=await add('Dual bars');await page.getByLabel('Primary indicator',{exact:true}).selectOption('A');await page.getByLabel('Secondary indicator',{exact:true}).selectOption('B');await page.getByLabel('View spatial granularity').selectOption('commune');
 const map=await add('Map');await page.getByLabel('Primary indicator',{exact:true}).selectOption('C');await page.getByLabel('View spatial granularity').selectOption('commune');
 const r=ranking.locator('.visual-canvas'),d=dual.locator('.visual-canvas'),m=map.locator('.visual-canvas');
 const main=page.locator('.main-visual-instance'),mainChart=main.locator('#main-chart');
 await main.click();await page.getByLabel('Primary indicator',{exact:true}).selectOption('A');await page.getByLabel('View spatial granularity').selectOption('commune');
 await expect(mainChart.locator('rect.bar')).toHaveCount(2);
 await expect(r.locator('rect.primary-bar')).toHaveCount(2);await expect(d.locator('rect.primary-bar')).toHaveCount(2);await expect(d.locator('rect.secondary-bar')).toHaveCount(2);await expect(m.locator('path.scope-feature')).toHaveCount(2);
 await expect(m.locator('path.scope-feature[data-value-state="no-data"]')).toHaveCount(2);
 await expect(m.locator('.map-no-data-label')).toHaveText('No data');
 const missing=m.locator('path.scope-feature').first();await expect.poll(()=>missing.evaluate(node=>getComputedStyle(node).fill)).toBe('rgb(217, 222, 226)');
 await missing.hover();await expect(m.locator('.map-tooltip')).toContainText('No data');
 await missing.click();await expect(missing).toHaveClass(/spatial-selected/);
 await expect.poll(()=>missing.evaluate(node=>getComputedStyle(node).fill)).toBe('rgb(217, 222, 226)');
 await page.getByLabel('Playback speed').selectOption('2000');
 await page.getByRole('button',{name:'Play trajectory'}).click();
 await expect(page.locator('.temporal-current')).toHaveText('2019',{timeout:5000});
 await page.getByRole('button',{name:'Pause trajectory'}).click();
 for(const canvas of [r,d,mainChart]){await expect(canvas.locator('.visual-no-data')).toHaveText('No observations in this state.');await expect(canvas.locator('svg')).toHaveCount(0);}
 await expect(main.locator('#chart-title')).toBeVisible();await expect(main.getByRole('button',{name:'Focus original visualization'})).toBeVisible();
 await expect(m.locator('path.scope-feature[data-value-state="no-data"]')).toHaveCount(2);
 await page.waitForTimeout(2200);
 await expect(page.locator('.temporal-current')).toHaveText('2019');
 await state(2);await expect(r.locator('rect.primary-bar')).toHaveCount(2);await expect(mainChart.locator('rect.bar')).toHaveCount(2);await expect(mainChart.locator('.visual-no-data')).toHaveCount(0);await expect(d.locator('rect.primary-bar')).toHaveCount(2);await expect(d.locator('rect.secondary-bar')).toHaveCount(0);await expect(m.locator('path.scope-feature')).toHaveCount(2);await expect(m.locator('path.scope-feature[data-value-state="data"]')).toHaveCount(2);await expect(m.locator('.visual-no-data')).toHaveCount(0);
 await expect.poll(()=>m.locator('path.scope-feature').first().evaluate(node=>getComputedStyle(node).fill)).not.toBe('rgb(217, 222, 226)');
 await state(1);await expect(d.locator('.visual-no-data')).toBeVisible();await state(3);await expect(d.locator('rect.primary-bar')).toHaveCount(0);await expect(d.locator('rect.secondary-bar')).toHaveCount(2);for(const canvas of [r,mainChart]){await expect(canvas.locator('.visual-no-data')).toHaveText('No observations in this state.');await expect(canvas.locator('svg')).toHaveCount(0);}await expect(m.locator('path.scope-feature[data-value-state="no-data"]')).toHaveCount(2);
 await ranking.click();await state(4);await expect(r.locator('rect.primary-bar')).toHaveCount(2);await expect(d.locator('rect.primary-bar')).toHaveCount(2);await expect(d.locator('rect.secondary-bar')).toHaveCount(2);await expect(m.locator('path.scope-feature')).toHaveCount(2);await expect(m.locator('.visual-no-data')).toHaveCount(0);
 await page.getByRole('button',{name:'Previous state',exact:true}).click();await expect(m.locator('path.scope-feature[data-value-state="no-data"]')).toHaveCount(2);await page.getByRole('button',{name:'Next state',exact:true}).click();await expect(m.locator('path.scope-feature[data-value-state="data"]')).toHaveCount(2);
 const calculatedRanking=await add('Ranking');await page.getByLabel('Primary indicator',{exact:true}).selectOption('C');await page.getByLabel('View spatial granularity').selectOption('commune');
 const calculatedCanvas=calculatedRanking.locator('.visual-canvas');await expect(calculatedCanvas.locator('rect.primary-bar')).toHaveCount(2);
 await state(3);await expect(calculatedCanvas.locator('.visual-no-data')).toHaveText('No observations in this state.');await expect(calculatedCanvas.locator('svg')).toHaveCount(0);
 await state(2);await expect(calculatedCanvas.locator('rect.primary-bar')).toHaveCount(2);await expect(calculatedCanvas.locator('.visual-no-data')).toHaveCount(0);
 expect(errors).toEqual([]);console.log('Five-State data/no-data transitions passed for main and gallery Ranking, Dual bars, Map, and a contextual calculated Ranking; only-primary and only-secondary recovery passed.');
}finally{await browser.close();}
