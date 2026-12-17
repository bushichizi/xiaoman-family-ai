import {existsSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {parseEnv,isDeepStrictEqual} from 'node:util';
export const modelUpdated=Symbol('modelUpdated');

const fields=['AI_BASE_URL','AI_MODEL','AI_KEY','AI_VISION','AI_TRANSCRIBE'];
function endpoint(value){
  try{
    if(!value || value.length>1024 || /[\s\\?#"'`]/.test(value))return '';
    const url=new URL(value);
    if(url.username||url.password||/\/chat\/completions\/*$/i.test(url.pathname))return '';
    if(url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))return '';
    return url.href.replace(/\/+$/,'');
  }catch{return '';}
}
function settings(env){
  return {base:endpoint(env.AI_BASE_URL),model:env.AI_MODEL||'',configured:!!env.AI_KEY,
    vision:env.AI_VISION==='true'?'true':'false',transcribe:env.AI_TRANSCRIBE||''};
}
function connection(p,current){
  if(typeof p.base!=='string'||typeof p.key!=='string')throw Error('请填写接口地址和 API Key');
  const base=endpoint(p.base.trim());
  if(!base)throw Error('请输入 HTTPS 接口根地址，不带参数或 /chat/completions。本机可用 HTTP。');
  if(!p.key && base!==endpoint(current.AI_BASE_URL))throw Error('更换接口地址时，请重新填写该服务商的 API Key');
  const key=p.key.trim()||(!p.key?current.AI_KEY:'');
  if(!key||!/^[\x21-\x7e]{1,4096}$/.test(key)||/["'`]/.test(key))throw Error('请填写有效的 API Key，不能包含空格或引号');
  return {base,key};
}
const validName=s=>s.length<=256&&!/[\x00-\x1f"'`#]/.test(s);
async function listModels({base,key}){
  try{
    const res=await fetch(base+'/models',{headers:{Authorization:`Bearer ${key}`,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)});
    if([401,403].includes(res.status))throw Error('auth');
    if(!res.ok||!res.body)throw Error('invalid');
    const chunks=[];let bytes=0;
    for await(const chunk of res.body){
      if((bytes+=chunk.length)>4*1024**2)throw Error('large');
      chunks.push(chunk);
    }
    const {data}=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!Array.isArray(data))throw Error('invalid');
    const ids=new Set();
    for(const row of data){
      const id=typeof row?.id==='string'?row.id.trim():'';
      if(id&&validName(id)&&!id.includes(key))ids.add(id);
    }
    return {models:[...ids].sort()};
  }catch(e){
    if(e.message==='auth')throw Error('服务商拒绝读取列表，请检查 API Key 或手填模型 ID。');
    throw Error('未能读取模型列表，请核对地址和网络。服务商可能不支持 /models，可手填模型 ID。');
  }
}
function candidate(p,current){
  const {base,key}=connection(p,current);
  if(typeof p.model!=='string'||typeof p.transcribe!=='string')throw Error('请填写模型配置');
  const model=p.model.trim(),transcribe=p.transcribe.trim();
  if(!model||!validName(model)||!validName(transcribe))throw Error('请核对模型名称');
  if(!['true','false'].includes(p.vision))throw Error('请选择看图设置');
  return {AI_BASE_URL:base,AI_MODEL:model,AI_KEY:key,AI_VISION:p.vision,AI_TRANSCRIBE:transcribe};
}
function persist(file,source,current,next){
  const newline=source.includes('\r\n')?'\r\n':'\n';
  let text=source;
  for(const name of fields){
    const line=`${name}="${next[name]}"`;
    const re=new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=[^\\r\\n]*`,'gm');
    if(re.test(text))text=text.replace(re,()=>line);
    else text+=(text&&!text.endsWith('\n')?newline:'')+line+newline;
  }
  // Normalize the prototype: Node 26's parseEnv() returns a null-prototype object.
  if(!isDeepStrictEqual({...parseEnv(text)},{...current,...next}))throw Error('配置文件格式特殊，为避免覆盖请先核对 .env');
  const temp=file+'.'+randomUUID()+'.tmp';
  try{
    writeFileSync(temp,text,{mode:0o600,flag:'wx',flush:true});
    renameSync(temp,file);
  }catch{rmSync(temp,{force:true});throw Error('保存失败，请检查本机配置文件的写入权限');}
}
async function probe(env){
  try{
    const response=await fetch(env.AI_BASE_URL+'/chat/completions',{
      method:'POST',headers:{Authorization:`Bearer ${env.AI_KEY}`,'Content-Type':'application/json'},
      body:JSON.stringify({model:env.AI_MODEL,max_tokens:512,messages:[{role:'user',content:'只回复 OK'}]}),
      redirect:'error',signal:AbortSignal.timeout(20000)
    });
    if([401,403].includes(response.status))throw Error('auth');
    if(!response.ok || !(await response.json()).choices?.[0]?.message?.content?.trim())throw Error('invalid');
    return {ok:true};
  }catch(e){
    if(e.message==='auth')throw Error('服务商拒绝访问，请检查 API Key 和模型权限');
    throw Error('文字测试失败，请检查接口地址、模型名称、服务商余额或网络');
  }
}
export function modelConfig(action,p,control,file='.env'){
  const source=existsSync(file)?readFileSync(file,'utf8'):readFileSync('.env.example','utf8');
  const current=parseEnv(source);
  if(fields.some(k=>process.env[k]!==undefined))throw Error('当前使用系统环境变量，请先移除对应的 AI 环境变量并重启管理后台');
  if(action==='modelSettings')return settings(current);
  if(action==='modelList')return listModels(connection(p,current));
  const next=candidate(p,current);
  if(action==='modelTest')return probe(next);
  if(action!=='modelSave')throw Error('未知配置操作');
  const {scanning,status}=control('status');
  if(scanning||!['运行中','已停止','启动失败或异常退出'].includes(status))throw Error('请等待扫码或服务切换结束后再保存');
  persist(file,source,current,next);
  control(modelUpdated);
  return {restarting:status==='运行中'};
}
