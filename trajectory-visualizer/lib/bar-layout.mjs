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
 const rowStep=plotHeight/rows;
 const barHeight=Math.max(.8,rowStep*.68);
 return {kind:'ranking',width,height,rows,compact,margin,plotWidth,plotHeight,rowStep,barHeight,rowOffset:(rowStep-barHeight)/2};
}

export function dualBarLayout(width,height,count){
 const rows=Math.max(1,Number(count)||1),compact=width<560;
 const margin={top:compact?34:42,right:compact?48:70,bottom:compact?36:42,left:clamp(width*(compact ? .34 : .26),88,155)};
 const plotWidth=Math.max(48,width-margin.left-margin.right);
 const plotHeight=Math.max(48,height-margin.top-margin.bottom);
 const rowStep=plotHeight/rows;
 const subHeight=Math.max(.65,rowStep*.34);
 const pairGap=Math.max(.35,rowStep*.08);
 const pairHeight=subHeight*2+pairGap;
 return {kind:'dual',width,height,rows,compact,margin,plotWidth,plotHeight,rowStep,subHeight,pairGap,rowOffset:(rowStep-pairHeight)/2};
}
