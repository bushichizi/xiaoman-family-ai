const $=s=>document.querySelector(s),all=s=>document.querySelectorAll(s);
const home=$('#home'),filters=$('#filters'),editor=$('#editor'),login=$('#login'),toggle=$('#toggle');
const values=form=>Object.fromEntries(new FormData(form));
const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
let timer,current,tab='people',generation=0,pages=1,criteria={},last='',statusId=0;
function notice(text){
  const output=$('dialog[open] output');
  if(output){output.textContent=text;return;}
  clearTimeout(timer);$('#toast').textContent=text;$('#toast').hidden=false;
  timer=setTimeout(()=>$('#toast').hidden=true,2600);
}
async function api(action,p={}){
  const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-Xiaoman':'1'},body:JSON.stringify({action,home:home.value,...p}),signal:AbortSignal.timeout(action==='modelTest'?25000:10000)});
  const data=await response.json();if(!response.ok)throw Error(data.error);return data;
}
function error(e){notice(e instanceof TypeError?'连接中断，请检查小满管理窗口':e.message);}
function table(selector,rows,cols){
  const body=$(selector);body.replaceChildren();
  if(!rows.length){const cell=body.insertRow().insertCell();cell.colSpan=cols;cell.textContent=selector==='#groups'?'暂无授权会话，请由成员在微信开启聊天记录共享。':cols===6?'还没有成员，请先绑定':'暂无用量';}
  for(const row of rows){
    const tr=body.insertRow();
    for(const v of row){
      const button=node('button',typeof v==='function'?'移除':v);
      if(typeof v==='function'){
        if(selector==='#groups'){button.textContent='查看问答';button.className='detail';}
        else button.className='danger';
        button.onclick=v;
      }
      else {
        button.title=String(v);if(v==='已授权')button.className='yes';
        button.onclick=()=>navigator.clipboard.writeText(String(v)).then(()=>notice('已复制完整内容'),()=>notice('复制失败，请检查剪贴板权限'));
      }
      tr.insertCell().append(button);
    }
  }
}
let serviceInfo,memberCount;
function guide(){
  if(!serviceInfo || memberCount===undefined)return;
  const done=[serviceInfo.key,!!current,serviceInfo.count>0,memberCount>0];
  const next=done.indexOf(false);
  $('#firstRun').hidden=next<0;
  $('#completion').textContent=`已完成 ${done.filter(Boolean).length} / 4`;
  $('#nextAction').textContent=['选择服务商，填写 API Key，测试后保存。','为家人创建一个家庭，填写名称和时区。','请本人扫码。已有其他账号时，新成员仍需单独扫码。','让新成员在微信发「你好」，用收到的配对码绑定。还没扫码请点上方「微信扫码」。'][next]||'';
  all('#steps button').forEach((b,i)=>{
    b.dataset.index=done[i]?'✓':i+1;
    b.classList.toggle('primary',i===next);
    b.disabled=done[i]||i===3&&!current||i===2&&serviceInfo.scanning;
    b.onclick=()=>$(b.dataset.go).click();
  });
}
async function refresh(target=home.value){
  const id=++generation;
  try{
    const result=await api('overview',{home:target});if(id!==generation)return;
    const {homes,members,used,day}=result;
    current=result.current;
    memberCount=members.length;guide();
    $('#metrics').hidden=!current;
    if(current){
      $('#size').textContent=memberCount;
      $('#calls').textContent=used;
      $('#tokens').textContent=result.tokens?.toLocaleString('zh-CN')??'—';
    }
    $('#empty').hidden=!!current;$('#dashboard').hidden=!current;home.hidden=!current;
    if(!current)return;
    if(JSON.stringify(homes)!==home.dataset.list){home.replaceChildren(...homes.map(h=>new Option(h.home,h.home)));home.dataset.list=JSON.stringify(homes);}
    home.value=current.home;
    const summary=`今日提问 ${used} 次`;
    $('#summary').textContent=summary+` · ${members.filter(m=>m.since).length} 人已授权聊天记录`;
    $('#count').textContent=members.length+' 人';$('#total').textContent=summary;
    $('#zone').textContent=`${day} · 按 ${current.zone} 时区统计`;
    $('#days').textContent=`保存 ${current.days} 天 · 修改`;
    const key=JSON.stringify([current.home,members]);
    if(key!==$('#members').dataset.key){
      $('#members').dataset.key=key;
      table('#members',members.map(m=>[m.name,m.reader?'日报接收人':'家庭成员',m.reader?'—':({off:'关闭',summary:'摘要',full:'问题原文'})[m.mode],m.since?'已授权':'未授权',m.calls,()=>removeMember(m)]),6);
      for(const member of [filters.elements.member,$('#who')]){
        const selected=member.value;
        member.replaceChildren(new Option('全部成员',''),...members.map(m=>new Option(m.name,m.id)));
        if(members.some(m=>String(m.id)===selected))member.value=selected;
      }
    }
    if(tab==='usage'){
      const rows=await api('usage');if(id===generation)table('#rows',rows.map(r=>[r.day,r.name,r.calls,r.tokens]),4);
    }
    if(tab==='history'||tab==='sessions'){
      const groups=tab==='sessions';
      const entries=[];let before=Number.MAX_SAFE_INTEGER,more=false;
      for(let i=0;i<pages;i++){
        const rows=await api(groups?'sessions':'chats',{...criteria,before});if(id!==generation)return;
        entries.push(...rows.slice(0,30));more=rows.length>30;if(!more)break;
        before=entries.at(-1).id;
      }
      if(groups){
        $('#older').hidden=!more;
        const time=value=>new Date(value).toLocaleString('zh-CN',{timeZone:current.zone});
        table('#groups',entries.map(r=>[r.name,time(r.first),time(r.last),r.messages,r.tokens,()=>show('history',home.value,r)]),6);
        return;
      }
      $('#more').hidden=!more;
      const signature=entries.map(r=>r.id).join(',');
      if(last!==signature||!$('#results').childElementCount){
        last=signature;
        $('#results').replaceChildren(...entries.map(r=>{
          const article=node('article');
          const answer=node('details'),header=node('summary'),body=node('p',r.answer);
          const preview=node('span',r.answer),toggleText=node('span','展开');
          preview.className='preview';toggleText.className='answerAction';
          header.append('小满',preview,toggleText);
          answer.ontoggle=()=>{toggleText.textContent=answer.open?'收起':'展开';};
          answer.append(header,body);
          article.append(node('small',r.name+' · '+new Date(r.created).toLocaleString('zh-CN',{timeZone:current.zone})),node('p','提问　'+r.question),answer);
          return article;
        }));
        if(!entries.length)$('#results').append(node('p','暂无符合条件的授权问答。只保存授权后成功回答的非私密问题。'));
      }
    }
  }catch(e){if(id===generation){$('#results').replaceChildren();$('#groups').replaceChildren();error(e);}}
}
function show(next=tab,target=home.value,group){
  tab=next;pages=1;criteria={};$('#results').replaceChildren();$('#rows').replaceChildren();$('#more').hidden=true;
  for(const el of filters.elements)if(el.name)el.value='';
  $('#groups').replaceChildren();$('#older').hidden=true;$('#who').value='';
  $('#history h2').textContent=group?'本次会话 · 重置可查看全部':'授权问答';
  if(group){filters.elements.member.value=group.member;criteria={member:group.member,group:group.id};}
  for(const b of all('nav button')){b.classList.toggle('active',b.dataset.tab===tab);$('#'+b.dataset.tab).hidden=b.dataset.tab!==tab;}
  if(current?.home!==target)$('#dashboard').hidden=true;
  refresh(target);
}
home.onchange=()=>show();all('nav button').forEach(b=>b.onclick=()=>show(b.dataset.tab));
$('#who').onchange=()=>{criteria={member:$('#who').value};pages=1;$('#groups').replaceChildren();refresh();};
$('#older').onclick=()=>{pages++;refresh();};
filters.onsubmit=e=>{e.preventDefault();criteria=values(filters);$('#history h2').textContent='授权问答';pages=1;refresh();};
filters.onreset=()=>show();$('#more').onclick=()=>{pages++;refresh();};
function edit(action,title,hint,fields,extra={}){
  $('#edit h2').textContent=title;$('#edit p').textContent=hint;$('#edit output').textContent='';
  $('#edit .primary').textContent=action==='revoke'?'确认移除':'保存';
  $('#fields').replaceChildren(...fields.map(([name,label,value='',props={}])=>{
    const wrap=node('label',label),input=node(name==='role'?'select':'input');
    if(name==='role')input.append(new Option('家庭成员','member'),new Option('日报接收人','reader'));
    Object.assign(input,{name,required:true,value,...props});wrap.append(input);return wrap;
  }));
  $('#edit').onsubmit=async e=>{
    e.preventDefault();const p={...values(e.target),...extra};const save=$('#edit .primary');
    if(action==='retention'&&Number(p.days)<current.days&&!confirm('缩短期限会立即删除超期问答，确认继续？'))return;
    save.disabled=true;
    try{await api(action,p);editor.close();notice(action==='revoke'?'已移除成员':'已保存');show(action==='create'?'people':tab,p.home??home.value);}
    catch(err){error(err);}finally{save.disabled=false;}
  };
  editor.showModal();
}
function removeMember(m){edit('revoke',`移除「${m.name}」？`,'将删除该成员绑定、日报内容和聊天记录。历史用量保留。'+(m.reader?'移除接收人还会关闭全家的日报共享。':''),[],{member:m.id,name:m.name});}
$('#create').onclick=()=>edit('create','新建家庭','家庭名称支持汉字、字母、数字、下划线和短横线。',[['home','家庭名称','',{maxLength:24}],['zone','时区','Asia/Shanghai']]);
$('#days').onclick=()=>edit('retention','聊天记录保存期限','缩短期限会清除超期问答，延长只对新问答生效。',[['days','保存天数（1–30）',current.days,{type:'number',min:1,max:30}]]);
all('.bind').forEach(b=>b.onclick=()=>{
  if(login.open)login.close();
  edit('bind','绑定到 '+home.value,'请核实发码人的身份。配对码 10 分钟内有效，绑定后默认不共享。',[['name','成员称呼','',{maxLength:24}],['code','微信配对码','',{pattern:'[a-fA-F0-9]{10}',placeholder:'10 位字母和数字'}],['role','家庭角色','member']]);
});
all('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
async function control(action='status',p){
  const id=++statusId;
  try{
    const {status,count,key,qr,scanning}=await api(action,p);if(id!==statusId)return;
    const running=status==='运行中';$('#status').textContent=status;$('#status').classList.toggle('on',running);
    serviceInfo={key,count,scanning};guide();
    $('#info').textContent=`本机已保存 ${count} 个微信账号 · 模型 Key ${key?'已配置':'未配置'} · 所有家庭共用服务`;
    toggle.disabled=!count||['启动中','停止中','检查中'].includes(status)||scanning;
    toggle.textContent=running?'停止服务':'启动服务';
    toggle.onclick=()=>{if(!running||confirm('停止后所有家庭暂时无法收到回复，确定停止？'))control(running?'stop':'start');};
    if(login.open){
      const title=$('#login h2');
      title.textContent=qr.done?'扫码成功':qr.image?'未扫码请勿关闭窗口':scanning?'请保持窗口打开':'连接微信';
      title.className=qr.done?'scanSuccess':qr.image?'scanWait':'';
      const img=$('#login img');img.hidden=!qr.image;if(qr.image&&img.src!==qr.image)img.src=qr.image;
      $('#progress').textContent=qr.message||'';$('#verify').hidden=!qr.verify;$('#retry').hidden=scanning;
      $('#login .bind').hidden=!qr.done||!current;
    }
  }catch(e){$('#status').textContent='连接中断';toggle.disabled=true;error(e);}
}
function beginScan(){
  const title=$('#login h2');title.className='scanWait';title.textContent='未扫码请勿关闭窗口';
  $('#progress').textContent='正在获取二维码…';$('#login img').hidden=true;
  $('#login .bind').hidden=$('#retry').hidden=$('#verify').hidden=true;
  if(!login.open)login.showModal();
  control('scan');
}
$('#scan').onclick=$('#retry').onclick=beginScan;
login.onclose=()=>{$('#login img').removeAttribute('src');$('#login img').hidden=true;$('#verify').reset();$('#login output').textContent='';control('cancel');};
$('#verify').onsubmit=e=>{e.preventDefault();control('verify',values(e.target));e.target.reset();};
show();control();setInterval(()=>control(),1500);setInterval(()=>{if(!document.hidden&&!editor.open)refresh();},5000);
document.onvisibilitychange=()=>{if(document.hidden){generation++;$('#results').replaceChildren();$('#groups').replaceChildren();}else refresh();};

const settings=$('#settings'),modelForm=$('#modelForm'),modelFields=$('#settings fieldset'),feedback=$('#settings output');
const modelInputs=modelForm.elements;
const providers=[
  ['DeepSeek','https://api.deepseek.com',['deepseek-v4-flash','deepseek-v4-pro'],'https://platform.deepseek.com/'],
  ['通义千问 · 北京','https://dashscope.aliyuncs.com/compatible-mode/v1',['qwen-plus','qwen-max'],'https://bailian.console.aliyun.com/'],
  ['智谱 AI','https://open.bigmodel.cn/api/paas/v4',['glm-5.3-flash','glm-5.4'],'https://open.bigmodel.cn/'],
  ['火山方舟 · 北京','https://ark.cn-beijing.volces.com/api/v3',[],'https://console.volcengine.com/ark/'],
  ['硅基流动 · 中国','https://api.siliconflow.cn/v1',[],'https://cloud.siliconflow.cn/'],
  ['OpenAI','https://api.openai.com/v1',['gpt-4o-mini'],'https://platform.openai.com/']
];
const provider=$('#provider'),models=node('datalist');
models.id='models';modelInputs.model.setAttribute('list',models.id);modelForm.append(models);
for(const [name,url] of providers)provider.add(new Option(name,url));
const modelList=$('#modelList'),listState=$('#listState'),reloadModels=$('#reloadModels');
let listVersion=0,listTimer;
function clearList(){
  clearTimeout(listTimer);listVersion++;
  modelList.hidden=true;modelList.replaceChildren();
  reloadModels.textContent='获取模型列表';reloadModels.disabled=false;
  listState.textContent='填好地址和密钥后自动获取';
}
function queueList(now=false){
  clearList();
  showProvider(modelInputs.base.value.trim().replace(/\/+$/,''));
  const {base,key}=modelInputs;
  if(!base.validity.valid||!key.validity.valid||!base.value.trim()){
    reloadModels.disabled=true;return;
  }
  const version=listVersion;
  listTimer=setTimeout(async()=>{
    if(!settings.open||version!==listVersion)return;
    reloadModels.disabled=true;listState.textContent='正在获取模型…';
    try{
      const result=await api('modelList',{base:base.value,key:key.value});
      if(version!==listVersion||!settings.open)return;
      const ids=result.models;
      if(!ids.length){listState.textContent='没有可列出的模型，请手填模型 ID。';return;}
      const options=ids.map(id=>new Option(id,id));
      modelList.replaceChildren(new Option('从列表选择聊天模型',''),...options);
      models.replaceChildren(...options.map(option=>option.cloneNode(true)));
      modelList.value=ids.includes(modelInputs.model.value)?modelInputs.model.value:'';
      modelList.hidden=false;reloadModels.textContent='刷新列表';
      listState.textContent=`已获取 ${ids.length} 个模型，请选择支持对话的模型。`;
    }catch(e){
      if(version===listVersion)listState.textContent=e instanceof Error && /^[\u4e00-\u9fff]/.test(e.message)?e.message:'获取失败，可重试或手填模型 ID。';
    }finally{if(version===listVersion)reloadModels.disabled=false;}
  },now?0:750);
}
reloadModels.onclick=()=>queueList(true);
modelInputs.key.oninput=()=>queueList();
modelList.onchange=()=>{if(modelList.value)modelInputs.model.value=modelList.value;feedback.textContent='';};
modelInputs.model.oninput=()=>{modelList.value=modelInputs.model.value;if(modelList.selectedIndex<0)modelList.selectedIndex=0;};
function showProvider(url){
  const entry=providers.find(p=>p[1]===url),note=$('#providerNote');
  provider.value=entry?.[1]??'';
  models.replaceChildren(...(entry?.[2]??[]).map(id=>new Option(id,id)));
  note.textContent='请核对地址、模型权限和费用。';
  if(!entry)return;
  const link=node('a','服务商控制台');
  Object.assign(link,{href:entry[3],target:'_blank',rel:'noopener noreferrer'});
  note.replaceChildren(link,entry[2].length?' · 示例模型可修改，请确认账号有权限。':' · 请填写已开通的模型或接入点 ID。');
}
$('#configure').onclick=async()=>{
  $('#configure').disabled=true;
  try{
    const config=await api('modelSettings');
    modelForm.reset();feedback.textContent='';$('#settings details').open=false;
    for(const k of ['base','model','vision','transcribe'])modelInputs[k].value=config[k];
    const updateKey=()=>{
      const changed=modelInputs.base.value.trim().replace(/\/+$/,'')!==config.base;
      modelInputs.key.required=!config.configured||changed;
      modelInputs.key.placeholder=changed?'地址已更改，请重新填写密钥':config.configured?'留空沿用，输入新密钥可替换':'粘贴服务商提供的密钥';
      $('#keyState').textContent=config.configured?'已配置':'未配置';
    };
    modelInputs.base.oninput=()=>{
      modelInputs.key.value='';updateKey();queueList();
    };
    provider.onchange=()=>{
      const entry=providers.find(p=>p[1]===provider.value);
      modelInputs.base.value=provider.value;
      modelInputs.model.value=entry?.[2][0]??'';
      modelInputs.vision.value=entry?.[0]==='OpenAI'?'true':'false';
      modelInputs.transcribe.value='';modelInputs.base.oninput();feedback.textContent='';
    };
    updateKey();settings.showModal();queueList();
  }catch(e){error(e);}finally{$('#configure').disabled=false;}
};
settings.onclose=()=>{clearList();models.replaceChildren();modelForm.reset();modelInputs.key.value='';};
settings.oncancel=e=>{if(modelFields.disabled)e.preventDefault();};
modelForm.oninput=()=>{feedback.textContent='';};
async function submitModel(test){
  if(modelFields.disabled||!modelForm.reportValidity())return;
  const p=values(modelForm);
  modelFields.disabled=true;feedback.className='ok';feedback.textContent=test?'正在测试文字连接…':'正在保存…';
  try{
    const result=await api(test?'modelTest':'modelSave',p);
    if(test)feedback.textContent='文字连接成功，测试不会保存修改。';
    else{
      settings.close();notice(result.restarting?'已保存，微信服务正在重启':'模型配置已保存');control();
    }
  }catch(e){feedback.className='';error(e);}finally{modelFields.disabled=false;}
}
$('#probe').onclick=()=>submitModel(true);
modelForm.onsubmit=e=>{e.preventDefault();submitModel(false);};
