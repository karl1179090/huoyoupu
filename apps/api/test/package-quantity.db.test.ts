import assert from 'node:assert/strict';
import test from 'node:test';
import {validateSchema} from '@huoyoupu/contracts';
import {apiFixture,writeHeaders} from './helpers.js';
import {printConfig} from './printing-fixtures.js';

test('包装量契约保留旧整数，退货基础量与原包装量互斥', () => {
  for (const value of [1,'1','0.1','2.500',Number.MAX_SAFE_INTEGER]) assert.ok(validateSchema('PackageQuantity',value));
  for (const value of [0,0.5,'0','0.00','01','1.','1e2','-0.1','0.'+'1'.repeat(53),null]) {
    assert.equal(validateSchema('PackageQuantity',value),false);
  }
  const id = '00000000-0000-4000-8000-000000000001';
  const valid = (line:object) => validateSchema('ReturnInput',{expectedVersion:1,reason:'退货',lines:[{lineId:id,...line}]});
  assert.ok(valid({quantityBase:2}));
  assert.ok(valid({unitId:id,quantity:'0.5'}));
  for (const line of [{},{quantityBase:'0.5'},{quantity:'0.5'},{unitId:id},{quantityBase:1,unitId:id,quantity:'0.5'}]) {
    assert.equal(valid(line),false);
  }
});

test('按包装报价、确认、退货尾差及历史打印保持原行，仓库和往来按基础量核对', async t => {
  const {app,login,cleanup,pool}=await apiFixture();
  t.after(cleanup);
  const admin=await login();
  async function write(path:string,payload:object,status=201,method:'POST'|'PATCH'='POST') {
    const res=await app.inject({method,url:'/api/v1'+path,headers:writeHeaders(admin),payload});
    assert.equal(res.statusCode,status,res.body);
    return res.json();
  }
  async function read(path:string) {
    const res=await app.inject({url:'/api/v1'+path,headers:{cookie:admin.cookie}});
    assert.equal(res.statusCode,200,res.body);
    return res.json();
  }
  const customer=await write('/customers',{code:'C1',name:'样例客户'});
  const path='/customers/'+customer.id;
  const address=await write(path+'/addresses',{contactName:'样例',address:'收货地址',isDefault:true});
  const product=await write('/products',{code:'H1',name:'包装品',baseUnit:{name:'瓶',defaultSalePrice:'3'},
    units:[{name:'件',multiplierBase:12,defaultSalePrice:'32'}]});
  const unitId=product.units.find((u:{multiplierBase:number})=>u.multiplierBase===12).id;
  const warehouse=await write('/warehouses',{code:'W1',name:'样例仓库'});
  const receipt={kind:'opening',warehouseId:warehouse.id,receivedAt:'2026-01-01T00:00:00Z',
    lines:[{productId:product.id,unitId:product.baseUnitId,quantity:36,unitCost:'1'}]};
  await write('/receipts',{...receipt,kind:'purchase'},409);
  await write('/receipts',receipt);
  const stock=async()=>Number((await pool.query('SELECT quantity_base FROM stock_balances')).rows[0].quantity_base);
  const price=()=>read(path+'/price-quote?productId='+product.id+'&unitId='+unitId);
  const quote=await price();
  const item={clientLineId:'a',warehouseId:warehouse.id,productId:product.id,unitId,allocationMode:'auto',unitPrice:'32',quantity:'2.500'};
  const input={customerId:customer.id,addressId:address.id,discountAmount:'0.00',roundOffAmount:'0.00',
    lines:[{...item,priceOrigin:'auto',priceVersion:quote.priceVersion}]};
  const invalid=await write('/orders',{...input,lines:[{...item,quantity:'0.1'}]},422);
  assert.equal(invalid.code,'INVALID_QUANTITY');
  const calc=(await write('/orders/quote',input,200)).calculation;
  assert.equal(calc.lines[0].quantity,'2.5');
  assert.equal(calc.totalAmount,'80.00');
  const draft=await write('/orders',input);
  const order='/orders/'+draft.id;
  const restored=await read(order);
  assert.equal(restored.lines[0].quantity,'2.5');
  assert.equal(restored.lines[0].priceVersion,quote.priceVersion);
  const sale=await write(order+'/confirm',{expectedVersion:draft.version},200);
  assert.equal(sale.lines[0].quantityBase,30);
  assert.equal(sale.totalAmount,'80.00');
  assert.equal(sale.costAmount,'30.00');
  assert.equal(sale.accountChanges[0].afterNetBalance,'80.00');
  assert.equal(await stock(),6);
  assert.equal((await price()).sourceOrderId,sale.id);

  const other=await write('/customers',{code:'C2',name:'另一位客户'});
  await write('/customers/'+other.id+'/addresses',{contactName:'另一人',address:'第二地址',isDefault:true});
  const reassign=await write(order+'/revisions',{expectedVersion:sale.version,customerId:other.id,
    reason:'新客户须复核自动价',lineChanges:[]},409);
  assert.equal(reassign.code,'VERSION_CONFLICT');
  assert.equal((await read(order)).customerId,customer.id);
  const stale=await write('/orders',{...input,lines:[{...input.lines[0],quantity:'0.5'}]});
  const conflict=await write('/orders/'+stale.id+'/confirm',{expectedVersion:stale.version},409);
  assert.equal(conflict.code,'VERSION_CONFLICT');
  assert.equal(await stock(),6);
  const shortage=await write('/orders',{...input,lines:[{...item,quantity:'0.5'},
    {...item,clientLineId:'b',unitId:product.baseUnitId,quantity:1,unitPrice:'0',priceOrigin:'manual'}]});
  const missing=await write('/orders/'+shortage.id+'/confirm',{expectedVersion:shortage.version},409);
  assert.equal(missing.code,'INSUFFICIENT_STOCK');
  assert.equal((await read('/orders/'+shortage.id)).status,'draft');
  assert.equal(await stock(),6);

  const lineId=sale.lines[0].id;
  const revised=await write(order+'/revisions',{expectedVersion:sale.version,reason:'减少半件',
    lineChanges:[{op:'set',lineId,quantity:'2.0'}]});
  assert.equal(revised.lines[0].quantity,2);
  assert.equal(revised.totalAmount,'64.00');
  assert.equal(await stock(),12);
  const returnLine=(version:number,line:object,status=201)=>write(order+'/returns',
    {expectedVersion:version,reason:'测试退货',lines:[{lineId,...line}]},status);
  const first=await returnLine(revised.version,{unitId,quantity:'0.500'});
  assert.equal(first.lines[0].quantity,'0.5');
  assert.equal(first.lines[0].unitId,unitId);
  assert.equal(first.lines[0].quantityBase,6);
  assert.equal(first.returnAmount,'16.00');
  const second=await returnLine(first.orderVersion,{quantityBase:13});
  assert.equal(second.lines[0].quantity,null);
  assert.equal(second.returnAmount,'34.67');
  const denied=await returnLine(second.orderVersion,{unitId,quantity:'0.5'},422);
  assert.equal(denied.code,'RETURN_EXCEEDS_SOURCE');
  const last=await returnLine(second.orderVersion,{quantityBase:5});
  assert.equal(last.returnAmount,'13.33');
  assert.equal((await read(order)).returnAmount,'64.00');
  assert.equal((await read(path+'/balance')).netBalance,'0.00');
  assert.equal((await price()).source,'default');
  assert.equal(await stock(),12);
  const template=await write('/print-templates',{name:'包装配送单',config:printConfig});
  const printed=await read(order+'/print-data?revisionId='+sale.revisionId+'&templateVersionId='+template.currentTemplateVersionId);
  assert.equal(printed.order.lines[0].quantity,'2.5');
  assert.equal(printed.quantityTotal,'2.5');
  assert.equal(printed.order.totalAmount,'80.00');
  assert.ok(!('priceVersion' in printed.order.lines[0]));
  const free=await write('/orders',{...input,lines:[{...item,quantity:'0.5',priceOrigin:'manual',unitPrice:'0'}]});
  const gift=await write('/orders/'+free.id+'/confirm',{expectedVersion:free.version},200);
  assert.equal(gift.totalAmount,'0.00');
  assert.equal(gift.lines[0].priceOrigin,'manual');
  assert.equal((await price()).source,'default');
});
