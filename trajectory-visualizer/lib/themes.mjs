import fs from 'node:fs/promises';
export async function readThematicFramework(file) {
  const raw=await fs.readFile(file,'utf8');
  if(file.endsWith('.json'))return JSON.parse(raw);
  const source=raw.replace(/^\s*#.*$/gm,'');
  const marker=source.indexOf('THEME_FOLDER_STRUCTURE =');
  if(marker<0)throw new Error('THEME_FOLDER_STRUCTURE is missing from reference.py');
  const start=source.indexOf('{',marker);let depth=0,quoted=false,escaped=false,end=start;
  for(;end<source.length;end++){const c=source[end];if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;continue;}if(c==='"'){quoted=true;continue;}if(c==='{')depth++;if(c==='}' && --depth===0)break;}
  // The reference is a literal dictionary of double-quoted labels and dictionaries.
  // Read it as data; never import reference.py (which initializes remote clients).
  return JSON.parse(source.slice(start,end+1).replace(/^\s*#.*$/gm,'').replace(/,\s*([}\]])/g,'$1'));
}
