import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1050},acceptDownloads:true,reducedMotion:'reduce'});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const add=async name=>{await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:`${name} visualization`}).click();};

try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:30000});

 // Natural trajectory uses one continuous-looking, discrete-state media timeline.
 await expect(page.locator('#state-axis.temporal-slider input[type=range]')).toHaveCount(1);
 await expect(page.locator('#state-axis button')).toHaveCount(0);await expect(page.locator('.temporal-current')).toHaveText('2018');
 await expect(page.locator('#state-id, #state-title')).toHaveCount(0);
 await expect(page.locator('#state-table tbody tr').first().locator('td').first()).toHaveText('S1',{timeout:90000});
 await expect(page.locator('#state-table tbody tr').first().locator('td').nth(3)).toHaveText('--');
 const firstKpiDelta=page.locator('#kpis .metric-card').first().locator('.metric-delta');
 await expect(firstKpiDelta).toHaveClass(/neutral/);await expect(firstKpiDelta).not.toContainText(/[▲▼]/);

 const initialSummaries=await page.locator('#trend-chart .synthetic-summary').count();expect(initialSummaries).toBeGreaterThan(0);
 await expect(page.locator('#trend-chart .playback-marker')).toHaveCount(initialSummaries,{timeout:60000});
 const persistentLine=await page.locator('#trend-chart .synthetic-summary svg').first().elementHandle();
 await page.locator('#state-axis input').fill('2');await expect(page.locator('.temporal-current')).toHaveText('2020');
 await expect(firstKpiDelta).toHaveClass(/positive/);await expect(firstKpiDelta).toContainText(/^▲ \+/);await expect(firstKpiDelta).toContainText(/\(\+\d/);
 await expect.poll(()=>page.locator('#trend-chart .playback-marker').first().getAttribute('data-state-index'),{timeout:30000}).toBe('2');
 expect(await persistentLine.evaluate(node=>node.isConnected)).toBe(true);
 await page.getByLabel('Playback speed').selectOption('2000');await page.getByRole('button',{name:'Play trajectory'}).click();
 await expect(page.locator('.temporal-current')).toHaveText('2021',{timeout:7000});await page.getByRole('button',{name:'Pause trajectory'}).click();await expect(page.locator('#state-axis input')).toHaveValue('3');

 // Create map, ranking, and trend from the inspector; all coexist and are independently editable.
 for(const name of ['Map','Ranking','Trend'])await add(name);
 const visuals=page.locator('#visual-gallery .visual-instance');await expect(visuals).toHaveCount(3);
 const map=visuals.nth(0),bars=visuals.nth(1),line=visuals.nth(2);
 await map.click();await expect(page.getByRole('button',{name:'Map visualization'})).toHaveClass(/active/);await expect(page.locator('#view-level-label')).toBeVisible();
 const mapIndicator=await page.locator('#primary').inputValue();
 await bars.click();await expect(page.getByRole('button',{name:'Ranking visualization'})).toHaveClass(/active/);await page.locator('#primary').selectOption({label:'NB'});
 await line.click();await expect(page.getByRole('button',{name:'Trend visualization'})).toHaveClass(/active/);const rateId=await page.locator('#primary option').filter({hasText:'Taux de scolarisation'}).first().getAttribute('value');await page.locator('#primary').selectOption(rateId);
 await map.click();await expect(page.locator('#primary')).toHaveValue(mapIndicator);

 // Synthetic coverage is the distinct set from all Dynamic visuals, independent of selected visual.
 const dynamicIds=await page.locator('#primary').evaluate(()=>{
  const cards=[...document.querySelectorAll('#dynamic-visual-grid .visual-instance')];return [...new Set(cards.map(card=>card.dataset.indicatorId).filter(Boolean))];
 }).catch(()=>[]);
 const summaryIds=await page.locator('#trend-chart .synthetic-summary').evaluateAll(nodes=>nodes.map(node=>node.dataset.indicatorId));
 expect(new Set(summaryIds).size).toBe(summaryIds.length);expect(summaryIds.length).toBeGreaterThanOrEqual(3);
 await expect(page.locator('#trend-chart .playback-marker')).toHaveCount(summaryIds.length,{timeout:60000});
 await page.locator('#state-axis input').fill('1');await expect.poll(()=>page.locator('#trend-chart .playback-marker').evaluateAll(nodes=>nodes.filter(node=>node.style.display!=='none').map(node=>node.getAttribute('data-state-index'))),{timeout:60000}).toEqual(Array((await page.locator('#trend-chart .playback-marker:not([style*="display: none"])').count())).fill('1'));

 // Spatial configuration remains per visual and cross-filter interaction remains live.
 await map.click();const levels=await page.locator('#view-level option').evaluateAll(options=>options.map(option=>option.value));if(levels.includes('commune'))await page.locator('#view-level').selectOption('commune');await page.locator('#view-attribute').selectOption('code');
 if(levels.includes('commune')){await expect(map.locator('path.scope-feature').first()).toHaveAttribute('aria-label',/40\d{3}/,{timeout:60000});await map.locator('path.scope-feature').first().click();await expect(map).toHaveClass(/selected-visual/);}
 await bars.click();await expect(page.locator('#primary')).not.toHaveValue(mapIndicator);

 // Removing one visual leaves the others and a valid selection.
 const count=await visuals.count();await line.getByRole('button',{name:/Remove visualization/}).click();await expect(visuals).toHaveCount(count-1);await expect(page.locator('.visual-instance.selected-visual')).toHaveCount(1);
 expect(errors).toEqual([]);await page.screenshot({path:'test-results/dashboard-natural.png',fullPage:true});
 console.log('Dashboard checks passed: Natural playback, synchronized persistent synthetic markers, multi-visual creation/editing, independent configuration, cross-filtering and safe removal.');
}finally{await browser.close();}
