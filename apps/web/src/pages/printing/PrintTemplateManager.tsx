import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, ConfigProvider, Input, Select, Space, Spin, Tabs } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import type { PrintTemplate, PrintTemplateVersion, PrintConfig } from '../../api/types.js';
import * as api from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.js';
import { getDispatchConfig, validatePrintConfig } from './printConfigLogic.js';
import { listAllPrintTemplates, listAllPrintTemplateVersions } from './printingLoaders.js';
import { PrintConfigFields } from './PrintConfigFields.js';
import { PrintConfigPreview } from './PrintConfigPreview.js';
import './print-settings.css';

interface PrintTemplateManagerProps {
  onSelectTemplate?: (templateId: string, versionId?: string) => void;
  onClose?: () => void;
}

export function PrintTemplateManager(props: PrintTemplateManagerProps) {
  const {isAdmin, user} = useAuth();
  return isAdmin ? <ConfigProvider componentSize="small"><TemplateEditor key={user?.id} {...props} /></ConfigProvider> : null;
}

function TemplateEditor({ onSelectTemplate, onClose }: PrintTemplateManagerProps) {
  const [templates, setTemplates] = useState<PrintTemplate[]>([]);
  const [selected, setSelected] = useState<PrintTemplate>();
  const [versions, setVersions] = useState<PrintTemplateVersion[]>([]);
  const [historical, setHistorical] = useState<PrintTemplateVersion>();
  const [config, setConfig] = useState<PrintConfig>(getDispatchConfig);
  const [meta, setMeta] = useState({name: '', active: true, isDefault: false});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pages, setPages] = useState(0);
  const [panel, setPanel] = useState('settings');
  const [reload, setReload] = useState(0);
  const [reset, setReset] = useState(0);
  const pending = useRef<{payload: string; key: string} | undefined>(undefined);

  function edit(next: PrintConfig, history?: PrintTemplateVersion) {
    setConfig(next);
    setHistorical(history);
    setReset(value => value + 1);
    setError('');
    setSuccess('');
  }

  function select(template?: PrintTemplate) {
    setSelected(template);
    setMeta(template ? {name: template.name, active: template.active, isDefault: template.isDefault}
      : {name: '', active: true, isDefault: false});
    edit(template?.config ?? getDispatchConfig());
    setPanel('settings');
  }

  useEffect(() => {
    let stale = false;
    setLoading(true);
    setError('');
    listAllPrintTemplates().then(items => {
      if (stale) return;
      setTemplates(items);
      select(items.find(t => t.id === selected?.id) ?? items.find(t => t.isDefault) ?? items[0]);
    }).catch(err => {
      if (!stale) setError(err.message || '读取打印模板失败');
    }).finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [reload]);

  useEffect(() => {
    setVersions([]);
    if (!selected) return;
    let stale = false;
    listAllPrintTemplateVersions(selected.id).then(items => {
      if (!stale) setVersions(items);
    }).catch(err => { if (!stale) setError(err.message || '读取历史版本失败'); });
    return () => { stale = true; };
  }, [selected]);

  const validation = validatePrintConfig(config);
  const name = meta.name.trim();
  const changed = config !== (historical?.config ?? selected?.config);
  const metaChanged = selected && (name !== selected.name || selected.active !== meta.active || selected.isDefault !== meta.isDefault);

  async function save(properties = false) {
    if (saving || (properties ? !selected || !name : !validation.valid || !pages || (!selected && !name))) return;
    const payload = JSON.stringify([selected?.id, selected?.version, properties ? meta : [selected ? null : name, config]]);
    if (pending.current?.payload !== payload) pending.current = {payload, key: api.generateIdempotencyKey()};
    const {key} = pending.current;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const updated = !selected
        ? await api.createPrintTemplate({name, config}, key)
        : properties
          ? await api.updatePrintTemplate(selected.id, {...meta, name, expectedVersion: selected.version}, key)
          : await api.createPrintTemplateVersion(selected.id, {expectedVersion: selected.version, config}, key);
      pending.current = undefined;
      setTemplates(items => selected ? items.map(t => t.id === updated.id ? updated : t) : [...items, updated]);
      if (properties) {
        setSelected(updated);
        if (!changed && !historical) setConfig(updated.config);
        setMeta({name: updated.name, active: updated.active, isDefault: updated.isDefault});
        // Changing the default may also increment the previous template's version.
        try {
          setTemplates(await listAllPrintTemplates());
        } catch {
          setError('模板属性已保存，列表更新失败，请重新加载模板。');
        }
      } else {
        select(updated);
      }
      setSuccess(properties ? '模板基本信息已更新' : selected
        ? '新版本已成功创建发布 · v' + updated.currentTemplateVersionNo : '已创建模板「' + updated.name + '」');
    } catch (err) {
      const unknown = !(err instanceof api.ClientError) || err.status >= 500 || err.code === 'OPERATION_IN_PROGRESS';
      setError(unknown ? '保存结果尚未确认，请保留当前内容并再次保存。'
        : err.code === 'VERSION_CONFLICT' ? '模板已被修改，请重新加载模板后再编辑。' : err.message);
    } finally {
      setSaving(false);
    }
  }

  const controls = <div className="ptm-actions">
    <Button aria-label="取消" disabled={saving} onClick={() => select(selected ?? templates.find(t => t.isDefault) ?? templates[0])}>取消</Button>
    <Button type="primary" aria-label={selected ? '保存为新版本' : '创建模板'} loading={saving} disabled={!validation.valid || !pages || (!selected && !name) || !!metaChanged}
      onClick={() => void save()}>{selected ? '保存为新版本' : '创建模板'}</Button>
  </div>;

  return <section className="ptm">
    <header className="ptm-row">
      <Space>
        {onClose && <Button disabled={saving} onClick={onClose}>关闭</Button>}
        <h3>打印设置</h3>
        <Button type="text" aria-label="重新加载模板" disabled={loading || saving} icon={<ReloadOutlined />} onClick={() => setReload(n => n + 1)} />
      </Space>
      {!loading && controls}
    </header>
    {error && <Alert type="error" showIcon title={error} />}
    {success && <Alert type="success" showIcon title={success} />}
    {!validation.valid && <Alert type="error" showIcon title={validation.errors.join('。')} />}
    {validation.valid && !pages && !loading && <Alert type="error" showIcon title="纸张容不下样单，请调整尺寸、字号或边距。" />}
    {loading ? <Spin /> : <>
      <Tabs className="ptm-tabs" activeKey={panel} onChange={setPanel}
        items={[{key: 'settings', label: '参数设置'}, {key: 'preview', label: '实时预览'}]} />
      <div className="ptm-grid" data-panel={panel}>
        <ConfigProvider componentDisabled={saving}>
          <div className="ptm-options">
            <div className="ptm-chooser">
              <Select aria-label="打印模板" value={selected?.id} placeholder="新建出货单模板"
                options={templates.map(item => ({value: item.id, label: item.name + (item.isDefault ? ' · 默认' : !item.active ? ' · 已停用' : '')}))}
                onChange={id => select(templates.find(item => item.id === id))} />
              <Button icon={<PlusOutlined />} disabled={!selected || saving} onClick={() => select()}>新建</Button>
            </div>
            {selected ? <>
              <div className="ptm-chooser">
                <Select aria-label="模板版本" value={historical?.id ?? selected.currentTemplateVersionId}
                  options={[
                    {value: selected.currentTemplateVersionId, label: '当前版本 v' + selected.currentTemplateVersionNo},
                    ...versions.filter(v => v.id !== selected.currentTemplateVersionId).map(v =>
                      ({value: v.id, label: '历史 v' + v.versionNo + ' · ' + v.createdAt.slice(0, 10)})),
                  ]} onChange={id => {
                    const history = id === selected.currentTemplateVersionId ? undefined : versions.find(v => v.id === id);
                    edit(history?.config ?? selected.config, history);
                  }} />
                {onSelectTemplate && <Button disabled={!selected.active || changed || saving}
                  onClick={() => onSelectTemplate(selected.id, historical?.id ?? selected.currentTemplateVersionId)}>使用此版本</Button>}
              </div>
              <details className="ptm-properties" key={selected.id}>
                <summary>模板名称、启用与默认设置</summary>
                <Input aria-label="模板名称" maxLength={100} value={meta.name} onChange={e => setMeta({...meta, name: e.target.value})} />
                <Space wrap>
                  <Checkbox checked={meta.active} onChange={e => setMeta({...meta, active: e.target.checked,
                    isDefault: e.target.checked && meta.isDefault})}>启用</Checkbox>
                  <Checkbox checked={meta.isDefault} disabled={!meta.active || saving}
                    onChange={e => setMeta({...meta, isDefault: e.target.checked})}>默认模板</Checkbox>
                  <Button disabled={!name || !metaChanged || saving} onClick={() => void save(true)}>保存属性</Button>
                </Space>
              </details>
              {metaChanged && <small>请先保存模板属性，或取消修改。</small>}
            </> : <Input aria-label="新模板名称" maxLength={100} placeholder="请输入新模板名称" value={meta.name}
              onChange={e => setMeta({...meta, name: e.target.value})} />}
            <PrintConfigFields key={reset} config={config} onChange={next => {
              setConfig(next); setSuccess(''); setError('');
            }} />
          </div>
        </ConfigProvider>
        {validation.canPreview
          ? <PrintConfigPreview config={config} pages={pages} onReady={setPages} />
          : <div className="ptm-preview ptm-invalid">请先修正上方参数，再查看预览。</div>}
      </div>
      <footer>{controls}</footer>
    </>}
  </section>;
}
