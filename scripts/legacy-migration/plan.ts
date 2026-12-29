import {amountForBaseQuantity, parseUnitPrice, quantity, roundHalfUp, toBaseQuantity} from '@huoyoupu/money';
import {canonical, cents, digest, money, scan, validDay, validateManifest,
  type Location, type Manifest, type OpeningItem, type Problem, type Row, type Sheet, type Stats} from './input.js';

export type Party='客户'|'供应商';
type Master=Party|'商品';
export type Kind='sale'|'purchase'|'sale_return'|'purchase_return'|'receipt'|'payment';
export interface Line {row: Row; product: string; multiplier: number|null; quantityBase: number|null; mappedUnit?:string; pendingReturn?:boolean; disputedPrice?:boolean}
export interface Snapshot {row:Row; line?:Line; party?:string}
export interface Document {
  kind: Kind; cancelled:boolean; originalNo: string; date: string; account: Party; party: string; amount: string; rows: Row[]; lines: Line[];
}
export interface Stock {
  product: string; warehouse: string; rawBase: number; rawAmount: string; quantityBase: number;
  unitCost: string|null; amount: string; excluded: string; adjustment: string;
}
export interface Account {
  account: Party; party: string; end: string; opening: string|null; trade: string; cash: string; closing: string;
  discrepancy: string|null; flagged: string; items: OpeningItem[];
}
export interface Plan {
  manifest: Manifest; problems: Problem[]; stats: Stats[]; masters: Row[]; documents: Document[];
  totals:{kind:string;count:number;positive:string;negative:string;quantityBase:string;unconverted:number}[];
  stocks: Stock[]; accounts: Account[]; duplicates: number; snapshots: Snapshot[];
}
export const validDocuments=(plan:Plan)=>plan.documents.filter(d=>!d.cancelled);
const transactionSheets = ['销售出库','采购入库','销售收款','采购付款'];
const masterSheets = ['商品','客户','供应商'];
const snapshotSheets = ['库存','客户欠款','供应商欠款'];
const location = ({file,sheet,row}: Row) => ({file,sheet,row});
const grouped = <T>(items: T[], key: (item:T)=>string) => {
  const groups = new Map<string,T[]>();
  for (const item of items) {
    const id=key(item);
    if (groups.has(id)) groups.get(id)!.push(item);
    else groups.set(id,[item]);
  }
  return groups;
};
function base(raw: string, multiplier: number): number {
  quantity(multiplier);
  if (/^-?0(\.0+)?$/.test(raw)) return 0;
  return (raw.startsWith('-')?-1:1)*Number(toBaseQuantity(raw.replace(/^-/,''),multiplier));
}
const signature=(rows: Row[])=>digest(canonical(rows.map(r=>canonical([r.sheet,r.fields])).sort()));
const rowKey=(...parts:string[])=>canonical(parts);

export function inspect(manifest: Manifest, books: Sheet[][]): Plan {
  validateManifest(manifest);
  if (manifest.workbooks.length!==books.length) throw Error('工作簿与清单不符');
  const problems: Problem[]=[], stats: Stats[]=[];
  const documents: Document[]=[], stocks: Stock[]=[], accounts: Account[]=[], snapshots: Snapshot[]=[];
  const approvals=new Map(manifest.adjustments.map(a=>[a.key,a]));
  const pending=new Set<string>();
  function review(loc: Location, key:string, reason:string, details:unknown) {
    const fingerprint=digest(canonical([manifest.source,1,key,details]));
    const prior=approvals.get(key);
    if (prior?.fingerprint===fingerprint) return prior.value;
    if (!pending.has(fingerprint)) problems.push({...loc,severity:'review',reason,key,fingerprint,details});
    pending.add(fingerprint);
    return undefined;
  }
  const invalid=new Set<string>();
  function block(row: Row, reason:string, column?:string) {
    const key=canonical(location(row));
    if (!invalid.has(key)) {
      const stat=stats.find(s=>s.file===row.file && s.sheet===row.sheet)!;
      stat.valid--;stat.invalid++;
      invalid.add(key);
    }
    problems.push({...location(row),severity:'block',reason,...(column?{column}:{})});
  }
  let duplicates=0;
  const periods=manifest.workbooks.map((book,file)=>({book,file,rows:scan(book,file,books[file]!,problems,stats)}))
    .sort((a,b)=>a.book.to.localeCompare(b.book.to));
  const distinct=periods.filter(({book,rows,file},i)=>{
    const prev=periods[i-1];
    if (!prev) return true;
    if (book.to===prev.book.to && book.from===prev.book.from && signature(rows)===signature(prev.rows)) {
      duplicates+=grouped(rows.filter(r=>transactionSheets.includes(r.sheet)),r=>rowKey(r.sheet,r.fields.单号!)).size;
      return false;
    }
    if (prev.book.to>=book.from) problems.push({file,sheet:'',reason:'年度范围重叠或同期间内容冲突',severity:'block'});
    else if (Date.parse(book.from)-Date.parse(prev.book.to)>86400000)
      problems.push({file,sheet:'',reason:'年度间覆盖有缺口',severity:'info'});
    return true;
  });
  const final=distinct.at(-1)!;
  const latest=new Map<string,Row>();
  const atSource=new Map<string,Row>();
  const names=new Map<string,Set<string>>();
  for (const {rows} of distinct) {
    for (const row of rows) {
      const {sheet,fields:f}=row;
      if (snapshotSheets.includes(sheet)) continue;
      if (transactionSheets.includes(sheet)) continue;
      if (!masterSheets.includes(sheet)) {block(row,'尚未支持的非空业务');continue;}
      if (!f.编号 || !f.名称 || (sheet==='商品' && !f.单位)) {block(row,'档案缺编号、名称或单位');continue;}
      const key=rowKey(sheet,f.编号), prior=latest.get(key);
      if (prior?.file===row.file) {block(row,'档案编号重复','编号');continue;}
      atSource.set(canonical([row.file,sheet,f.编号]),row);
      if (sheet==='商品') {
        for (const field of ['零售价','批发价','大客户价','采购价']) if (f[field]) {
          try {parseUnitPrice(f[field]!);} catch {block(row,'价格无效',field);}
        }
      }
      latest.set(key,row);
      const match=rowKey(sheet,f.名称,f.规格??'');
      if (!names.has(match)) names.set(match,new Set());
      names.get(match)!.add(f.编号);
    }
  }
  const masters=[...latest.values()];
  for (const row of masters) {
    if (row.file!==final.file) review(location(row),rowKey('history',row.sheet,row.fields.编号!),'历史独有档案',row.fields);
  }
  function resolve(row:Row, type:Master) {
    const f=row.fields, code=f[type+'编号'], name=f[type+'名称'], spec=type==='商品'?f.规格??'':'';
    const candidates=[...(names.get(rowKey(type,name??'',spec))??[])].sort();
    const local=code?atSource.get(canonical([row.file,type,code])):undefined;
    const conflicting=!!local && !!name && name!==local.fields.名称;
    if (code && latest.has(rowKey(type,code)) && !conflicting) return code;
    if (!code && candidates.length===1) return candidates[0];
    const decision=review(location(row),rowKey('link',type,code??'',name??'',spec,local?.fields.名称??''),
      conflicting?'档案编号与名称冲突':'档案不存在或同名异码',
      {code,name,spec,local:local?.fields,candidates:candidates.map(id=>latest.get(rowKey(type,id))!.fields)});
    if (!decision) return;
    if (!decision.code || !latest.has(rowKey(type,decision.code))) {block(row,'指定档案无效');return;}
    return decision.code;
  }
  const unitMultipliers=new Map(masters.filter(r=>r.sheet==='商品').map(({fields:f})=>[rowKey(f.编号!,f.单位!),1]));
  function convert(row:Row, stock=false): Line|undefined {
    const f=row.fields, product=resolve(row,'商品');
    if (!product) return;
    const master=latest.get(rowKey('商品',product))!.fields;
    if (!f.单位 || !/^-?(0|[1-9]\d{0,15})(\.\d{1,52})?$/.test(f.数量??'')) {block(row,'缺单位或数量格式不正确');return;}
    const historical=atSource.get(canonical([row.file,'商品',product]))?.fields;
    const spec=f.规格||historical?.规格||'', ratio=f.比例||historical?.比例||'';
    if (master.单位===f.单位 && (master.规格??'')===spec && (!ratio || ratio==='1')) {
      try {return {row,product,quantityBase:base(f.数量!,1),multiplier:1};} catch { /* 非整数原量待核 */ }
    }
    const decision=review(location(row),rowKey(stock?'stock-unit':'unit',product,spec,f.单位,ratio),
      '须核准历史规格和倍率',{product,spec,unit:f.单位,ratio,
        master:{code:master.编号,unit:master.单位,spec:master.规格,ratio:master.比例}});
    if (!decision) return;
    if (!stock && decision.displayOnly===true) return {row,product,quantityBase:null,multiplier:null};
    try {
      const multiplier=decision.multiplier!, mappedUnit=decision.unitName?.trim()??f.单位;
      if (!mappedUnit || mappedUnit.length>30) {block(row,'核准单位名无效','单位');return;}
      const key=rowKey(product,mappedUnit);
      if (unitMultipliers.has(key) && unitMultipliers.get(key)!==multiplier) {
        block(row,'同名单位倍率冲突，请在调整项 unitName 指定独立单位名','单位');return;
      }
      unitMultipliers.set(key,multiplier);
      return {row,product,quantityBase:base(f.数量!,multiplier),multiplier,mappedUnit};
    } catch {block(row,'核准倍率无法换算基础量');}
  }

  const seen=new Map<string,Document>();
  for (const {rows} of distinct) {
    const groups=grouped(rows.filter(r=>transactionSheets.includes(r.sheet)),r=>rowKey(r.sheet,r.fields.单号!));
    for (const group of groups.values()) {
      const row=group[0]!, {fields:f,sheet}=row;
      const account:Party=sheet.startsWith('销售')?'客户':'供应商';
      const cash=sheet.endsWith('款');
      const originalNo=f.单号;
      if (!originalNo) {block(row,'单号缺失','单号');continue;}
      if (Date.parse(f.日期+'T00:00:00+08:00')>=Date.parse(manifest.stoppedAt)) {
        block(row,'停录后仍有交易','日期');continue;
      }
      if (group.some(r=>['日期','状态','账户','仓库',account+'编号',account+'名称'].some(k=>r.fields[k]!==f[k]))) {
        block(row,'同单单头不一致');continue;
      }
      if (cash && group.length>1) {block(row,'资金事件编号重复');continue;}
      const party=resolve(row,account);
      if (!party) continue;
      const cancelled=/作废|取消|撤销|废单|void|cancelled|canceled/i.test(f.状态??'');
      if (cancelled) {
        const decision=review(location(row),rowKey('cancelled',sheet,originalNo),'作废或取消的单据须核准排除',
          {status:f.状态,originalNo,evidence:signature(group)});
        if (decision && decision.exclude!==true) block(row,'作废交易只能核准排除','状态');
      }
      let total=0n;
      const lines:Line[]=[];
      const reverse=f.数量?.startsWith('-')??false;
      for (const item of group) {
        const fields=item.fields;
        try {
          const amount=cents(fields.金额!);
          if (cash && !amount) throw Error();
          if (!cash) {
            if (fields.单价) parseUnitPrice(fields.单价);
            if (fields.数量!.startsWith('-')!==reverse || /^-?0(\.0+)?$/.test(fields.数量!) ||
                (amount!==0n && (amount<0n)!==reverse)) throw Error();
            const line=convert(item);
            if (line) {
              if (!cancelled && fields.单价 && line.multiplier!==null && line.quantityBase!==null) {
                const gross=amountForBaseQuantity(parseUnitPrice(fields.单价),quantity(line.multiplier),
                  quantity(Math.abs(line.quantityBase)));
                if (gross!==(amount<0n?-amount:amount)) {
                  line.disputedPrice=true;
                  const decision=review(location(item),rowKey('amount',sheet,originalNo,signature([item])),
                    '单价与金额不符，核实折扣或修正来源',{gross:money(gross),raw:fields});
                  if (decision && decision.acceptAmount!==true) block(item,'须核准实际成交金额','金额');
                }
              }
              lines.push(line);
            }
          }
          total+=amount;
        } catch {block(item,'金额、单价、数量符号异常或同单混向');}
      }
      const kind:Kind=cash?(account==='客户'?'receipt':'payment'):account==='客户'?
        (reverse?'sale_return':'sale'):(reverse?'purchase_return':'purchase');
      const key=rowKey(kind,originalNo), prior=seen.get(key);
      if (prior) {
        if (signature(group)===signature(prior.rows)) duplicates++;
        else {block(row,'同号异内容');block(prior.rows[0]!,'同号异内容');}
        continue;
      }
      const doc={kind,cancelled,originalNo,date:f.日期!,account,party,amount:money(total),rows:group,lines};
      seen.set(key,doc);
      documents.push(doc);
    }
  }
  if (!manifest.cutoff.endsWith('T00:00:00+08:00')) {
    for (const sheet of transactionSheets) {
      const day=final.rows.filter(r=>r.sheet===sheet && r.fields.日期===final.book.to);
      const numbers=[...new Set(day.map(row=>row.fields.单号!))].sort();
      const expected=[...manifest.stoppedDocuments![sheet]!].sort();
      if (canonical(numbers)!==canonical(expected) || (day.length && !numbers.includes(manifest.lastNumbers![sheet]!)))
        problems.push({file:final.file,sheet,severity:'block',reason:'日内停录清单及最后单号未核实'});
    }
  }
  // Old returns have no reliable line reference. Even a matching number cannot establish one.
  const active=documents.filter(d=>!d.cancelled);
  const returned=new Set(active.filter(d=>d.kind.endsWith('_return')).flatMap(d=>
    d.lines.map(l=>rowKey(d.account,d.party,l.product))));
  for (const doc of active) if (doc.kind==='sale' || doc.kind==='purchase') {
    for (const line of doc.lines) if (returned.has(rowKey(doc.account,doc.party,line.product))) {
      line.pendingReturn=true;
      problems.push({...location(line.row),severity:'info',reason:'退货未关联，暂停此历史行报价及退货'});
    }
  }
  // Classify exceptions before aggregation. A normal line must never absorb another line's residual.
  const buckets = new Map<string,{warehouse:string; product:string; rows:Row[]; raw:bigint; rawBase:bigint;
    count:bigint; amount:bigint; excluded:bigint}>();
  const occurrences=new Map<string,number>();
  for (const {rows,file} of distinct) for (const row of rows) if (row.sheet==='库存') {
    const f=row.fields, line=convert(row,file===final.file);
    if (!line) continue;
    const warehouse=f.仓库;
    if (!warehouse) {block(row,'缺少仓库','仓库');continue;}
    snapshots.push({row,line});
    let amount:bigint;
    try {amount=cents(f.金额!);} catch {block(row,'库存金额无效','金额');continue;}
    if (file!==final.file || line.quantityBase===null) continue;
    const key=rowKey('stock',warehouse,line.product);
    const bucket=buckets.get(key)??{warehouse,product:line.product,rows:[],raw:0n,rawBase:0n,count:0n,amount:0n,excluded:0n};
    bucket.raw+=amount;
    bucket.rawBase+=BigInt(line.quantityBase);
    bucket.rows.push(row);
    buckets.set(key,bucket);
    let count=line.quantityBase;
    const issue=count<0?'负库存需实盘':!count && amount?'零量残值待排除':
      count>0 && amount===0n?'零成本需确认':amount<0n?'金额异常需核实':null;
    if (issue) {
      const identity=rowKey(warehouse,line.product,signature([row]));
      const occurrence=(occurrences.get(identity)??0)+1;
      occurrences.set(identity,occurrence);
      const decision=review(location(row),rowKey('stock-row',identity,String(occurrence)),issue,
        {rawBase:count,rawAmount:money(amount),raw:f,warehouse,product:line.product});
      // Keep residuals visible in the trial report even before exclusion is approved.
      if (count===0) {bucket.excluded+=amount;continue;}
      if (!decision) continue;
      try {
        if (count<0 && decision.quantityBase===undefined) throw Error();
        count=decision.quantityBase??count;
        quantity(count,true);
        if (decision.amount!==undefined) amount=cents(decision.amount);
        if (amount<0n || (!count && amount)) throw Error();
      } catch {block(row,'实盘数量或金额核准值无效');continue;}
    }
    bucket.amount+=amount;
    bucket.count+=BigInt(count);
  }
  for (const [key,bucket] of buckets) {
    const {warehouse,product,rows,excluded}=bucket, first=rows[0]!;
    try {
      const rawBase=Number(bucket.rawBase), rawAmount=money(bucket.raw);
      if (!Number.isSafeInteger(rawBase)) throw Error();
      const count=quantity(bucket.count,true);
      let amount=bucket.amount, unitCost:string|null=null;
      if (count>0n) {
        let price=roundHalfUp(amount*10000n,count);
        if (amountForBaseQuantity(price,1n,count)!==amount) {
          const decision=review(location(first),key,'成本复算不一致',
            {rawBase,rawAmount,count:String(count),amount:money(amount),rows:signature(rows)});
          if (decision) {
            amount=cents(decision.amount!);
            price=roundHalfUp(amount*10000n,count);
            if (amountForBaseQuantity(price,1n,count)!==amount) throw Error();
          }
        }
        unitCost=String(price/1000000n)+'.'+String(price%1000000n).padStart(6,'0');
      }
      stocks.push({product,warehouse,rawBase,rawAmount,quantityBase:Number(count),unitCost,amount:money(amount),
        excluded:money(excluded),adjustment:money(amount-bucket.raw+excluded)});
    } catch {block(first,'库存数量、金额或成本复算无效');}
  }
  const perParty=grouped(active,d=>rowKey(d.account,d.party));
  const priorBalances=new Map<string,{day:string; amount:bigint}>();
  for (const {book,file,rows} of distinct) {
    for (const account of ['客户','供应商'] as const) {
      const balances=new Map<string,Row>();
      for (const row of rows) if (row.sheet===account+'欠款') {
        const party=resolve(row,account);
        if (!party) continue;
        if (balances.has(party)) {block(row,'重复余额');continue;}
        balances.set(party,row);
        snapshots.push({row,party});
      }
      for (const master of masters.filter(r=>r.sheet===account)) {
        const party=master.fields.编号!, key=rowKey(account,party);
        const row=balances.get(party), allDocs=perParty.get(key)??[];
        const activity=allDocs.filter(d=>d.rows[0]!.file===file);
        if (!row) {
          if (activity.length || file===final.file) {
            problems.push({file,sheet:account+'欠款',severity:'block',reason:'缺主体余额',details:{party}});
          }
          continue;
        }
        const prior=priorBalances.get(key);
        const opening=prior && Date.parse(book.from)-Date.parse(prior.day)===86400000?prior.amount:null;
        if (opening===null) problems.push({...location(row),severity:'info',reason:'无连续基线，期初不可验证'});
        const sum=(docs:Document[])=>docs.reduce((acc,d)=>acc+cents(d.amount),0n);
        const trade=sum(activity.filter(d=>d.kind!=='payment' && d.kind!=='receipt'));
        const cash=sum(activity)-trade;
        try {
          const closing=cents(row.fields.余额!), discrepancy=opening===null?null:closing-opening-trade+cash;
          priorBalances.set(key,{day:book.to,amount:closing});
          const trades=allDocs.filter(d=>d.date<=book.to && (d.kind==='sale'||d.kind==='purchase'));
          const flagged=sum(trades.filter(d=>/未结|未付|未收|部分/.test(d.rows[0]!.fields.状态??'')));
          const report:Account={account,party,end:book.to,opening:opening===null?null:money(opening),trade:money(trade),cash:money(cash),
            closing:money(closing),discrepancy:discrepancy===null?null:money(discrepancy),flagged:money(flagged),items:[]};
          accounts.push(report);
          if (file!==final.file && discrepancy) review(location(row),rowKey('gap',account,party,book.to),'历史差额待确认',report);
          if (file!==final.file || (!closing && !flagged && !discrepancy)) continue;
          const decision=review(location(row),rowKey('balance',account,party),'核实旧单未结、差额与预收预付',
            {...report,evidence:signature(allDocs.flatMap(d=>d.rows))});
          if (!decision) continue;
          const items=decision.items;
          if (!Array.isArray(items) || items.reduce((n,i)=>n+cents(i.amount),0n)!==closing) throw Error();
          const targets=new Set<string>();
          for (const item of items) {
            const amount=cents(item.amount);
            if (!amount || !validDay(item.businessDate) || item.businessDate>book.to || !item.reason.trim()) throw Error();
            if (!item.originalNo) continue;
            const doc=trades.find(d=>d.originalNo===item.originalNo);
            if (!doc || doc.date!==item.businessDate || amount<0n || amount>cents(doc.amount) || targets.has(item.originalNo)) throw Error();
            targets.add(item.originalNo);
          }
          report.items=items;
        } catch {block(row,'余额或期初分项无效');}
      }
    }
  }
  const totals=[...grouped(active,d=>d.kind).entries()].map(([kind,docs])=>{
    let positive=0n,negative=0n,quantityBase=0n,unconverted=0;
    for (const doc of docs) {
      const amount=cents(doc.amount);
      if (amount<0n) negative+=amount; else positive+=amount;
      for (const line of doc.lines) {
        if (line.quantityBase===null) unconverted++;
        else quantityBase+=BigInt(line.quantityBase);
      }
    }
    return {kind,count:docs.length,positive:money(positive),negative:money(negative),quantityBase:String(quantityBase),unconverted};
  });
  return {manifest,problems,stats,masters,documents,stocks,accounts,duplicates,snapshots,totals};
}
