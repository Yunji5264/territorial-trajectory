import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from '@playwright/test';

const root=fileURLToPath(new URL('../',import.meta.url));
const output=path.join(root,'docs');
await fs.mkdir(output,{recursive:true});

const width=2240;
const participants=[
 ['user','用户'],
 ['app','App Controller'],
 ['store','Dashboard Store'],
 ['workbench','Workbench'],
 ['dynamic','Dynamic Renderers'],
 ['server','Node API'],
 ['repo','DataRepository'],
 ['measure','Calculated Service'],
 ['synthetic','Synthetic Renderer'],
 ['scope','Scope Map'],
];
const left=130,right=width-130,step=(right-left)/(participants.length-1);
const x=Object.fromEntries(participants.map(([id],index)=>[id,left+step*index]));
const rows=[];
const phase=(title,subtitle='')=>rows.push({kind:'phase',title,subtitle,height:70});
const message=(from,to,label,options={})=>rows.push({kind:'message',from,to,label,height:64,...options});
const note=(label,options={})=>rows.push({kind:'note',label,height:62,...options});

phase('1  启动与轨迹加载','浏览器取得 catalog，并由后端从 analytical zone 构建标准化 trajectory payload');
message('app','server','GET /api/catalog');
message('server','repo','catalog()');
message('repo','server','trajectories[]',{return:true});
message('server','app','catalog',{return:true});
message('app','server','GET /api/trajectory/TRAJ1');
message('server','repo','load(TRAJ1)');
note('读取 metadata、Parquet、thematic framework 与空间层级；逐 State 过滤并聚合 Existing indicators',{from:'repo',to:'repo'});
message('repo','server','normalized trajectory payload',{return:true});
message('server','app','trajectory',{return:true});

phase('2  Dashboard 初始化','创建共享状态、KPI 和首个主图，并进入第一个真实 State');
message('app','store','load(trajectory)');
message('app','store','add KPI visuals + initial main visual');
message('app','app','changeState(0)',{self:true});
message('app','store','setState(0)');
message('store','workbench','selected visual + current State',{return:true});
message('store','dynamic','render active visual instances',{return:true});

phase('3  Dynamic contextual evaluation','每个 visual 使用自己的 indicator、空间/时间层级和成员选择');
note('alt  Existing indicator',{frame:'start',from:'dynamic',to:'repo'});
message('dynamic','server','POST /indicator-view (State + granularity + filters)');
message('server','repo','indicatorView(context)');
message('repo','server','value + grouped members',{return:true});
message('server','dynamic','contextual view',{return:true});
note('else  Calculated indicator',{frame:'else',from:'dynamic',to:'measure'});
message('dynamic','server','POST /indicator-view');
message('server','measure','evaluate(context)');
message('measure','repo','load State-scoped dependencies');
message('repo','measure','source rows + hierarchy',{return:true});
message('measure','measure','evaluate_context() at requested grain',{self:true});
message('measure','server','measure value + groups',{return:true});
message('server','dynamic','contextual calculated view',{return:true});
note('end  Both branches return the same visualization-facing result shape',{frame:'end',from:'dynamic',to:'repo'});
message('dynamic','dynamic','D3 data join + animated render',{self:true});

phase('4  Spatial context map','State analytical scope stays fixed; only the display context changes during zoom');
message('app','server','GET /scope-context?state=0&display=country');
message('server','repo','resolve parent hierarchy + TopoJSON layers');
message('repo','server','layered boundaries + viewport frame',{return:true});
message('server','app','ScopeContext',{return:true});
message('app','scope','setContext(context)');
message('scope','scope','project, fit, highlight actual scope',{self:true});

phase('5  Synthetic coverage','Synthetic derives one trajectory-level summary per distinct Dynamic indicator ID');
message('store','app','dynamicIndicators changed',{return:true});
message('app','synthetic','ensure summary for each distinct indicator');
message('synthetic','server','load/evaluate indicator across every State');
message('server','repo','Existing series / source context');
message('server','measure','Calculated series when contextual');
message('repo','server','State values',{return:true});
message('measure','server','contextual State values',{return:true});
message('server','synthetic','complete trajectory series',{return:true});
message('synthetic','synthetic','render line + KPI + statistics + table',{self:true});

phase('6  统一播放与同步','只有一个 playback controller；UI 可平滑过渡，但不生成中间分析值');
message('user','app','Play / Pause / scrub / choose State');
message('app','store','setState(newIndex)');
message('store','dynamic','update all compatible Dynamic visuals',{return:true});
message('store','workbench','refresh current context and editor',{return:true});
message('app','synthetic','move every applicable playback marker');
message('app','scope','refresh contextual map for current State');
note('NaturalTrajectory：slider 只落在真实 temporal States；CustomizedTrajectory：离散 S1…Sn',{from:'app',to:'synthetic'});

const top=132,participantY=top,participantH=72,sequenceTop=participantY+participantH+38;
let cursor=sequenceTop;
for(const row of rows){row.y=cursor+row.height/2;cursor+=row.height;}
const height=cursor+175;

const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const line=(x1,y1,x2,y2,attrs='')=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${attrs}/>`;
const text=(px,py,value,attrs='')=>`<text x="${px}" y="${py}" ${attrs}>${esc(value)}</text>`;
const multiline=(px,py,value,attrs='')=>{
 const parts=String(value).split('\n');
 return `<text x="${px}" y="${py}" ${attrs}>${parts.map((part,index)=>`<tspan x="${px}" dy="${index?20:0}">${esc(part)}</tspan>`).join('')}</text>`;
};

let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<defs>
 <marker id="arrow" markerWidth="10" markerHeight="10" refX="9" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L0,6 L9,3 z" fill="#175d47"/></marker>
 <filter id="shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="5" stdDeviation="8" flood-color="#173e32" flood-opacity=".12"/></filter>
 <linearGradient id="header" x1="0" x2="1"><stop offset="0" stop-color="#123f32"/><stop offset="1" stop-color="#267159"/></linearGradient>
 <style>
  text{font-family:"Segoe UI","Microsoft YaHei UI","Microsoft YaHei",sans-serif;fill:#172b24}
  .label{font-size:15px;font-weight:600}
  .participant{font-size:17px;font-weight:700;fill:#f8fff9}
  .phase-title{font-size:22px;font-weight:750;fill:#174b3a}
  .phase-subtitle{font-size:14px;fill:#60736a}
  .note{font-size:14px;font-weight:600;fill:#4c6057}
 </style>
</defs>
<rect width="${width}" height="${height}" fill="#f5f7f3"/>
<rect width="${width}" height="104" fill="url(#header)"/>
${text(66,49,'Territorial Trajectory Visualization',`font-size="30" font-weight="760" style="fill:#fff"`)}
${text(66,78,'Main execution sequence · current implementation',`font-size="16" style="fill:#d7ebe2"`)}
${text(width-66,63,'DYNAMIC  →  CONTEXT  →  SYNTHETIC',`text-anchor="end" font-size="15" font-weight="700" letter-spacing="2" style="fill:#bde1d2"`)}
`;

for(const [id,label] of participants){
 const px=x[id],boxW=184;
 svg+=`<rect x="${px-boxW/2}" y="${participantY}" width="${boxW}" height="${participantH}" rx="13" fill="#205c48" filter="url(#shadow)"/>`;
 svg+=multiline(px,participantY+43,label,`class="participant" text-anchor="middle"`);
 svg+=line(px,participantY+participantH,px,height-96,`stroke="#95a89f" stroke-width="1.5" stroke-dasharray="7 8"`);
}

let frameStart=null,frameElse=null;
for(const row of rows){
 if(row.kind==='phase'){
  svg+=`<rect x="44" y="${row.y-row.height/2+7}" width="${width-88}" height="${row.height-14}" rx="12" fill="#e5eee8" stroke="#c7d8cf"/>`;
  svg+=text(70,row.y-2,row.title,`class="phase-title"`);
  svg+=text(70,row.y+22,row.subtitle,`class="phase-subtitle"`);
  continue;
 }
 if(row.kind==='note'){
  const x1=row.from?x[row.from]-92:70,x2=row.to?x[row.to]+92:width-70;
  if(row.frame==='start')frameStart={x1,x2,y:row.y-row.height/2};
  if(row.frame==='else')frameElse=row.y;
  if(row.frame==='end'&&frameStart){
   const bottom=row.y+row.height/2;
   svg+=`<rect x="${frameStart.x1}" y="${frameStart.y}" width="${frameStart.x2-frameStart.x1}" height="${bottom-frameStart.y}" rx="8" fill="none" stroke="#70877c" stroke-width="1.5"/>`;
   if(frameElse)svg+=line(frameStart.x1,frameElse-row.height/2,frameStart.x2,frameElse-row.height/2,`stroke="#a3b3ab" stroke-width="1.2" stroke-dasharray="5 5"`);
  }
  svg+=`<rect x="${x1}" y="${row.y-20}" width="${Math.max(210,x2-x1)}" height="40" rx="8" fill="#fffaf0" stroke="#ddcfaa"/>`;
  svg+=text(x1+15,row.y+5,row.label,`class="note"`);
  continue;
 }
 const x1=x[row.from],x2=x[row.to],y=row.y;
 if(row.self||row.from===row.to){
  const w=74,h=34,leftward=x1>width-300,direction=leftward?-1:1,labelW=Math.max(160,row.label.length*8.2),labelX=leftward?x1-labelW-8:x1+8;
  svg+=`<path d="M ${x1} ${y-14} h ${direction*w} v ${h} h ${-direction*w}" fill="none" stroke="#175d47" stroke-width="2" marker-end="url(#arrow)"/>`;
  svg+=`<rect x="${labelX}" y="${y-35}" width="${labelW}" height="25" rx="6" fill="#f5f7f3"/>`;
  svg+=text(labelX+8,y-17,row.label,`class="label"`);
 }else{
  const reverse=x2<x1,start=reverse?x1-5:x1+5,end=reverse?x2+5:x2-5;
  svg+=line(start,y,end,y,`stroke="${row.return?'#61756b':'#175d47'}" stroke-width="2" ${row.return?'stroke-dasharray="7 5"':''} marker-end="url(#arrow)"`);
  const mid=(x1+x2)/2,labelW=Math.min(Math.abs(x2-x1)-20,Math.max(120,row.label.length*7.7));
  svg+=`<rect x="${mid-labelW/2}" y="${y-29}" width="${labelW}" height="23" rx="5" fill="#f5f7f3" opacity=".96"/>`;
  svg+=text(mid,y-12,row.label,`class="label" text-anchor="middle"`);
 }
}

svg+=`<rect x="44" y="${height-75}" width="${width-88}" height="42" rx="10" fill="#173f33"/>
${text(68,height-49,'实线：调用或状态更新    虚线：返回值    共享 Store 驱动同步；图表之间不直接调用',`font-size="14" font-weight="650" style="fill:#e9f5ef"`)}
</svg>`;

const svgPath=path.join(output,'visualization-main-sequence.svg');
const pngPath=path.join(output,'visualization-main-sequence.png');
await fs.writeFile(svgPath,svg,'utf8');
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
 await page.goto(pathToFileURL(svgPath).href);
 await page.locator('svg').screenshot({path:pngPath});
}finally{
 await browser.close();
}
console.log(svgPath);
console.log(pngPath);
