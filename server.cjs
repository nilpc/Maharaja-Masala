const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, 'public');
const mime = {html:'text/html; charset=utf-8', js:'text/javascript', css:'text/css', json:'application/json', mp4:'video/mp4', webp:'image/webp', svg:'image/svg+xml', woff2:'font/woff2', txt:'text/plain'};
const server = http.createServer((req,res)=>{
  const url = req.url.split('?')[0];
  const file = url === '/' ? 'index.html' : url.slice(1);
  const ext = path.extname(file).slice(1);
  const fail = code => {res.writeHead(code);res.end()};
  if(!['GET','HEAD'].includes(req.method))return fail(405);
  if(!/^(?:(?:images|fonts)\/)?[\w-]+\.[\w]+$/.test(file) || !Object.hasOwn(mime,ext))return fail(404);
  const full = path.join(root,file);
  fs.stat(full,(err,stat)=>{
    if(err || !stat.isFile())return fail(404);
    const size=stat.size;
    let start=0,end=size-1;
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
    res.setHeader('Content-Type',mime[ext]);
    res.setHeader('Accept-Ranges','bytes');
    if(range){
      start=Number(range[1]);
      if(range[2])end=Math.min(end,Number(range[2]));
      if(start>end){res.setHeader('Content-Range','bytes */'+size);return fail(416)}
      res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size);
    }
    res.writeHead(range?206:200,{'Content-Length':end-start+1});
    if(req.method==='HEAD')return res.end();
    const stream=fs.createReadStream(full,{start,end});
    stream.on('error',()=>res.destroy()).pipe(res);
    res.on('close',()=>stream.destroy());
  });
});
module.exports=server;
if(require.main===module)server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1');
