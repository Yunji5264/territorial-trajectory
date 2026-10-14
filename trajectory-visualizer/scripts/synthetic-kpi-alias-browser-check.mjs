import {chromium,expect} from '@playwright/test';
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'});
page.setDefaultTimeout(15000);const errors=[],evaluations=[],writes=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('request',request=>{if(request.method()!=='GET'&&!/indicator-view|\/evaluate/.test(request.url()))writes.push(request.url());});
const kpi=id=>page.locator(`#synthetic-kpis [data-indicator-id="${id}"]`);
const add=async name=>{await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:`${name} visualization`}).click();return page.locator('#visual-gallery .visual-instance').last();};
try{
 const real=await (await page.request.get(`${base}/api/trajectory/TRAJ1`)).json();
 const definition=(id,value)=>({indicatorID:id,name:id==='A'?'NB':id==='B'?'Population':'Calculated coverage',value,groups:value==null?[]:[{code:'40',name:'Landes',level:'departement',value}],unit:id==='C'?'%':'people',comparisonKey:id,
  granularity:{spatialGranularity:'commune',temporalGranularity:'year'},aggregation:'sum',availableSpatialLevels:['departement','commune'],availableTemporalLevels:['year'],
  ...(id==='C'?{derived:true,evaluationMode:'contextual',persistenceStatus:'temporary',formula:'DIVIDE(SUM(students[value]), SUM(population[value]))',finestReachableSpatialLevel:'commune',finestReachableTemporalLevel:'year'}:{})});
 let customized=false;
 const fixture=()=>({...real,trajID:'TRAJ998',type:customized?'customized':'natural',states:real.states.slice(0,3).map((state,index)=>({...state,index,stateID:`TRAJ998-S${index+1}`,label:['2018','2020','2023'][index],metrics:[definition('A',[100,null,120][index]),definition('B',[200,180,null][index]),definition('C',null)]}))});
 await page.route('**/api/catalog',route=>route.fulfill({json:{trajectories:[{trajID:'TRAJ998',type:'natural'}]}}));
 await page.route('**/api/trajectory/TRAJ998',route=>route.fulfill({json:fixture()}));
 await page.route('**/api/trajectory/TRAJ998/indicator-view',route=>{const req=route.request().postDataJSON(),item=fixture().states[req.state].metrics.find(m=>m.indicatorID===req.indicatorId);return route.fulfill({json:{...item,spatialLevel:req.spatialLevel||'departement',temporalLevel:'year',availableLevels:['departement','commune']}});});
 await page.route('**/api/trajectory/TRAJ998/calculated-indicators/C/evaluate',route=>{const req=route.request().postDataJSON();evaluations.push(req);return route.fulfill({json:{value:[2,null,3][req.state],groups:[],spatialLevel:req.spatialLevel,temporalLevel:req.temporalLevel}});});
 await page.route('**/api/trajectory/TRAJ998/scope-context?*',route=>route.fulfill({json:{type:'ScopeContext',actualScopeLevel:'departement',actualScopeMemberIds:['40'],displayScopeLevel:'country',layers:[],frame:null,missing:[]}}));
 await page.goto(base);
 await expect(page.locator('#synthetic-kpis .synthetic-kpi')).toHaveCount(3);
 await expect(kpi('A').locator('.metric-value')).toHaveAttribute('data-value','120');await expect(kpi('A').locator('.metric-delta')).toHaveClass(/positive/);
 await expect(kpi('A').locator('.metric-delta')).toContainText('20.0%');await expect(kpi('A').locator('.synthetic-kpi-range')).toHaveText('2018 → 2023');
 await expect(kpi('B').locator('.metric-value')).toHaveAttribute('data-value','180');await expect(kpi('B').locator('.metric-delta')).toHaveClass(/negative/);
 await expect(kpi('C').locator('.metric-value')).toHaveAttribute('data-value','3');await expect(kpi('C').locator('.metric-delta')).toContainText('50.0%');
 await expect(page.locator('#trajectory-overview')).toContainText('Trajectory overview');await expect(page.locator('#trajectory-overview .metric-card')).toHaveCount(0);
 expect(evaluations.some(req=>req.state===2&&req.spatialLevel==='departement'&&req.selectedCodes.length===0)).toBe(true);

 await page.locator('.main-visual-instance').click();
 await expect(page.locator('#primary').locator('..').locator('xpath=following-sibling::*[1]')).toHaveAttribute('id','primary-label-override-label');
 await page.getByLabel('Primary display name',{exact:true}).fill("Nombre d'élèves");await expect(page.locator('#chart-title')).toContainText("Nombre d'élèves");
 await expect(kpi('A').locator('.metric-label')).toHaveText("Nombre d'élèves");
 const rankingId=await (await add('Ranking')).getAttribute('data-visual-id'),ranking=page.locator(`.visual-instance[data-visual-id="${rankingId}"]`);
 await expect(ranking.locator('strong').first()).toContainText('NB');await page.getByLabel('Primary display name',{exact:true}).fill('Autre nom');
 await expect(ranking.locator('strong').first()).toContainText('Autre nom');await expect(kpi('A').locator('.metric-label')).toHaveText('NB');
 await expect(page.locator('#synthetic-kpis [data-indicator-id="A"]')).toHaveCount(1);
 await page.getByLabel('Primary display name',{exact:true}).fill('');await expect(ranking.locator('strong').first()).toContainText('NB');
 await expect(kpi('A').locator('.metric-label')).toHaveText("Nombre d'élèves");
 await page.getByLabel('Primary display name',{exact:true}).fill('Old alias');await page.getByLabel('Primary indicator',{exact:true}).selectOption('B');
 await expect(page.getByLabel('Primary display name',{exact:true})).toHaveValue('');await page.getByLabel('Primary indicator',{exact:true}).selectOption('A');
 await page.getByLabel('Primary display name',{exact:true}).fill('Ranking alias');await page.getByRole('button',{name:'Trend visualization'}).click();
 await expect(ranking.locator('strong').first()).toContainText('Ranking alias');await expect(page.getByLabel('Primary display name',{exact:true})).toHaveValue('Ranking alias');
 await page.getByRole('button',{name:'Ranking visualization'}).click();

 const dynamicKpi=page.locator('#kpis [data-indicator-id="B"]');await dynamicKpi.click();await page.getByLabel('Primary display name',{exact:true}).fill('Population totale');
 await expect(dynamicKpi.locator('.metric-label')).toHaveText('Population totale');await expect(kpi('B').locator('.metric-label')).toHaveText('Population totale');
 const dualId=await (await add('Dual bars')).getAttribute('data-visual-id'),dual=page.locator(`.visual-instance[data-visual-id="${dualId}"]`);
 await page.getByLabel('Secondary indicator',{exact:true}).selectOption('B');await page.getByLabel('Primary display name',{exact:true}).fill('Élèves');await page.getByLabel('Secondary display name',{exact:true}).fill('Population');
 await expect(dual.locator('strong').first()).toContainText('Élèves / Population');await expect(dual.locator('.visual-canvas svg').first()).toHaveAttribute('aria-label',/Élèves and Population/);
 await dual.getByRole('button',{name:/Focus visualization/}).click();await expect(page.getByLabel('Primary display name',{exact:true})).toHaveValue('Élèves');await page.locator('#dynamic-back-grid').click();
 await ranking.click();await dual.getByRole('button',{name:/Compare visualization/}).click();await ranking.locator('.visual-instance-heading').click();await expect(dual.locator('strong').first()).toContainText('Élèves / Population');await page.locator('#dynamic-back-grid').click();
 await page.getByRole('button',{name:'Next state',exact:true}).click();await page.getByRole('button',{name:'Next state',exact:true}).click();
 await expect(kpi('A').locator('.metric-value')).toHaveAttribute('data-value','120');await expect(kpi('C').locator('.metric-value')).toHaveAttribute('data-value','3');
 await expect(page.locator('.synthetic-summary[data-indicator-id="A"] .playback-marker')).toHaveAttribute('data-state-index','2');
 await expect(page.locator('#primary option[value="A"]')).toHaveText('NB');
 await page.locator('#kpis [data-indicator-id="C"] .remove-kpi').click();await expect(kpi('C')).toHaveCount(0);
 await page.locator('#synthetic-kpi-area').screenshot({path:'test-results/synthetic-kpi-alias.png'});
 await page.locator('#dashboard-undo').click();await expect(kpi('C')).toHaveCount(1);
 expect(writes).toEqual([]);expect(errors).toEqual([]);
 customized=true;await page.reload();await expect(kpi('A').locator('.synthetic-kpi-range')).toHaveText('S1 · 2018 → S3 · 2023');
 await expect(kpi('A')).not.toContainText('annual');await expect(kpi('C').locator('.metric-value')).toHaveAttribute('data-value','3');
 console.log('Synthetic KPI and alias browser checks passed: Natural/Customized, full-range values, contextual evaluation, missing values, ID deduplication, independent aliases/reset, KPI/Dual/Ranking, type/layout/playback, coverage removal and no storage writes.');
}finally{await browser.close();}
