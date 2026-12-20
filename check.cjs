const fs=require('node:fs');
const assert=require('node:assert/strict');
const products=require('./public/products.json');
const files=fs.readdirSync('public').filter(n=>/\.(html|css|js)$/.test(n));
const required=new Set(['index.html','products.json','images/spices-film.mp4','images/spices-mobile.mp4']);
for(const name of files){
  const source=fs.readFileSync('public/'+name,'utf8');
  for(const match of source.matchAll(/(?:src="|href="|url\(|['"])((?:(?:images|fonts)\/)?[\w-]+\.(?:js|css|svg|webp|woff2|mp4))(?=["')])/g))required.add(match[1]);
}
for(const p of products)for(const w of [480,1080])required.add('images/'+p.id+w+'.webp');
for(let i=0;i<12;i++)required.add('images/plate'+i+'.webp');
for(let i=0;i<4;i++)required.add('images/detail'+i+'.webp');
for(const file of required)assert.ok(fs.statSync('public/'+file).size>0,file);
console.log('Verified',required.size,'assets and',products.length,'products');
