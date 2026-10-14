const clamp=(value,minimum,maximum)=>Math.min(maximum,Math.max(minimum,value));

export function measureChartContainer(container,{fallbackWidth=600,fallbackHeight=260}={}){
 const rect=container?.getBoundingClientRect?.()||{};
 const width=Number(rect.width)||Number(container?.clientWidth)||fallbackWidth;
 const height=Number(rect.height)||Number(container?.clientHeight)||fallbackHeight;
 return {width:Math.max(1,Math.round(width)),height:Math.max(1,Math.round(height))};
}

export function rankingBarLayout(width,height,count){
 const rows=Math.max(1,Number(count)||1),compact=width<520;
 const margin={top:compact?24:28,right:compact?46:62,bottom:34,left:clamp(width*(compact ? .32 : .25),82,150)};
 const plotWidth=Math.max(48,width-margin.left-margin.right);
 const plotHeight=Math.max(48,height-margin.top-margin.bottom);
 const maximumBarHeight=compact?24:34;
 // Once bars reach their thickness cap, stop expanding the rows too. Renderers
 // anchor row zero under the top axis, leaving unused plot height below the group.
 const rowStep=Math.min(plotHeight/rows,maximumBarHeight/.68);
 const barHeight=Math.min(maximumBarHeight,Math.max(.8,rowStep*.68));
 return {kind:'ranking',width,height,rows,compact,margin,plotWidth,plotHeight,rowStep,barHeight,maximumBarHeight,rowOffset:(rowStep-barHeight)/2};
}

export function measureSvgLabelWidth(svg,labels,className){
 if(!svg||!labels.length)return 0;
 const probe=svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg','text');
 probe.setAttribute('class',className);probe.setAttribute('visibility','hidden');svg.append(probe);
 const width=Math.max(...labels.map(label=>{probe.textContent=String(label??'');return probe.getComputedTextLength();}));
 probe.remove();return width;
}

export function dualBarLayout(width,height,count,labelWidth=0){
 const rows=Math.max(1,Number(count)||1),compact=width<560;
 const right=compact?48:70,estimatedLeft=clamp(width*(compact ? .34 : .26),88,155);
 const margin={top:compact?34:42,right,bottom:20,left:Math.min(Math.max(estimatedLeft,Math.ceil(labelWidth)+12),Math.max(24,width-right-80))};
 const plotWidth=Math.max(48,width-margin.left-margin.right);
 const plotHeight=Math.max(48,height-margin.top-margin.bottom);
 const maximumSubHeight=compact?13:18,maximumPairGap=compact?5:7;
 // Keep paired (and missing-series single) bars in bounded, top-anchored rows.
 const rowStep=Math.min(plotHeight/rows,maximumSubHeight/.34);
 const subHeight=Math.min(maximumSubHeight,Math.max(.65,rowStep*.34));
 const pairGap=Math.min(maximumPairGap,Math.max(.35,rowStep*.08));
 const pairHeight=subHeight*2+pairGap;
 const singleHeight=Math.min(compact?24:34,Math.max(subHeight,rowStep*.58));
 return {kind:'dual',width,height,rows,compact,margin,plotWidth,plotHeight,rowStep,subHeight,pairGap,pairHeight,singleHeight,maximumSubHeight,rowOffset:(rowStep-pairHeight)/2};
}

// Coordinates are relative to the plot origin; `top` lets another renderer use SVG coordinates.
export function dualBarRow(layout,index,{primary,secondary,secondaryFirst=false,top=0}){
 const center=top+(index+.5)*layout.rowStep;
 if(primary&&secondary){
  const upper=center-layout.pairHeight/2,lower=upper+layout.subHeight+layout.pairGap;
  return {center,primaryY:secondaryFirst?lower:upper,secondaryY:secondaryFirst?upper:lower,
   primaryHeight:layout.subHeight,secondaryHeight:layout.subHeight};
 }
 const singleY=center-layout.singleHeight/2;
 return {center,primaryY:primary?singleY:null,secondaryY:secondary?singleY:null,
  primaryHeight:primary?layout.singleHeight:0,secondaryHeight:secondary?layout.singleHeight:0};
}
