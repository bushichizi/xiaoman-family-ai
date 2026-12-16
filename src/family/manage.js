import {open} from '../db/index.js';
import {manage} from './index.js';
const db=open();
try {console.table(manage(db,process.argv.slice(2)));}
catch(e) {console.error(e.message); process.exitCode=1;}
finally {db.close();}
