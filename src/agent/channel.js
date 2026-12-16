import {documentBytes} from './files.js';
import { createHash, randomUUID } from 'node:crypto';

function* chunks(text) {
  const chars=Array.from(text);
  for(let start=0;start<chars.length;) {
    let end=Math.min(start+900,chars.length);
    if(end<chars.length) {
      const window=chars.slice(start,end).join('');
      for(const boundary of ['\n\n','\n','。','！','？']) {
        const i=window.lastIndexOf(boundary);
        if(i<0) continue;
        const size=Array.from(window.slice(0,i+boundary.length)).length;
        if(size>=300) {end=start+size;break;}
      }
    }
    const part=chars.slice(start,end).join('');
    if(part.trim()) yield part;
    start=end;
  }
}

// Narrow ChannelGatewayContext for the pinned Tencent channel. No generic agent,
// external tools, file-backed media or session transcripts are instantiated.
export function channelRuntime(handle) {
  const media = new Map();
  return {
    commands: { shouldComputeCommandAuthorized: () => false },
    media: { async saveMediaBuffer(buffer,mime,subdir,maxBytes,name) {
      const path = randomUUID();
      const limit=/^(image|audio|video)\//.test(mime)?8*1024**2:documentBytes;
      if (buffer.length <= limit && media.size < 8) {
        media.set(path, {buffer,extension:name?.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase()});
        setTimeout(() => media.delete(path), 60000).unref();
      }
      return { path };
    } },
    routing: { resolveAgentRoute({ channel, accountId, peer }) {
      const sessionKey = identity(channel, accountId, peer.id);
      return { agentId: 'xiaoman', sessionKey, mainSessionKey: sessionKey };
    } },
    session: { resolveStorePath: () => ':memory:', recordInboundSession: async () => {} },
    reply: {
      finalizeInboundContext: ctx => ctx,
      resolveHumanDelayConfig: () => ({ mode: 'off' }),
      createReplyDispatcherWithTyping: ({ deliver }) => ({ dispatcher: { deliver }, markDispatchIdle() {} }),
      withReplyDispatcher: ({ run }) => run(),
      async dispatchReplyFromConfig({ ctx, dispatcher }) {
        const { Provider, AccountId, From, Body, MessageSidFull, Timestamp } = ctx;
        if (Provider !== 'openclaw-weixin' || ctx.ChatType !== 'direct' || !AccountId || !From) return;
        const key = identity(Provider, AccountId, From);
        const path = ctx.MediaPath ?? ctx.MediaPaths?.[0];
        const {buffer,extension} = media.get(path) || {};
        media.delete(path);
        const type = ctx.MediaType ?? ctx.MediaTypes?.[0] ?? (Body?.trim()==='[文件]'?'application/x-missing-file':undefined);
        const id = MessageSidFull || (Timestamp && identity(Timestamp, Body, type, buffer?.toString('base64')));
        const body = Body?.trim() || '';
        const label = /^\[(图片|语音|文件|视频)\]$/.test(body);
        const text = !id ? '没有收到消息编号，请重发。'
          : label && !type ? '没有收到完整媒体，请重发或改发文字。'
          : await handle({ key, id: String(id), text: label ? '' : body, type, buffer, extension },
              progress=>dispatcher.deliver({text:progress}));
        if (text) for (const chunk of chunks(text)) await dispatcher.deliver({ text: chunk });
      }
    }
  };
}
export function identity(...args) {
  return createHash('sha256').update(JSON.stringify(args)).digest('hex');
}
