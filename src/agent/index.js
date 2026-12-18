import {dateIn} from '../db/index.js';
import {pairing} from '../family/index.js';
import {command,topic} from '../sharing/index.js';
import {help} from '../sharing/help.js';
import {model} from './model.js';
import {fileKind,readFileMessage} from './files.js';
import {advance,historyFor,memoryCommand} from './session.js';

function analysisPrompt(kind) {
  const task={
    xlsx:'按工作表说明关键指标、趋势和异常，列出可核实的数值与单元格，避免重复计算合计行。',
    csv:'说明各列含义、关键数据、趋势和异常，明确单位和统计口径。',
    pptx:'概括主题、主要论点和结论，按幻灯片指出关键依据及建议。'
  }[kind] || '判断材料类型，概括主要内容、关键数字、日期和需要注意的事项，给出适合这份材料的建议。';
  return '请直接分析这份文件。'+task+'仅依据材料，缺失内容请说明。';
}

const followUps=new Set(['简单说','详细说','一步一步教我']);

function watchFile(notify,active) {
  if(!notify) return;
  let sending;
  const timer=setTimeout(()=>{
    sending=(async()=>{
      if(active()) await notify('文件处理中，请稍候。完成后我会把结果发在这里。');
    })().catch(()=>{}); // A failed status message must not discard the answer.
  },3000).unref();
  return ()=>{clearTimeout(timer);return sending;};
}

export function createAgent(db,ask=model(process.env),clock=Date.now) {
  const contexts=new Map();
  const files=new Map();
  const pending=new Map();
  function clearContext(id) {
    clearTimeout(contexts.get(id)?.timer);
    contexts.delete(id);
  }
  function clearFile(id) {
    clearTimeout(files.get(id)?.timer);
    files.delete(id);
  }
  async function receive(m,slot,kind,buffer) {
    const doc=await readFileMessage(kind,buffer);
    if(files.get(m.id)!==slot) return files.get(m.id)?.expires===0?'文件会话已失效，请重新发送文件。':'';
    if(db.get('SELECT revision FROM members WHERE id=?',m.id)?.revision!==m.revision) {
      clearFile(m.id);return '';
    }
    if(doc.error || (doc.pages.length && process.env.AI_VISION!=='true')) {
      slot.analyzing=false;
      if(!slot.docs.length) clearFile(m.id);
      return (doc.error || '扫描页需要开启模型看图功能，请联系管理员或发送文字版 PDF。')+(slot.docs.length?' 本次未加入，仍使用之前的文件。':'');
    }
    if(!slot.docs.length) {
      slot.expires=clock()+900000;
      slot.timer=setTimeout(()=>{
        if(files.get(m.id)===slot) files.set(m.id,{expires:0});
      },900000).unref();
    } else if(slot.expires<=clock()) {
      clearFile(m.id);return '文件会话已失效，请重新发送文件。';
    }
    slot.docs.push(doc);
    return doc;
  }
  function prepare(msg) {
    const {key,id,type,text}=msg;
    const now=clock();
    if (!db.run('INSERT OR IGNORE INTO seen VALUES(?,?)',key,id).changes) return '';
    const m=db.get('SELECT * FROM members JOIN homes USING(home) WHERE key=?',key);
    if (!m) return !type && text==='帮助'?'绑定后即可使用以下功能。发「你好」领取配对码。\n\n'+help:pairing(db,key,now);
    const day=dateIn(m.zone,now);
    db.run('DELETE FROM shares WHERE day<? AND member IN (SELECT id FROM members WHERE home=?)',day,m.home);
    const kind=fileKind(type,msg.extension);
    if(!type && text==='结束文件') {
      clearFile(m.id);return '已结束文件对话，恢复普通聊天。';
    }
    if(kind) {
      const old=files.get(m.id);
      if(old && (old.revision!==m.revision || old.expires<=now)) clearFile(m.id);
      const slot=files.get(m.id)??{revision:m.revision,turns:[],docs:[]};
      if(slot.analyzing) return '文件还在分析，请收到结果后再发文件。';
      if(slot.docs.length>=3) return '每组最多 3 份，本次未加入。请先发「结束文件」再上传新的一组。';
      slot.analyzing=true;
      files.set(m.id,slot);
      return {m,kind,slot};
    }
    if (!type) {
      if(text==='长辈模式' || text==='标准模式') {
        if(text==='长辈模式') db.run('INSERT OR IGNORE INTO elder_mode(member) VALUES(?)',m.id);
        else db.run('DELETE FROM elder_mode WHERE member=?',m.id);
        return `已切换到${text}，只对你生效。`;
      }
      const reply=memoryCommand(db,m,text,now,pending,files.has(m.id))??command(db,m,day,text,now);
      if (reply!==null) {
        if(db.get('SELECT revision FROM members WHERE id=?',m.id)?.revision!==m.revision) {
          clearContext(m.id);clearFile(m.id);
        }
        return reply;
      }
    }
    if (type && !/^(image|audio)\//.test(type)) return '暂不支持视频，请发文字、语音、照片或文档。';
    const slot=files.get(m.id);
    if(slot && (slot.revision!==m.revision || slot.expires<=now)) {
      clearFile(m.id);return '文件会话已失效，请重新发送文件。';
    }
    if(slot?.analyzing) return '文件还在分析，请收到结果后再提问。';
    const followUp=!type && text.replace(/^这条不分享[，,:：\s]*/,'');
    if(followUps.has(followUp)) {
      if(m.privateNext || text!==followUp) return '单次私密提问不使用历史，请直接发送完整问题。';
      const entry=slot??contexts.get(m.id);
      if(entry?.revision!==m.revision || entry.expires<=now || !entry.turns.length)
        return '当前对话没有可接着讲的回答，请先发一个完整问题。';
      return reserve(m,day,text,slot,followUp);
    }
    return reserve(m,day,text,slot);
  }
  function reserve(m,day,text,slot,followUp) {
    const {used}=db.get('SELECT COALESCE(SUM(calls),0) used FROM usage WHERE home=? AND day=?',m.home,day);
    if (used>=m.quota) return '今天的家庭提问额度已用完，请明天再来或联系管理员。';
    db.run(`INSERT INTO usage(home,day,member,calls) VALUES(?,?,?,1)
      ON CONFLICT(home,day,member) DO UPDATE SET calls=calls+1`,m.home,day,m.id);
    const privateOnce=!!m.privateNext || text.startsWith('这条不分享');
    if (m.privateNext) db.run('UPDATE members SET privateNext=0 WHERE id=?',m.id);
    const elder=!!db.get('SELECT 1 FROM elder_mode WHERE member=?',m.id);
    return {m,day,privateOnce,slot,elder,followUp};
  }
  return async (msg,notify)=>{
    const job=db.atomic(()=>prepare(msg));
    if (typeof job==='string') return job;
    const {m,slot}=job;
    const active=()=>db.get('SELECT revision FROM members WHERE id=?',m.id)?.revision===m.revision &&
      (!slot || (files.get(m.id)===slot && (slot.expires===undefined || slot.expires>clock())));
    const stop=slot && watchFile(notify,active);
    try {return await run(msg,job,active,stop);}
    finally {if(stop) await stop();}
  };
  async function run(msg,job,active,stop) {
    const {m,slot,kind}=job;
    if(kind) {
      const doc=await receive(m,slot,kind,msg.buffer);
      if(typeof doc==='string') return doc;
      if(files.get(m.id)!==slot) return '';
      const compare=slot.docs.length>1?`重点分析文件${slot.docs.length}，与之前文件对比，按文件编号标明依据。`:'';
      msg={key:msg.key,id:msg.id,text:msg.text.trim()||compare+analysisPrompt(kind)};
      job=db.atomic(()=>{
        const current=db.get('SELECT * FROM members JOIN homes USING(home) WHERE id=?',m.id);
        if(current?.revision!==m.revision) return '';
        return reserve(current,dateIn(current.zone,clock()),msg.text,slot);
      });
      if(typeof job==='string') {
        slot.docs.pop();slot.analyzing=false;
        if(!slot.docs.length || !job) clearFile(m.id);
        return job;
      }
    }
    const {day,privateOnce}=job;
    if(slot) slot.analyzing=true;
    const previous=slot??contexts.get(m.id);
    const valid=previous?.revision===m.revision && previous.expires>clock()?previous:null;
    const notes=slot||privateOnce?[]:JSON.parse(db.get('SELECT notes FROM memory WHERE member=?',m.id)?.notes??'[]');
    const history=privateOnce?[]:historyFor(valid,notes);
    const doc=slot?.docs.length>1?{kind:'多份文件，按文件编号分别引用出处',docs:slot.docs,
      text:slot.docs.map((d,i)=>`文件${i+1}（${d.kind}）\n${d.text}`).join('\n\n'),
      pages:slot.docs.flatMap((d,i)=>d.pages.map(p=>({...p,n:`文件${i+1} 第${p.n}页`})))}:slot?.docs[0];
    let result;
    try {result=await ask({...msg,active,doc,elder:job.elder,followUp:job.followUp,text:msg.text.replace(/^这条不分享[，,:：\s]*/,'')},history);}
    catch {
      result={error:slot?'模型未能处理文件，请尝试拆分文件或检查模型能力。':msg.type?'模型未能处理这张照片或语音，请检查模型能力或改发文字。':'模型暂时无法回答，请稍后重试或联系管理员检查配置。'};
    }
    if(stop) await stop();
    return db.atomic(()=>{
      const {question,answer,tokens,error}=result;
      const cancelled=!active();
      db.run('UPDATE usage SET calls=calls-?,tokens=tokens+? WHERE member=? AND day=?',Number(!!error || cancelled),tokens??0,m.id,day);
      const current=db.get('SELECT revision FROM members WHERE id=?',m.id);
      if (!current) return '';
      if(slot) {
        if(cancelled) {
          const latest=files.get(m.id);
          if((latest===slot || latest?.expires===0) && slot.expires<=clock()) {
            clearFile(m.id);
            return '文件分析超时，已退回提问次数。请拆分文件后重发。';
          }
          return '';
        }
        slot.analyzing=false;
        if(!error && !privateOnce) slot.turns=[...history,{role:'user',content:question},{role:'assistant',content:answer}].slice(-6);
        return error || (kind?`${answer}\n\n可以继续追问。当前 ${slot.docs.length}/3 份，整组从首份读取起保留 15 分钟，发「结束文件」恢复普通聊天。`:answer);
      }
      if(cancelled) return '';
      if (error) return error;
      if (!privateOnce && current.revision===m.revision) {
        const now=clock();
        const prompt=msg.type?.startsWith('image/')?'[图片] '+question:question;
        const latest=contexts.get(m.id);
        const entry=advance(latest===previous?valid:latest?.revision===m.revision?latest:null,prompt,answer,m.revision,now);
        const saved=db.run(`INSERT INTO chats(member,day,created,expires,question,answer)
          SELECT member,?,?,?+COALESCE((SELECT days FROM retention WHERE home=?),30)*86400000,?,?
          FROM consent WHERE member=?`,day,now,now,m.home,prompt,answer,m.id);
        if(saved.changes) db.run('INSERT INTO chat_sessions VALUES(?,?,?)',saved.lastInsertRowid,entry.session,tokens??0);
        clearContext(m.id);
        contexts.set(m.id,entry);
        entry.timer=setTimeout(()=>clearContext(m.id),86400000).unref();
        if (dateIn(m.zone,now)!==day) return answer;
        const image=msg.type?.startsWith('image/');
        if (m.mode!=='off') db.run('INSERT INTO shares VALUES(?,?,?,?)',m.id,day,topic(question,image),m.mode==='full'&&!image?question:null);
      }
      return answer;
    });
  }
}
