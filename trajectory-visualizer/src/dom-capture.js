// Rasterize the actual composed dashboard, including its HTML and nested SVGs.
// All styles are resolved locally; no dashboard data or images leave the browser.
const htmlProperties=('display position top right bottom left width height min-width min-height max-width max-height box-sizing margin-top margin-right margin-bottom margin-left padding-top padding-right padding-bottom padding-left border-top border-right border-bottom border-left border-radius background-color background-image background-size background-position color opacity overflow overflow-x overflow-y font-family font-size font-weight font-style line-height letter-spacing text-align text-transform text-decoration white-space word-break vertical-align flex flex-direction flex-wrap align-items align-self justify-content gap row-gap column-gap grid-template-columns grid-template-rows grid-column grid-row order transform transform-origin box-shadow visibility').split(' ');
const svgProperties=('fill fill-opacity stroke stroke-width stroke-opacity stroke-dasharray stroke-linecap stroke-linejoin paint-order vector-effect opacity font-family font-size font-weight letter-spacing text-anchor dominant-baseline visibility display filter').split(' ');
htmlProperties.push('z-index','list-style-type','list-style-position','text-overflow','outline','outline-offset');
const excluded='.video-export-controls,.dashboard-history-controls,.visual-card-actions,.chart-actions,.card-reorder-controls,.remove-kpi,.map-tooltip';
function copyStyle(clone,computed,properties){
 for(const property of properties){let value=computed.getPropertyValue(property);value=value.replace(/url\(["']?[^)"']*#([^)'" ]+)["']?\)/g,'url(#$1)');clone.style.setProperty(property,value);}
 clone.style.setProperty('animation','none','important');clone.style.setProperty('transition','none','important');
}
function copyPseudo(source,kind){
 const computed=getComputedStyle(source,kind),content=computed.content;
 if(!content||content==='none'||content==='normal')return null;
 const span=document.createElement('span');copyStyle(span,computed,htmlProperties);span.textContent=content.replace(/^["']|["']$/g,'');return span;
}
function copyElement(source,styles){
 if(source.nodeType===Node.TEXT_NODE)return source.cloneNode();
 if(source.nodeType!==Node.ELEMENT_NODE)return null;
 if(source.hidden||source.matches(excluded))return null;
 const liveCss=source.matches('.temporal-progress,.temporal-thumb,.metric-value'),cached=liveCss?null:styles.get(source),computed=cached?null:getComputedStyle(source);
 if((cached?.display||computed?.display)==='none')return null;
 let clone=source.cloneNode(false);
 if(source instanceof HTMLCanvasElement){clone=document.createElement('img');clone.src=source.toDataURL();}
 else if(source instanceof HTMLSelectElement){clone=document.createElement('span');clone.textContent=source.selectedOptions[0]?.textContent||'';}
 const svg=source.namespaceURI==='http://www.w3.org/2000/svg';
 if(cached)clone.style.cssText=cached.css;else copyStyle(clone,computed,svg?svgProperties:htmlProperties);
 const before=cached?cached.before:svg?null:copyPseudo(source,'::before'),after=cached?cached.after:svg?null:copyPseudo(source,'::after');
 if(!cached&&!liveCss)styles.set(source,{css:clone.style.cssText,display:computed.display,before,after});
 // D3 writes current animation values directly into attributes/inline styles.
 for(const property of source.style)if(property!=='transition'&&property!=='animation')clone.style.setProperty(property,source.style.getPropertyValue(property));
 if(before)clone.prepend(before.cloneNode(true));
 if(!(source instanceof HTMLSelectElement))for(const child of source.childNodes){const next=copyElement(child,styles);if(next)clone.append(next);}
 if(after)clone.append(after.cloneNode(true));
 return clone;
}
export class DynamicDomCapture {
 constructor(target){
  this.beginState();
  this.target=target;const bounds=target.getBoundingClientRect();this.width=Math.ceil(bounds.width);this.height=Math.ceil(Math.max(bounds.height,target.scrollHeight));
  if(!this.width||!this.height)throw new Error('The Dynamic visualization area has no capture dimensions.');
  const scale=Math.min(window.devicePixelRatio||1,1920/this.width,1440/this.height);
  this.canvas=document.createElement('canvas');this.canvas.width=Math.ceil(this.width*scale/2)*2;this.canvas.height=Math.ceil(this.height*scale/2)*2;
  this.context=this.canvas.getContext('2d');if(!this.context)throw new Error('Canvas rendering is unavailable.');
 }
 beginState(){this.styles=new WeakMap();}
 async draw(){
  const bounds=this.target.getBoundingClientRect(),width=Math.ceil(bounds.width),height=Math.ceil(Math.max(bounds.height,this.target.scrollHeight));
  const clone=copyElement(this.target,this.styles);clone.setAttribute('xmlns','http://www.w3.org/1999/xhtml');
  Object.assign(clone.style,{margin:'0',width:`${width}px`,height:`${height}px`,backgroundColor:'#f4f6f3',transform:'none',position:'relative',left:'0',top:'0'});
  const serialized=new XMLSerializer().serializeToString(clone);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${serialized}</foreignObject></svg>`;
  const image=new Image();image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  await image.decode();this.context.fillStyle='#f4f6f3';this.context.fillRect(0,0,this.canvas.width,this.canvas.height);
  const scale=Math.min(this.canvas.width/width,this.canvas.height/height);
  this.context.drawImage(image,(this.canvas.width-width*scale)/2,0,width*scale,height*scale);
  // Fail before recording if the browser cannot safely read the composed canvas.
  this.context.getImageData(0,0,1,1);
 }
}
