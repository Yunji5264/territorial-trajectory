export function updateDualSeriesLegend(container,primaryLabel,secondaryLabel,{independent=false}={}){
 container.replaceChildren();
 for(const [series,label] of [['primary',primaryLabel],['secondary',secondaryLabel]]){
  const item=document.createElement('span');
  item.dataset.series=series;
  item.textContent=series==='secondary'&&independent?`${label} · own scale`:label;
  container.append(item);
 }
}
