import {help,sharingHelp,welcome} from './help.js';
const modes={off:'仅自己可见',summary:'共享摘要',full:'共享问题原文'};
const confirmations=new WeakMap();
export function command(db,m,day,text,now=Date.now()) {
  if (!confirmations.has(db)) confirmations.set(db,new Map());
  const pending=confirmations.get(db);
  const reader=db.get('SELECT name,id FROM members WHERE home=? AND reader=1',m.home);
  const sharing=!!db.get('SELECT 1 FROM consent WHERE member=?',m.id);
  if (/^(你好|您好)[！!。？?]*$/.test(text)) return welcome();
  if (text==='帮助') return help;
  if (text==='共享设置') return sharingHelp(m,reader,modes[m.mode],sharing);
  if (text==='共享聊天记录') {
    pending.set(m.id,{confirm:'确认共享聊天记录',until:now+600000});
    return '管理员可查看之后的普通问答全文（含语音转写、图片说明），最多保存 30 天。\n同意请在 10 分钟内发「确认共享聊天记录」。\n发「撤回聊天记录」可删除存档，已复制的内容无法收回。';
  }
  if (text==='确认共享聊天记录') {
    const request=pending.get(m.id);
    pending.delete(m.id);
    if (request?.confirm!==text || request.until<=now) return '确认无效或已过期，请先发「共享聊天记录」。';
    db.run('INSERT OR IGNORE INTO consent VALUES(?,?)',m.id,now);
    db.run('UPDATE members SET revision=revision+1 WHERE id=?',m.id);
    return '已开启管理员聊天记录共享，日报设置不变。随时发「撤回聊天记录」删除存档。';
  }
  if (['撤回聊天记录','仅自己可见','撤回共享'].includes(text)) {
    pending.delete(m.id);
    db.run('DELETE FROM consent WHERE member=?',m.id);
    db.run('UPDATE members SET revision=revision+1 WHERE id=?',m.id);
    if (text==='撤回聊天记录') return '已关闭并删除管理员聊天记录，日报设置不变。';
  }
  if (/^(今日日报|今天家里问了什么)[?？。]?$/.test(text)) {
    if (!m.reader) return '只有本家庭指定的接收人可以查看日报。';
    const rows=db.all(`SELECT name,topic,question,COUNT(*) AS n FROM shares JOIN members ON member=id
      WHERE home=? AND day=? AND mode!='off' GROUP BY name,topic,question ORDER BY name,MIN(shares.rowid)`,m.home,day);
    return day+' 家庭日报\n'+(rows.map(r=>`${r.name} · ${r.question??r.topic} × ${r.n}`).join('\n')||'今天还没有获准共享的问题。');
  }
  if (text==='这条不分享') {
    db.run('UPDATE members SET privateNext=1 WHERE id=?',m.id);
    return '下一次提问和回复不会进入日报或管理员聊天记录。';
  }
  let mode;
  if (['仅自己可见','撤回共享'].includes(text)) mode='off';
  else if (/^(确认)?共享(摘要|问题原文)/.test(text)) {
    if (!reader || m.reader) return '需要先绑定另一位家庭日报接收人。';
    mode=text.includes('摘要')?'summary':'full';
    const confirm=`确认${modes[mode]} ${reader.id}`;
    const previous=pending.get(m.id);
    if (text===modes[mode]) {
      pending.set(m.id,{confirm,until:now+600000});
      return `${reader.name}将看到之后的${mode==='summary'?'问题类别和次数':'文字问题和语音转写，照片仅标类型'}。\n同意请在 10 分钟内发「${confirm}」。\n切换会清除旧日报。发「仅自己可见」关闭全部共享，已发消息无法收回。`;
    }
    if (text!==confirm || previous?.confirm!==confirm || previous.until<=now) {
      pending.delete(m.id);
      return `确认无效或已过期。当前接收人是${reader.name}，请重发「${modes[mode]}」。`;
    }
  } else return null;
  pending.delete(m.id);
  if (mode!==m.mode) {
    db.run('DELETE FROM shares WHERE member=?',m.id);
    db.run('UPDATE members SET mode=?,revision=revision+1 WHERE id=?',mode,m.id);
  }
  return `日报已设置为「${modes[mode]}」。管理员聊天记录共享${mode!=='off' && sharing?'已开启':'已关闭'}。`;
}
export function topic(text,image) {
  if (image) return '图片咨询';
  for (const [name,pattern] of [['健康',/病|医|血压|疼|药|血糖/],['烹饪',/菜|饭|煮|炒|面包/],['出行',/旅游|火车|机票|公交/],['数码',/手机|微信|电脑/],['安全',/诈骗|转账|被骗/]]) {
    if (pattern.test(text)) return name;
  }
  return '其他咨询';
}
