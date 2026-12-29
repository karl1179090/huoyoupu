import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,mkdtemp,readFile,realpath,stat,writeFile} from 'node:fs/promises';
import {dirname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {createDatabase} from '@huoyoupu/database';
import {readXlsx} from '../../apps/api/src/modules/transfer/spreadsheet-xlsx.js';
import {canonical,digest,validateManifest,type Manifest,type Sheet} from './input.js';
import {inspect} from './plan.js';
import {apply,release,rollback,simulate,verify,type Approval} from './runner.js';

const usage=`npm run legacy:migrate -- <阶段> --manifest /private/run.json --out /private/reports
  inspect   离线预检，清单包含 source、上海时间 cutoff/stoppedAt、workbooks 和 adjustments
  simulate  隔离试算并回滚，另传 --target 隔离库登记ID --actor 管理员ID
  apply     发布并保持停写，另传 --target 正式库登记ID --actor 管理员ID --approval 审批文件 --backup 备份文件
  verify    只读复核，另传 --target 正式库登记ID
  release   核验通过后解除停写，另传 --target 正式库登记ID --batch 批次ID
  rollback  撤销前停写并核对隔离恢复库，另传 --target 正式库登记ID --batch 批次ID --backup 备份文件
数据库连接由 LEGACY_SANDBOX_URL 与 LEGACY_LIVE_URL 提供。写入另需 LEGACY_AUTHORIZE=阶段:登记ID。
apply 需用 LEGACY_APPROVAL_SHA256 提供审批文件的独立批准摘要。
示例见 docs/legacy-migration.md。输入输出必须位于仓库外的私有目录。`;
const repository=fileURLToPath(new URL('../../',import.meta.url));
const limits={maxRows:250000,maxSheets:24,maxColumns:80,maxBytes:64*1024**2,maxExpandedBytes:256*1024**2,maxCellLength:8192};
async function outside(path:string) {
  const full=await realpath(path);
  if ((full+sep).startsWith(repository)) throw Error('请使用仓库外目录');
  return full;
}
async function file(path:string,max=16*1024**2) {
  const full=await outside(path), info=await stat(full);
  if (!info.isFile() || !info.size || info.size>max) throw Error('文件类型或大小不合法');
  return full;
}
async function backup(path:string) {
  const hash=createHash('sha256');
  let first=true;
  for await (const chunk of createReadStream(await file(path,Number.MAX_SAFE_INTEGER))) {
    if (first && (chunk as Buffer).subarray(0,5).toString()!=='PGDMP') throw Error('需要 PostgreSQL 自定义备份');
    first=false;
    hash.update(chunk);
  }
  return hash.digest('hex');
}
export async function readInput(path:string) {
  const manifestPath=await file(path);
  const manifest:Manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  validateManifest(manifest);
  const books:Sheet[][]=[], files:string[]=[];
  let size=0,rows=0;
  for (const book of manifest.workbooks) {
    const data=await readFile(await file(resolve(dirname(manifestPath),book.path),limits.maxBytes));
    size+=data.length;
    if (size>256*1024**2) throw Error('年度文件总量超限');
    const sheets=await readXlsx(data,limits);
    rows+=sheets.reduce((n,s)=>n+s.rows.length,0);
    if (rows>500000) throw Error('年度总行数超限');
    books.push(sheets);
    files.push(digest(data));
  }
  const plan=inspect(manifest,books);
  const versions=await Promise.all(['input.ts','plan.ts','cli.ts','runner.ts','check.ts','publish.ts',
    '../../docs/contracts/api-contract.openapi.json','../../packages/money/src/index.ts',
    ...['legacy/import','catalog/service','finance/opening-items','inventory/service','purchase/settlements','transfer/spreadsheet-xlsx']
      .map(part=>'../../apps/api/src/modules/'+part+'.ts')].map(async part=>digest(await readFile(new URL(part,import.meta.url)))));
  const fingerprint=digest(canonical({manifest,files,versions}));
  return {plan,files,versions,fingerprint};
}
export async function main(args:string[]) {
  const opt={type:'string'} as const;
  const {positionals,values:v}=parseArgs({args,allowPositionals:true,options:{help:{type:'boolean'},manifest:opt,out:opt,
    target:opt,actor:opt,approval:opt,backup:opt,batch:opt}});
  if (v.help) {console.log(usage);return;}
  const stage=positionals[0];
  if (!stage || positionals.length!==1 || !['inspect','simulate','apply','verify','release','rollback'].includes(stage) ||
      !v.manifest || !v.out || (stage!=='inspect' && !v.target) || (['simulate','apply'].includes(stage) && !v.actor) ||
      (stage==='apply' && (!v.approval || !v.backup)) || (stage==='rollback' && !v.backup) ||
      (['rollback','release'].includes(stage) && !v.batch)) throw Error('缺少或不支持的参数');
  if (['apply','release','rollback'].includes(stage) && process.env.LEGACY_AUTHORIZE!==stage+':'+v.target)
    throw Error('缺少维护窗口授权');
  const input=await readInput(v.manifest);
  await mkdir(v.out,{mode:0o700,recursive:true});
  const root=await outside(v.out);
  if ((await stat(root)).mode & 0o077) throw Error('输出目录权限必须为 0700');
  const dir=await mkdtemp(join(root,stage+'-'));
  async function save(name:string,report:unknown) {
    await writeFile(join(dir,name+'.json'),JSON.stringify(report,null,2),{mode:0o600,flag:'wx'});
  }
  await save('inspection',input);
  const unresolved=input.plan.problems.filter(p=>p.severity!=='info').length;
  console.log('私有报告目录中的运行号',dir.split(sep).at(-1),'未解决项',unresolved);
  if (stage==='inspect') return;
  const run={...input,actorId:v.actor??'',target:v.target!};
  const connect=(key:string)=>{
    const url=process.env[key];
    if (!url) throw Error('缺少独立数据库配置');
    return createDatabase(url,{max:1}).pool;
  };
  const db=connect(stage==='simulate'?'LEGACY_SANDBOX_URL':'LEGACY_LIVE_URL');
  try {
    if (stage==='simulate') return await save(stage,await simulate(db,run));
    if (stage==='verify') return await save(stage,await verify(db,run));
    if (stage==='release') return await save(stage,await release(db,run,v.batch!));
    const sandbox=connect('LEGACY_SANDBOX_URL');
    try {
      const checksum=await backup(v.backup!);
      if (stage==='rollback') return await save(stage,await rollback(db,sandbox,run,v.batch!,checksum));
      const approvalBytes=await readFile(await file(v.approval!));
      if (digest(approvalBytes)!==process.env.LEGACY_APPROVAL_SHA256) throw Error('审批文件被替换');
      const approval:Approval=JSON.parse(approvalBytes.toString('utf8'));
      return await save(stage,await apply(db,sandbox,run,approval,checksum));
    } finally {await sandbox.end();}
  } finally {await db.end();}
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(()=>{
    console.error('迁移操作未获确认。请核对 --help、私有报告、目标、审批和备份。发布后请先复核批次再解除停写。');
    process.exitCode=1;
  });
}
