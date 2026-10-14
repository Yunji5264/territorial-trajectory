import {chromium,expect as playwrightExpect} from '@playwright/test';
const expect=playwrightExpect.configure({timeout:60000});
const base=process.env.TRAJECTORY_TEST_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1100},reducedMotion:'reduce'});page.setDefaultTimeout(60000);
const errors=[];page.on('pageerror',error=>errors.push(error.message));
try{
 await page.goto(base);await expect(page.locator('#status')).toContainText('TRAJ1 loaded');
 await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:'Map visualization'}).click();
 const mapId=await page.locator('#visual-gallery .visual-instance').last().getAttribute('data-visual-id');
 const map=page.locator(`#visual-gallery .visual-instance[data-visual-id="${mapId}"]`);
 await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I3');await page.getByLabel('View spatial granularity').selectOption('commune');
 await expect(map.locator('path.scope-feature')).toHaveCount(327);
 await expect(map.locator('.map-no-data-label')).toHaveText('No data');
 await expect(map.locator('.map-gradient-bar')).toHaveCount(0);
 await expect(map.locator('.map-legend-max,.map-legend-min')).toHaveCount(0);
 await page.locator('#state-axis input[type=range]').fill('1');
 await expect(map.locator('.map-gradient-bar')).toHaveCount(1);
 await expect(map.locator('.map-legend-defs stop')).toHaveCount(11);
 await expect(map.locator('.map-legend-max')).not.toBeEmpty();await expect(map.locator('.map-legend-min')).not.toBeEmpty();
 const legend=await map.locator('.visual-canvas svg').evaluate(svg=>{
  const max=svg.querySelector('.map-legend-max'),min=svg.querySelector('.map-legend-min'),nodata=svg.querySelector('.map-no-data-label'),bar=svg.querySelector('.map-gradient-bar');
  return {max:max.textContent,min:min.textContent,maxY:Number(max.getAttribute('y')),minY:Number(min.getAttribute('y')),font:[max,min,nodata].map(node=>[getComputedStyle(node).fontFamily,getComputedStyle(node).fontSize,getComputedStyle(node).fontWeight,getComputedStyle(node).fill]),barFill:bar.getAttribute('fill'),stops:[...svg.querySelectorAll('.map-legend-defs stop')].map(node=>node.getAttribute('stop-color'))};
 });
 expect(legend.maxY).toBeLessThan(legend.minY);expect(new Set(legend.font.map(x=>JSON.stringify(x))).size).toBe(1);expect(legend.barFill).toMatch(/^url\(#indicator-map-gradient-\d+\)$/);
 expect(legend.stops[0]).not.toBe(legend.stops.at(-1));await expect(map.locator('text.map-legend')).toHaveCount(0);
 await map.screenshot({path:'test-results/map-gradient-legend.png'});
 await page.locator('#state-axis input[type=range]').fill('0');await expect(map.locator('.map-gradient-bar')).toHaveCount(0);
 await expect(map.locator('.map-legend-max,.map-legend-min')).toHaveCount(0);await expect(map.locator('.map-no-data-label')).toHaveText('No data');
 await page.locator('#state-axis input[type=range]').fill('1');
 await page.locator('#add-visualization-sidebar').click();await page.getByRole('button',{name:'Ring visualization'}).click();
 const ringId=await page.locator('#visual-gallery .visual-instance').last().getAttribute('data-visual-id');
 const ring=page.locator(`#visual-gallery .visual-instance[data-visual-id="${ringId}"]`);
 await page.locator('#state-axis input[type=range]').fill('2');
 await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I68');
 await page.getByLabel('View spatial granularity').selectOption('commune');
 await expect(ring.locator('path.ring-segment')).toHaveCount(10);await expect(ring.locator('.ring-legend-item')).toHaveCount(10);
 await expect(ring.locator('.ring-callout-label')).toHaveCount(10);await expect(ring.locator('.ring-callout-line')).toHaveCount(10);
 const details=await ring.evaluate(card=>{
  const paths=[...card.querySelectorAll('path.ring-segment')],legends=[...card.querySelectorAll('.ring-legend-item')],labels=[...card.querySelectorAll('.ring-callout-label')],lines=[...card.querySelectorAll('.ring-callout-line')];
  const svg=card.querySelector('.ring-plot svg');return {position:card.querySelector('.ring-layout').dataset.position,radius:Number(svg.dataset.radius),fontSize:parseFloat(getComputedStyle(labels[0]).fontSize),colors:paths.map((path,i)=>[path.getAttribute('fill'),getComputedStyle(legends[i].querySelector('.ring-legend-swatch')).backgroundColor]),names:legends.map(item=>item.textContent),labels:labels.map(item=>item.textContent),linePoints:lines.map(item=>item.getAttribute('points')),segmentPaths:paths.map(path=>path.getAttribute('d'))};
 });
 expect(details.colors.every(([fill,swatch])=>swatch===pageColor(fill))).toBe(true);
 expect(details.names.every(Boolean)).toBe(true);expect(details.labels.every(label=>/\d.*\(.+%\)/.test(label)&&!/(NaN|Infinity)/.test(label))).toBe(true);
 expect(details.linePoints.every(points=>points.split(' ').length===3)).toBe(true);
 const fit=await ring.evaluate(card=>{const canvas=card.querySelector('.visual-canvas'),legend=card.querySelector('.ring-legend'),svg=card.querySelector('.ring-plot svg'),labels=[...card.querySelectorAll('.ring-callout-label')];return {canvasHeight:canvas.clientHeight,legendBottom:legend.getBoundingClientRect().bottom-canvas.getBoundingClientRect().top,labelBottom:Math.max(...labels.map(label=>label.getBoundingClientRect().bottom)),svgBottom:svg.getBoundingClientRect().bottom,legendTop:legend.getBoundingClientRect().top,svgHeight:svg.getBoundingClientRect().height,viewBox:svg.getAttribute('viewBox'),labelYs:labels.map(label=>Number(label.getAttribute('y')))};});
 console.log(JSON.stringify({ringGridFit:fit}));
 expect(fit.legendBottom).toBeLessThanOrEqual(fit.canvasHeight+2);
 expect(fit.labelBottom).toBeLessThanOrEqual(fit.svgBottom+1);
 expect(fit.labelBottom).toBeLessThan(fit.legendTop);
 await ring.screenshot({path:'test-results/map-ring-grid.png'});
 await ring.locator('path.ring-segment').first().click();await expect(ring.locator('path.ring-segment.spatial-selected')).toHaveCount(1);
 await expect(ring.locator('.ring-legend-item')).toHaveCount(10);await expect(ring.locator('.ring-callout-label')).toHaveCount(10);
 const selectedGeometry=await ring.evaluate(card=>({paths:[...card.querySelectorAll('path.ring-segment')].map(path=>path.getAttribute('d')),lines:[...card.querySelectorAll('.ring-callout-line')].map(line=>line.getAttribute('points'))}));
 expect(selectedGeometry.paths).toEqual(details.segmentPaths);expect(selectedGeometry.lines).toEqual(details.linePoints);
 const indicatorRequests=[];page.on('request',request=>{if(request.url().includes('/indicator-view'))indicatorRequests.push(request.url());});
 await ring.getByRole('button',{name:/Focus visualization/}).click();await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','focus');
 await expect(ring.locator('.ring-layout')).toHaveAttribute('data-position','right');await expect(ring.locator('.ring-callout-label')).toHaveCount(10);
 const focus=await ring.evaluate(card=>{
  const svg=card.querySelector('.ring-plot svg'),legend=card.querySelector('.ring-legend'),labels=[...card.querySelectorAll('.ring-callout-label')],lines=[...card.querySelectorAll('.ring-callout-line')],paths=[...card.querySelectorAll('path.ring-segment')];
  const groups={left:[],right:[]};for(const label of labels){const bounds=label.getBoundingClientRect();groups[label.__data__.side].push({index:label.__data__.index,y:Number(label.getAttribute('y')),desiredY:label.__data__.desiredY,top:bounds.top,bottom:bounds.bottom});}
  return {radius:Number(svg.dataset.radius),fontSize:parseFloat(getComputedStyle(labels[0]).fontSize),svg:svg.getBoundingClientRect(),legend:legend.getBoundingClientRect(),groups,lineEnds:lines.map(line=>line.getAttribute('points').trim().split(/\s+/).at(-1).split(',').map(Number)),labelYs:labels.map(label=>Number(label.getAttribute('y'))),colors:paths.map(path=>path.getAttribute('fill')),twoLine:labels.every(label=>label.querySelectorAll('tspan').length===2)};
 });
 console.log(JSON.stringify({ringFocusFit:focus}));
 expect(focus.radius).toBeGreaterThan(details.radius);expect(focus.fontSize).toBeGreaterThan(details.fontSize);expect(focus.legend.left).toBeGreaterThanOrEqual(focus.svg.right-2);expect(focus.twoLine).toBe(true);
 for(const side of Object.values(focus.groups)){const ordered=[...side].sort((a,b)=>a.y-b.y);expect(ordered.slice(1).every((item,index)=>item.top>=ordered[index].bottom-1)).toBe(true);expect(ordered.map(item=>item.index)).toEqual([...side].sort((a,b)=>a.desiredY-b.desiredY).map(item=>item.index));}
 expect(focus.lineEnds.map(point=>point[1])).toEqual(focus.labelYs);expect(indicatorRequests).toHaveLength(0);
 expect(focus.colors).toEqual(details.colors.map(([fill])=>fill));
 await ring.screenshot({path:'test-results/map-ring-focus.png'});
 await page.locator('#dynamic-back-grid').click();await ring.getByRole('button',{name:/Compare visualization/}).click();
 await map.locator('.compare-candidate-action').click();await expect(page.locator('#dynamic-visual-grid')).toHaveAttribute('data-layout-mode','compare');
 await expect(ring.locator('.ring-callout-label')).toHaveCount(10);await expect(ring.locator('.ring-legend-item')).toHaveCount(10);
 await expect(ring.locator('.ring-layout')).toHaveAttribute('data-position','below');expect(indicatorRequests).toHaveLength(0);
 await ring.screenshot({path:'test-results/map-ring-compare.png'});
 await page.locator('#dynamic-back-grid').click();
 await page.locator('.chart-panel').click();await page.getByRole('button',{name:'Ring visualization'}).click();
 await page.getByLabel('Primary indicator',{exact:true}).selectOption('TRAJ1-I68');
 await page.getByLabel('View spatial granularity').selectOption('commune');
 await expect.poll(()=>page.locator('#main-chart path.slice').count()).toBeGreaterThan(1);
 const mainCount=await page.locator('#main-chart path.slice').count();
 await expect(page.locator('#main-chart .ring-legend-item')).toHaveCount(mainCount);
 const mainCalloutCount=await page.locator('#main-chart .ring-callout-label').count();expect(mainCalloutCount).toBeGreaterThan(0);expect(mainCalloutCount).toBeLessThanOrEqual(mainCount);
 await page.locator('#state-axis input[type=range]').fill('0');
 await expect(ring.locator('.ring-callout-line,.ring-legend-item')).toHaveCount(0);
 await expect(ring).not.toContainText(/NaN|Infinity/);
 await page.locator('#state-axis input[type=range]').fill('1');
 await expect(ring.locator('.ring-callout-label')).toHaveCount(10);
 expect(errors).toEqual([]);
 console.log(JSON.stringify({mapLegend:legend,ring:details,gridFocusCompare:true,mainRing:true}));
}finally{await browser.close();}

function pageColor(hex){const rgb=parseInt(hex.slice(1),16);return `rgb(${rgb>>16&255}, ${rgb>>8&255}, ${rgb&255})`;}
