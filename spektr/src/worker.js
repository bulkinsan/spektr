const enc = new TextEncoder();
const hex = value => Array.from(new Uint8Array(value),n=>n.toString(16).padStart(2,'0')).join('');
async function digest(value){return hex(await crypto.subtle.digest('SHA-256',enc.encode(value)))}
async function sign(value,secret){
 const key = await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',key,enc.encode(value)));
}
function equals(a,b){
 if(a.length!==b.length)return false;
 let diff=0;
 for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
 return diff===0;
}
const secure = url => url.protocol==='https:'?'; Secure':'';
const redirect = (path,cookie) => new Response(null,{status:303,headers:{Location:path,...(cookie?{'Set-Cookie':cookie}:{})}});
const html = (page,status=200,privatePage=false) => new Response(page,{status,headers:{
 'Content-Type':'text/html; charset=utf-8','Cache-Control':privatePage?'no-store':'no-cache',
 'Content-Security-Policy':"default-src 'none'; style-src 'self'; img-src 'self' https:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin',...(privatePage?{'X-Robots-Tag':'noindex'}:{})}});
const notFound = () => html(layout('Страница не найдена','<div class="section"><h1>Страница не найдена</h1></div><a href="/">На главную</a>'),404);
const mediaTypes = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/avif':'avif'};
const bytes = base64 => Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
const today = () => new Date().toISOString().slice(0,10);
const dateValid = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
const searchMatches = (a,q) => !q || (a.title+' '+a.description+' '+a.body).toLowerCase().includes(q.toLowerCase());
function makeSlug(title){
 const ru='абвгдеёжзийклмнопрстуфхцчшщъыьэюя';
 const en=['a','b','v','g','d','e','yo','zh','z','i','y','k','l','m','n','o','p','r','s','t','u','f','kh','ts','ch','sh','shch','','y','','e','yu','ya'];
 return title.toLowerCase().replace(/[а-яё]/g,c=>en[ru.indexOf(c)]).normalize('NFKD').replace(/[^a-z0-9]+/g,'-').slice(0,75).replace(/^-|-$/g,'');
}
function imageResponse(raw,type,privateImage=false){
 return new Response(bytes(raw),{headers:{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':privateImage?'no-store':'no-cache'}});
}
async function allArticles(db){
 const {results}=await db.prepare('SELECT id, data FROM articles').all();
 const entries=new Map(stories.map(a=>[a.id,a]));
 for(const row of results){
  const a=JSON.parse(row.data);
  if(a.deleted) entries.delete(row.id);
  else entries.set(row.id,a);
 }
 return Array.from(entries.values()).sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
}
async function saveArticle(request, env, current, list){
 if(Number(request.headers.get('content-length'))>1300000) return html(editor(current,!current.id,'Форма слишком большая.'),413,true);
 let form;
 try{form=await request.formData()}catch{return html(editor(current,!current.id,'Не удалось прочитать форму.'),400,true)}
 const value = name => typeof form.get(name)==='string'?form.get(name).trim():'';
 const id=current.id||crypto.randomUUID();
 const a={id,slug:value('slug'),title:value('title'),description:value('description'),topic:value('topic'),format:value('format'),author:value('author'),date:value('date'),time:value('time'),alt:value('alt'),body:value('body'),status:value('status'),featured:form.has('featured'),image:current.image||''};
 const fail=(message,status=400)=>html(editor(a,!current.id,message),status,true);
 if(!a.slug){
  const base=makeSlug(a.title)||'material';
  a.slug=list.some(b=>b.slug===base&&b.id!==id)?base+'-'+id.slice(0,6):base;
 }
 if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a.slug)||a.slug.length>90) return fail('Адрес может содержать строчные латинские буквы, цифры и дефисы.');
 if(list.some(b=>b.slug===a.slug&&b.id!==id)) return fail('Этот адрес уже занят.',409);
 const limits={title:160,description:300,author:100,body:60000,time:24,alt:180};
 if(!a.title||!a.description||!a.author||!a.body||Object.keys(limits).some(k=>a[k].length>limits[k])||!topics.includes(a.topic)||!['Статья','Разбор','Новость','Интервью'].includes(a.format)||!dateValid(a.date)||!['published','draft'].includes(a.status)) return fail('Проверьте обязательные поля и дату публикации.');
 let cover=null;
 const upload=form.get('cover');
 const external=value('image');
 if(upload && typeof upload!=='string' && upload.size){
  if(!Object.hasOwn(mediaTypes,upload.type)||upload.size>650000) return fail('Выберите JPG, PNG, WebP или AVIF размером до 650 КБ.');
  const data=new Uint8Array(await upload.arrayBuffer());
  let raw='';
  for(let i=0;i<data.length;i+=8192)raw+=String.fromCharCode(...data.subarray(i,i+8192));
  cover=JSON.stringify({type:upload.type,raw:btoa(raw)});
  a.image='/uploads/'+id;
 }else if(form.has('removeImage')) a.image='';
 else if(external){
  if(external.length>1000||(!/^https:\/\/[^\s]+$/i.test(external)&&!/^\/media\/[0-5]\.jpg$/.test(external)))return fail('Укажите HTTPS-адрес изображения.');
  a.image=external;
 }
 const keepCover=a.image==='/uploads/'+id;
 try{
  await env.DB.prepare('INSERT INTO articles(id, slug, data, cover) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, data=excluded.data, cover=CASE WHEN ? THEN COALESCE(excluded.cover, articles.cover) ELSE NULL END').bind(id,a.slug,JSON.stringify(a),cover,keepCover?1:0).run();
 }catch(error){
  if(/unique/i.test(error.message)) return fail('Этот адрес уже занят.',409);
  throw error;
 }
 return redirect('/admin/edit/'+id+'?saved=1');
}
async function handle(request,env){
 const url=new URL(request.url);
 const path=url.pathname;
 if(!['GET','HEAD','POST'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD, POST'}});
 if(path==='/style.css')return new Response(css,{headers:{'Content-Type':'text/css; charset=utf-8','Cache-Control':'no-cache'}});
 const media=path.match(/^\/media\/([0-5])\.jpg$/);
 if(media&&images[media[1]]) return imageResponse(images[media[1]],'image/jpeg');
 const password=env.ADMIN_PASSWORD;
 const token=request.headers.get('cookie')?.match(/(?:^|;\s*)spektr_session=([^;]+)/)?.[1]||'';
 const [expiry,nonce,signature]=token.split('.');
 const signedIn=Boolean(password&&signature&&Number(expiry)>Date.now()&&equals(signature,await sign(expiry+'.'+nonce,password)));
 if(request.method==='POST'){
  if(request.headers.get('origin')!==url.origin) return new Response('Запрос отклонён',{status:403});
  if(path==='/admin/login'){
   if(!password)return html(login(false),503,true);
   if(Number(request.headers.get('content-length'))>4096)return html(login(true,'Запрос слишком большой.'),413,true);
   let credentials;
   try{credentials=await request.formData()}catch{return html(login(true,'Проверьте пароль.'),400,true)}
   const given=credentials.get('password');
   if(typeof given!=='string'||given.length>200||!equals(await digest(given),await digest(password))) return html(login(true,'Неверный пароль.'),401,true);
   const value=(Date.now()+43200000)+'.'+crypto.randomUUID();
   return redirect('/admin','spektr_session='+value+'.'+await sign(value,password)+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200'+secure(url));
  }
  if(!signedIn)return redirect('/admin');
  if(path==='/admin/logout') return redirect('/admin','spektr_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'+secure(url));
 }
 if(path.startsWith('/admin')&&!signedIn)return html(login(Boolean(password)),200,true);
 const list=await allArticles(env.DB);
 if(path.startsWith('/uploads/')){
  const id=path.slice(9);
  const a=list.find(a=>a.id===id&&a.image===path);
  if(!a||(a.status!=='published'&&!signedIn))return notFound();
  const row=await env.DB.prepare('SELECT cover FROM articles WHERE id=?').bind(id).first();
  if(!row?.cover)return notFound();
  const {raw,type}=JSON.parse(row.cover);
  return imageResponse(raw,type,a.status!=='published');
 }
 if(path==='/admin'&&request.method!=='POST'){
  const q=(url.searchParams.get('q')||'').slice(0,120);
  const status=url.searchParams.get('status')||'';
  return html(dashboard(list.filter(a=>(!status||a.status===status)&&searchMatches(a,q)),q,status,url.searchParams.has('deleted')?'Материал удалён.':''),200,true);
 }
 const adminPath=path.match(/^\/admin\/(edit|preview|delete)\/([a-z0-9-]+)$/);
 if(adminPath){
  const [,mode,id]=adminPath;
  const a=list.find(a=>a.id===id);
  if(mode==='edit'&&(id==='new'||a)){
   const current=a||{topic:topics[0],format:'Статья',author:'Редакция Спектра',date:today()};
   return request.method==='POST'?saveArticle(request,env,current,list):html(editor(current,id==='new','',url.searchParams.has('saved')),200,true);
  }
  if(a&&mode==='preview'&&request.method!=='POST')return html(article(a,true),200,true);
  if(a&&mode==='delete'&&request.method==='POST'){
   await env.DB.prepare('INSERT INTO articles(id,slug,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, data=excluded.data, cover=NULL').bind(a.id,'!deleted-'+a.id,'{"deleted":true}').run();
   return redirect('/admin?deleted=1');
  }
 }
 if(request.method==='POST')return notFound();
 const published=list.filter(a=>a.status==='published');
 if(path==='/'){
  const q=(url.searchParams.get('q')||'').trim().slice(0,120);
  const topic=url.searchParams.get('rubric')||'';
  if(topic&&!topics.includes(topic))return notFound();
  return html(home(published.filter(a=>(!topic||a.topic===topic)&&searchMatches(a,q)),q,topic));
 }
 if(path.startsWith('/article/')){
  const a=published.find(a=>a.slug===path.slice(9));
  if(a)return html(article(a));
 }
 return notFound();
}
export default {async fetch(request,env){
 try{return await handle(request,env)}
 catch(error){
  console.error(error);
  return html(layout('Ошибка сервера','<div class="section"><h1>Ошибка сервера</h1></div><a href="/">На главную</a>'),500,true);
 }
}};
