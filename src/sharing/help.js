export function welcome(code) {
  const greeting=`你好呀，我是小满 AI 🌱
快捷指令发「帮助」查看！

可以在右上角「⚙」给我修改备注和置顶聊天，下次方便找我呢`;
  if(!code)return greeting;
  return `${greeting}\n\n配对码 ${code}，10 分钟内仅发给家庭管理员绑定。\n默认不共享。提问和媒体会交给模型服务商处理，本机管理员能接触处理中的数据。`;
}

export function sharingHelp(m,reader,mode,sharing){
  const daily=m.reader?'你是接收人，发「今日日报」查看':reader
    ?`${mode}（接收人：${reader.name}）\n发「共享摘要」或「共享问题原文」`
    :'未设置接收人';
  const chat=sharing?'已开启，发「撤回聊天记录」删除':'已关闭，发「共享聊天记录」申请开启';
  return `家庭日报：${daily}\n聊天记录：${chat}`+
    (sharing||m.mode!=='off'?'\n发「撤回共享」关闭全部共享并删除记录。':'');
}

export const help=`小满快捷指令 🌱

切换模式：「长辈模式」「标准模式」
换个说法：「简单说」「详细说」「一步一步教我」
切换话题：「新话题」「结束文件」
管理记忆：「开启长期记忆」「记住 我不吃辣」「查看记忆」「清空记忆」
隐私与分享：「这条不分享」「共享设置」「撤回共享」
查看日报：「今日日报」`;
