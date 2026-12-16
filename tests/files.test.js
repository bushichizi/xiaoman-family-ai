import test from 'node:test';
import assert from 'node:assert/strict';
import Zip from 'jszip';
import {PDFDocument,createCanvas} from '@napi-rs/canvas';
import {readFileMessage as read,fileKind} from '../src/agent/files.js';
import {model} from '../src/agent/model.js';

async function office(kind,parts) {
  const zip=new Zip();
  for(const [path,xml] of Object.entries(parts)) zip.file(path,xml);
  return read(kind,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
}

test('Office text, slide order, shared strings, cell positions and formula results',async()=>{
  const word=await office('docx',{'word/document.xml':'<w:p><w:r><w:t>费用&amp;收入</w:t></w:r></w:p>'});
  assert.equal(word.text.trim(),'费用&收入');
  const ppt=await office('pptx',{'ppt/slides/slide10.xml':'<a:p><a:t>末页</a:t></a:p>','ppt/slides/slide2.xml':'<a:p><a:t>前页</a:t></a:p>'});
  assert.match(ppt.text,/前页.*末页/s);
  const sheet=await office('xlsx',{
    'xl/sharedStrings.xml':'<sst><si><t>收入</t></si></sst>',
    'xl/workbook.xml':'<workbook><sheets><sheet name="一月" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<row><c r="A1" t="s"><v>0</v></c><c r="C1"><f>1+1</f><v>2</v></c><c r="D1" t="inlineStr"><is><t>元</t></is></c></row>'
  });
  assert.match(sheet.text,/一月.*A1:收入.*C1:2.*D1:元/s);
});

test('text encodings, upload constraints and invalid documents',async()=>{
  assert.equal(fileKind('application/octet-stream','csv'),'csv');
  assert.equal((await read('csv',Buffer.from('名称,金额'))).text,'名称,金额');
  assert.equal((await read('txt',Buffer.from('d6d0cec4','hex'))).text,'中文');
  const size=32*1024**2;
  assert.match((await read('txt',Buffer.alloc(size+1))).error,/32 MiB/);
  assert.equal((await read('txt',Buffer.alloc(size,97))).text.length,size);
  assert.ok((await read('docx',Buffer.from('bad'))).error);
});

test('PDF with selectable text and scanned image reaches vision model',async t=>{
  const pdf=new PDFDocument();
  const p=pdf.beginPage(300,200);p.font='20px Arial';p.fillText('Invoice',10,50);pdf.endPage();
  const scan=createCanvas(300,200);scan.getContext('2d').fillRect(20,20,60,60);
  pdf.beginPage(300,200).drawImage(scan,0,0);pdf.endPage();
  const doc=await read('pdf',pdf.close());
  assert.match(doc.text,/Invoice/);assert.equal(doc.pages[0].n,2);
  const env={AI_MODEL:'test',AI_KEY:'test',AI_BASE_URL:'https://mock.invalid/v1'};
  const msg={doc,text:'金额'};
  assert.match((await model(env)(msg,[])).error,/看图/);
  t.mock.method(globalThis,'fetch',async(_,opts)=>{
    const content=JSON.parse(opts.body).messages.at(-1).content;
    assert.match(content[0].text,/Invoice/);
    assert.match(content[2].image_url.url,/^data:image\/jpeg;base64,/);
    assert.match(content.at(-1).text,/金额/);
    return Response.json({choices:[{message:{content:'收到'}}]});
  });
  assert.equal((await model({...env,AI_VISION:'true'})(msg,[])).answer,'收到');
});

test('long questions preserve Unicode boundaries and scans are grouped',async t=>{
  const ask=model({AI_VISION:'true',AI_KEY:'test',AI_MODEL:'test',AI_BASE_URL:'https://mock.invalid'});
  const parts=[];
  t.mock.method(globalThis,'fetch',async(_,opts)=>{
    parts.push(JSON.parse(opts.body).messages.at(-1).content);
    return Response.json({choices:[{message:{content:'摘要'}}],usage:{total_tokens:2}});
  });
  const text='长'.repeat(11999)+'😀尾部';
  const r=await ask({text},[]);
  assert.equal(r.question,text);assert.equal(r.tokens,6);
  assert.ok(parts[1].endsWith('😀尾部'));
  const pages=Array.from({length:6},(_,n)=>({n:n+1,url:'test'}));
  await ask({text:'总结',doc:{kind:'pdf',text:'材料',pages}},[]);
  assert.deepEqual(parts.slice(3,5).map(p=>p.filter(x=>x.image_url).length),[4,2]);
});

test('empty length-limited batch retries once with a larger budget and meters both calls',async t=>{
  const budgets=[];
  t.mock.method(globalThis,'fetch',async(_,opts)=>{
    budgets.push(JSON.parse(opts.body).max_tokens);
    const choice=budgets.length===1?{finish_reason:'length',message:{content:''}}:{message:{content:'完成'}};
    return Response.json({choices:[choice],usage:{total_tokens:5}});
  });
  const ask=model({AI_KEY:'test',AI_MODEL:'test',AI_BASE_URL:'https://mock.invalid'});
  const result=await ask({text:'字'.repeat(12001)},[]);
  assert.equal(result.tokens,20);assert.equal(result.answer,'完成');
  assert.deepEqual(budgets,[1024,4096,1024,4096]);
});
