import {Worker} from 'node:worker_threads';
export const documentBytes=32*1024**2;

const types=new Map([
  ['application/pdf','pdf'],['text/plain','txt'],['text/csv','csv'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document','docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','xlsx'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation','pptx']
]);
export function fileKind(type,extension) {
  if(!type || /^(image|audio|video)\//.test(type)) return;
  if(type==='application/x-missing-file') return 'missing';
  return types.get(type.split(';')[0].toLowerCase()) ||
    ([...types.values()].includes(extension)?extension:'unsupported');
}

let busy=0;
export async function readFileMessage(kind,buffer) {
  if(kind==='unsupported') return {error:'请发送 PDF、DOCX、XLSX、PPTX、TXT 或 CSV。旧版 Office 文件请另存为新版格式。'};
  if(!buffer?.length || buffer.length>documentBytes) return {error:'没收到完整文件，请发送不超过 32 MiB 的非空文件。'};
  if(busy>=2) return {error:'正在读取其他文件，请稍后重发。'};
  busy++;
  let worker,timer;
  try {
    worker=new Worker(new URL('./parse-file.js',import.meta.url),{
      workerData:{kind,buffer},env:{},execArgv:[],stdout:true,stderr:true,
      resourceLimits:{maxOldGenerationSizeMb:192}
    });
    worker.stdout.resume();worker.stderr.resume();
    return await new Promise((resolve,reject)=>{
      timer=setTimeout(reject,25000);
      worker.once('message',resolve);
      worker.once('error',reject);
      worker.once('exit',reject);
    });
  } catch {
    return {error:'文件读取失败或超时。请检查格式、去掉密码，或拆成小文件再发。'};
  } finally {
    clearTimeout(timer);
    await worker?.terminate();
    busy--;
  }
}
