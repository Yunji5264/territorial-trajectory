import test from 'node:test';
import assert from 'node:assert/strict';
import {dualBarLayout,measureChartContainer,rankingBarLayout} from '../lib/bar-layout.mjs';

test('chart measurement uses the inner container dimensions',()=>{
 const container={clientWidth:400,clientHeight:250,getBoundingClientRect:()=>({width:812.4,height:476.7})};
 assert.deepEqual(measureChartContainer(container),{width:812,height:477});
 const small={clientWidth:180,clientHeight:120,getBoundingClientRect:()=>({width:180,height:120})};
 assert.deepEqual(measureChartContainer(small),{width:180,height:120});
});

test('ranking geometry responds to both container height and member count',()=>{
 const compact=rankingBarLayout(700,300,10),tall=rankingBarLayout(700,600,10),many=rankingBarLayout(700,600,20);
 assert.ok(tall.plotHeight>compact.plotHeight);
 assert.ok(tall.rowStep>compact.rowStep);
 assert.ok(many.rowStep<tall.rowStep);
 assert.equal(tall.rowStep*tall.rows,tall.plotHeight);
});

test('dual bars have independent paired-series geometry and consume plot height',()=>{
 const ranking=rankingBarLayout(900,620,5),dual=dualBarLayout(900,620,5);
 assert.equal(dual.kind,'dual');
 assert.notDeepEqual(dual.margin,ranking.margin);
 assert.ok(dual.subHeight*2+dual.pairGap<dual.rowStep);
 assert.equal(dual.rowStep*dual.rows,dual.plotHeight);
 assert.ok(dual.rowOffset>=0);
});

test('dual geometry grows after a container resize instead of retaining a fixed height',()=>{
 const grid=dualBarLayout(600,260,10),focus=dualBarLayout(1100,640,10);
 assert.ok(focus.plotHeight>grid.plotHeight*2);
 assert.ok(focus.rowStep>grid.rowStep*2);
 assert.ok(focus.plotWidth>grid.plotWidth);
});
