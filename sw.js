// Für jedes Release eine eigene Version. Der Pfad trennt Projekte auf derselben Domain.
const prefix = 'sudoku-pro@' + self.registration.scope + ':';
const version = prefix + 'v7.0.2';
const files = ['./index.html','./app.js','./style.css','./berge.jpg','./manifest.webmanifest',
  './logo.svg','./apple-touch-icon.png','./icon-192.png','./icon-512.png'];
const paths = new Set(files.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(version);
    await cache.addAll(files.map(file => new Request(file,{cache:'reload'})));
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for(const key of await caches.keys()){
      if(key.startsWith(prefix) && key!==version) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  url.search=''; url.hash='';
  const path = url.href===self.registration.scope ? url.href+'index.html' : url.href;
  if(!paths.has(path))return;
  event.respondWith((async()=>{
    const cache=await caches.open(version);
    const hit=await cache.match(path);
    if(hit)return hit;
    const response=await fetch(event.request);
    if(response.ok)await cache.put(path,response.clone());
    return response;
  })());
});
