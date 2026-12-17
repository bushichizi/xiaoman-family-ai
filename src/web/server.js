import {modelConfig} from './model-config.js';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {open} from '../db/index.js';
import {cleanup,data} from './data.js';
import {service} from './service.js';

const port=Number(process.env.XM_WEB_PORT||18745);
const host=`127.0.0.1:${port}`,origin=`http://${host}`;
const files=new Map([['/',['index.html','text/html']],['/app.js',['app.js','text/javascript']],['/style.css',['style.css','text/css']]]);
let db,control;
const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Content-Type','application/json; charset=utf-8');
  function fail(status,error){res.writeHead(status);res.end(JSON.stringify({error}));}
  if(req.headers.host!==host)return fail(403,'仅限本机访问');
  try{
    if(req.method==='GET' && files.has(req.url)){
      const [name,type]=files.get(req.url);
      res.setHeader('Content-Type',type+'; charset=utf-8');
      return res.end(readFileSync(new URL(name,import.meta.url)));
    }
    if(req.method!=='POST'||req.url!=='/api'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'||req.headers['x-xiaoman']!=='1')return fail(403,'请从本机管理页操作');
    let body='';req.setEncoding('utf8');
    for await(const chunk of req){body+=chunk;if(body.length>8192)return fail(413,'内容过长');}
    const {action,...p}=JSON.parse(body);
    if(typeof action!=='string'||Object.values(p).some(v=>typeof v!=='string'&&!Number.isSafeInteger(v)))return fail(400,'参数错误');
    if(['bind','create'].includes(action)&&typeof p.home!=='string')return fail(400,'请选择家庭');
    const result=['modelSettings','modelList','modelTest','modelSave'].includes(action)
      ?await modelConfig(action,p,control):control(action,p)??data(db,action,p);
    res.end(JSON.stringify(result));
  }catch(e){
    fail(400,e.message.startsWith('UNIQUE')?'家庭、姓名或日报接收人重复，请核对':e instanceof RangeError?'请核对时区':/^[\u4e00-\u9fff]/.test(e.message)?e.message:'操作失败，请检查输入或刷新重试');
  }
});
function browser(){if(process.argv.includes('--open'))spawn('rundll32.exe',['url.dll,FileProtocolHandler',origin],{stdio:'ignore'}).unref();}
server.on('error',e=>{if(e.code==='EADDRINUSE'){console.log('管理端口已占用，请检查已打开的窗口。');browser();}else throw e;});
server.listen(port,'127.0.0.1',()=>{
  db=open();cleanup(db);setInterval(()=>cleanup(db),60000).unref();control=service();
  console.log(`小满家庭管理 ${origin}  请保留此窗口，关闭后微信服务也会停止。`);browser();
});
