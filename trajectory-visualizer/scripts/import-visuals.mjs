import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const source=path.resolve(root,'../environment-visualisation-main/environment-visualisation-main/SPAM');
const names=['racingbar','racingbarv1-1','racingbarv1-2','racingbarv2-1','racingbarv2-2','racingbarv3-1','racingbarv3-2','anneau','franceGeo','communeGeo','territorialvisual','timelinevisual'];
for(const name of names){
  for(const part of ['src','style'])await fs.cp(path.join(source,name,part),path.join(root,'legacy',name,part),{recursive:true});
}
// communeGeo imports the reference boundary asset from the workspace root.
for(const name of await fs.readdir(source))if(name.endsWith('.json')||name.endsWith('.topojson'))await fs.copyFile(path.join(source,name),path.join(root,'legacy',name));
console.log(`Imported ${names.length} original visual sources and styles.`);
