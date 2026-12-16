import {Readable} from 'node:stream';
import {parentPort,workerData} from 'node:worker_threads';
const {kind,buffer}=workerData;
const result={kind,text:'',pages:[]};
class Limit extends Error {}
function add(s) {
  result.text+=s;
}
function plain() {
  let text;
  const encoding=buffer[0]===255 && buffer[1]===254?'utf-16le':buffer[0]===254 && buffer[1]===255?'utf-16be':'utf-8';
  try {text=new TextDecoder(encoding,{fatal:true}).decode(buffer);}
  catch {text=new TextDecoder('gb18030',{fatal:true}).decode(buffer);}
  if(/[\x00-\x08\x0e-\x1f]/.test(text)) throw Error();
  add(text.trim());
}
async function office() {
  const {default:Zip}=await import('jszip');
  const {Parser}=await import('htmlparser2');
  const zip=await Zip.loadAsync(buffer);
  let remaining=64*1024**2;
  async function xml(path,handlers) {
    const entry=zip.file(path);
    if(!entry) throw Error();
    const parser=new Parser(handlers,{xmlMode:true});
    const decoder=new TextDecoder('utf-8',{fatal:true});
    for await(const chunk of new Readable().wrap(entry.nodeStream())) {
      remaining-=chunk.length;
      if(remaining<0) throw new Limit('文档数据过多，请拆分后再发。');
      parser.write(decoder.decode(chunk,{stream:true}));
    }
    parser.end(decoder.decode());
  }
  const parts=re=>Object.keys(zip.files).filter(p=>re.test(p)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
  if(kind!=='xlsx') {
    const paths=kind==='docx'?['word/document.xml']:parts(/^ppt\/slides\/slide\d+\.xml$/);
    const prefix=kind==='docx'?'w:':'a:';
    for(const path of paths) {
      let writing=false,body='';
      await xml(path,{
        onopentag(tag){
          if(tag===prefix+'t') writing=true;
          if(tag===prefix+'tab') body+='\t';
          if(tag===prefix+'br') body+='\n';
        },
        ontext(s){if(writing) body+=s;},
        onclosetag(tag){if(tag===prefix+'t') writing=false;if(tag===prefix+'p') body+='\n';}
      });
      if(body.trim()) add((kind==='pptx'?`[幻灯片 ${path.match(/\d+/)[0]}]\n`:'')+body.trim()+'\n');
    }
    return;
  }
  const strings=[];
  let value='',writing=false;
  if(zip.file('xl/sharedStrings.xml')) await xml('xl/sharedStrings.xml',{
    onopentag(tag){if(tag==='si') value='';if(tag==='t') writing=true;},
    ontext(s){if(writing) value+=s;},
    onclosetag(tag){if(tag==='si') strings.push(value);if(tag==='t') writing=false;}
  });
  const names=new Map(),targets=new Map();
  if(zip.file('xl/_rels/workbook.xml.rels')) await xml('xl/_rels/workbook.xml.rels',{
    onopentag(tag,a){if(tag==='Relationship') targets.set(a.Id,a.Target?.split('/').pop());}
  });
  if(zip.file('xl/workbook.xml')) await xml('xl/workbook.xml',{
    onopentag(tag,a){if(tag==='sheet') names.set(targets.get(a['r:id']),a.name);}
  });
  for(const path of parts(/^xl\/worksheets\/sheet\d+\.xml$/)) {
    let cell,formula=false,heading=true;
    await xml(path,{
      onopentag(tag,a){
        if(tag==='c'){cell=a;value='';formula=false;}
        if(tag==='f') formula=true;
        if(tag==='v'||tag==='t') writing=true;
      },
      ontext(s){if(writing) value+=s;},
      onclosetag(tag){
        if(tag==='v'||tag==='t') writing=false;
        if(tag==='row' && !heading) add('\n');
        if(tag!=='c' || (!value&&!formula)) return;
        if(heading){add(`[工作表 ${names.get(path.split('/').pop())||path.split('/').pop()}]\n`);heading=false;}
        if(cell.t==='s') value=strings[Number(value)];
        if(value===undefined) throw Error();
        add(`${cell.r||''}:${value||'[未保存公式结果]'}\t`);
      }
    });
  }
}
async function pdf() {
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task=getDocument({data:buffer,isEvalSupported:false,useWasm:false,maxImageSize:16000000,verbosity:0});
  try {
    const doc=await task.promise;
    if(doc.numPages>300) throw new Limit('PDF 超过 300 页，请拆分后再发。');
    for(let n=1;n<=doc.numPages;n++) {
      const page=await doc.getPage(n);
      const {items}=await page.getTextContent();
      const text=items.map(i=>(i.str||'')+(i.hasEOL?'\n':' ')).join('').trim();
      let scan=!text;
      if(text.length<80 && text) {
        const {OPS}=await import('pdfjs-dist/legacy/build/pdf.mjs');
        scan=(await page.getOperatorList()).fnArray.some(op=>op===OPS.paintImageXObject || op===OPS.paintInlineImageXObject);
      }
      if(scan) {
        if(result.pages.length>=30) throw new Limit('一次最多识别 30 页扫描件，请拆分后再发。');
        const {createCanvas}=await import('@napi-rs/canvas');
        const view=page.getViewport({scale:1});
        const viewport=page.getViewport({scale:1600/Math.max(view.width,view.height)});
        const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
        await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
        result.pages.push({n,url:canvas.toDataURL('image/jpeg',0.88)});
        if(result.pages.reduce((sum,p)=>sum+p.url.length,0)>32*1024**2) throw new Limit('扫描图片过大，请分开发送。');
      }
      add(`[第${n}页${scan?'，见附图':''}]\n${text}\n`);
      page.cleanup();
    }
  } finally {await task.destroy();}
}
try {
  if(kind==='pdf') await pdf();
  else if(kind==='txt'||kind==='csv') plain();
  else await office();
  if(!result.text.trim()) throw new Limit('文件里没有读到文字，请发含文字的文档或截图。');
  parentPort.postMessage(result);
} catch(e) {
  parentPort.postMessage({error:e instanceof Limit?e.message:'文件读取失败，请检查格式、去掉密码，或另存为 PDF 再发。'});
}
