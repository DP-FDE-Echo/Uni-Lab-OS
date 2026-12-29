import { useRef, useState, type MouseEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { IconCopy, IconSearch } from '../../icons'
import { defaultInputs, nowText, uuid, validateField } from '../../lib'
import { currentTaskOf, deviceActionTask, freeSites, isActive, placementError, siteOccupant, stackName, usedByTask } from '../../runtime'
import { useStation } from '../../station'
import type { Device, Material, MaterialStatus, Stack } from '../../types'
import { FieldInput, Line, Modal, StatusPill } from '../../ui'
import { TwinView } from './TwinView'

type Sel = { kind: 'stack' | 'device' | 'material' | 'site'; id: string; site?: string } | null
const statuses: MaterialStatus[] = ['可用', '已使用', '待检测', '报废']

export function MaterialsPage() {
  const { state, devices, stacks, materials, deviceTypes } = useStation()
  const [params] = useSearchParams()
  const replay = params.get('replay') ?? ''
  const [view, setView] = useState<'2d' | '3d'>(replay ? '3d' : '2d')
  const [sel, setSel] = useState<Sel>(params.get('device') ? { kind: 'device', id: params.get('device')! } : null)
  const [tab, setTab] = useState<'materials' | 'devices' | 'templates'>('materials')
  const [query, setQuery] = useState('')
  const [modal, setModal] = useState<null | 'create' | 'log'>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number } | null>(null)

  const q = query.trim().toLowerCase()
  const hits = q ? materials.filter((m) => m.name.toLowerCase().includes(q) || m.barcode.toLowerCase().includes(q)) : []
  const hitIds = new Set(hits.map((m) => m.id))
  const select = (s: Sel) => (e: MouseEvent) => { e.stopPropagation(); setSel(s) }

  const siteGrid = (st: Stack) => (
    <div className="site-grid" style={{ gridTemplateColumns: `repeat(${st.cols}, minmax(64px, 1fr))` }}>
      {st.sites.filter((s) => s.visible).map((site) => {
        const m = siteOccupant(state, st.id, site.id)
        const on = sel?.kind === 'site' && sel.id === st.id && sel.site === site.id
        return (
          <button key={site.id} disabled={site.disabled} title={m ? m.name : site.description ?? '空闲'}
            className={`site ${m ? 'occ' : ''} ${on ? 'sel' : ''} ${m && hitIds.has(m.id) ? 'hit' : ''}`}
            onClick={select({ kind: 'site', id: st.id, site: site.id })}>
            {site.label}{m && <small>{m.name}</small>}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="station-main">
      <section className="deck">
        <div className="deck-bar">
          <div className="seg">
            <button className={view === '3d' ? 'on' : ''} onClick={() => setView('3d')}>3D 视图</button>
            <button className={view === '2d' ? 'on' : ''} onClick={() => setView('2d')}>2D 库位图</button>
          </div>
          {view === '2d' && (
            <div className="btn-row">
              <button className="icon-btn" aria-label="放大" onClick={() => setZoom((z) => Math.min(1.6, z + 0.1))}>+</button>
              <button className="icon-btn" aria-label="缩小" onClick={() => setZoom((z) => Math.max(0.6, z - 0.1))}>−</button>
              <button className="icon-btn" aria-label="复位" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }) }}>⤢</button>
            </div>
          )}
        </div>
        {view === '3d' ? <TwinView initialReplay={replay} onDevice={(id) => setSel({ kind: 'device', id })} onStack={(id) => setSel({ kind: 'stack', id })} /> : <>
          <div className="legend">
            <span><i style={{ background: '#3f49d5' }} />设备</span>
            <span><i style={{ background: '#8d96ef' }} />已占用库位</span>
            <span><i style={{ background: '#d5dbe8' }} />空库位</span>
            <span><i style={{ background: '#b9bec9' }} />停用库位</span>
          </div>
          <div className="canvas-2d" onClick={() => setSel(null)}
            onPointerDown={(e) => { if (e.target === e.currentTarget) { drag.current = { x: e.clientX - pan.x, y: e.clientY - pan.y }; e.currentTarget.setPointerCapture(e.pointerId) } }}
            onPointerMove={(e) => { if (drag.current) setPan({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y }) }}
            onPointerUp={() => { drag.current = null }}>
            <div className="deck-items" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
              {devices.map((d) => {
                const mounts = stacks.filter((s) => s.deviceId === d.id && s.sites.some((x) => x.visible))
                const busy = currentTaskOf(state, d.id)
                return (
                  <div key={d.id} className={`deck-node device-node ${sel?.id === d.id ? 'sel' : ''}`} onClick={select({ kind: 'device', id: d.id })}>
                    <div className="row-between"><b>{d.name}</b><StatusPill status={d.online ? d.state : '离线'} /></div>
                    <div className="hint">{busy ? busy.job.title : deviceTypes.find((t) => t.id === d.typeId)?.name}</div>
                    {mounts.map((m) => <div key={m.id} style={{ marginTop: 8 }}>{siteGrid(m)}</div>)}
                  </div>
                )
              })}
              {stacks.filter((s) => !s.deviceId).map((st) => {
                const n = materials.filter((m) => m.stackId === st.id && m.site).length
                return (
                  <div key={st.id} className={`deck-node ${sel?.kind === 'stack' && sel.id === st.id ? 'sel' : ''}`} onClick={select({ kind: 'stack', id: st.id })}>
                    <div className="row-between"><b>{st.name}</b><span className="muted">{n}/{st.sites.length}</span></div>
                    <div className="sites">{siteGrid(st)}</div>
                  </div>
                )
              })}
            </div>
            <div className="hint deck-hint">拖动画布空白处平移。点击设备、载架或库位查看详情。</div>
          </div>
        </>}
      </section>
      <aside className="inspector">
        <div className="row-between">
          {sel ? <button className="btn linkish" onClick={() => setSel(null)}>‹ 设备与物料</button> : <div className="muted">设备与物料</div>}
          <button className="btn primary" onClick={() => setModal('create')}>+ 新增物料</button>
        </div>
        <div className="search-box">
          <IconSearch />
          <input className="search full" placeholder="名称或条码" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button className="btn linkish" style={{ marginBottom: 8 }} onClick={() => setModal('log')}>物料变动记录</button>
        {q && !sel ? (
          <div>
            {!hits.length && <p className="muted">没有匹配的物料。</p>}
            {hits.map((m) => <button key={m.id} className="detail-line link-row" onClick={() => setSel({ kind: 'material', id: m.id })}><span>{m.name}</span><span className="muted">{stackName(state, m)}</span></button>)}
          </div>
        ) : null}
        {!sel && !q && <>
          <div className="tabs tabs-sm">
            <button className={tab === 'materials' ? 'on' : ''} onClick={() => setTab('materials')}>物料 {materials.length}</button>
            <button className={tab === 'devices' ? 'on' : ''} onClick={() => setTab('devices')}>设备 {devices.length}</button>
            <button className={tab === 'templates' ? 'on' : ''} onClick={() => setTab('templates')}>模板</button>
          </div>
          {tab === 'materials' && [...stacks, { id: '', name: '已离架' }].map((st) => {
            const list = materials.filter((m) => (st.id ? m.stackId === st.id && m.site : !m.site))
            if (!list.length) return null
            return <div key={st.id || 'off'} style={{ marginTop: 12 }}><b>{st.name}</b>{list.map((m) => <button key={m.id} className="detail-line link-row" onClick={() => setSel({ kind: 'material', id: m.id })}><span>{m.name}</span><StatusPill status={m.status} /></button>)}</div>
          })}
          {tab === 'devices' && devices.map((d) => <button key={d.id} className="detail-line link-row" onClick={() => setSel({ kind: 'device', id: d.id })}><span>{d.name}</span><StatusPill status={d.online ? d.state : '离线'} /></button>)}
          {tab === 'templates' && <Templates />}
        </>}
        {sel?.kind === 'device' && <DeviceDetail id={sel.id} open={setSel} />}
        {sel?.kind === 'stack' && <StackDetail id={sel.id} open={setSel} />}
        {sel?.kind === 'site' && <SiteDetail id={sel.id} site={sel.site!} open={setSel} />}
        {sel?.kind === 'material' && <MaterialDetail id={sel.id} open={setSel} />}
      </aside>
      {modal === 'create' && <CreateMaterialModal onClose={() => setModal(null)} />}
      {modal === 'log' && <LogModal onClose={() => setModal(null)} />}
    </div>
  )
}

function Templates() {
  const { templates } = useStation()
  return <>{templates.map((t) => (
    <div key={t.id} className="event">
      <b>{t.name}</b> <span className="pill">{t.kind}</span>
      <div className="muted mono">{t.id} · v{t.version}</div>
      <div className="hint">{t.description}</div>
      <div className="hint">尺寸 {t.size.join(' × ')} mm{t.maxVolumeUl ? ` · 容量 ${t.maxVolumeUl / 1000} mL（工作 ${t.workingVolumeUl! / 1000} mL）` : ''}{t.wells ? ` · ${t.wells.rows}×${t.wells.cols} 位` : ''}</div>
      <div className="hint">外形：{t.model}</div>
    </div>
  ))}</>
}

function DeviceDetail({ id, open }: { id: string; open: (s: Sel) => void }) {
  const { state, setState, station, base, devices, deviceTypes, stacks, materials } = useStation()
  const nav = useNavigate()
  const d = devices.find((x) => x.id === id)
  const [action, setAction] = useState('')
  const [params, setParams] = useState<Record<string, string>>({})
  if (!d) return null
  const type = deviceTypes.find((t) => t.id === d.typeId)!
  const busy = currentTaskOf(state, d.id)
  const a = type.actions.find((x) => x.key === action)
  const errs = a?.params.map((p) => validateField(p, params[p.key])).filter(Boolean) ?? []
  const canRun = station.config.capabilities.can_execute_device_actions && d.online && !d.blockReason
  const patch = (p: Partial<Device>) => setState((s) => ({ ...s, devices: s.devices.map((x) => (x.id === d.id ? { ...x, ...p } : x)) }))
  return (
    <div>
      <h2>{d.name}</h2>
      <div className="muted mono">{d.id}</div>
      <div className="pills" style={{ margin: '8px 0' }}><StatusPill status={d.online ? d.state : '离线'} /><span className="pill">{d.level}</span></div>
      {d.blockReason && <div className="banner bad row-between"><span>{d.blockReason}</span><button className="btn" onClick={() => patch({ online: true, state: '空闲', blockReason: '' })}>重新连接</button></div>}
      {busy && <Line k="当前作业" v={<Link to={`${base}/tasks/${busy.task.id}`}>{busy.job.title}</Link>} />}
      <Line k="设备类型" v={type.name} />
      <div className="muted mono small">{station.pkg.namespace}.{type.id} · v{type.version}</div>
      <Line k="类别" v={type.category.join(' / ')} />
      <Line k="接入方式" v={type.protocol} />
      <Line k="位置" v={`X ${d.x} · Y ${d.y} mm`} />
      <h4>状态</h4>
      {d.props.map((p) => <Line key={p.label} k={p.label} v={d.online ? p.value : '未知'} />)}
      <h4>连接配置</h4>
      {Object.entries(d.config).map(([k, v]) => <Line key={k} k={k} v={v} />)}
      {stacks.filter((s) => s.deviceId === d.id).map((s) => <Line key={s.id} k="工艺位" v={<button className="btn linkish" onClick={() => open({ kind: 'stack', id: s.id })}>{s.name} ›</button>} />)}
      <h4>动作 {type.actions.length}</h4>
      {type.actions.map((x) => (
        <div key={x.key} className="event">
          <div className="row-between"><b>{x.name}</b>
            <button className="btn linkish" disabled={!canRun || x.key === 'transfer'} title={x.key === 'transfer' ? '搬运动作请通过工作流执行' : ''} onClick={() => { setAction(x.key); setParams(defaultInputs(x.params)) }}>执行</button>
          </div>
          <div className="hint">{x.description}</div>
          <div className="hint mono">返回 {x.returns.join(', ')}</div>
        </div>
      ))}
      {a && (
        <Modal title={`${d.name} · ${a.name}`} onClose={() => setAction('')}>
          <p className="hint">{a.description}</p>
          <div className="stack">{a.params.map((p) => <FieldInput key={p.key} spec={p} value={params[p.key] ?? ''} materials={materials} onChange={(v) => setParams((o) => ({ ...o, [p.key]: v }))} />)}</div>
          {errs.map((e) => <div key={e} className="err">{e}</div>)}
          <div className="modal-actions">
            <button className="btn" onClick={() => setAction('')}>返回</button>
            <button className="btn primary" disabled={errs.length > 0} onClick={() => {
              const t = deviceActionTask(state, d, a.key, params)
              setState((s) => ({ ...s, stationTasks: [...s.stationTasks, t] }))
              nav(`${base}/tasks/${t.id}`)
            }}>执行</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function StackDetail({ id, open }: { id: string; open: (s: Sel) => void }) {
  const { state, setState, station, stacks } = useStation()
  const st = stacks.find((x) => x.id === id)
  if (!st) return null
  const parent = state.devices.find((d) => d.id === st.deviceId)
  return (
    <div>
      <h2>{st.name}</h2>
      <div className="muted mono">{st.id}</div>
      <Line k="物料类型" v={parent ? '设备工艺位' : '载架 / 仓库'} />
      <Line k="资源模板" v={st.template} />
      <Line k="所属" v={parent ? <button className="btn linkish" onClick={() => open({ kind: 'device', id: parent.id })}>{parent.name} ›</button> : station.deck.name} />
      <Line k="编号顺序" v={st.layout} />
      <Line k="位置" v={`X ${st.x} · Y ${st.y} mm`} />
      {st.barcode && <Line k="条码" v={st.barcode} />}
      <h4>库位 {st.sites.length}</h4>
      {st.sites.map((site) => {
        const m = siteOccupant(state, st.id, site.id)
        return <button key={site.id} className="detail-line link-row" onClick={() => open({ kind: 'site', id: st.id, site: site.id })}><span>{site.label}{!site.visible && '（隐藏）'}</span><span style={{ color: m ? '#3f49d5' : '#8b93a7' }}>{site.disabled ? '停用' : m ? m.name : '空闲'}</span></button>
      })}
      {!parent && <>
        <Line k="中心登记" v={st.registered ? '已登记' : '未登记'} />
        {!st.registered && <button className="btn primary" style={{ marginTop: 12 }} disabled={!station.config.centerEnabled} onClick={() => setState((s) => ({ ...s, stacks: s.stacks.map((x) => (x.id === st.id ? { ...x, registered: true } : x)) }))}>出站前登记</button>}
        <p className="hint">只有要运出本站的容器才需要登记。</p>
      </>}
    </div>
  )
}

function SiteDetail({ id, site: siteId, open }: { id: string; site: string; open: (s: Sel) => void }) {
  const { state, setState, stacks, materials, templates } = useStation()
  const st = stacks.find((x) => x.id === id)
  const site = st?.sites.find((x) => x.id === siteId)
  if (!st || !site) return null
  const m = siteOccupant(state, st.id, site.id)
  const loose = materials.filter((x) => !x.site && !placementError(state, x.templateId, st.id, site.id))
  return (
    <div>
      <h2>{site.label}</h2>
      <div className="muted">库位 · <button className="btn linkish" onClick={() => open({ kind: 'stack', id: st.id })}>{st.name}</button></div>
      <div style={{ margin: '8px 0' }}><span className="pill blue">{site.disabled ? '停用' : m ? '已占用' : '空闲'}</span></div>
      <Line k="允许资源" v={site.allowed.map((a) => templates.find((t) => t.id === a)?.name ?? a).join('、')} />
      <Line k="相对坐标" v={`${site.x}, ${site.y}, ${site.z} mm`} />
      <Line k="可用空间" v={`${site.size.join(' × ')} mm`} />
      {site.group && <Line k="库位组" v={site.group} />}
      {site.description && <Line k="说明" v={site.description} />}
      <Line k="当前物料" v={m ? <button className="btn linkish" onClick={() => open({ kind: 'material', id: m.id })}>{m.name} ›</button> : '—'} />
      {!m && loose.length > 0 && (
        <select className="field full" style={{ marginTop: 12 }} value="" onChange={(e) => {
          const mid = e.target.value
          setState((s) => ({ ...s, materials: s.materials.map((x) => x.id === mid ? { ...x, stackId: st.id, site: site.id, revision: x.revision + 1, history: [{ time: nowText(), text: `装载到 ${st.name} / ${site.id}` }, ...x.history] } : x) }))
        }}>
          <option value="">装载已离架的物料…</option>
          {loose.map((x) => <option key={x.id} value={x.id}>{x.name} / {x.barcode}</option>)}
        </select>
      )}
    </div>
  )
}

function MaterialDetail({ id, open }: { id: string; open: (s: Sel) => void }) {
  const { state, setState, base, station, materials, templates, stocks } = useStation()
  const m = materials.find((x) => x.id === id)
  const [dialog, setDialog] = useState<null | 'move' | 'unload'>(null)
  const [target, setTarget] = useState('')
  if (!m) return <p className="muted">物料已移除。</p>
  const tpl = templates.find((t) => t.id === m.templateId)!
  const stock = stocks.find((s) => s.materialId === m.id)
  const busy = usedByTask(state, m.id)
  const targets = freeSites(state, m.stationId, m.templateId)
  const update = (p: Partial<Material>, text: string) => setState((s) => ({ ...s, materials: s.materials.map((x) => (x.id === m.id ? { ...x, ...p, revision: x.revision + 1, history: [{ time: nowText(), text }, ...x.history] } : x)) }))
  return (
    <div>
      <h2>{m.name}</h2>
      <div className="muted">{tpl.name} · <button className="btn linkish" title="复制条码" onClick={() => navigator.clipboard?.writeText(m.barcode)}>{m.barcode} <IconCopy /></button></div>
      {busy && <div className="banner warn" style={{ marginTop: 8 }}>正在被任务 <Link to={`${base}/tasks/${busy.id}`}>{busy.name}</Link> 使用</div>}
      <Line k="码制" v={m.barcodeType} />
      <Line k="批次" v={m.lot || '—'} />
      <Line k="位置" v={m.site ? <button className="btn linkish" onClick={() => open({ kind: 'site', id: m.stackId, site: m.site })}>{stackName(state, m)} ›</button> : '已离架'} />
      <Line k="状态" v={<select className="field" aria-label="物料状态" disabled={!!busy} value={m.status} onChange={(e) => update({ status: e.target.value as MaterialStatus }, `状态改为${e.target.value}`)}>{statuses.map((s) => <option key={s}>{s}</option>)}</select>} />
      <Line k="内容物" v={stock ? <Link to={`${base}/reagents`}>{stock.name} {stock.amount}/{stock.capacity} {stock.unit}</Link> : tpl.maxVolumeUl ? '空' : '—'} />
      <Line k="修订" v={m.revision} />
      <Line k="中心登记" v={m.registered ? '已登记' : <button className="btn linkish" disabled={!station.config.centerEnabled} onClick={() => update({ registered: true }, '登记到实验中心')}>登记</button>} />
      {tpl.wells && <>
        <h4>{tpl.kind === '吸头盒' ? '吸头' : '孔位'}使用情况 {m.usedWells ?? 0}/{tpl.wells.rows * tpl.wells.cols}</h4>
        <div className="wells" style={{ gridTemplateColumns: `repeat(${tpl.wells.cols}, 1fr)` }}>
          {Array.from({ length: tpl.wells.rows * tpl.wells.cols }, (_, i) => <i key={i} className={i < (m.usedWells ?? 0) ? 'used' : ''} title={`${String.fromCharCode(65 + Math.floor(i / tpl.wells!.cols))}${(i % tpl.wells!.cols) + 1}`} />)}
        </div>
      </>}
      <div className="btn-row" style={{ marginTop: 12 }}>
        <button className="btn" disabled={!!busy} onClick={() => { setTarget(''); setDialog('move') }}>{m.site ? '移动' : '装载'}</button>
        <button className="btn" disabled={!!busy} onClick={() => setDialog('unload')}>下料</button>
      </div>
      <h4>历史</h4>
      {m.history.map((h, i) => <div key={i} className="event"><span className="muted">{h.time}</span><div>{h.text}</div></div>)}
      {dialog === 'move' && (
        <Modal title={m.site ? '移动物料' : '装载物料'} onClose={() => setDialog(null)}>
          <p className="hint">仅列出允许放置{tpl.name}且空闲的库位。请在现场完成搬运后再登记。</p>
          <select className="field full" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">选择目标库位</option>
            {targets.map(({ stack, site }) => <option key={`${stack.id}|${site.id}`} value={`${stack.id}|${site.id}`}>{stack.name} / {site.label}</option>)}
          </select>
          <div className="modal-actions">
            <button className="btn" onClick={() => setDialog(null)}>返回</button>
            <button className="btn primary" disabled={!target} onClick={() => {
              const t = targets.find((x) => `${x.stack.id}|${x.site.id}` === target)
              if (t) update({ stackId: t.stack.id, site: t.site.id }, `${stackName(state, m)} → ${t.stack.name} / ${t.site.label}`)
              setDialog(null)
            }}>确认</button>
          </div>
        </Modal>
      )}
      {dialog === 'unload' && (
        <Modal title="下料" onClose={() => setDialog(null)}>
          <p>选择下料方式：</p>
          <div className="stack">
            <button className="btn" disabled={!!stock || !m.site} onClick={() => { update({ stackId: '', site: '' }, `从 ${stackName(state, m)} 离架`); setDialog(null) }}>仅离架，保留记录</button>
            {stock && <div className="hint">带内容物的物料不能仅离架。</div>}
            <button className="btn danger-outline" onClick={() => {
              setState((s) => ({ ...s, materials: s.materials.filter((x) => x.id !== m.id), stocks: s.stocks.filter((x) => x.materialId !== m.id), audits: [{ id: uuid(), stationId: m.stationId, time: nowText(), text: `下料并移除 ${m.name}（${m.barcode}）` }, ...s.audits] }))
              setDialog(null); open(null)
            }}>移除{stock ? '（连同内容物）' : '记录'}</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function CreateMaterialModal({ onClose }: { onClose: () => void }) {
  const { state, setState, station, templates, materials } = useStation()
  const [name, setName] = useState('')
  const [barcode, setBarcode] = useState(() => `M-${Date.now().toString().slice(-8)}`)
  const [code, setCode] = useState('Code 128')
  const [lot, setLot] = useState('')
  const [tplId, setTplId] = useState(templates[0]?.id ?? '')
  const free = freeSites(state, station.id, tplId)
  const [place, setPlace] = useState('')
  const [reg, setReg] = useState(false)
  const [error, setError] = useState('')
  const chosen = free.find((f) => `${f.stack.id}|${f.site.id}` === place) ?? free[0]
  return (
    <Modal title="新增物料" onClose={onClose}>
      <div className="stack">
        <label className="field-block"><span className="lbl"><span className="req">*</span>名称</span><input className="field full" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="grid2">
          <label className="field-block"><span className="lbl"><span className="req">*</span>条码</span><input className="field full" value={barcode} onChange={(e) => setBarcode(e.target.value)} /></label>
          <label className="field-block"><span className="lbl">码制</span><select className="field full" value={code} onChange={(e) => setCode(e.target.value)}>{['Code 128', 'Data Matrix', 'QR Code'].map((c) => <option key={c}>{c}</option>)}</select></label>
        </div>
        <label className="field-block"><span className="lbl">批次</span><input className="field full" value={lot} onChange={(e) => setLot(e.target.value)} /></label>
        <label className="field-block"><span className="lbl"><span className="req">*</span>物料模板</span>
          <select className="field full" value={tplId} onChange={(e) => { setTplId(e.target.value); setPlace('') }}>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}（{t.kind}）</option>)}</select>
        </label>
        <label className="field-block"><span className="lbl"><span className="req">*</span>库位</span>
          <select className="field full" value={chosen ? `${chosen.stack.id}|${chosen.site.id}` : ''} onChange={(e) => setPlace(e.target.value)}>
            {!free.length && <option value="">没有可用库位</option>}
            {free.map(({ stack, site }) => <option key={`${stack.id}|${site.id}`} value={`${stack.id}|${site.id}`}>{stack.name} / {site.label}</option>)}
          </select>
          <span className="hint">只列出允许放置该模板且空闲的库位。</span>
        </label>
        <label className="inline-check"><input type="checkbox" disabled={!station.config.centerEnabled} checked={reg} onChange={(e) => setReg(e.target.checked)} />创建后登记到中心</label>
      </div>
      {error && <div className="err">{error}</div>}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>返回</button>
        <button className="btn primary" onClick={() => {
          if (!name.trim() || !barcode.trim() || !chosen) { setError('请填写必填项'); return }
          if (materials.some((m) => m.barcode.toLowerCase() === barcode.trim().toLowerCase())) { setError('这个条码已被其他物料使用'); return }
          const tpl = templates.find((t) => t.id === tplId)!
          const m: Material = { id: uuid(), stationId: station.id, name: name.trim(), barcode: barcode.trim(), barcodeType: code, lot: lot.trim(), templateId: tplId, stackId: chosen.stack.id, site: chosen.site.id, status: '可用', registered: reg, revision: 1, usedWells: tpl.wells ? 0 : undefined, history: [{ time: nowText(), text: `登记于 ${chosen.stack.name} / ${chosen.site.label}` }] }
          setState((s) => ({ ...s, materials: [...s.materials, m] }))
          onClose()
        }}>新增物料</button>
      </div>
    </Modal>
  )
}

function LogModal({ onClose }: { onClose: () => void }) {
  const { materials, audits, tasks } = useStation()
  const rows = [...materials.flatMap((m) => m.history.map((h) => ({ ...h, who: m.name }))), ...audits.map((a) => ({ ...a, who: '工站' }))].sort((a, b) => b.time.localeCompare(a.time))
  return (
    <Modal title="物料变动记录" onClose={onClose} wide>
      {tasks.some(isActive) && <div className="banner">有进行中的任务，记录会随任务执行更新。</div>}
      {rows.slice(0, 60).map((r, i) => <div key={i} className="detail-line"><span>{r.time}</span><b className="result-val">{r.who}：{r.text}</b></div>)}
    </Modal>
  )
}
