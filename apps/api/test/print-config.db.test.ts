import assert from 'node:assert/strict';
import test from 'node:test';
import {parseSchema, type SchemaValue} from '@huoyoupu/contracts';
import {apiFixture, writeHeaders} from './helpers.js';
import {printConfig} from './printing-fixtures.js';

const dispatch: SchemaValue<'PrintConfig'> = {
  layout: 'dispatch', fontSizePt: 10, minRowHeightMm: 6, showRemark: true,
  paper: {
    size: 'custom', orientation: 'landscape', widthMm: 240, heightMm: 93,
    marginMm: 0, marginsMm: {top: 0, right: 0, bottom: 2, left: 0},
  },
  headerFields: ['customerName', 'customerPhone', 'confirmedAt', 'orderNo'],
  footerFields: ['customerSignature', 'deliverySignature', 'issuerName', 'companyPhone'],
  columns: [
    {field: 'lineNo', label: '序号', widthMm: 10, align: 'center'},
    {field: 'productCode', label: '商品编码', widthMm: 26, align: 'left'},
    {field: 'productName', label: '商品名称', widthMm: 60, align: 'left'},
    {field: 'quantity', label: '数量', widthMm: 10, align: 'right'},
    {field: 'unitName', label: '单位', widthMm: 12, align: 'center'},
    {field: 'specification', label: '规格', widthMm: 13, align: 'left'},
    {field: 'unitPrice', label: '单价', widthMm: 18, align: 'right'},
    {field: 'netAmount', label: '总价', widthMm: 22, align: 'right'},
    {field: 'remark', label: '备注', widthMm: 40, align: 'left'},
  ],
};

test('dispatch saves enforce printable bounds and optimistic concurrency without replacing existing defaults', async () => {
  const f = await apiFixture();
  try {
    const admin = await f.login();
    const url = '/api/v1/print-templates';
    const get = (path: string) => f.app.inject({url: path, headers: {cookie: admin.cookie}});
    const create = async (name: string, config: SchemaValue<'PrintConfig'>) => {
      const response = await f.app.inject({method: 'POST', url, headers: writeHeaders(admin), payload: {name, config}});
      assert.equal(response.statusCode, 201, response.body);
      const template = parseSchema('PrintTemplate', response.json());
      assert.deepEqual(template.config, config);
      return template;
    };

    const a4 = await create('A4', printConfig);
    const selected = await f.app.inject({
      method: 'PATCH', url: url + '/' + a4.id, headers: writeHeaders(admin),
      payload: {expectedVersion: a4.version, isDefault: true},
    });
    assert.equal(selected.statusCode, 200, selected.body);
    const original = parseSchema('PrintTemplate', selected.json());
    assert.ok(original.isDefault);
    assert.equal(original.currentTemplateVersionId, a4.currentTemplateVersionId);
    const a5 = await create('A5', {...printConfig, paper: {size: 'A5', orientation: 'landscape', marginMm: 10}});
    const needle = await create('针式', {
      ...printConfig, paper: {size: 'custom', orientation: 'landscape', widthMm: 241, heightMm: 93, marginMm: 5},
    });
    const slip = await create('出货单', dispatch);
    assert.equal(slip.isDefault, false);
    const versions = url + '/' + slip.id + '/versions';
    const save = (config: unknown, headers = writeHeaders(admin)) => f.app.inject({
      method: 'POST', url: versions, headers, payload: {expectedVersion: slip.version, config},
    });

    for (const [changes, status] of [
      [{fontSizePt: 37}, 400],
      [{footerFields: ['availableBalance']}, 400],
      [{paper: {...dispatch.paper, widthMm: 49}}, 400],
      [{paper: {...dispatch.paper, marginsMm: {...dispatch.paper.marginsMm, left: 30}}}, 422],
      [{paper: {...dispatch.paper, marginsMm: {...dispatch.paper.marginsMm, top: 40, bottom: 48}}}, 422],
    ] as const) {
      const rejected = await save({...dispatch, ...changes});
      assert.equal(rejected.statusCode, status, rejected.body);
      assert.equal(rejected.json().code, status === 400 ? 'INVALID_REQUEST' : 'PRINT_LAYOUT_INVALID');
    }
    const initial = parseSchema('TemplateVersionPage', (await get(versions)).json());
    assert.deepEqual(initial.items.map(item => item.config), [dispatch]);

    const attempts = [11, 12].map(fontSizePt => ({config: {...dispatch, fontSizePt}, headers: writeHeaders(admin)}));
    const results = await Promise.all(attempts.map(input => save(input.config, input.headers)));
    assert.deepEqual(results.map(result => result.statusCode).sort(), [201, 409]);
    assert.equal(results.find(result => result.statusCode === 409)!.json().code, 'VERSION_CONFLICT');
    const index = results.findIndex(result => result.statusCode === 201);
    const winner = attempts[index]!;
    const updated = parseSchema('PrintTemplate', results[index]!.json());
    assert.equal(updated.currentTemplateVersionNo, 2);
    assert.equal(updated.version, slip.version + 1);
    assert.deepEqual(updated.config, winner.config);
    const replay = await save(winner.config, winner.headers);
    assert.equal(replay.headers['idempotency-replayed'], 'true');
    assert.deepEqual(replay.json(), updated);

    const history = parseSchema('TemplateVersionPage', (await get(versions)).json());
    assert.deepEqual(history.items.map(item => item.config), [winner.config, dispatch]);
    const list = parseSchema('TemplatePage', (await get(url)).json());
    assert.deepEqual(list.items.filter(item => item.isDefault), [original]);
    for (const template of [original, a5, needle, slip]) {
      const response = await get(url + '/' + template.id + '/versions/' + template.currentTemplateVersionId);
      assert.equal(response.statusCode, 200, response.body);
      assert.deepEqual(parseSchema('PrintTemplateVersion', response.json()).config, template.config);
    }
  } finally {
    await f.cleanup();
  }
});
