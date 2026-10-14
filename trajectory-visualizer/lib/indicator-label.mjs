export function getVisualIndicatorLabel(visual,role,indicator){
 return visual?.[role==='secondary'?'secondaryLabelOverride':'primaryLabelOverride']?.trim()||indicator?.name||(role==='secondary'?'Indicator 2':'Indicator');
}

export function getVisualIndicatorTitle(primaryLabel,secondaryLabel=null){
 return secondaryLabel?`${primaryLabel} / ${secondaryLabel}`:primaryLabel;
}

// Synthetic identity is always the indicator ID. Reuse an unambiguous explicit
// alias; conflicting aliases fall back to the analytical name.
export function getSyntheticIndicatorLabel(visuals,indicator){
 const aliases=new Set();
 for(const visual of visuals){
  if(visual.indicatorId===indicator.indicatorID&&visual.primaryLabelOverride?.trim())aliases.add(visual.primaryLabelOverride.trim());
  const dual=visual.type?.startsWith('racingbarv3')||visual.type==='racingbar'||visual.type==='territorialvisual';
  if(dual&&visual.secondaryIndicatorId===indicator.indicatorID&&visual.secondaryLabelOverride?.trim())aliases.add(visual.secondaryLabelOverride.trim());
 }
 return aliases.size===1?[...aliases][0]:indicator.name;
}
