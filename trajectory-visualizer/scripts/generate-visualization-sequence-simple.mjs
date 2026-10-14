import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from '@playwright/test';

const root=fileURLToPath(new URL('../',import.meta.url));
const output=path.join(root,'docs');
await fs.mkdir(output,{recursive:true});

const width=2160;
const participants=[
 ['user','User'],
 ['browser','Browser Client'],
 ['context','Shared Visualization\nContext'],
 ['service','Data Service'],
 ['repository','Data Repository'],
 ['calculated','Calculated Indicator\nService'],
 ['spatial','Spatial Repository'],
 ['lake','MinIO Data Lake'],
];
const left=145,right=width-145,step=(right-left)/(participants.length-1);
const x=Object.fromEntries(participants.map(([id],index)=>[id,left+step*index]));
const rows=[];
const phase=(title,subtitle)=>rows.push({kind:'phase',title,subtitle,height:70});
const message=(from,to,label,options={})=>rows.push({kind:'message',from,to,label,height:54,...options});
const note=(label,options={})=>rows.push({kind:'note',label,height:54,...options});

phase('1  Load the trajectory','The client requests a normalized trajectory; storage remains behind the service layer.');
message('user','browser','Open the application and select a trajectory');
message('browser','service','GET catalog and trajectory');
message('service','repository','loadTrajectory(trajectoryId)');
message('repository','lake','Read catalog, metadata, Parquet facts and dimensions');
message('lake','repository','Analytical objects',{return:true});
message('repository','service','Normalized trajectory payload',{return:true});
message('service','browser','Trajectory, States and indicator metadata',{return:true});
message('browser','context','Initialize trajectory, current State and visual instances');
message('context','browser','Initial shared context notification',{return:true});

phase('2  Render a Dynamic visualization','Each visual keeps its own configuration and evaluates data in the shared State/filter context.');
message('browser','context','Read current State, temporal context and filters');
message('browser','service','Request indicator view at the visual granularity');
note('alt  Existing indicator',{frame:'start',from:'service',to:'lake'});
message('service','repository','Aggregate requested indicator');
message('repository','lake','Read or reuse facts and dimensions');
message('lake','repository','Source observations',{return:true});
message('repository','service','Value and grouped members',{return:true});
note('else  Calculated indicator',{frame:'else',from:'service',to:'lake'});
message('service','calculated','Evaluate measure in the requested context');
message('calculated','repository','Resolve dependencies and State-scoped rows');
message('repository','lake','Read or reuse dependency facts');
message('lake','repository','Dependency observations',{return:true});
message('repository','calculated','Dependency frames',{return:true});
message('calculated','service','Contextual value and groups',{return:true});
note('end  Both branches expose the same visualization result contract',{frame:'end',from:'service',to:'lake'});
message('service','browser','Indicator value, groups and granularity',{return:true});
message('browser','browser','Render or transition the selected chart',{self:true});

phase('3  Resolve spatial boundaries','Spatial scope and indicator maps use authoritative hierarchy and topology resources.');
message('browser','service','Request scope context or indicator geometry');
message('service','spatial','Resolve parents, members and boundary layers');
message('spatial','lake','Read TopoJSON shards and spatial reference');
message('lake','spatial','Features and hierarchy metadata',{return:true});
message('spatial','service','Layered FeatureCollection and viewport frame',{return:true});
message('service','browser','Spatial context or indicator geometry',{return:true});
message('browser','browser','Project, fit, color and highlight boundaries',{self:true});

phase('4  Build Synthetic summaries','Coverage is derived from every distinct indicator used by Dynamic visualizations.');
message('context','browser','Distinct Dynamic indicator IDs changed',{return:true});
message('browser','service','Evaluate each distinct indicator across all States');
note('The Data Service reuses the Existing/Calculated evaluation path above.',{from:'service',to:'calculated'});
message('service','browser','Complete trajectory series for each indicator',{return:true});
message('browser','browser','Render one global line, KPI and summary per indicator',{self:true});

phase('5  Playback and cross-filter synchronization','One shared context drives every compatible Dynamic visual and every Synthetic playback marker.');
message('user','browser','Play, pause, scrub, choose a State or select a member');
message('browser','context','Update State, temporal context or spatial filter');
message('context','browser','Notify all subscribed visualizations',{return:true});
message('browser','service','Refresh affected contextual views');
message('service','browser','Updated values and groups',{return:true});
message('browser','browser','Animate Dynamic visuals and move Synthetic markers',{self:true});
note('Only real trajectory States are evaluated. Animation never creates intermediate analytical values.',{from:'browser',to:'service'});

const top=132,participantY=top,participantH=82,sequenceTop=participantY+participantH+40;
let cursor=sequenceTop;
for(const row of rows){row.y=cursor+row.height/2;cursor+=row.height;}
const height=cursor+172;

const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const line=(x1,y1,x2,y2,attrs='')=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${attrs}/>`;
const text=(px,py,value,attrs='')=>`<text x="${px}" y="${py}" ${attrs}>${esc(value)}</text>`;
const multiline=(px,py,value,attrs='')=>`<text x="${px}" y="${py}" ${attrs}>${String(value).split('\n').map((part,index)=>`<tspan x="${px}" dy="${index?20:0}">${esc(part)}</tspan>`).join('')}</text>`;

let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<defs>
 <marker id="arrow" markerWidth="10" markerHeight="10" refX="9" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L0,6 L9,3 z" fill="#175d47"/></marker>
 <filter id="shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="5" stdDeviation="8" flood-color="#173e32" flood-opacity=".12"/></filter>
 <linearGradient id="header" x1="0" x2="1"><stop offset="0" stop-color="#123f32"/><stop offset="1" stop-color="#267159"/></linearGradient>
 <style>
  text{font-family:"Segoe UI",Arial,sans-serif;fill:#172b24}
  .label{font-size:15px;font-weight:600}
  .participant{font-size:16px;font-weight:700;fill:#f8fff9}
  .phase-title{font-size:22px;font-weight:750;fill:#174b3a}
  .phase-subtitle{font-size:14px;fill:#60736a}
  .note{font-size:14px;font-weight:600;fill:#4c6057}
 </style>
</defs>
<rect width="${width}" height="${height}" fill="#f5f7f3"/>
<rect width="${width}" height="104" fill="url(#header)"/>
${text(66,49,'Territorial Trajectory Visualization',`font-size="30" font-weight="760" style="fill:#fff"`)}
${text(66,78,'Simplified runtime sequence',`font-size="16" style="fill:#d7ebe2"`)}
${text(width-66,63,'LOAD  →  EVALUATE  →  RENDER  →  SYNCHRONIZE',`text-anchor="end" font-size="15" font-weight="700" letter-spacing="2" style="fill:#bde1d2"`)}
`;

for(const [id,label] of participants){
 const px=x[id],boxW=236;
 svg+=`<rect x="${px-boxW/2}" y="${participantY}" width="${boxW}" height="${participantH}" rx="13" fill="#205c48" filter="url(#shadow)"/>`;
 const lines=label.split('\n'),labelY=participantY+(lines.length===1?49:38);
 svg+=multiline(px,labelY,label,`class="participant" text-anchor="middle"`);
 svg+=line(px,participantY+participantH,px,height-96,`stroke="#95a89f" stroke-width="1.5" stroke-dasharray="7 8"`);
}

let frameStart=null,frameElse=null;
for(const row of rows){
 if(row.kind==='phase'){
  svg+=`<rect x="44" y="${row.y-row.height/2+8}" width="${width-88}" height="${row.height-16}" rx="12" fill="#e5eee8" stroke="#c7d8cf"/>`;
  svg+=text(70,row.y-3,row.title,`class="phase-title"`);
  svg+=text(70,row.y+23,row.subtitle,`class="phase-subtitle"`);
  continue;
 }
 if(row.kind==='note'){
  const x1=row.from?x[row.from]-112:70,x2=row.to?x[row.to]+112:width-70;
  if(row.frame==='start')frameStart={x1,x2,y:row.y-row.height/2};
  if(row.frame==='else')frameElse=row.y;
  if(row.frame==='end'&&frameStart){
   const bottom=row.y+row.height/2;
   svg+=`<rect x="${frameStart.x1}" y="${frameStart.y}" width="${frameStart.x2-frameStart.x1}" height="${bottom-frameStart.y}" rx="8" fill="none" stroke="#70877c" stroke-width="1.5"/>`;
   if(frameElse)svg+=line(frameStart.x1,frameElse-row.height/2,frameStart.x2,frameElse-row.height/2,`stroke="#a3b3ab" stroke-width="1.2" stroke-dasharray="5 5"`);
   frameStart=null;frameElse=null;
  }
  svg+=`<rect x="${x1}" y="${row.y-20}" width="${Math.max(210,x2-x1)}" height="40" rx="8" fill="#fffaf0" stroke="#ddcfaa"/>`;
  svg+=text(x1+15,row.y+5,row.label,`class="note"`);
  continue;
 }
 const x1=x[row.from],x2=x[row.to],y=row.y;
 if(row.self||row.from===row.to){
  const w=76,h=34,leftward=x1>width-310,direction=leftward?-1:1,labelW=Math.max(170,row.label.length*8),labelX=leftward?x1-labelW-8:x1+8;
  svg+=`<path d="M ${x1} ${y-14} h ${direction*w} v ${h} h ${-direction*w}" fill="none" stroke="#175d47" stroke-width="2" marker-end="url(#arrow)"/>`;
  svg+=`<rect x="${labelX}" y="${y-35}" width="${labelW}" height="25" rx="6" fill="#f5f7f3"/>`;
  svg+=text(labelX+8,y-17,row.label,`class="label"`);
 }else{
  const reverse=x2<x1,start=reverse?x1-5:x1+5,end=reverse?x2+5:x2-5;
  svg+=line(start,y,end,y,`stroke="${row.return?'#61756b':'#175d47'}" stroke-width="2" ${row.return?'stroke-dasharray="7 5"':''} marker-end="url(#arrow)"`);
  const mid=(x1+x2)/2,labelW=Math.min(Math.abs(x2-x1)-18,Math.max(118,row.label.length*7.4));
  svg+=`<rect x="${mid-labelW/2}" y="${y-29}" width="${labelW}" height="23" rx="5" fill="#f5f7f3" opacity=".96"/>`;
  svg+=text(mid,y-12,row.label,`class="label" text-anchor="middle"`);
 }
}

svg+=`<rect x="44" y="${height-75}" width="${width-88}" height="42" rx="10" fill="#173f33"/>
${text(68,height-49,'Solid arrows: calls and updates    Dashed arrows: returns    Shared context synchronizes visuals without chart-to-chart coupling',`font-size="14" font-weight="650" style="fill:#e9f5ef"`)}
</svg>`;

const svgPath=path.join(output,'visualization-main-sequence-simple.svg');
const pngPath=path.join(output,'visualization-main-sequence-simple.png');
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
