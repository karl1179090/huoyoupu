import {createHash} from 'node:crypto';
import {formatMoney, parseMoney} from '@huoyoupu/money';

export interface Workbook {path: string; year: number; from: string; to: string}
export interface Adjustment {
  key: string; fingerprint: string; reviewer: string; reviewedAt: string; reason: string;
  value: {exclude?: boolean; acceptAmount?: boolean; code?: string; unitName?: string; multiplier?: number; displayOnly?: boolean; quantityBase?: number; amount?: string; items?: OpeningItem[]};
}
export interface OpeningItem {originalNo?: string; amount: string; businessDate: string; reason: string}
export interface Manifest {
  source: string; cutoff: string; stoppedAt: string; lastNumbers?: Record<string, string>; stoppedDocuments?:Record<string,string[]>;
  workbooks: Workbook[]; adjustments: Adjustment[];
}
export interface Sheet {name: string; rows: {row: number; values: string[]; numericColumns: number[]}[]}
export interface Location {file: number; sheet: string; row?: number; column?: string}
export interface Problem extends Location {
  severity: 'block' | 'review' | 'info'; reason: string; key?: string; fingerprint?: string; details?: unknown;
}
export interface Row extends Location {row: number; fields: Record<string,string>}
export interface Stats extends Location {read: number; valid: number; empty: number; invalid: number}
export const required = {
  客户: ['编号','名称'], 供应商: ['编号','名称'], 商品: ['编号','名称','单位'],
  销售出库: ['单号','日期','数量','单位','金额'], 采购入库: ['单号','日期','数量','单位','金额'],
  销售收款: ['单号','日期','金额'], 采购付款: ['单号','日期','金额'],
  其它入库: ['单号','日期'], 其它出库: ['单号','日期'], 生产组装: ['单号','日期'],
  转仓调拨: ['单号','日期'], 库存调整: ['单号','日期'],
  库存: ['商品编号','仓库','单位','数量','金额'], 客户欠款: ['客户编号','余额'], 供应商欠款: ['供应商编号','余额']
};
const contacts=['联系人','电话','地址','备注'];
const product=['商品编号','商品名称','规格','比例','单位','数量','单价','金额','仓库','备注'];
const customer=['客户编号','客户名称','状态','账户','备注'];
const supplier=['供应商编号','供应商名称','状态','账户','备注'];
const optional:Record<keyof typeof required,string[]>={
  客户:contacts,供应商:contacts,
  商品:['规格','比例','品牌','分类','零售价','批发价','大客户价','采购价','属性','货位','最低库存','备注'],
  销售出库:[...customer,...product],采购入库:[...supplier,...product],销售收款:customer,采购付款:supplier,
  库存:product,客户欠款:customer,供应商欠款:supplier,
  其它入库:product,其它出库:product,生产组装:product,转仓调拨:product,库存调整:product,
};
export const digest = (input: Buffer | string) => createHash('sha256').update(input).digest('hex');
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0)
    .map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',') + '}';
  return JSON.stringify(value);
}
export function validDay(day: string) {
  return /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10)===day;
}
function localTime(value: string) {
  return /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\+08:00$/.test(value) && validDay(value.slice(0,10));
}
export function validateManifest(input: Manifest) {
  if (!input || typeof input.source !== 'string' || !/^[\p{L}\p{N}_.-]{1,80}$/u.test(input.source)) throw Error('来源标识缺失或不合法');
  if (!localTime(input.cutoff) || !localTime(input.stoppedAt) || input.stoppedAt>input.cutoff)
    throw Error('请提供上海时间停录与切换边界');
  if (!Array.isArray(input.workbooks) || !input.workbooks.length || input.workbooks.length>50) throw Error('年度清单不合法');
  for (const book of input.workbooks) {
    if (!book?.path?.endsWith('.xlsx') || !validDay(book.from) || !validDay(book.to) || book.from>book.to ||
      +book.from.slice(0,4)!==book.year || +book.to.slice(0,4)!==book.year) throw Error('年度或覆盖时间不合法');
  }
  const end = input.workbooks.map(book=>book.to).sort().at(-1)!;
  const midnight = input.cutoff.endsWith('T00:00:00+08:00');
  const expected = new Date(Date.parse(input.cutoff)+(midnight?-1:0)*86400000+8*3600000).toISOString().slice(0,10);
  if (end!==expected || end>input.stoppedAt.slice(0,10)) throw Error('最终导出未覆盖切换边界');
  if (!midnight && (!input.lastNumbers || !input.stoppedDocuments ||
      !['销售出库','采购入库','销售收款','采购付款'].every(k=>Array.isArray(input.stoppedDocuments![k])))) throw Error('日内切换必须有停录单号清单');
  if (!Array.isArray(input.adjustments) || new Set(input.adjustments.map(a=>a.key)).size!==input.adjustments.length)
    throw Error('调整清单缺失或重复');
  for (const a of input.adjustments) {
    if (!a.key || !a.fingerprint || !a.reason?.trim() || !a.reviewer?.trim() || !localTime(a.reviewedAt) ||
      Date.parse(a.reviewedAt)>Date.now() || !a.value || typeof a.value!=='object') throw Error('调整记录缺少审批信息');
  }
}
export function cents(raw: string): bigint {
  const parts=/^(-?)(0|[1-9]\d{0,17})(?:\.(\d{1,2})0*)?$/.exec(raw);
  if (!parts) throw Error('金额格式错误');
  return (parts[1]?-1n:1n)*parseMoney(parts[2]+'.'+(parts[3]??'').padEnd(2,'0'));
}
export const money = (value: bigint) => formatMoney(value);
export function scan(book: Workbook, file: number, sheets: Sheet[], problems: Problem[], stats: Stats[]): Row[] {
  const rows: Row[]=[];
  const seen = new Set<string>();
  for (const {name:sheet, rows:source} of sheets) {
    const loc={file,sheet};
    const stat: Stats={...loc,read:0,valid:0,empty:0,invalid:0};
    stats.push(stat);
    if (seen.has(sheet)) problems.push({...loc,severity:'block',reason:'重复工作表'});
    seen.add(sheet);
    const headers=source[0]?.values.map(v=>v.trim())??[];
    if (!Object.hasOwn(required,sheet)) {
      problems.push({...loc,severity:source.some(row=>row.values.some(v=>v.trim()))?'block':'info',reason:'未知工作表'});
      continue;
    }
    for (const name of required[sheet as keyof typeof required]) {
      if (!headers.includes(name)) problems.push({...loc,column:name,severity:'block',reason:'缺必需表头'});
    }
    const allowed=new Set([...required[sheet as keyof typeof required],...optional[sheet as keyof typeof required]]);
    for (const [i,column] of headers.entries()) {
      if (!allowed.has(column) || headers.indexOf(column)!==i) problems.push({...loc,column,severity:'block',reason:'未知或重复列'});
    }
    let previous=source[0]?.row??0;
    for (const {values,row,numericColumns} of source.slice(1)) {
      // Some exporters omit empty rows entirely while preserving physical row references.
      const skipped=Math.max(0,row-previous-1);
      previous=row;
      stat.read+=skipped+1;
      stat.empty+=skipped;
      if (!values.some(v=>v.trim())) {stat.empty++;continue;}
      const fields=Object.fromEntries(headers.map((key,i)=>[key,values[i]?.trim()??'']));
      const reject=(reason:string,column:string)=>problems.push({...loc,row,column,severity:'block',reason});
      const invalid=numericColumns.find(i=>/编号$|单号$|电话$/.test(headers[i]??''));
      if (values.slice(headers.length).some(v=>v.trim())) reject('表头外有数据',String(headers.length+1));
      else if (invalid!==undefined) reject('标识必须按文本保存',headers[invalid]!);
      else if (headers.includes('日期') && (!validDay(fields.日期!) || fields.日期!<book.from || fields.日期!>book.to)) reject('日期无效或跨期','日期');
      else {
        stat.valid++;
        rows.push({...loc,row,fields});
        continue;
      }
      stat.invalid++;
    }
  }
  for (const sheet of Object.keys(required)) if (!seen.has(sheet)) problems.push({file,sheet,severity:'block',reason:'缺工作表'});
  return rows;
}
