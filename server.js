const http = require('http');
const fs = require('fs');
const path = require('path');
const ai = require('./api/ai');
const liveToken = require('./api/live-token');
const root = __dirname;
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webmanifest':'application/manifest+json' };
function response(res) { return { status(code){ res.statusCode=code; return this; }, json(body){ res.setHeader('Content-Type','application/json; charset=utf-8'); res.end(JSON.stringify(body)); }, end(body){ res.end(body); } }; }
function readBody(req) { return new Promise((resolve,reject)=>{ let raw=''; req.on('data', c=>{ raw+=c; if(raw.length>12_000_000) req.destroy(); }); req.on('end',()=>{ try{resolve(raw?JSON.parse(raw):{})}catch(e){reject(e)} }); req.on('error',reject); }); }
const server=http.createServer(async (req,res)=>{
  const url=new URL(req.url, 'http://localhost');
  if(url.pathname==='/api/ai' || url.pathname==='/api/live-token'){
    try{ req.body=await readBody(req); const handler=url.pathname==='/api/ai'?ai:liveToken; await handler(req,response(res)); }catch(e){res.statusCode=400;res.end(JSON.stringify({error:'bad_request'}));} return;
  }
  let file=url.pathname==='/'?'/index.html':url.pathname;
  file=path.normalize(file).replace(/^\.\.(\/|\\)/,'');
  const full=path.join(root,file);
  if(!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()){res.statusCode=404;res.end('Not found');return;}
  res.setHeader('Content-Type', types[path.extname(full)]||'application/octet-stream'); fs.createReadStream(full).pipe(res);
});
server.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('Tata Prof server listening'));
