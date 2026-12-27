'use strict'
const http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const types={html:'text/html',js:'text/javascript',css:'text/css',mp4:'video/mp4',srt:'text/plain',pdf:'application/pdf',jpg:'image/jpeg'}
const port=54621
http.createServer((req,res)=>{
 const file=req.url.split('?')[0].slice(1)||'index.html',ext=file.split('.').pop()
 if(!/^[a-zA-Z0-9-]+\.(html|js|css|mp4|srt|pdf|jpg)$/.test(file)||!['GET','HEAD'].includes(req.method))return res.writeHead(404).end()
 fs.readFile(path.join(__dirname,'docs',file),(err,b)=>{
  if(err)return res.writeHead(404).end()
  res.writeHead(200,{'content-type':types[ext]+'; charset=utf-8','cache-control':'no-store','X-Content-Type-Options':'nosniff'})
  res.end(b)
 })
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/'))