import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSchema} from '@huoyoupu/contracts';
import {withTransaction} from '@huoyoupu/database';
import {importLegacyDocument} from '../src/modules/legacy/import.js';
import {verifyAutoPrice} from '../src/modules/catalog/pricing.js';
import {apiFixture,writeHeaders} from './helpers.js';

test('independent price history acceptance uses same unit, original confirmation chronology, stable rows and net discounts',async()=>{
 const f=await apiFixture();
 try{
  const credentials=await f.login();
  const write=async(url:string,payload:Record<string,unknown>,status=201,method:'POST'|'PUT'='POST')=>{const r=await f.app.inject({method,url,headers:writeHeaders(credentials),payload});assert.equal(r.statusCode,status,r.body);return r.json();};
  const customer=await write('/api/v1/customers',{code:'HISTORY',name:'历史价独立验收客户'});
  const address=await write(`/api/v1/customers/${customer.id}/addresses`,{contactName:'验收联系人',address:'虚构地址',isDefault:true});
  const product=parseSchema('Product',await write('/api/v1/products',{code:'HISTORY-P',name:'验收商品',baseUnit:{name:'瓶',defaultSalePrice:'2'},units:[{name:'件',multiplierBase:12,defaultSalePrice:'24'}]}));
  const pack=product.units.find(unit=>unit.multiplierBase===12)!;
  const warehouse=await write('/api/v1/warehouses',{code:'HISTORY-W',name:'验收仓'});
  await write('/api/v1/receipts',{kind:'opening',warehouseId:warehouse.id,receivedAt:'2026-01-01T00:00:00Z',lines:[{productId:product.id,unitId:product.baseUnitId,quantity:100,unitCost:'1'}]});
  await write(`/api/v1/customers/${customer.id}/price-rules/${product.id}/${product.baseUnitId}`,{expectedVersion:0,unitPrice:'1.5'},200,'PUT');
  const quote=async(unitId=product.baseUnitId)=>{const r=await f.app.inject({url:`/api/v1/customers/${customer.id}/price-quote?productId=${product.id}&unitId=${unitId}`,headers:{cookie:credentials.cookie}});assert.equal(r.statusCode,200,r.body);return parseSchema('PriceQuote',r.json());};
  assert.equal((await quote()).source,'customer_rule');assert.equal((await quote(pack.id)).source,'default');
  const create=async(prices:string[],quantity:number,discountAmount:string,date:string)=>{
   const draft=await write('/api/v1/orders',{customerId:customer.id,addressId:address.id,lines:prices.map((unitPrice,i)=>({clientLineId:`line-${i}`,productId:product.id,warehouseId:warehouse.id,unitId:product.baseUnitId,quantity,unitPrice,allocationMode:'auto'})),discountAmount,roundOffAmount:'0.00'});
   const order=parseSchema('OrderAdmin',await write(`/api/v1/orders/${draft.id}/confirm`,{expectedVersion:draft.version},200));
   // Controlled chronology fixture: changing later revision time must not rank this order newer.
   await f.pool.query('UPDATE sales_orders SET confirmed_at=$2 WHERE id=$1',[order.id,date]);return order;
  };
  await create(['0'],1,'0.00','2026-03-10T00:00:00Z');
  assert.equal((await quote()).source,'customer_rule');
  const older=await create(['3'],2,'1.00','2026-01-10T00:00:00Z');
  let price=await quote();assert.equal(price.unitPrice,'2.500000');assert.equal(price.sourceNetAmount,'5.00');assert.equal(price.sourceOrderId,older.id);
  const newer=await create(['5','7'],1,'2.00','2026-02-10T00:00:00Z');
  price=await quote();assert.equal(price.sourceOrderId,newer.id);assert.equal(price.sourceLineId,newer.lines[1]!.id);assert.equal(price.unitPrice,'5.830000');assert.equal(price.sourceNetAmount,'5.83');
  assert.deepEqual(price.recent.map(item=>item.sourceOrderId),[newer.id,newer.id,older.id]);assert.deepEqual(await quote(),price);
  assert.equal((await quote(pack.id)).source,'default');assert.equal((await quote(pack.id)).unitPrice,'24.000000');
  const revised=parseSchema('OrderAdmin',await write(`/api/v1/orders/${older.id}/revisions`,{expectedVersion:older.version,reason:'旧单晚改不抢最近',lineChanges:[{op:'set',lineId:older.lines[0]!.id,unitPrice:'9'}]}));
  assert.equal((await quote()).sourceOrderId,newer.id);
  await write(`/api/v1/orders/${newer.id}/returns`,{expectedVersion:newer.version,reason:'全退排除历史',lines:newer.lines.map(line=>({lineId:line.id,quantityBase:line.quantityBase}))});
  price=await quote();assert.equal(price.sourceOrderId,older.id);assert.equal(price.unitPrice,'8.500000');assert.equal(price.sourceConfirmedAt,'2026-01-10T00:00:00.000Z');
  await write(`/api/v1/orders/${older.id}/void`,{expectedVersion:revised.version,reason:'作废排除历史'},200);
  price=await quote();assert.equal(price.source,'customer_rule');assert.equal(price.unitPrice,'1.500000');assert.equal(price.sourceOrderId,null);
 }finally{await f.cleanup();}
});

test('positive sale quotes, conflict handling and purchase filters use only verified remaining legacy evidence', async () => {
  const f = await apiFixture();
  try {
    const admin = await f.login();
    const write = async (url: string, payload: object, method: 'POST' | 'PUT' | 'PATCH' = 'POST') => {
      const r = await f.app.inject({ method, url, headers: writeHeaders(admin), payload });
      assert.equal(r.statusCode, method === 'POST' ? 201 : 200, r.body);
      return r.json();
    };
    const customer = parseSchema('Customer', await write('/api/v1/customers', { code: 'TIER', name: '批发', priceTier: 'wholesale' }));
    const product = parseSchema('Product', await write('/api/v1/products', {
      code: 'OLD', name: '旧包装', baseUnit: { name: '瓶' }, units: [{ name: '件', multiplierBase: 12, defaultSalePrice: '32' }],
    }));
    const pack = product.units.find(unit => unit.name === '件')!;
    const unitId = product.baseUnitId;
    const productId = product.id;
    const customerId = customer.id;
    const path = '/api/v1/customers/' + customerId;
    const get = (url: string) => f.app.inject({ url, headers: { cookie: admin.cookie } });
    const query = path + '/price-quote?productId=' + product.id + '&unitId=';
    const quote = async (id = unitId) => {
      const r = await get(query + id);
      assert.equal(r.statusCode, 200, r.body);
      return parseSchema('PriceQuote', r.json());
    };
    const purchased = async () => {
      const r = await get('/api/v1/products?historyCustomerId=' + customer.id);
      assert.equal(r.statusCode, 200, r.body);
      return parseSchema('ProductPage', r.json()).items.map(p => p.id);
    };
    const missing = await quote();
    assert.equal(missing.source, 'manual');
    assert.equal(missing.status, 'manual_required');
    assert.equal(missing.unitPrice, '');
    assert.throws(() => parseSchema('PriceQuote', { ...missing, unitPrice: '0' }));
    await assert.rejects(verifyAutoPrice(f.pool, customerId, { productId, unitId, priceOrigin: 'auto',
      priceVersion: missing.priceVersion, unitPrice: '0' }), /重新核价/);
    assert.equal((await quote(pack.id)).source, 'default');
    await write('/api/v1/products/' + product.id + '/units/' + unitId,
      { expectedVersion: 1, defaultSalePrice: '28', wholesalePrice: '24' }, 'PATCH');
    const tier = await quote();
    assert.equal(tier.source, 'tier');
    assert.equal(tier.unitPrice, '24.000000');
    assert.throws(() => parseSchema('PriceQuote', { ...tier, unitPrice: '0.000000' }));
    const rule = path + '/price-rules/' + product.id + '/' + unitId;
    await write(rule, { expectedVersion: 0, unitPrice: '0' }, 'PUT');
    assert.equal((await quote()).source, 'tier');
    await write(rule, { expectedVersion: 1, unitPrice: '23' }, 'PUT');
    const exclusive = await quote();
    assert.equal(exclusive.source, 'customer_rule');
    assert.notEqual(exclusive.priceVersion, tier.priceVersion);
    const line = { productId, unitId, priceOrigin: 'auto', priceVersion: exclusive.priceVersion, unitPrice: '23' };
    await verifyAutoPrice(f.pool, customerId, line);
    const legacy = (originalNo: string, price: string, options: {
      verified?: boolean; returned?: boolean; occurredAt?: string; businessDate?: string;
    } = {}) => withTransaction(f.pool, client => importLegacyDocument(client, {
      source: '合成测试', originalNo, kind: 'sale', customerId, amount: price,
      businessDate: options.businessDate ?? '2025-01-01', occurredAt: options.occurredAt ?? null,
      lines: [{ productId, unitId, quantityBase: 1, multiplierBase: 1, unitPrice: price, amount: price,
        verified: options.verified ?? true, returnedQuantityBase: options.returned ? 1 : 0, returnedAmount: options.returned ? price : '0' }],
    }));
    await legacy('CANDIDATE', '29', { verified: false });
    await legacy('RETURNED', '30', { returned: true });
    await legacy('ZERO', '0');
    assert.deepEqual(await purchased(), []);
    assert.deepEqual(await quote(), exclusive);
    const id = await legacy('FIRST', '22');
    const first = await quote();
    assert.equal(first.sourceOrderId, id);
    assert.equal(first.sourceOrderNo, 'FIRST');
    assert.equal(first.source, 'legacy');
    assert.equal(first.sourceDate, '2025-01-01');
    assert.equal(first.sourcePrecision, 'date');
    assert.equal(first.sourceConfirmedAt, null);
    assert.equal(first.unitPrice, '22.000000');
    assert.deepEqual(await purchased(), [product.id]);
    assert.equal((await quote(pack.id)).source, 'default');
    await assert.rejects(verifyAutoPrice(f.pool, customerId, line), /重新核价/);
    await verifyAutoPrice(f.pool, customerId, { ...line, priceOrigin: 'manual', unitPrice: '0' });
    await legacy('SECOND', '20');
    const conflict = await quote();
    assert.equal(conflict.status, 'selection_required');
    assert.equal(conflict.unitPrice, '');
    assert.throws(() => parseSchema('PriceQuote', { ...conflict, candidates: [] }));
    assert.deepEqual(conflict.candidates.map(c => c.unitPrice).sort(), ['20.000000', '22.000000']);
    await legacy('LATE', '19', { businessDate: '2025-01-02', occurredAt: '2025-01-02T02:00:00Z' });
    await legacy('EARLY', '17', { businessDate: '2025-01-02', occurredAt: '2025-01-02T01:00:00Z' });
    assert.equal((await quote()).sourceOrderNo, 'LATE');
    await f.pool.query('ALTER VIEW verified_legacy_lines RENAME TO unavailable_in_test');
    assert.equal((await get(query + unitId)).statusCode, 503);
  } finally { await f.cleanup(); }
});
