import {chromium,expect} from '@playwright/test';

const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},reducedMotion:'reduce'});
page.setDefaultTimeout(30000);const errors=[],measureRequests=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('request',request=>{if(request.url().includes('/calculated-indicators/TRAJ1-I2/evaluate'))measureRequests.push(request.postDataJSON());});
const tool=name=>page.getByRole('button',{name:`${name} visualization`,exact:true});
try{
 const real=await (await page.request.get(`${base}/api/trajectory/TRAJ1`)).json(),values=[19446.2384252584,19480.103677401486,19760,19983.6,20130.3];
 const fixture={...real,states:real.states.map((state,index)=>({...state,metrics:state.metrics.filter(metric=>['TRAJ1-I1','TRAJ1-I2'].includes(metric.indicatorID)).map(metric=>metric.indicatorID==='TRAJ1-I2'?{...metric,value:null,groups:[]}:metric)}))};
 await page.route('**/api/trajectory/TRAJ1',route=>route.fulfill({json:fixture}));
 await page.route('**/api/trajectory/TRAJ1/calculated-indicators/TRAJ1-I2/evaluate',route=>{const request=route.request().postDataJSON(),value=values[request.state];return route.fulfill({json:{value,groups:[{code:'40',name:'Landes',level:'departement',value}],spatialLevel:request.spatialLevel||'departement',temporalLevel:request.temporalLevel||'year'}});});
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:60000});

 // The real calculated indicator is evaluated independently for current/previous state.
 const kpiCards=page.locator('#kpis .metric-card');expect(await kpiCards.count()).toBeGreaterThan(0);
 await kpiCards.first().click();await page.getByLabel('Primary indicator',{exact:true}).selectOption({label:'Population entre 11 et 14'});
 await page.locator('#state-axis input[type=range]').fill('1');
 const calculatedKpi=page.locator('#kpis .metric-card.selected-visual[data-indicator-id="TRAJ1-I2"]');
 await expect(calculatedKpi.locator('.metric-value')).toHaveText(/19[\s\u202f]480,1/,{timeout:60000});
 await expect(calculatedKpi.locator('.metric-delta')).toHaveAttribute('data-direction','up',{timeout:60000});
 await expect(calculatedKpi.locator('.metric-delta')).toContainText('+33,9');await expect(calculatedKpi.locator('.metric-delta')).toContainText('+0.2%');
 await expect(calculatedKpi.locator('.metric-delta')).not.toContainText('No comparable preceding state');
 await expect.poll(()=>[0,1].every(state=>measureRequests.some(request=>request.state===state))).toBe(true);
 for(const state of [2,3]){await page.locator('#state-axis input[type=range]').fill(String(state));await expect(calculatedKpi.locator('.metric-delta')).not.toContainText('No comparable preceding state');await expect.poll(()=>measureRequests.some(request=>request.state===state)).toBe(true);}

 // Explicit Edit/Create modes protect the selected visual and defer creation until a type click.
 const allFullVisuals=page.locator('#dynamic-visual-grid .visual-instance'),initialFullCount=await allFullVisuals.count(),main=page.locator('.main-visual-instance'),mainId=await main.getAttribute('data-visual-id');
 await main.click();await page.getByLabel('Primary display name',{exact:true}).fill('Do not copy me');
 await expect(tool('Ranking')).toHaveClass(/active/);const add=page.locator('#add-visualization-sidebar');
 await add.click();await expect(page.locator('#visual-editor-mode')).toHaveText('Create new visualization');await expect(add).toHaveText('Cancel');
 await expect(page.locator('#create-mode-hint')).toBeVisible();await expect(page.locator('#field-bindings')).toBeHidden();await expect(page.locator('.data-pane')).toBeHidden();
 for(const name of ['Ranking','Dual bars','Ring','Map','KPI','Trend'])await expect(tool(name)).toHaveAttribute('aria-pressed','false');
 await expect(allFullVisuals).toHaveCount(initialFullCount);await expect(page.getByLabel('Primary display name',{exact:true})).toHaveValue('Do not copy me');
 await add.click();await expect(page.locator('#visual-editor-mode')).toHaveText(`Edit mode · ${mainId}`);await expect(allFullVisuals).toHaveCount(initialFullCount);

 await add.click();await tool('Dual bars').click();await expect(allFullVisuals).toHaveCount(initialFullCount+1);
 const added=page.locator('#visual-gallery .visual-instance');expect(await added.count()).toBe(1);const newId=await added.getAttribute('data-visual-id');expect(newId).not.toBe(mainId);
 await expect(page.locator('#visual-editor-mode')).toHaveText(`Edit mode · ${newId}`);await expect(tool('Dual bars')).toHaveClass(/active/);
 await expect(page.getByLabel('Primary display name',{exact:true})).toHaveValue('');await expect(page.getByLabel('Secondary display name',{exact:true})).toHaveValue('');
 await tool('Map').click();await expect(allFullVisuals).toHaveCount(initialFullCount+1);await expect(added).toHaveAttribute('data-visual-id',newId);await expect(tool('Map')).toHaveClass(/active/);

 await main.click();await expect(page.getByLabel('Primary display name',{exact:true})).toHaveValue('Do not copy me');await added.click();
 await add.click();await main.click();await expect(page.locator('#visual-editor-mode')).toHaveText(`Edit mode · ${mainId}`);await expect(add).toHaveText('+ Add visualization');await expect(allFullVisuals).toHaveCount(initialFullCount+1);
 const beforeKpis=await kpiCards.count();await add.click();await tool('KPI').click();await expect(kpiCards).toHaveCount(beforeKpis+1);await expect(allFullVisuals).toHaveCount(initialFullCount+1);
 const selectedKpi=page.locator('#kpis .metric-card.selected-visual');await expect(selectedKpi).toHaveCount(1);const kpiId=await selectedKpi.getAttribute('data-visual-id');expect(new Set([mainId,newId,kpiId]).size).toBe(3);
 await expect(page.locator('#visual-editor-mode')).toHaveText(`Edit mode · ${kpiId}`);await expect(tool('KPI')).toHaveClass(/active/);
 expect(errors).toEqual([]);await page.screenshot({path:'test-results/calculated-kpi-create-mode.png',fullPage:true});
 console.log(JSON.stringify({indicator:'TRAJ1-I2',previousState:'TRAJ1-S1',currentState:'TRAJ1-S2',previousValue:19446.2384252584,currentValue:19480.103677401486,absoluteDelta:33.865252143086,percentageDelta:.1741455575,measureStates:[...new Set(measureRequests.map(request=>request.state))].sort(),mainId,newId,kpiId}));
 console.log('Calculated KPI and Create/Edit workflow checks passed.');
}finally{await browser.close();}
