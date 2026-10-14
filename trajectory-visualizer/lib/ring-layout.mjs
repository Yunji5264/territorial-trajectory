const clamp=(value,minimum,maximum)=>Math.max(minimum,Math.min(maximum,value));

export function ringResponsiveLayout(width,height,count=0){
 width=Math.max(240,Number(width)||500);height=Math.max(180,Number(height)||260);count=Math.max(0,Number(count)||0);
 const focus=width>=780&&height>=360,legendPosition=focus?'right':'below';
 const labelFontSize=focus?clamp(width/92,12,13):width>=560?11:10;
 const twoLine=focus&&height>=430;
 const legendFontSize=focus?12:width>=520?10.5:10;
 const legendColumns=legendPosition==='below'?(width>=620?3:2):1;
 const legendRows=Math.ceil(count/legendColumns);
 const legendWidth=legendPosition==='right'?clamp(width*.22,190,260):width;
 const legendHeight=legendPosition==='below'?Math.max(0,legendRows*(legendFontSize*1.45)+12):height;
 const gap=legendPosition==='right'?clamp(width*.014,12,18):6;
 const plotWidth=Math.max(230,width-(legendPosition==='right'?legendWidth+gap:0));
 const plotHeight=legendPosition==='right'?height:Math.max(150,height-legendHeight-gap);
 const labelColumnWidth=clamp(plotWidth*(focus?0.205:0.23),88,focus?178:125);
 const horizontalRadius=Math.max(28,(plotWidth-2*labelColumnWidth-34)/2);
 const radius=clamp(Math.min(plotHeight*(twoLine?.37:.35),horizontalRadius),28,focus?235:125);
 const cx=plotWidth/2,cy=plotHeight/2;
 return {width,height,focus,legendPosition,legendColumns,legendRows,legendWidth,legendHeight,gap,
  plotWidth,plotHeight,labelFontSize,legendFontSize,twoLine,labelColumnWidth,radius,innerRadius:radius*.54,cx,cy};
}

export function fitRingCenterLabel(label,innerRadius,fontSize=10){
 label=String(label??'');const maximum=Math.max(3,Math.floor(innerRadius*1.65/(fontSize*.58)));
 return label.length<=maximum?label:`${label.slice(0,Math.max(2,maximum-1))}…`;
}

function distribute(items,{minimum,maximum,gap}){
 if(!items.length)return;
 items.sort((a,b)=>a.desiredY-b.desiredY||a.index-b.index);
 const available=Math.max(0,maximum-minimum),effectiveGap=Math.min(gap,items.length>1?available/(items.length-1):gap);
 items[0].y=clamp(items[0].desiredY,minimum,maximum);
 for(let index=1;index<items.length;index++)items[index].y=Math.max(clamp(items[index].desiredY,minimum,maximum),items[index-1].y+effectiveGap);
 if(items.at(-1).y>maximum){items.at(-1).y=maximum;for(let index=items.length-2;index>=0;index--)items[index].y=Math.min(items[index].y,items[index+1].y-effectiveGap);}
 if(items[0].y<minimum){const shift=minimum-items[0].y;for(const item of items)item.y+=shift;}
}

// D3 pie angles start at twelve o'clock. Labels use two stable columns so
// collision resolution preserves angular top-to-bottom order on each side.
export function ringCallouts(arcs,{cx,cy,radius,width,height,labelColumnWidth,labelFontSize=10,twoLine=false}){
 labelColumnWidth=labelColumnWidth??clamp(width*.24,74,130);
 const labelX={left:labelColumnWidth-10,right:width-labelColumnWidth+10};
 const elbowRadius=radius+clamp(radius*.1,8,14),desiredRadius=radius+clamp(radius*.18,14,24);
 const items=arcs.map((arc,index)=>{
  const angle=(arc.startAngle+arc.endAngle)/2,sine=Math.sin(angle),cosine=Math.cos(angle),side=sine>=0?'right':'left',direction=side==='right'?1:-1;
  return {arc,index,side,startX:cx+sine*radius,startY:cy-cosine*radius,
   bendX:cx+direction*elbowRadius,bendY:cy-cosine*elbowRadius,desiredY:cy-cosine*desiredRadius,
   labelX:labelX[side],endX:labelX[side]-direction*6};
 });
 const lineHeight=labelFontSize*1.15,minimum=lineHeight*(twoLine?1.35:.8),maximum=height-minimum,gap=labelFontSize*(twoLine?2.6:1.7),visible=[];
 for(const side of ['left','right']){
  const group=items.filter(item=>item.side===side),capacity=Math.max(1,Math.floor((maximum-minimum)/gap)+1);
  const chosen=group.length<=capacity?group:[...group].sort((a,b)=>(b.arc.data.value??0)-(a.arc.data.value??0)||a.index-b.index).slice(0,capacity);
  distribute(chosen,{minimum,maximum,gap});visible.push(...chosen);
 }
 return visible.sort((a,b)=>a.index-b.index);
}
