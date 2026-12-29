import { useState } from 'react'
import { IconEdit, IconEye, IconHistory, IconPlus, IconSearch, IconSplit, IconTrash } from '../../icons'
import { convert, nowText, round, uid, unitsFor } from '../../lib'
import { available, reserved, stackName, usedByTask } from '../../runtime'
import { useStation } from '../../station'
import type { Reagent, ReagentStock } from '../../types'
import { Line, Modal, StatusPill, Toggle } from '../../ui'

const KNOWN: Record<string, Partial<Reagent>> = {
  '64-17-5': { name: '乙醇', englishName: 'ethanol', formula: 'C2H6O', smiles: 'CCO', mw: '46.07', density: '0.789', state: '液体' },
  '7732-18-5': { name: '水', englishName: 'water', formula: 'H2O', smiles: 'O', mw: '18.02', density: '1.000', state: '液体' },
  '67-63-0': { name: '异丙醇', englishName: 'isopropanol', formula: 'C3H8O', smiles: 'CC(C)O', mw: '60.10', density: '0.786', state: '液体' },
  '7647-14-5': { name: '氯化钠', englishName: 'sodium chloride', formula: 'NaCl', smiles: '[Na+].[Cl-]', mw: '58.44', density: '2.16', state: '固体' },
}

const blank = (stationId: string): Reagent => ({ id: '', stationId, name: '', englishName: '', aliases: '', cas: '', state: '液体', formula: '', smiles: '', mw: '', density: '', description: '' })

function useContainers() {
  const { state, materials, templates, stocks } = useStation()
  return materials.filter((m) => {
    const t = templates.find((x) => x.id === m.templateId)
    return t?.category.includes('container') && m.site && m.status === '可用' && !stocks.some((s) => s.materialId === m.id) && !usedByTask(state, m.id)
  })
}

function capacityFor(maxUl: number | undefined, unit: string, r: Pick<ReagentStock, 'state' | 'density' | 'concentration'>) {
  if (!maxUl) return ''
  const v = convert(maxUl, 'µL', unit, r)
  return v === null ? '' : String(round(v))
}

type Dialog = { kind: 'catalog' | 'view' | 'stock' | 'import' | 'aliquot' | 'history' | 'edit'; id?: string } | null

export function ReagentsPage() {
  const { state, setState, station, reagents, stocks, materials, templates } = useStation()
  const [tab, setTab] = useState<'stock' | 'catalog'>('stock')
  const [q, setQ] = useState('')
  const [dialog, setDialog] = useState<Dialog>(null)
  const [page, setPage] = useState(0)
  const close = () => setDialog(null)
  const cat = reagents.filter((r) => !q || r.name.includes(q) || r.cas.includes(q))
  const list = stocks.filter((s) => {
    const m = materials.find((x) => x.id === s.materialId)
    const r = reagents.find((x) => x.id === s.reagentId)
    return !q || [s.name, m?.name, m?.barcode, r?.cas].some((v) => v?.includes(q))
  })
  const total = tab === 'stock' ? list.length : cat.length
  const pages = Math.max(1, Math.ceil(total / 10))
  const cur = Math.min(page, pages - 1)
  const slice = <T,>(a: T[]) => a.slice(cur * 10, cur * 10 + 10)
  const reagentFor = (id?: string) => reagents.find((r) => r.id === id)
  const stockFor = (id?: string) => stocks.find((s) => s.id === id)

  return (
    <div className="reagent-page">
      <div className="reagent-card console-card">
        <div className="page-head">
          <h1>试剂</h1>
          <div className="btn-row">
            <button className="btn" onClick={() => setDialog({ kind: 'import' })}>批量导入</button>
            <button className="btn" onClick={() => setDialog({ kind: 'catalog' })}>+ 新增试剂</button>
            <button className="btn primary" onClick={() => setDialog({ kind: 'stock' })}>录入库存</button>
          </div>
        </div>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div className="tabs">
            <button className={tab === 'stock' ? 'on' : ''} onClick={() => { setTab('stock'); setPage(0) }}>库存 {stocks.length}</button>
            <button className={tab === 'catalog' ? 'on' : ''} onClick={() => { setTab('catalog'); setPage(0) }}>目录 {reagents.length}</button>
          </div>
          <div className="search-box inline"><IconSearch /><input className="search" placeholder={tab === 'stock' ? '搜索库存、容器或 CAS' : '搜索名称或 CAS 号'} value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} /></div>
        </div>
        {tab === 'catalog' ? (
          <div className="table-wrap"><table className="data">
            <thead><tr><th>试剂名称</th><th>CAS 号</th><th>物态</th><th>分子式</th><th>SMILES</th><th>分子量</th><th>操作</th></tr></thead>
            <tbody>{slice(cat).map((r) => (
              <tr key={r.id}>
                <td><b>{r.name}</b><div className="muted">{r.englishName}</div></td>
                <td>{r.cas || '—'}</td><td><span className="pill blue">{r.state}</span></td><td>{r.formula || '—'}</td><td>{r.smiles || '—'}</td><td>{r.mw ? `${r.mw} g/mol` : '—'}</td>
                <td><div className="ops">
                  <button title="查看" onClick={() => setDialog({ kind: 'view', id: r.id })}><IconEye /></button>
                  <button title="录入库存" onClick={() => setDialog({ kind: 'stock', id: r.id })}><IconPlus /></button>
                  <button title="编辑" onClick={() => setDialog({ kind: 'catalog', id: r.id })}><IconEdit /></button>
                  <button title="删除" onClick={() => {
                    if (stocks.some((s) => s.reagentId === r.id)) { alert('仍有库存的目录项不能删除'); return }
                    if (confirm(`删除试剂「${r.name}」？`)) setState((s) => ({ ...s, reagents: s.reagents.filter((x) => x.id !== r.id) }))
                  }}><IconTrash /></button>
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : (
          <div className="table-wrap"><table className="data">
            <thead><tr><th>库存</th><th>化学身份</th><th>余量</th><th>预留 / 可用</th><th>物性</th><th>装料上限</th><th>更新时间</th><th>操作</th></tr></thead>
            <tbody>{slice(list).map((s) => {
              const r = reagentFor(s.reagentId)
              const m = materials.find((x) => x.id === s.materialId)
              const held = reserved(state, s.id)
              const locked = held > 0 || !!(m && usedByTask(state, m.id))
              return (
                <tr key={s.id}>
                  <td><b>{s.name}</b><div className="muted">{m?.name} · {m ? stackName(state, m) : ''}</div></td>
                  <td>{r?.cas}<div className="muted">{r?.formula}</div></td>
                  <td>{s.amount} {s.unit}<div><StatusPill status={available(state, s) > 0 ? '可用' : '耗尽'} /></div></td>
                  <td><span className={held ? 'warn-text' : 'muted'}>{held}</span> / {available(state, s)} {s.unit}</td>
                  <td>{s.state}<div className="muted">{s.concentration || (s.density ? `${s.density} g/mL` : '')}</div></td>
                  <td>{s.capacity} {s.unit}<div className="muted">{templates.find((t) => t.id === m?.templateId)?.name}</div></td>
                  <td>{s.updatedAt}<div className="muted">版本 {s.version}</div></td>
                  <td><div className="ops">
                    <button title="历史" onClick={() => setDialog({ kind: 'history', id: s.id })}><IconHistory /></button>
                    <button title="分装" onClick={() => setDialog({ kind: 'aliquot', id: s.id })}><IconSplit /></button>
                    <button title="调整余量" disabled={locked} onClick={() => setDialog({ kind: 'edit', id: s.id })}><IconEdit /></button>
                    <button title={locked ? '正在被任务使用' : '删除'} disabled={locked} onClick={() => {
                      if (confirm(`删除「${s.name}」这份库存？`)) setState((st) => ({ ...st, stocks: st.stocks.filter((x) => x.id !== s.id) }))
                    }}><IconTrash /></button>
                  </div></td>
                </tr>
              )
            })}</tbody>
          </table></div>
        )}
        {!total && <p className="muted">没有记录。</p>}
        <div className="pager">共 {total} 条
          <button className="btn" disabled={cur === 0} onClick={() => setPage(cur - 1)}>‹</button>
          <span>{cur + 1}/{pages}</span>
          <button className="btn" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>›</button>
        </div>
      </div>
      {dialog?.kind === 'catalog' && <CatalogModal initial={reagentFor(dialog.id) ?? blank(station.id)} onClose={close} />}
      {dialog?.kind === 'view' && reagentFor(dialog.id) && (
        <Modal title={reagentFor(dialog.id)!.name} onClose={close}>
          {([['英文名', 'englishName'], ['别名', 'aliases'], ['CAS', 'cas'], ['物态', 'state'], ['分子式', 'formula'], ['SMILES', 'smiles'], ['分子量', 'mw'], ['密度', 'density'], ['描述', 'description']] as const).map(([l, k]) => <Line key={k} k={l} v={reagentFor(dialog.id)![k] || '—'} />)}
        </Modal>
      )}
      {dialog?.kind === 'stock' && <StockModal reagentId={dialog.id} onClose={close} />}
      {dialog?.kind === 'import' && <ImportModal onClose={close} />}
      {dialog?.kind === 'aliquot' && stockFor(dialog.id) && <AliquotModal stock={stockFor(dialog.id)!} onClose={close} />}
      {dialog?.kind === 'edit' && stockFor(dialog.id) && <AdjustModal stock={stockFor(dialog.id)!} onClose={close} />}
      {dialog?.kind === 'history' && stockFor(dialog.id) && <HistoryModal stock={stockFor(dialog.id)!} onClose={close} />}
    </div>
  )
}

function CatalogModal({ initial, onClose }: { initial: Reagent; onClose: () => void }) {
  const { setState } = useStation()
  const [form, setForm] = useState(initial)
  const [adv, setAdv] = useState(!!initial.id)
  const [err, setErr] = useState('')
  const set = (k: keyof Reagent, v: string) => setForm((f) => ({ ...f, [k]: v }))
  const input = (k: keyof Reagent, label: string, req = false) => (
    <label className="field-block"><span className="lbl">{req && <span className="req">*</span>}{label}</span><input className="field full" value={form[k]} onChange={(e) => set(k, e.target.value)} /></label>
  )
  return (
    <Modal title={initial.id ? '编辑试剂目录' : '新增试剂目录'} onClose={onClose} wide>
      <div className="btn-row">
        <div className="grow">{input('cas', 'CAS 号')}</div>
        <button className="btn" style={{ alignSelf: 'flex-end' }} onClick={() => {
          const hit = KNOWN[form.cas.trim()]
          if (hit) { setForm((f) => ({ ...f, ...hit })); setErr('') } else setErr('演示库中没有这个 CAS 号，请手动填写。')
        }}>查询并预填</button>
      </div>
      <div className="grid2" style={{ marginTop: 12 }}>
        {input('name', '名称', true)}
        {input('englishName', '英文名')}
        {input('aliases', '别名')}
        <label className="field-block"><span className="lbl"><span className="req">*</span>物态</span>
          <select className="field full" value={form.state} onChange={(e) => set('state', e.target.value)}>{['液体', '固体', '气体'].map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        {input('formula', '分子式')}
        {input('mw', '分子量 (g/mol)')}
        {input('density', '密度 (g/mL)')}
      </div>
      <button className="btn linkish" style={{ marginTop: 10 }} onClick={() => setAdv((v) => !v)}>{adv ? '▾' : '▸'} 高级（SMILES、描述）</button>
      {adv && <div className="grid2" style={{ marginTop: 8 }}>{input('smiles', 'SMILES')}{input('description', '描述')}</div>}
      {err && <div className="err">{err}</div>}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>返回</button>
        <button className="btn primary" onClick={() => {
          if (!form.name.trim()) { setErr('请填写名称'); return }
          if (form.density && !(Number(form.density) > 0)) { setErr('密度需要大于 0'); return }
          setState((s) => ({ ...s, reagents: initial.id ? s.reagents.map((r) => (r.id === initial.id ? form : r)) : [...s.reagents, { ...form, id: uid('rg') }] }))
          onClose()
        }}>保存</button>
      </div>
    </Modal>
  )
}

function StockModal({ reagentId: initial, onClose }: { reagentId?: string; onClose: () => void }) {
  const { state, setState, station, reagents, templates } = useStation()
  const containers = useContainers()
  const start = reagents.find((r) => r.id === initial) ?? reagents[0]
  const [reagentId, setReagentId] = useState(start?.id ?? '')
  const [materialId, setMaterialId] = useState(containers[0]?.id ?? '')
  const unit0 = start ? unitsFor(start.state)[1] : 'mL'
  const maxUl = (id: string) => templates.find((t) => t.id === containers.find((c) => c.id === id)?.templateId)?.maxVolumeUl
  const [unit, setUnit] = useState(unit0)
  const [amount, setAmount] = useState('')
  const [density, setDensity] = useState(start?.density ?? '')
  const [concentration, setConcentration] = useState('')
  const [note, setNote] = useState('')
  const [cap, setCap] = useState(start ? capacityFor(maxUl(containers[0]?.id ?? ''), unit0, { ...start, concentration: '' }) : '')
  const [err, setErr] = useState('')
  const reagent = reagents.find((r) => r.id === reagentId)
  const props = { state: reagent?.state ?? '液体', density, concentration }
  const refill = (mid: string, u: string, p = props) => setCap(capacityFor(maxUl(mid), u, p))

  return (
    <Modal title="录入试剂库存" onClose={onClose} wide>
      <div className="grid2">
        <label className="field-block"><span className="lbl"><span className="req">*</span>试剂</span>
          <select className="field full" value={reagentId} onChange={(e) => {
            const r = reagents.find((x) => x.id === e.target.value)!
            const u = unitsFor(r.state)[1]
            setReagentId(r.id); setDensity(r.density); setUnit(u); refill(materialId, u, { ...r, concentration })
          }}>{reagents.map((r) => <option key={r.id} value={r.id}>{r.name} / {r.cas}</option>)}</select>
        </label>
        <label className="field-block"><span className="lbl"><span className="req">*</span>容器</span>
          <select className="field full" value={materialId} onChange={(e) => { setMaterialId(e.target.value); refill(e.target.value, unit) }}>
            {!containers.length && <option value="">没有可用的空容器</option>}
            {containers.map((m) => <option key={m.id} value={m.id}>{m.name} / {m.barcode}（{stackName(state, m)}）</option>)}
          </select>
          <span className="hint">只列出在架、可用且没有内容物的容器。</span>
        </label>
        <label className="field-block"><span className="lbl">单位</span>
          <select className="field full" value={unit} onChange={(e) => { setUnit(e.target.value); refill(materialId, e.target.value) }}>{unitsFor(reagent?.state ?? '液体').map((u) => <option key={u}>{u}</option>)}</select>
        </label>
        <label className="field-block"><span className="lbl"><span className="req">*</span>库存量</span><input className="field full" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="field-block"><span className="lbl"><span className="req">*</span>装料上限</span><input className="field full" value={cap} onChange={(e) => setCap(e.target.value)} /></label>
        <label className="field-block"><span className="lbl">浓度</span><input className="field full" placeholder="例如 0.1 mol/L" value={concentration} onChange={(e) => setConcentration(e.target.value)} /></label>
        <label className="field-block"><span className="lbl">密度 (g/mL)</span><input className="field full" value={density} onChange={(e) => setDensity(e.target.value)} /></label>
        <label className="field-block"><span className="lbl">来源与说明</span><input className="field full" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <p className="hint">只有已登记密度且没有浓度的液体试剂，才能在质量和体积之间换算用量。</p>
      {err && <div className="err">{err}</div>}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>返回</button>
        <button className="btn primary" onClick={() => {
          const a = Number(amount); const c = Number(cap)
          if (!reagent || !containers.some((m) => m.id === materialId)) { setErr('请选择试剂和可用容器'); return }
          if (!(a > 0) || !(c > 0)) { setErr('库存量和装料上限需要大于 0'); return }
          if (a > c) { setErr('库存量不能超过装料上限'); return }
          const limit = Number(capacityFor(maxUl(materialId), unit, props) || Infinity)
          if (c > limit) { setErr(`装料上限不能超过容器容量 ${limit} ${unit}`); return }
          const t = nowText()
          const s0: ReagentStock = { id: uid('stock'), stationId: station.id, reagentId, materialId, name: reagent.name, amount: a, unit, capacity: c, state: reagent.state, density, concentration, note, updatedAt: t, version: 1, history: [{ time: t, text: `录入库存 ${a} ${unit}${note ? `（${note}）` : ''}`, delta: a }] }
          setState((s) => ({ ...s, stocks: [...s.stocks, s0] }))
          onClose()
        }}>保存</button>
      </div>
    </Modal>
  )
}

function ImportModal({ onClose }: { onClose: () => void }) {
  const { setState, station, reagents } = useStation()
  const [all, setAll] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState('')
  const run = async () => {
    if (!file) { setResult('请先选择文件'); return }
    const text = (await file.text()).replace(/^\uFEFF/, '')
    let rows: Record<string, string>[]
    try {
      if (file.name.endsWith('.json')) rows = JSON.parse(text) as Record<string, string>[]
      else {
        const sep = file.name.endsWith('.tsv') ? '\t' : ','
        const [head, ...body] = text.split(/\r?\n/).filter((l) => l.trim())
        const keys = head.split(sep).map((k) => k.trim())
        rows = body.map((l) => Object.fromEntries(l.split(sep).map((v, i) => [keys[i], v.trim()])))
      }
      if (!Array.isArray(rows) || rows.some((r) => !r || typeof r !== 'object')) throw new Error()
    } catch { setResult('无法解析文件'); return }
    const ok: Reagent[] = []
    const bad: number[] = []
    rows.forEach((r, i) => {
      const state = r.state || '液体'
      const dup = [...reagents, ...ok].some((x) => x.name === r.name || (r.cas && r.cas !== '—' && x.cas === r.cas))
      if (!r.name || !['液体', '固体', '气体'].includes(state) || dup) { bad.push(i + 1); return }
      ok.push({ ...blank(station.id), ...Object.fromEntries(Object.keys(blank('')).filter((k) => k in r && k !== 'id' && k !== 'stationId').map((k) => [k, String(r[k])])), id: uid('rg'), state })
    })
    if (all && bad.length) { setResult(`第 ${bad.join('、')} 行未通过校验，整批未写入。`); return }
    setState((s) => ({ ...s, reagents: [...s.reagents, ...ok] }))
    setResult(`已导入 ${ok.length} 条${bad.length ? `，跳过第 ${bad.join('、')} 行` : ''}。`)
  }
  return (
    <Modal title="导入试剂目录" onClose={onClose}>
      <label className="btn" style={{ display: 'inline-block' }}>
        {file ? file.name : '选择 JSON / CSV / TSV 文件'}
        <input type="file" hidden accept=".json,.csv,.tsv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult('') }} />
      </label>
      <p className="hint mono">字段：name（必填）, cas, state, englishName, formula, mw, density</p>
      <Toggle on={all} onClick={() => setAll((v) => !v)} label="全部成功才导入" />
      {result && <p className="hint">{result}</p>}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>关闭</button>
        <button className="btn primary" onClick={run}>开始导入</button>
      </div>
    </Modal>
  )
}

function AliquotModal({ stock, onClose }: { stock: ReagentStock; onClose: () => void }) {
  const { state, setState, templates, materials } = useStation()
  const containers = useContainers()
  const free = available(state, stock)
  const cap0 = (id: string) => capacityFor(templates.find((t) => t.id === materials.find((m) => m.id === id)?.templateId)?.maxVolumeUl, stock.unit, stock)
  const [rows, setRows] = useState([{ target: containers[0]?.id ?? '', amount: '', cap: cap0(containers[0]?.id ?? '') }])
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const setRow = (i: number, p: Partial<(typeof rows)[0]>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <Modal title={`试剂分装 · ${stock.name}`} onClose={onClose} wide>
      <div className="banner">源瓶可用量 {free} {stock.unit}</div>
      <label className="field-block"><span className="lbl">原因</span><input className="field full" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <div className="section-title" style={{ marginTop: 14 }}>目标容器（{stock.unit}）</div>
      <div className="stack">
        {rows.map((r, i) => (
          <div key={i} className="btn-row">
            <select className="field grow" aria-label="目标容器" value={r.target} onChange={(e) => setRow(i, { target: e.target.value, cap: cap0(e.target.value) })}>
              <option value="">选择容器</option>
              {containers.map((m) => <option key={m.id} value={m.id}>{m.name} / {m.barcode}</option>)}
            </select>
            <input className="field w90" placeholder="分装量" value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} />
            <input className="field w90" placeholder="上限" value={r.cap} onChange={(e) => setRow(i, { cap: e.target.value })} />
            <button className="btn linkish" disabled={rows.length === 1} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>移除</button>
          </div>
        ))}
      </div>
      <button className="btn" style={{ marginTop: 10 }} onClick={() => setRows((x) => [...x, { target: '', amount: '', cap: '' }])}>新增目标容器</button>
      {err && <div className="err">{err}</div>}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>返回</button>
        <button className="btn primary" onClick={() => {
          const targets = rows.map((r) => r.target)
          if (targets.some((t) => !containers.some((c) => c.id === t)) || new Set(targets).size !== targets.length) { setErr('请为每一行选择不重复的可用容器'); return }
          if (rows.some((r) => !(Number(r.amount) > 0) || Number(r.amount) > Number(r.cap) || !(Number(r.cap) > 0))) { setErr('分装量需要大于 0 且不超过装料上限'); return }
          if (rows.some((r) => Number(r.cap) > Number(cap0(r.target) || Infinity))) { setErr('装料上限不能超过容器容量'); return }
          const sum = round(rows.reduce((a, r) => a + Number(r.amount), 0))
          if (sum > free) { setErr('分装总量超过源瓶可用量'); return }
          const t = nowText()
          const source = materials.find((m) => m.id === stock.materialId)?.name
          setState((s) => ({
            ...s,
            stocks: [
              ...s.stocks.map((x) => x.id === stock.id ? { ...x, amount: round(x.amount - sum), version: x.version + 1, updatedAt: t, history: [{ time: t, text: `分装 ${sum} ${stock.unit} 至 ${rows.length} 个容器${reason ? `，原因：${reason}` : ''}`, delta: -sum }, ...x.history] } : x),
              ...rows.map((r) => ({ ...stock, id: uid('stock'), materialId: r.target, amount: Number(r.amount), capacity: Number(r.cap), updatedAt: t, version: 1, history: [{ time: t, text: `由 ${source} 分装得到 ${r.amount} ${stock.unit}`, delta: Number(r.amount) }] })),
            ],
          }))
          onClose()
        }}>执行分装</button>
      </div>
    </Modal>
  )
}

function AdjustModal({ stock, onClose }: { stock: ReagentStock; onClose: () => void }) {
  const { setState } = useStation()
  const [amount, setAmount] = useState(String(stock.amount))
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  return (
    <Modal title={`调整余量 · ${stock.name}`} onClose={onClose}>
      <label className="field-block"><span className="lbl">新余量 ({stock.unit})，上限 {stock.capacity}</span><input className="field full" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <label className="field-block" style={{ marginTop: 10 }}><span className="lbl"><span className="req">*</span>原因</span><input className="field full" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      {err && <div className="err">{err}</div>}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>返回</button>
        <button className="btn primary" disabled={!reason.trim()} onClick={() => {
          const n = Number(amount)
          if (amount.trim() === '' || !(n >= 0) || n > stock.capacity) { setErr('余量需要在 0 和装料上限之间'); return }
          const t = nowText()
          setState((s) => ({ ...s, stocks: s.stocks.map((x) => x.id === stock.id ? { ...x, amount: n, version: x.version + 1, updatedAt: t, history: [{ time: t, text: `调整余量 ${stock.amount} → ${n} ${stock.unit}，原因：${reason}`, delta: round(n - stock.amount) }, ...x.history] } : x) }))
          onClose()
        }}>保存</button>
      </div>
    </Modal>
  )
}

function HistoryModal({ stock, onClose }: { stock: ReagentStock; onClose: () => void }) {
  const used = round(stock.history.filter((h) => (h.delta ?? 0) < 0).reduce((a, h) => a - h.delta!, 0))
  return (
    <Modal title={`${stock.name} · 历史`} onClose={onClose}>
      <div className="kv">
        <div><span>当前余量</span><b>{stock.amount} {stock.unit}</b></div>
        <div><span>累计消耗</span><b>{used} {stock.unit}</b></div>
      </div>
      {stock.note && <Line k="来源与说明" v={stock.note} />}
      {stock.history.map((h, i) => (
        <div key={i} className="event">
          <div className="row-between"><span className="muted">{h.time}</span>{h.delta !== undefined && <b className={h.delta < 0 ? 'err' : 'ok'}>{h.delta > 0 ? '+' : ''}{h.delta} {stock.unit}</b>}</div>
          <div>{h.text}</div>
        </div>
      ))}
      <div className="modal-actions"><button className="btn" onClick={onClose}>关闭</button></div>
    </Modal>
  )
}
