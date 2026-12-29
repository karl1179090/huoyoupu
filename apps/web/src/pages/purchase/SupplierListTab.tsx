import React, { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Input, Modal, Tag } from 'antd';
import { EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import type { Supplier } from '../../api/types.js';
import * as api from '../../api/client.js';

interface Props {
  onSelectForFinance?: (supplierId: string) => void;
  onSuppliersChanged?: () => void;
}

export function SupplierListTab({ onSelectForFinance, onSuppliersChanged }: Props) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [error, setError] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = async (qOverride?: string, cursor?: string) => {
    setLoading(true);
    setError('');
    try {
      const q = (qOverride !== undefined ? qOverride : query).trim() || undefined;
      const res = await api.listSuppliers({
        q,
        active: includeInactive ? undefined : true,
        limit: 100,
        cursor,
      });
      setSuppliers(prev => (cursor ? [...prev, ...res.items] : res.items));
      setNextCursor(res.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载供应商列表失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [includeInactive]);

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setContact('');
    setPhone('');
    setAddress('');
    setNote('');
    setActive(true);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setCode(s.code);
    setName(s.name);
    setContact(s.contact);
    setPhone(s.phone);
    setAddress(s.address);
    setNote(s.note);
    setActive(s.active);
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) {
      setFormError('供应商编码和名称不能为空');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      if (editing) {
        await api.updateSupplier(editing.id, {
          expectedVersion: editing.version,
          code: code.trim(),
          name: name.trim(),
          contact: contact.trim(),
          phone: phone.trim(),
          address: address.trim(),
          note: note.trim(),
          active,
        });
      } else {
        await api.createSupplier({
          code: code.trim(),
          name: name.trim(),
          contact: contact.trim() || undefined,
          phone: phone.trim() || undefined,
          address: address.trim() || undefined,
          note: note.trim() || undefined,
          active: true,
        });
      }
      setModalOpen(false);
      await load();
      onSuppliersChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '保存供应商失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div className="purchase-toolbar">
        <div style={{ display: 'flex', gap: '8px', flex: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined />}
            placeholder="搜索供应商编码、名称、联系人或电话..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            onPressEnter={() => void load()}
            style={{ maxWidth: '320px' }}
          />
          <Button onClick={() => void load()}>搜索</Button>
          <Checkbox checked={includeInactive} onChange={e => setIncludeInactive(e.target.checked)}>
            显示已停用供应商
          </Checkbox>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新建供应商
        </Button>
      </div>

      {error && <Alert type="error" showIcon title={error} />}

      <div className="table-container" style={{ overflowX: 'auto' }}>
        <table className="table" style={{ width: '100%', minWidth: '640px' }}>
          <thead>
            <tr>
              <th>编码</th>
              <th>供应商名称</th>
              <th>联系人</th>
              <th>电话</th>
              <th>地址</th>
              <th>状态</th>
              <th className="text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading && suppliers.length === 0 ? (
              <tr><td colSpan={7} style={{ textAlign: 'center', padding: '28px' }}>加载中...</td></tr>
            ) : suppliers.length === 0 ? (
              <tr><td colSpan={7} style={{ textAlign: 'center', padding: '28px', color: 'var(--text-subtle)' }}>暂无供应商资料</td></tr>
            ) : (
              suppliers.map(s => (
                <tr key={s.id} style={{ opacity: s.active ? 1 : 0.65 }}>
                  <td style={{ fontWeight: 600 }}>{s.code}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{s.name}</div>
                    {s.note && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{s.note}</div>}
                  </td>
                  <td>{s.contact || '—'}</td>
                  <td className="tabular-nums">{s.phone || '—'}</td>
                  <td>{s.address || '—'}</td>
                  <td>
                    <Tag color={s.active ? 'green' : 'red'}>{s.active ? '启用' : '停用'}</Tag>
                  </td>
                  <td className="text-right">
                    <div style={{ display: 'inline-flex', gap: '6px' }}>
                      <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(s)}>编辑</Button>
                      {onSelectForFinance && (
                        <Button size="small" onClick={() => onSelectForFinance(s.id)}>往来对账</Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {nextCursor && (
        <div style={{ textAlign: 'center', marginTop: '8px' }}>
          <Button size="small" loading={loading} onClick={() => void load(undefined, nextCursor)}>
            加载更多供应商
          </Button>
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editing ? `编辑供应商 · ${editing.code}` : '新建供应商'}
        onCancel={() => setModalOpen(false)}
        footer={null}
      >
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}>
          {formError && <Alert type="error" showIcon title={formError} />}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px' }}>供应商编码 *</label>
              <Input required value={code} onChange={e => setCode(e.target.value)} placeholder="如 GYS-001" />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px' }}>供应商名称 *</label>
              <Input required value={name} onChange={e => setName(e.target.value)} placeholder="如 云山商贸" />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px' }}>联系人</label>
              <Input value={contact} onChange={e => setContact(e.target.value)} placeholder="联系人姓名" />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px' }}>联系电话</label>
              <Input value={phone} onChange={e => setPhone(e.target.value)} placeholder="联系电话" />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px' }}>地址</label>
            <Input value={address} onChange={e => setAddress(e.target.value)} placeholder="供应商地址" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px' }}>备注</label>
            <Input value={note} onChange={e => setNote(e.target.value)} placeholder="结款方式或备注..." />
          </div>
          {editing && (
            <Checkbox checked={active} onChange={e => setActive(e.target.checked)}>
              启用状态（停用后不可新建采购，原单仍可查账、付款与退货）
            </Checkbox>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
            <Button onClick={() => setModalOpen(false)}>取消</Button>
            <Button type="primary" htmlType="submit" loading={saving}>
              {editing ? '保存修改' : '确认创建'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
