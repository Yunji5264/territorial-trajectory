import {chromium,expect} from '@playwright/test';
import {color as parseColor} from 'd3';
import {getSpatialMemberColor} from '../lib/spatial-member-color.mjs';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:1100},reducedMotion:'reduce'});
page.setDefaultTimeout(30000);
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const newRanking=async()=>{
 await page.locator('#add-visualization-sidebar').click();
 await page.getByRole('button',{name:'Ranking visualization'}).click();
 const card=page.locator('#visual-gallery .visual-instance').last();
 await card.click();await page.locator('#view-level').selectOption('commune');
 await expect(card.locator('rect.primary-bar').first()).toBeVisible({timeout:90000});
 return card;
};
const bars=card=>card.locator('rect.primary-bar').evaluateAll(nodes=>nodes.map(node=>({code:node.__data__.code,color:node.style.fill,computed:getComputedStyle(node).fill,selected:node.classList.contains('spatial-selected')})));
const hex=value=>parseColor(value).formatHex();

try{
 await page.goto(base);
 await expect(page.locator('#status')).toContainText('TRAJ1 loaded',{timeout:60000});
 const first=await newRanking();
 const firstColors=await bars(first);
 expect(firstColors.length).toBeGreaterThan(2);
 expect(new Set(firstColors.map(item=>item.color)).size).toBeGreaterThan(1);
 for(const item of firstColors)expect(hex(item.computed)).toBe(hex(getSpatialMemberColor({level:'commune',memberId:item.code})));
 await page.locator('#top-n').selectOption('5');
 await expect(first.locator('rect.primary-bar')).toHaveCount(5);
 await page.locator('#top-n').selectOption('10');
 await expect(first.locator('rect.primary-bar')).toHaveCount(10);
 for(const item of await bars(first))expect(item.color).toBe(firstColors.find(previous=>previous.code===item.code)?.color);
 const main=page.locator('.main-visual-instance');
 await main.click();await page.locator('#view-level').selectOption('commune');
 await expect(main.locator('rect.bar')).toHaveCount(10,{timeout:90000});
 const legacyColors=await main.locator('rect.bar').evaluateAll(nodes=>nodes.map(node=>({code:node.__data__.code,color:node.getAttribute('fill')})));
 for(const item of legacyColors)expect(item.color).toBe(getSpatialMemberColor({level:'commune',memberId:item.code}));

 const second=await newRanking();
 // The loaded TRAJ1 state associates NB and Population with commune data.
 await page.locator('#primary').selectOption('TRAJ1-I1');
 await expect(second.locator('rect.primary-bar').first()).toBeVisible({timeout:90000});
 const secondColors=await bars(second),firstByCode=new Map(firstColors.map(item=>[item.code,item.color]));
 const common=secondColors.filter(item=>firstByCode.has(item.code));
 expect(common.length).toBeGreaterThan(0);
 for(const item of common){expect(item.color).toBe(firstByCode.get(item.code));expect(hex(item.color)).toBe(hex(getSpatialMemberColor({level:'commune',memberId:item.code})));expect(hex(item.computed)).toBe(hex(item.color));}

 await first.click();await page.locator('#view-level').selectOption('commune');
 await page.locator('#view-attribute').selectOption('code');
 await expect(first.locator('rect.primary-bar').first()).toBeVisible();
 for(const item of await bars(first))expect(hex(item.color)).toBe(hex(getSpatialMemberColor({level:'commune',memberId:item.code})));

 await page.locator('#state-axis input').fill('1');
 await expect.poll(async()=>page.locator('.temporal-current').textContent()).toContain('2019');
 await expect(first.locator('rect.primary-bar').first()).toBeVisible({timeout:90000});
 for(const item of await bars(first))expect(hex(item.color)).toBe(hex(getSpatialMemberColor({level:'commune',memberId:item.code})));
 await page.locator('#state-axis input').fill('0');
 const firstAfter=await bars(first);
 const selectedCode=firstAfter[0].code;
 await first.locator('rect.primary-bar').first().click();
 await expect(first.locator('rect.primary-bar.spatial-selected')).toHaveCount(1,{timeout:30000});
 const highlighted=(await bars(first)).find(item=>item.code===selectedCode);
 expect(hex(highlighted.color)).toBe(hex(getSpatialMemberColor({level:'commune',memberId:selectedCode})));
 expect(highlighted.selected).toBe(true);
 await page.locator('#spatial-selection-clear').click();

 const third=await newRanking();
 for(const item of await bars(third))expect(hex(item.color)).toBe(hex(getSpatialMemberColor({level:'commune',memberId:item.code})));
 expect(errors).toEqual([]);
 console.log(`Ranking color browser check passed: ${firstColors.length} colored bars; ${common.length} shared communes across indicators; code labels, playback, cross-selection, newly created third card.`);
}finally{await browser.close();}
