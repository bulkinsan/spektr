import {mkdir, writeFile, cp, readFile} from 'node:fs/promises';
import path from 'node:path';

const root = new URL('.', import.meta.url);
const outDir = new URL('../dist/site/', root);
const css = await readFile(new URL('../src/style.css', root), 'utf8');
const contentSrc = await readFile(new URL('../src/content.js', root), 'utf8');
const viewsSrc = await readFile(new URL('../src/views.js', root), 'utf8');

const scope = Function(`"use strict";\n${contentSrc}\n${viewsSrc}\nreturn {topics, stories, layout};`)();
const {topics, stories} = scope;
const published = stories.filter(a => a.status === 'published').sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const day = value => new Date(value+'T12:00:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const articleHref = (a, base) => base + 'article/' + encodeURIComponent(a.slug) + '/';
const topicHref = (t, base) => base + 'rubric/' + encodeURIComponent(t) + '/';
const mediaHref = (src, base) => src.startsWith('/media/') ? base + 'media/' + src.slice('/media/'.length) : src;

function withBase(html, base) {
  return html
    .replaceAll('href="/style.css"', `href="${base}style.css"`)
    .replaceAll("action=\"/\"", `action="${base}search/"`)
    .replaceAll('href="/"', `href="${base}"`)
    .replace(/href="\/article\/([^"]+)"/g, (_, slug) => `href="${base}article/${slug}/"`)
    .replace(/href="\/\?rubric=([^"]+)"/g, (_, t) => `href="${base}rubric/${decodeURIComponent(t)}/"`)
    .replace(/src="\/media\/([^"]+)"/g, (_, m) => `src="${base}media/${m}"`)
    .replace(/<a href="[^"]*\/admin"[^>]*>.*?<\/a>/g, '');
}

function card(a, hero=false, base='') {
  const img = a.image ? `<img src="${esc(mediaHref(a.image, base))}" alt="" ${hero?'fetchpriority="high"':'loading="lazy"'}>` : '';
  const h = hero ? 'h2' : 'h3';
  return `<a class="card ${hero?'hero':''}" href="${esc(articleHref(a, base))}">${img}<div><span class="tag">${esc(a.topic)}</span><span class="format">${esc(a.format)}</span></div><${h}>${esc(a.title)}</${h}><p>${esc(a.description)}</p></a>`;
}

function homePage(base) {
  const byDate = published;
  const featured = byDate.find(a=>a.featured) || byDate[0];
  const others = byDate.filter(a=>a!==featured);
  const front = featured ? `<div class="edition"><strong>● &nbsp; Издание</strong><span>Живая наука</span></div><div class="grid">${card(featured,true,base)}${others.slice(0,2).map(a=>card(a,false,base)).join('')}</div>` : '';
  const rest = (others.length>2?others.slice(2):byDate).map(a=>card(a,false,base)).join('');
  const ticker = byDate.slice(0,8).map(a=>`<a href="${esc(articleHref(a,base))}"><small>${day(a.date)} · ${esc(a.topic)}</small>${esc(a.title)}</a>`).join('');
  const content = `<h1 class="sr">Спектр</h1>${front}<div class="section"><h2>Все материалы</h2><small>${byDate.length}</small></div>` + (byDate.length ? `<div class="feed"><div class="feed-main">${rest}</div><aside class="ticker"><h3>Последние публикации</h3>${ticker}</aside></div>` : `<p>Публикаций пока нет.</p>`);
  return withBase(scope.layout('Главная', content, {}), base);
}

function topicPage(topic, base) {
  const items = published.filter(a => a.topic === topic);
  const content = `<div class="section"><h1>${esc(topic)}</h1></div>` + (items.length ? `<div class="feed-main">${items.map(a=>card(a,false,base)).join('')}</div>` : `<p class="muted">Материалы не найдены.</p>`);
  return withBase(scope.layout(topic, content, {topic}), base);
}

function articlePage(a, base) {
  const body = a.body.split(/\r?\n/).reduce((blocks,line)=>{
    if (line.startsWith('## ')) blocks.push({heading:true,text:line.slice(3)});
    else if (!line.trim()) blocks.push({text:''});
    else if (blocks.at(-1)?.heading===false && blocks.at(-1).text) blocks.at(-1).text+='\n'+line;
    else blocks.push({heading:false,text:line});
    return blocks;
  },[]).filter(b=>b.text).map(b=>b.heading?`<h2>${esc(b.text)}</h2>`:`<p>${esc(b.text)}</p>`).join('');
  const content = `<article class="article"><a href="${esc(topicHref(a.topic, base))}"><span class="tag">${esc(a.topic)}</span></a><span class="format">${esc(a.format)}</span><h1>${esc(a.title)}</h1><p class="lead">${esc(a.description)}</p><p class="muted">${esc(a.author)} · ${day(a.date)}${a.time?' · '+esc(a.time):''}</p>${a.image?`<img class="cover" src="${esc(mediaHref(a.image,base))}" alt="${esc(a.alt||'')}">`:''}<div class="body">${body}</div></article>`;
  return withBase(scope.layout(a.title, content, {topic:a.topic, description:a.description}), base);
}

function searchPage(base) {
  const cards = published.map(a => ({...a, href: articleHref(a, base), image: mediaHref(a.image, base)}));
  const content = `<div class="section"><h1>Поиск</h1></div><div id="search-root"><p class="muted">Введите запрос в поле поиска выше.</p></div>`;
  const html = withBase(scope.layout('Поиск', content, {}), base);
  const script = `<script>
(function(){
  const data = ${JSON.stringify(cards.map(a=>({slug:a.slug,title:a.title,description:a.description,topic:a.topic,format:a.format,date:a.date,body:a.body,image:a.image,href:a.href})))};
  const params = new URLSearchParams(location.search);
  const q = (params.get('q') || '').trim();
  const input = document.getElementById('search');
  if (input) input.value = q;
  const root = document.getElementById('search-root');
  const esc = s => String(s).replace(/[&<>\"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[c]));
  function render(query) {
    const nq = query.toLowerCase();
    const list = query ? data.filter(a => (a.title+' '+a.description+' '+a.body+' '+a.topic).toLowerCase().includes(nq)) : [];
    if (!query) { root.innerHTML = '<p class="muted">Введите запрос в поле поиска выше.</p>'; return; }
    if (!list.length) { root.innerHTML = '<p class="muted">Материалы не найдены.</p>'; return; }
    root.innerHTML = '<div class="feed-main">' + list.map(a => {
      const img = a.image ? '<img src="'+esc(a.image)+'" alt="" loading="lazy">' : '';
      return '<a class="card" href="'+esc(a.href)+'">'+img+'<div><span class="tag">'+esc(a.topic)+'</span><span class="format">'+esc(a.format)+'</span></div><h3>'+esc(a.title)+'</h3><p>'+esc(a.description)+'</p></a>';
    }).join('') + '</div>';
  }
  const form = document.querySelector('form.search');
  if (form) form.addEventListener('submit', function(ev){ ev.preventDefault(); const v=(input&&input.value||'').trim(); const url = new URL(location.href); if(v) url.searchParams.set('q', v); else url.searchParams.delete('q'); history.replaceState(null,'',url); render(v); document.querySelector('h1').textContent = v ? 'Результаты поиска' : 'Поиск'; });
  render(q);
  if (q) document.querySelector('h1').textContent = 'Результаты поиска';
})();
</script>`;
  return html.replace('</body></html>', script + '</body></html>');
}

async function write(fileUrl, content) {
  const file = fileUrl.pathname.replace(/^\/([A-Za-z]:)/, '$1');
  await mkdir(path.dirname(file), {recursive:true});
  await writeFile(file, content, 'utf8');
}

function out(...parts) { return new URL(parts.join('/'), outDir); }

await mkdir(outDir, {recursive:true});
await writeFile(new URL('style.css', outDir), css, 'utf8');
await cp(new URL('../assets/', root), new URL('media/', outDir), {recursive:true});
await write(out('index.html'), homePage('./'));
await write(out('search/index.html'), searchPage('../'));
await write(out('404.html'), withBase(scope.layout('Страница не найдена','<div class="section"><h1>Страница не найдена</h1></div><p><a href="./" id="home-link">На главную</a></p><script>(function(){var a=document.getElementById("home-link");var p=location.pathname.split(/).filter(Boolean);a.href=p.length?location.origin+/+p[0]+/:location.origin+/;})();</script>'), './'));

for (const topic of topics) {
  await write(out('rubric', encodeURIComponent(topic), 'index.html'), topicPage(topic, '../../'));
}
for (const a of published) {
  await write(out('article', encodeURIComponent(a.slug), 'index.html'), articlePage(a, '../../'));
}
// .nojekyll for GitHub Pages
await writeFile(new URL('.nojekyll', outDir), '');
console.log('Static site built:', outDir.pathname);
