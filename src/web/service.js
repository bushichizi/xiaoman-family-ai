import {modelUpdated} from './model-config.js';
import {fork} from 'node:child_process';
import QRCode from 'qrcode';

export function service() {
  let worker,login,qr={},restart=false;
  const state={status:'检查中',count:0,key:false};
  function launch(mode){
    const child=fork('src/start.js',[mode],{silent:true,windowsHide:true,execArgv:[]});
    child.stderr.resume();
    child.stdin.on('error',()=>{});
    child.on('error',()=>{});
    child.on('message',m=>{
      if (child!==worker && child!==login) return;
      if (m.running) state.status='运行中';
      else Object.assign(state,{count:m.count,key:m.key});
    });
    return child;
  }
  function start(mode='run'){
    if(worker) return;
    state.status=mode==='run'?'启动中':'检查中';
    worker=launch(mode);
    worker.stdout.resume();
    worker.on('close',code=>{
      worker=null;
      if(restart){restart=false;start();return;}
      state.status=state.status==='停止中'||(!code && mode==='check')||!state.count?'已停止':code===2?'已有服务或端口占用':'启动失败或异常退出';
    });
  }
  function stop(again=false){
    restart=again;
    if(worker){state.status='停止中';worker.kill();}
    else if(again){restart=false;start();}
  }
  function cancel(){const old=login; login=null;qr={};old?.kill();}
  function scan(){
    if(login) return;
    const child=login=launch('login');
    qr={message:'正在获取二维码…'};
    const timer=setTimeout(()=>child.kill(),490000);
    // The pinned plugin also emits replacement QR links and verification prompts on stdout.
    let tail='',version=0;
    child.stdout.setEncoding('utf8').on('data',chunk=>{
      if(child!==login) return;
      tail=(tail+chunk).slice(-16384);
      const lines=tail.split(/\r?\n/);tail=lines.pop();
      for(const line of lines){
        if(/^https?:\/\/\S+$/.test(line)){
          const id=++version;
          QRCode.toDataURL(line,{width:256}).then(image=>{
            if(child===login && id===version) qr={image,message:'请用成员本人的微信扫码确认'};
          }).catch(()=>child.kill());
        }
        if(line.includes('正在验证')) {version++;qr={message:'已扫码，请在手机上确认'};}
      }
      if(/输入手机微信显示的数字|数字不匹配/.test(tail)){
        version++;qr={verify:true,message:tail.includes('不匹配')?'数字不匹配，请重新输入':'请输入手机微信显示的数字'};tail='';
      }
    });
    child.on('close',code=>{
      clearTimeout(timer);
      if(child!==login)return;
      login=null;
      if(code===0 && state.count){qr={done:true,message:'已连接。服务运行后，在微信发「你好」获取配对码。'};stop(true);}
      else qr={message:'连接未完成或已超时，请检查网络并重新扫码。'};
    });
  }
  start('check');
  return (action,p={})=>{
    switch(action){
      case modelUpdated:
        state.key=true;
        if(state.status==='运行中')stop(true);
        break;
      case 'start':start();break;
      case 'stop':stop();break;
      case 'scan':scan();break;
      case 'cancel':cancel();break;
      case 'verify':
        if(!login||!qr.verify||!/^\d{1,12}$/.test(p.code))throw Error('请核对手机显示的数字');
        login.stdin.write(p.code+'\n');qr={message:'正在验证…'};break;
      case 'status':break;
      default:return;
    }
    return {...state,running:state.status==='运行中',stopped:state.status==='已停止',qr,scanning:!!login};
  };
}
