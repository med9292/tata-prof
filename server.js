const http = require('http');
const fs = require('fs');
const path = require('path');
const root = __dirname;
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webmanifest':'application/manifest+json' };
const server=http.createServer((req,res)=>{
  const url=new URL(req.url, 'http://localhost');
  let file=url.pathname==='/'?'/index.html':url.pathname;
  file=path.normalize(file).replace(/^\.\.(\/|\\)/,'');
  const full=path.join(root,file);
  if(!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()){res.statusCode=404;res.end('Not found');return;}
  res.setHeader('Content-Type', types[path.extname(full)]||'application/octet-stream'); fs.createReadStream(full).pipe(res);
});
server.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('Tata Prof server listening'));
