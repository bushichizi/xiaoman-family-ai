import {createInterface} from 'node:readline/promises';
import {open} from '../src/db/index.js';
import {manage} from '../src/family/index.js';
const input=createInterface({input:process.stdin,output:process.stdout});
console.log('绑定 myhome 的日报接收人（子女）。请只使用自己微信收到的配对码。');
const code=(await input.question('请输入 10 位配对码，按回车确认绑定：')).trim().toLowerCase();
input.close();
const db=open();
try {
  if(db.get('SELECT id FROM members WHERE home=? AND reader=1','myhome')) console.log('这个家庭已有日报接收人，未更改绑定。');
  else {
    manage(db,['bind','myhome',code,'子女','reader']);
    console.log('绑定成功！回到微信给小满发「今日日报」试试。');
  }
} catch(e) {
  console.log(e.message.includes('配对码')?'配对码不正确或已过期。请在微信重新发「你好」，再打开本窗口输入最新配对码。':e.message);
  process.exitCode=1;
} finally { db.close(); }
