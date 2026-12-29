import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,rm,writeFile,stat,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {main,readInput} from '../../../scripts/legacy-migration/cli.js';
import {inspect} from '../../../scripts/legacy-migration/plan.js';
import {validateManifest} from '../../../scripts/legacy-migration/input.js';
import {adjustment,approved,fixture,manifest,table,xlsx} from './legacy-migration-fixture.js';

test('CLI 拒绝来源、目标及上海时间边界不明，支持只读私有预检',async t=>{
  const {input,books}=approved();
  assert.throws(()=>validateManifest({...input,source:''}));
  assert.throws(()=>validateManifest({...input,cutoff:'2025-01-01T00:00:00Z'}));
  assert.throws(()=>validateManifest({...input,cutoff:'2024-12-31T20:30:00+08:00'}));
  await assert.rejects(main(['apply','--manifest','missing','--out','missing']),/缺少/);
  const dir=await mkdtemp(join(tmpdir(),'legacy-fixture-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'manifest.json');
  await writeFile(path,JSON.stringify(input));
  for (const [i,book] of books.entries()) await writeFile(join(dir,input.workbooks[i]!.path),await xlsx(book));
  await main(['inspect','--manifest',path,'--out',dir]);
  const run=(await readdir(dir)).find(p=>p.startsWith('inspect-'))!;
  assert.equal((await stat(join(dir,run,'inspection.json'))).mode&0o777,0o600);
  const initial=await readInput(path);
  assert.equal(initial.plan.problems.filter(p=>p.severity!=='info').length,0);
  table(books[1]!,'库存')[1]!.values[4]='12';
  await writeFile(join(dir,'2024.xlsx'),await xlsx(books[1]!));
  assert.notEqual((await readInput(path)).fingerprint,initial.fingerprint);
});
test('15 页跨年预检，A1 错报时仍完整读取超过 32000 行',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'legacy-large-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const book=fixture(), sales=table(book,'销售出库');
  while (sales.length<=32001) sales.push({...sales[1]!,row:sales.length+1});
  const path=join(dir,'manifest.json');
  await writeFile(path,JSON.stringify(manifest()));
  await writeFile(join(dir,'2023.xlsx'),await xlsx(fixture(2023)));
  await writeFile(join(dir,'2024.xlsx'),await xlsx(book,true));
  const {plan}=await readInput(path);
  assert.equal(plan.stats.length,30);
  assert.equal(plan.documents.find(d=>d.kind==='sale')!.lines.length,32001);
  assert.equal(plan.stats.find(s=>s.sheet==='转仓调拨')!.read,0);
  assert.equal(plan.stats.find(s=>s.file===1 && s.sheet==='销售出库')!.valid,32001);
});
test('重复年度只取一次，同号资金与退货独立，混向及单号冲突阻塞',()=>{
  const {input,books}=approved(), latest=books[1]!;
  const sales=table(latest,'销售出库'),receipt=table(latest,'销售收款');
  sales.push({row:4,numericColumns:[],values:['R1','2024-12-31','-1','瓶','-20','C01','合成汽水','已结','20','一仓']});
  receipt.push({row:3,numericColumns:[],values:['R1','2024-12-31','-20','C01']});
  books.push(structuredClone(latest));
  input.workbooks.push({...input.workbooks[1]!,path:'copy.xlsx'});
  const plan=inspect(input,books);
  assert.equal(plan.duplicates,6);
  assert.equal(plan.documents.find(d=>d.kind==='sale')!.lines.length,2);
  assert.equal(plan.documents.find(d=>d.kind==='sale_return')!.amount,'-20.00');
  assert.equal(plan.documents.filter(d=>d.kind==='receipt').length,2);
  sales[3]!.values[0]='S1'; sales[3]!.values[1]='2024-12-30'; sales[3]!.values[7]='未结';
  const conflicts=inspect(input,books);
  assert.ok(conflicts.problems.some(p=>p.reason.includes('混向')));
  assert.ok(conflicts.problems.some(p=>p.reason==='同号异内容'));
});
test('档案候选、原量留存、倍率及排序变化按对象复核',()=>{
  const {input,books}=approved(),book=books[1]!;
  const sales=table(book,'销售出库'), products=table(book,'商品');
  products.push({row:3,numericColumns:[],values:['002','合成汽水','瓶']});
  assert.ok(inspect(input,books).problems.some(p=>p.reason.includes('同名异码')));
  products.pop();
  sales[0]!.values.push('比例');
  for (const row of sales.slice(1)) {row.values[2]='0.5'; row.values[3]='箱'; row.values.push('1*60');}
  const issue=inspect(input,books).problems.find(p=>p.reason.includes('倍率'))!;
  input.adjustments.push(adjustment(issue,{multiplier:60}));
  sales[1]!.row=4;
  assert.equal(inspect(input,books).documents[0]!.lines[0]!.quantityBase,30);
  sales[1]!.values[10]='1*50';
  assert.ok(inspect(input,books).problems.some(p=>p.reason.includes('倍率')));
  const changed=inspect(input,books).problems.find(p=>p.reason.includes('倍率'))!;
  input.adjustments.push(adjustment(changed,{displayOnly:true}));
  assert.equal(inspect(input,books).documents[0]!.lines[0]!.quantityBase,null);
});
test('库存六位成本、负库存、零价和残值守恒，往来逐户核准',()=>{
  const {input,books}=approved(),book=books[1]!;
  const plan=inspect(input,books);
  assert.deepEqual(plan.problems.map(p=>p.severity),['info','info']);
  assert.equal(plan.stocks[0]!.unitCost,'3.333333');
  assert.deepEqual(plan.accounts.map(a=>[a.opening,a.trade,a.cash,a.closing,a.discrepancy]),[
    [null,'0.00','0.00','100.00',null],[null,'0.00','0.00','0.00',null],
    ['100.00','80.00','50.00','130.00','0.00'],['0.00','50.00','10.00','40.00','0.00']]);
  const stock=table(book,'库存');
  for (const [name,q,amount] of [['二仓','0','1'],['三仓','-1','-1'],['四仓','4','0']] as const)
    stock.push({row:stock.length+1,numericColumns:[],values:['001',name,'瓶',q,amount]});
  const issues=inspect(input,books).problems.filter(p=>p.severity==='review');
  assert.equal(issues.length,3);
  for(const p of issues) input.adjustments.push(adjustment(p,p.reason.includes('实盘')?{quantityBase:2,amount:'6.00'}:{}));
  const fix=inspect(input,books);
  assert.equal(fix.problems.filter(p=>p.severity!=='info').length,0);
  assert.equal(fix.stocks[1]!.excluded,'1.00');
  assert.equal(fix.stocks[2]!.adjustment,'7.00');
  book.splice(book.findIndex(s=>s.name==='库存'),1);
  table(book,'转仓调拨').push({row:2,numericColumns:[],values:['T1','2024-01-01']});
  const failures=inspect(input,books).problems;
  assert.ok(failures.some(p=>p.reason==='缺工作表'));
  assert.ok(failures.some(p=>p.reason.includes('尚未支持')));
});
test('旧退货保留核对标记，同名异倍率须指定独立单位，停录清单不按行序推断',()=>{
  const {input,books}=approved(),book=books[1]!,sales=table(book,'销售出库');
  sales.push({row:4,numericColumns:[],values:['R1','2024-12-31','-1','瓶','-20','C01','合成汽水','已结','20','一仓']});
  assert.ok(inspect(input,books).documents.find(d=>d.kind==='sale')!.lines.every(l=>l.pendingReturn));
  input.cutoff='2024-12-31T21:00:00+08:00';
  input.stoppedDocuments={销售出库:['R1'],采购入库:[],销售收款:['S1'],采购付款:['P1']};
  input.lastNumbers={销售出库:'R1',销售收款:'S1',采购付款:'P1'};
  assert.ok(!inspect(input,books).problems.some(p=>p.reason.includes('日内')));
  input.stoppedDocuments.销售出库=[];
  assert.ok(inspect(input,books).problems.some(p=>p.reason.includes('日内')));
  sales[0]!.values.push('比例');
  sales[1]!.values.push('1*50');
  const issue=inspect(input,books).problems.find(p=>p.reason.includes('倍率'))!;
  input.adjustments.push(adjustment(issue,{multiplier:50}));
  assert.ok(inspect(input,books).problems.some(p=>p.reason.includes('同名单位')));
  input.adjustments.at(-1)!.value.unitName='旧瓶50装';
  assert.ok(!inspect(input,books).problems.some(p=>p.reason.includes('同名单位')));
});
test('同仓异常逐行先核准再合并，编码名称冲突和停录后单据阻塞',()=>{
  const {input,books}=approved(),book=books[1]!;
  const stock=table(book,'库存');
  for(const [count,amount] of [['0','2.00'],['2','0.00'],['2','-8.00']] as const)
    stock.push({row:stock.length+1,values:['001','一仓','瓶',count,amount],numericColumns:[]});
  const trial=inspect(input,books), issues=trial.problems.filter(p=>p.severity==='review');
  assert.equal(issues.length,3);
  assert.equal(trial.stocks[0]!.excluded,'2.00');
  for (const issue of issues) input.adjustments.push(adjustment(issue,issue.reason.includes('金额异常')?{amount:'8.00'}:{}));
  const final=inspect(input,books);
  assert.equal(final.problems.filter(p=>p.severity!=='info').length,0);
  assert.deepEqual(final.stocks[0],{product:'001',warehouse:'一仓',rawBase:7,rawAmount:'4.00',quantityBase:7,
    amount:'18.00',unitCost:'2.571429',excluded:'2.00',adjustment:'16.00'});
  table(book,'商品').push({row:3,values:['002','其他商品','瓶'],numericColumns:[]});
  const sale=table(book,'销售出库');
  sale[0]!.values.push('商品编号');
  for (const row of sale.slice(1)) row.values.push('002');
  assert.ok(inspect(input,books).problems.some(p=>p.reason.includes('编号与名称冲突')));
  input.stoppedAt='2024-12-31T00:00:00+08:00';
  assert.ok(inspect(input,books).problems.some(p=>p.reason.includes('停录后仍有交易')));
});
test('作废凭据不计净交易或旧单未结，金额与报价冲突单独复核',()=>{
  const {input,books}=approved(),sales=table(books[1]!,'销售出库');
  for (const line of sales.slice(1)) line.values[7]='已作废';
  const invalid=inspect(input,books);
  const customer=invalid.accounts.find(a=>a.account==='客户' && a.end==='2024-12-31')!;
  assert.equal(customer.trade,'0.00');
  assert.equal(customer.items.length,0);
  assert.ok(invalid.problems.some(p=>p.reason.includes('作废')));
  for (const line of sales.slice(1)) {line.values[7]='未结'; line.values[8]='200';}
  const issue=inspect(input,books).problems.find(p=>p.reason.includes('单价与金额'))!;
  assert.ok(issue);
  input.adjustments.push(adjustment(issue,{acceptAmount:true}));
  const confirmed=inspect(input,books);
  assert.ok(confirmed.documents.find(d=>d.kind==='sale')!.lines.every(l=>l.disputedPrice));
  assert.ok(!confirmed.problems.some(p=>p.reason.includes('单价与金额')));
});
