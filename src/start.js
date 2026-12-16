import { mkdirSync, existsSync, copyFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const state = resolve('.local/openclaw');
mkdirSync(state, {recursive:true});
const file = resolve(state,'openclaw.json');
if (!existsSync(file)) copyFileSync('config/openclaw.example.json',file);
if (existsSync('.env')) process.loadEnvFile();
Object.assign(process.env,{ OPENCLAW_STATE_DIR:state, OPENCLAW_CONFIG_PATH:file,
  OPENCLAW_OAUTH_DIR:resolve(state,'credentials'), OPENCLAW_LOG_LEVEL:'fatal' });
const cfg = JSON.parse(readFileSync(file,'utf8'));
cfg.channels['openclaw-weixin'].quoteCache = { enabled:false };
const version = JSON.parse(readFileSync('node_modules/openclaw/package.json','utf8')).version;
let channel;
const {default:extension} = await import('./agent/plugin.js');
extension.register({runtime:{version},registerChannel:({plugin})=>{channel=plugin;}});
const accounts = () => channel.config.listAccountIds(cfg).map(id=>channel.config.resolveAccount(cfg,id)).filter(a=>a.configured);
const mode = process.argv[2] || 'run';
if (process.send) process.on('disconnect',()=>process.exit()).channel.unref();
if (mode === 'login') {
  // Tencent requires a nonempty login slot even before the QR returns a real account ID.
  await channel.auth.login({cfg,accountId:'xiaoman-login',runtime:{log(msg){if (msg.includes('保存账号数据失败')) throw Error('保存失败'); console.log(msg);}}});
  if (!accounts().length) throw Error('没有已保存的账号，请重试扫码。');
} else if (!['check','run'].includes(mode)) throw Error('start.ps1 [login|check|run]');
const active = accounts();
if (process.send) {
  process.send({count:active.length,key:!!process.env.AI_KEY},err=>{
    // A piped verification prompt can keep stdin alive after the plugin saves the login.
    if (mode!=='run') process.exit(err?1:0);
  });
}
console.log(`OpenClaw SDK ${version} / ${channel.id}，本地微信账号 ${active.length}，模型 Key ${process.env.AI_KEY?'已配置':'未配置'}`);
if (mode === 'run') {
  if (!active.length) { console.log('请先运行 .\\scripts\\start.ps1 login'); process.exitCode=1; }
  else {
    const {createServer}=await import('node:net');
    const lock=createServer(socket=>socket.destroy());
    await new Promise(resolve=>{
      lock.once('error',()=>{console.error('微信服务已运行或端口被占用');process.exit(2);});
      lock.listen(Number(process.env.XM_LOCK_PORT||18746),'127.0.0.1',resolve);
    });
    lock.unref();
    const {open}=await import('./db/index.js');
    const {cleanup}=await import('./web/data.js');
    const db=open();
    cleanup(db);
    setInterval(()=>cleanup(db),60000).unref();
    process.send?.({running:true});
    const stop = new AbortController();
    process.once('SIGINT',()=>stop.abort());
    console.log('小满正在启动微信长轮询，按 Ctrl+C 停止。');
    await Promise.all(active.map(account=>channel.gateway.startAccount({cfg,account,
      accountId:account.accountId, abortSignal:stop.signal,
      runtime:{log(){},error(){console.error('微信通道异常，请检查网络和登录状态。');}}, setStatus(){} })));
  }
}
