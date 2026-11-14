import {createServer} from 'node:http';
import {mkdir, readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

await import('./build.mjs');
const {default:app}=await import('./dist/server/index.js');
const folder = new URL('data/',import.meta.url);
await mkdir(folder,{recursive:true});
const db=new DatabaseSync(new URL('editorial.sqlite',folder));
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
db.exec(await readFile(new URL('drizzle/0000_articles.sql',import.meta.url),'utf8'));
const env={
 ADMIN_PASSWORD:process.env.ADMIN_PASSWORD,
 DB:{prepare(sql){
  const stmt=db.prepare(sql);
  const wrap=args=>({
   all:async()=>({results:stmt.all(...args)}),
   first:async()=>stmt.get(...args),
   run:async()=>stmt.run(...args)
  });
  return {...wrap([]),bind:(...args)=>wrap(args)};
 }}
};
const host=process.env.HOST||'127.0.0.1';
const port=Number(process.env.PORT||3000);
const server=createServer(async(req,res)=>{
 try{
  const origin=process.env.SITE_ORIGIN||'http://'+(req.headers.host||host+':'+port);
  const url=new URL(origin);
  if(!req.url?.startsWith('/')||req.url.startsWith('//')){res.writeHead(400).end();return}
  const request=new Request(url.origin+req.url,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{})});
  const result=await app.fetch(request,env);
  res.writeHead(result.status,Object.fromEntries(result.headers));
  if(result.body&&req.method!=='HEAD') await pipeline(Readable.fromWeb(result.body),res);
  else res.end();
 }catch(error){
  console.error(error);
  if(!res.headersSent)res.writeHead(500);
  res.end();
 }
});
server.listen(port,host,()=>console.log('Спектр доступен на http://'+host+':'+port));
