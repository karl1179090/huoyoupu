import {Writable} from 'node:stream';
import {fromBufferPromise} from 'yauzl';
import {ZipFile} from 'yazl';
import {writeWorkbook} from '../src/modules/transfer/spreadsheet-xlsx.js';
import {required,type Sheet,type Manifest,type Adjustment,type Problem} from '../../../scripts/legacy-migration/input.js';
import {inspect} from '../../../scripts/legacy-migration/plan.js';

export function manifest():Manifest {
  return {source:'synthetic',cutoff:'2025-01-01T00:00:00+08:00',stoppedAt:'2024-12-31T20:00:00+08:00',
    workbooks:[2023,2024].map(year=>({year,path:year+'.xlsx',from:year+'-01-01',to:year+'-12-31'})),adjustments:[]};
}
export function table(sheets:Sheet[],name:string) {
  return sheets.find(s=>s.name===name)!.rows;
}
export function fixture(year=2024):Sheet[] {
  const sheets=Object.entries(required).map(([name,headers])=>({name,rows:[{row:1,values:[...headers],numericColumns:[]}]}));
  function add(name:string,...values:string[]) {
    const rows=table(sheets,name);
    rows.push({row:rows.length+1,values,numericColumns:[]});
  }
  add('商品','001','合成汽水','瓶');
  add('客户','C01','合成客户');
  add('供应商','V01','合成供应商');
  add('库存','001','一仓','瓶','3','10');
  add('客户欠款','C01',year===2023?'100':'130');
  add('供应商欠款','V01',year===2023?'0':'40');
  if (year===2024) {
    for (const [name,party] of [['销售出库','客户编号'],['采购入库','供应商编号']] as const)
      table(sheets,name)[0]!.values.push(party,'商品名称','状态','单价','仓库');
    add('销售出库','S1','2024-12-30','2','瓶','40.00','C01','合成汽水','未结','20','一仓');
    add('销售出库','S1','2024-12-30','2','瓶','40.00','C01','合成汽水','未结','20','一仓');
    add('采购入库','P1','2024-12-29','5','瓶','50.00','V01','合成汽水','未结','10','一仓');
    table(sheets,'销售收款')[0]!.values.push('客户编号');
    add('销售收款','S1','2024-12-31','50.00','C01');
    table(sheets,'采购付款')[0]!.values.push('供应商编号');
    add('采购付款','P1','2024-12-31','10','V01');
  }
  return sheets;
}
export function adjustment(problem:Problem,value:Adjustment['value']):Adjustment {
  return {key:problem.key!,fingerprint:problem.fingerprint!,reviewer:'测试审核',reason:'合成核实依据',reviewedAt:'2025-01-01T01:00:00+08:00',value};
}
export function approved() {
  const input=manifest(), books=[fixture(2023),fixture()];
  for (const issue of inspect(input,books).problems.filter(p=>p.severity==='review')) {
    const customer=issue.sheet==='客户欠款';
    input.adjustments.push(adjustment(issue,{items:customer?[
      {originalNo:'S1',amount:'30.00',businessDate:'2024-12-30',reason:'未收'},
      {amount:'110.00',businessDate:'2023-01-01',reason:'独立余额'},
      {amount:'-10.00',businessDate:'2023-01-01',reason:'预存'}
    ]:[
      {originalNo:'P1',amount:'50.00',businessDate:'2024-12-29',reason:'未付'},
      {amount:'-10.00',businessDate:'2024-12-31',reason:'预付'}
    ]}));
  }
  return {input,books};
}
export async function xlsx(sheets:Sheet[],badDimension=false) {
  const chunks:Buffer[]=[];
  await writeWorkbook(sheets.map(({name,rows})=>({name,columns:rows[0]!.values,rows:rows.slice(1).map(r=>r.values)})),
    new Writable({write(chunk,_encoding,done){chunks.push(chunk);done();}}));
  if (!badDimension) return Buffer.concat(chunks);
  const source=await fromBufferPromise(Buffer.concat(chunks),{autoClose:false});
  const zip=new ZipFile();
  try {
    for await(const entry of source.eachEntry()) {
      const data:Buffer[]=[];
      for await (const part of await source.openReadStreamPromise(entry)) data.push(part as Buffer);
      const raw=Buffer.concat(data);
      zip.addBuffer(entry.fileName.endsWith('sheet4.xml')?
        Buffer.from(raw.toString().replace('<sheetData>','<dimension ref="A1"/><sheetData>')):raw,entry.fileName);
    }
  } finally {source.close();}
  zip.end();
  const result:Buffer[]=[];
  for await(const chunk of zip.outputStream) result.push(chunk as Buffer);
  return Buffer.concat(result);
}
