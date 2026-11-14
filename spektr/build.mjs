import {mkdir, readFile, writeFile} from 'node:fs/promises';
const read = path => readFile(new URL(path,import.meta.url),'utf8');
const images = await Promise.all(Array.from({length:6},async (_,index)=>(await readFile(new URL('assets/'+index+'.jpg',import.meta.url))).toString('base64')));
const files = await Promise.all(['content','views','worker'].map(name=>read('src/'+name+'.js')));
const css = await read('src/style.css');
await mkdir(new URL('dist/server/',import.meta.url),{recursive:true});
await writeFile(new URL('dist/server/index.js',import.meta.url),'const css = '+JSON.stringify(css)+';\nconst images = '+JSON.stringify(images)+';\n'+files.join('\n'));
