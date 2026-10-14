import {chromium,expect} from '@playwright/test';
import {color as parseColor} from 'd3';
import {TABLEAU10} from '../lib/categorical-colors.mjs';
import {getSpatialMemberColor} from '../lib/spatial-member-color.mjs';

const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:1100},reducedMotion:'reduce'});
const check=expect.configure({timeout:90000}),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const hex=value=>parseColor(value).formatHex();
const add=async type=>{
 await page.locator('#add-visualization-sidebar').click();
 await page.getByRole('button',{name:`${type} visualization`}).click();
 const card=page.locator('#visual-gallery .visual-instance').last();
 await card.click();await page.locator('#view-level').selectOption('commune');
 const id=await card.getAttribute('data-visual-id');
 return page.locator(`#visual-gallery .visual-instance[data-visual-id="${id}"]`);
};
const rankingColors=async card=>new Map(await card.locator('rect.primary-bar,rect.bar').evaluateAll(nodes=>nodes.map(node=>[node.__data__.code,getComputedStyle(node).fill])));
const ringColors=async card=>new Map(await card.locator('path.ring-segment').evaluateAll(nodes=>nodes.map(node=>[node.__data__.data.code,node.getAttribute('fill')])));
try{
 await page.goto(base);await check(page.locator('#status')).toContainText('TRAJ1 loaded');
 const main=page.locator('.main-visual-instance');await main.click();await page.locator('#view-level').selectOption('commune');
 await check(main.locator('rect.bar')).toHaveCount(10);
 const ranking=await add('Ranking');await check(ranking.locator('rect.primary-bar')).toHaveCount(10);
 const ring=await add('Ring');await check(ring.locator('path.ring-segment')).toHaveCount(10);
 const [first,second,slices]=await Promise.all([rankingColors(main),rankingColors(ranking),ringColors(ring)]);
 const common=[...first.keys()].filter(code=>second.has(code)&&slices.has(code));
 expect(common.length).toBeGreaterThan(0);
 for(const code of common){
  const expected=hex(getSpatialMemberColor({level:'commune',memberId:code}));
  expect(hex(first.get(code))).toBe(expected);expect(hex(second.get(code))).toBe(expected);expect(hex(slices.get(code))).toBe(expected);
  expect(TABLEAU10.map(hex)).toContain(expected);
 }
 const legend=await ring.locator('.ring-legend-item').evaluateAll(nodes=>nodes.map(node=>({code:node.__data__.code,color:getComputedStyle(node.querySelector('.ring-legend-swatch')).backgroundColor})));
 for(const item of legend)expect(hex(item.color)).toBe(hex(slices.get(item.code)));
 const chosen=common[0];
 await ring.locator('path.ring-segment').evaluateAll((nodes,code)=>nodes.find(node=>node.__data__.data.code===code)?.dispatchEvent(new MouseEvent('click',{bubbles:true})),chosen);
 await check(page.locator('#spatial-selection-context')).toBeVisible();
 expect(hex((await rankingColors(ranking)).get(chosen))).toBe(hex(second.get(chosen)));
 expect(hex((await ringColors(ring)).get(chosen))).toBe(hex(slices.get(chosen)));
 await page.locator('#spatial-selection-clear').click();
 await page.locator('#state-axis input[type=range]').fill('1');
 await check(page.locator('.temporal-current')).toContainText('2019');
 await check(main.locator('rect.bar').first()).toBeVisible();
 for(const [code,value] of await rankingColors(ranking))if(second.has(code))expect(hex(value)).toBe(hex(second.get(code)));
 for(const [code,value] of await ringColors(ring))if(slices.has(code))expect(hex(value)).toBe(hex(slices.get(code)));
 await check(page.locator('#kpis .metric-card[data-indicator-id="TRAJ1-I2"]')).toBeVisible();
 const kpiColors=await page.evaluate(()=>Object.fromEntries(['positive','negative','neutral'].map(kind=>{
  const node=document.createElement('div');node.className=`metric-delta ${kind}`;document.body.append(node);
  const color=getComputedStyle(node).color;node.remove();return [kind,color];
 })));
 expect(kpiColors).toEqual({positive:'rgb(39, 132, 84)',negative:'rgb(192, 68, 54)',neutral:'rgb(135, 148, 139)'});
 const map=await add('Map');
 await check(map.locator('rect.map-gradient-bar')).toHaveCount(1);
 await check(map.locator('rect.map-no-data-swatch')).toHaveAttribute('fill','#d9dee2');
 expect(errors).toEqual([]);
 await page.screenshot({path:'test-results/categorical-colors.png',fullPage:true});
 console.log(`Categorical color browser check passed: ${common.length} common communes across two rankings and Ring; legend, selection, playback, Map and KPI retained.`);
}finally{await browser.close();}
