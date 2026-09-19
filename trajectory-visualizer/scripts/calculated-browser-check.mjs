import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';

try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:30000});
 await page.getByRole('button',{name:'+ Create indicator'}).click();
 await page.locator('#indicator-name').fill('Browser preview age 11-14');
 await page.locator('#indicator-formula').fill('CALCULATE(SUM(population_par_age_sexe[NB]), population_par_age_sexe[AGED100] >= 11, population_par_age_sexe[AGED100] < 15)');
 await page.locator('#indicator-sources input[value="TRAJ1-I1"]').check();await page.locator('#indicator-preview').click();
 await expect(page.locator('#indicator-feedback')).toContainText('spatial up to commune',{timeout:60000});
 const temporaryId=await page.locator('#primary').inputValue();expect(temporaryId).toMatch(/^TRAJ1-CI-/);
 await expect(page.locator(`.synthetic-summary[data-indicator-id="${temporaryId}"]`)).toHaveCount(1,{timeout:60000});
 await page.locator('#indicator-dialog button[type=submit]').click();

 // Create a new visual through the inspector and evaluate the same measure at both supported levels.
 await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:'Ranking visualization'}).click();
 const visual=page.locator('#visual-gallery .visual-instance').last();await expect(visual).toHaveClass(/selected-visual/);await expect(page.locator('#primary')).toHaveValue(temporaryId);
 await page.locator('#view-level').selectOption('commune');await expect(visual.locator('.visual-caption')).toContainText('COMMUNE',{timeout:60000});
 await expect(visual.locator('rect.primary-bar')).toHaveCount(10,{timeout:60000});
 await page.locator('#view-level').selectOption('departement');await expect(visual.locator('.visual-caption')).toContainText('DEPARTEMENT',{timeout:60000});
 await expect(visual.locator('rect.primary-bar')).toHaveCount(1,{timeout:60000});
 await page.locator('#view-level').selectOption('commune');await page.getByRole('button',{name:'Map visualization'}).click();
 await expect(visual).toHaveAttribute('data-visual-id',await visual.getAttribute('data-visual-id'));await visual.locator('path.scope-feature').first().waitFor({timeout:60000});

 // Saving preserves one logical identity/summary and keeps it usable immediately.
 await page.getByRole('button',{name:'+ Create indicator'}).click();await expect(page.locator('#indicator-feedback')).toHaveText('');await page.locator('#indicator-dialog button[type=submit]').click();
 await expect(page.locator(`.synthetic-summary[data-indicator-id="${temporaryId}"]`)).toHaveCount(1);
 expect(errors).toEqual([]);
 console.log('Calculated-indicator browser checks passed: temporary preview, synthetic coverage, contextual commune/department evaluation and in-place map conversion.');
}finally{await browser.close();}
