import {createInterface} from 'node:readline';
import {open} from '../src/db/index.js';
import {manage} from '../src/family/index.js';

const input=createInterface({input:process.stdin,output:process.stdout});
const lines=input[Symbol.asyncIterator]();
async function prompt(message) {
  process.stdout.write(message);
  const {value,done}=await lines.next();
  if (done) throw Error('已取消绑定。');
  return value.trim();
}

const db=open();
try {
  console.log('为家庭 myhome 添加普通成员。请核对姓名和本人微信收到的配对码。');
  if (!db.get('SELECT 1 FROM homes WHERE home=?','myhome')) throw Error('未找到家庭 myhome，请先创建家庭。');
  const name=await prompt('请输入家庭成员姓名（例如爸爸）：');
  if (!name) throw Error('姓名不能为空，请重新打开窗口。');
  if (db.get('SELECT 1 FROM members WHERE home=? AND name=?','myhome',name)) {
    throw Error('家庭里已有这个名字，请核对成员或换一个称呼。');
  }
  const code=await prompt('请输入该成员的 10 位微信配对码，按回车绑定：');
  manage(db,['bind','myhome',code.toLowerCase(),name,'member']);
  console.log(`绑定成功！${name}可以在微信给小满发「帮助」。默认仅自己可见。`);
} catch (error) {
  console.error(error.message.includes('配对码')?'配对码不正确、已使用或已过期。请让本人在微信再发「你好」，重新打开窗口输入最新配对码。':error.message);
  process.exitCode=1;
} finally {
  input.close();
  db.close();
}
