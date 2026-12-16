import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import weixin from '@tencent-weixin/openclaw-weixin/dist/index.js';
import { channelRuntime } from './channel.js';
import { createAgent } from './index.js';
import { open } from '../db/index.js';

// Register a single channel. Only the family service can handle its inbound replies.
export default definePluginEntry({
  id:'xiaoman', name:'小满', description:'家庭微信私聊与授权日报',
  register(api) {
    let runtime;
    weixin.register({runtime:api.runtime,registerChannel({plugin}) {
      api.registerChannel({plugin:{...plugin,gateway:{...plugin.gateway,
        startAccount(ctx) {
          runtime ??= channelRuntime(createAgent(open()));
          return plugin.gateway.startAccount({...ctx,channelRuntime:runtime});
        }
      }}});
    }});
  }
});
