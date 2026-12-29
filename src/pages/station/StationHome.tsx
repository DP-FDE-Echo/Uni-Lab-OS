import { useState } from 'react'
import { Link } from 'react-router-dom'
import { isPublished, nowText, shortId, twinLabel, basisLabel } from '../../lib'
import { isActive, resetStation } from '../../runtime'
import { seed } from '../../seed'
import { useStation } from '../../station'
import type { Capabilities, StationConfig } from '../../types'
import { Line, ReasonModal, StatusPill, Toggle } from '../../ui'

const capLabels: [keyof Capabilities, string][] = [
  ['can_edit_definitions', '编辑和发布工作流'],
  ['can_view_drafts', '查看未发布工作流'],
  ['can_run_unpublished', '运行未发布工作流'],
  ['can_debug', '单步调试'],
  ['can_execute_device_actions', '直接执行设备单动作'],
]

export function StationOverviewPage() {
  const { station, base, operations, devices, materials, stacks, tasks, audits, stocks } = useStation()
  const active = tasks.filter(isActive)
  const online = devices.filter((d) => d.online).length
  const c = station.config
  const sites = stacks.flatMap((s) => s.sites).filter((s) => !s.disabled).length
  const placed = materials.filter((m) => m.site).length
  return (
    <div className="reagent-page"><div className="reagent-card console-card">
      <div className="page-head">
        <div><h1>{station.name}</h1><div className="sub">设备包 {station.pkg.name}@{station.pkg.version} · 启动于 {station.startedAt}</div></div>
        <div className="pills"><span className={`pill ${c.runtimeMode === 'normal' ? 'blue' : 'orange'}`}>{c.runtimeMode}</span><span className="pill">{twinLabel[c.twinMode]}</span></div>
      </div>
      <div className="stats">
        <div className="stat"><span className="muted">进行中任务</span><b>{active.length}</b></div>
        <div className="stat"><span className="muted">在线设备</span><b>{online}/{devices.length}</b></div>
        <div className="stat"><span className="muted">工作流</span><b>{operations.length}</b><span className="muted">{operations.filter(isPublished).length} 个已发布</span></div>
        <div className="stat"><span className="muted">库位占用</span><b>{placed}/{sites}</b><span className="muted">{stocks.length} 份试剂库存</span></div>
      </div>
      <div className="grid2">
        <div className="panel">
          <h3 className="first">健康检查</h3>
          <Line k="后端服务" v={<StatusPill status="在线" />} />
          <Line k="调度器" v={<StatusPill status="在线" />} />
          <Line k="工作流运行时" v={`已加载 ${operations.length}/${operations.length}`} />
          <Line k="设备侧注册" v={`${devices.length} 台已注册，${online} 台在线`} />
          <Line k="实验中心" v={c.centerEnabled ? (c.inventoryEnabled ? '已连接 · 同步库存' : '已连接') : '未连接'} />
          <Line k="三维观测来源" v={basisLabel[c.twinMode]} />
        </div>
        <div className="panel">
          <h3 className="first">当前任务</h3>
          {!active.length && <p className="muted">没有进行中的任务。</p>}
          {active.map((t) => (
            <div key={t.id} className="detail-line">
              <Link to={`${base}/tasks/${t.id}`}>{t.name} <span className="muted">{shortId(t.id)}</span></Link>
              <StatusPill status={t.control ? '等待处理' : t.status} />
            </div>
          ))}
          <h3>设备</h3>
          {devices.map((d) => (
            <div key={d.id} className="detail-line">
              <Link to={`${base}/materials?device=${d.id}`}>{d.name}</Link>
              <span className="pills"><span className="pill">{d.level}</span><StatusPill status={d.online ? d.state : '不可派发'} /></span>
            </div>
          ))}
        </div>
        <div className="panel">
          <h3 className="first">运行权限</h3>
          {capLabels.map(([k, label]) => <Line key={k} k={label} v={<StatusPill status={c.capabilities[k] ? '启用' : '关闭'} />} />)}
        </div>
        <div className="panel">
          <h3 className="first">操作审计</h3>
          {!audits.length && <p className="muted">还没有处置或配置变更记录。</p>}
          {audits.slice(0, 8).map((a) => <div key={a.id} className="event"><span className="muted">{a.time}</span><div>{a.text}</div></div>)}
        </div>
      </div>
    </div></div>
  )
}

export function StationSettingsPage() {
  const { setState, station, tasks, deviceTypes, templates, operations, stacks } = useStation()
  const [cfg, setCfg] = useState<StationConfig>(structuredClone(station.pendingConfig ?? station.config))
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [resetting, setResetting] = useState(false)
  const set = <K extends keyof StationConfig>(k: K, v: StationConfig[K]) => { setCfg((c) => ({ ...c, [k]: v })); setMsg('') }
  const patchStation = (patch: Partial<typeof station>) => setState((s) => ({ ...s, stations: s.stations.map((x) => (x.id === station.id ? { ...x, ...patch } : x)) }))
  const busy = tasks.some((t) => isActive(t) && t.status !== '排队中')

  const save = () => {
    if (!(cfg.backendPort >= 1 && cfg.backendPort <= 65535)) return setError('后端端口需要在 1 到 65535 之间')
    if ([cfg.rosDomainId, cfg.runtimeRosDomainId].some((v) => !(Number.isInteger(v) && v >= 0 && v <= 232))) return setError('ROS 域需要是 0 到 232 的整数')
    if (cfg.centerEnabled && !/^https?:\/\//.test(cfg.centerEndpoint)) return setError('实验中心地址需要以 http:// 或 https:// 开头')
    setError('')
    patchStation({ pendingConfig: cfg })
    setMsg('配置已保存，重启工站后生效。')
  }
  const restart = () => {
    const next = station.pendingConfig ?? station.config
    setState((s) => ({
      ...s,
      stations: s.stations.map((x) => (x.id === station.id ? { ...x, config: next, pendingConfig: null, startedAt: nowText(), status: next.centerEnabled ? '在线' : '未接入' } : x)),
      audits: [{ id: `a${Date.now()}`, stationId: station.id, time: nowText(), text: `重启工站：${next.runtimeMode} / ${twinLabel[next.twinMode]} / ${next.graph}` }, ...s.audits],
    }))
    setMsg('工站已重启，新配置已生效。')
  }
  const text = (k: 'centerEndpoint' | 'httpBaseUrl' | 'publicHttpBaseUrl' | 'handoffPolicy' | 'transportRoute', label: string) => (
    <label className="field-block"><span className="lbl">{label}</span><input className="field full" value={cfg[k]} onChange={(e) => set(k, e.target.value)} /></label>
  )
  const num = (k: 'backendPort' | 'rosDomainId' | 'runtimeRosDomainId', label: string) => (
    <label className="field-block"><span className="lbl">{label}</span><input className="field full" type="number" value={cfg[k]} onChange={(e) => set(k, Number(e.target.value))} /></label>
  )
  const select = <K extends keyof StationConfig>(k: K, label: string, opts: [string, string][]) => (
    <label className="field-block"><span className="lbl">{label}</span>
      <select className="field full" value={String(cfg[k])} onChange={(e) => set(k, e.target.value as StationConfig[K])}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </label>
  )

  return (
    <div className="reagent-page"><div className="reagent-card console-card">
      <div className="page-head">
        <div><h1>设置</h1><div className="sub">工站 UUID {station.uuid} · 实例 {shortId(station.instanceUuid)}</div></div>
        <div className="btn-row">
          <button className="btn primary" onClick={save}>保存配置</button>
          <button className="btn" disabled={!station.pendingConfig || busy} title={busy ? '请先结束正在运行的任务' : ''} onClick={restart}>重启工站</button>
        </div>
      </div>
      {error && <div className="banner bad">{error}</div>}
      {(msg || station.pendingConfig) && <div className="banner">{msg || '有尚未生效的配置，重启工站后生效。'}</div>}
      <div className="stack">
        <div className="panel">
          <h3 className="first">启动配置</h3>
          <div className="grid3">
            {select('runtimeMode', '运行模式', [['dry-run', 'dry-run（不调用设备驱动）'], ['normal', 'normal（调用设备驱动）']])}
            {select('graph', '启动图', ['dry-run', 'integration', 'production'].map((g) => [`deployment/graphs/${g}.json`, `${g}.json`]))}
            {select('twinMode', '整站运行方式', (['sim', 'twin', 'real'] as const).map((m) => [m, twinLabel[m]]))}
            {num('backendPort', '后端端口')}
            {num('rosDomainId', '调度 ROS 域')}
            {num('runtimeRosDomainId', '驱动 ROS 域')}
            {select('database', '数据库', [['SQLite', 'SQLite'], ['PostgreSQL', 'PostgreSQL']])}
            {select('logLevel', '日志级别', ['DEBUG', 'INFO', 'WARNING', 'ERROR'].map((l) => [l, l]))}
            <div className="field-block"><span className="lbl">任务录制</span><Toggle on={cfg.recordTasks} onClick={() => set('recordTasks', !cfg.recordTasks)} label="自动录制任务" /></div>
          </div>
          <div className="hint">演示环境中各启动图使用相同的实例和库位。</div>
        </div>
        <div className="panel">
          <h3 className="first">实验中心接入</h3>
          <div className="btn-row" style={{ marginBottom: 12 }}>
            <Toggle on={cfg.centerEnabled} onClick={() => set('centerEnabled', !cfg.centerEnabled)} label="连接实验中心" />
            <Toggle on={cfg.inventoryEnabled} onClick={() => set('inventoryEnabled', !cfg.inventoryEnabled)} label="同步库存" />
            <span className="pill green">mTLS 证书已配置</span>
          </div>
          <div className="grid3">
            {text('centerEndpoint', '实验中心地址')}
            {text('httpBaseUrl', '回调工站地址')}
            {text('publicHttpBaseUrl', '公开访问地址')}
            {text('handoffPolicy', '站间交接策略')}
            {text('transportRoute', '站间转运路由')}
          </div>
        </div>
        <div className="panel">
          <h3 className="first">运行权限</h3>
          <div className="grid3">{capLabels.map(([k, label]) => <Toggle key={k} on={cfg.capabilities[k]} onClick={() => set('capabilities', { ...cfg.capabilities, [k]: !cfg.capabilities[k] })} label={label} />)}</div>
        </div>
        <div className="panel">
          <h3 className="first">设备包</h3>
          <div className="grid3">
            <div><Line k="名称" v={station.pkg.name} /><Line k="版本" v={station.pkg.version} /><Line k="类型命名空间" v={station.pkg.namespace} /></div>
            <div><b>设备类型 {deviceTypes.length}</b>{deviceTypes.map((t) => <div key={t.id} className="muted mono">{t.id}</div>)}</div>
            <div><b>物料模板 {templates.length}</b>{templates.map((t) => <div key={t.id} className="muted mono">{t.id}</div>)}</div>
          </div>
          <div className="hint">工作流 {operations.length} 个，载架与工艺位 {stacks.length} 个。</div>
        </div>
        <div className="panel">
          <h3 className="first">维护</h3>
          <div className="row-between">
            <span className="muted">清空本工站的任务历史，并把设备、物料和试剂恢复到启动图的初始状态。工作流定义保留。</span>
            <button className="btn danger-outline" disabled={tasks.some(isActive)} title={tasks.some(isActive) ? '请先结束所有进行中的任务' : ''} onClick={() => setResetting(true)}>重置本地数据</button>
          </div>
        </div>
      </div>
      {resetting && <ReasonModal title="重置本地数据" text="本工站的任务记录将被删除，库存将恢复为初始状态。" confirmText="确认重置" extra="我确认不再需要这些数据" onClose={() => setResetting(false)} onConfirm={() => { setState((s) => resetStation(s, seed, station.id)); setMsg('本地数据已重置。') }} />}
    </div></div>
  )
}
