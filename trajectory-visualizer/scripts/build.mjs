import {build} from 'esbuild';
import less from 'less';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
await fs.mkdir(path.join(root,'public/assets'),{recursive:true});
await build({entryPoints:[path.join(root,'src/app.js')],bundle:true,format:'esm',outfile:path.join(root,'public/assets/app.js'),sourcemap:true,target:'es2022'});
let css='';
for(const name of ['racingbarv2-2','racingbarv3-2','anneau','franceGeo','communeGeo','territorialvisual','timelinevisual']) {
 const file=path.join(root,'legacy',name,'style/visual.less');
 const result=await less.render(await fs.readFile(file,'utf8'),{filename:file});
 // Isolate legacy styles from the independent application's layout.
 css+=`\n/* Original ${name} styles */\n.legacy-${name} {\n${result.css}\n}\n`;
}
await fs.writeFile(path.join(root,'public/assets/legacy.css'),css);
console.log('Built standalone JavaScript and original visual styles.');
