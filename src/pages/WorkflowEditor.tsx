import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { fieldHint } from '../lib'
import { releaseDef, stepCheck, stepsInputs } from '../runtime'
import { nowText, uid, useStore } from '../store'
import { FieldInput, Modal } from '../ui'
import type { InputSource, StepInput, Workflow, WorkflowStep } from '../types'

const chain = (steps: WorkflowStep[]) => ({
  steps: steps.map((s, i) => ({ ...s, x: 60 + i * 320, y: 180 })),
  edges: steps.slice(1).map((s, i) => ({ from: steps[i].id, to: s.id })),
})

export function WorkflowEditorPage() {
  const { id } = useParams()
  return <WorkflowEditor key={id} />
}

function WorkflowEditor() {
  const { id } = useParams()
  const { state, setState } = useStore()
  const nav = useNavigate()
  const wf = state.workflows.find((w) => w.id === id)
  const [selected, setSelected] = useState(wf?.steps[0]?.id || '')
  const [picker, setPicker] = useState(false)
  const [handoffOpen, setHandoffOpen] = useState(false)
  const [stationFilter, setStationFilter] = useState('全部')
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState<string[]>([])
  const [zoom, setZoom] = useState(1)
  const step = wf?.steps.find((s) => s.id === selected)

  const write = (next: Workflow) => setState((s) => ({ ...s, workflows: s.workflows.map((w) => (w.id === next.id ? { ...next, updatedAt: nowText() } : w)) }))
  const save = (next: Workflow) => { setMessage([]); write({ ...next, status: '草稿' }) }

  const connected = state.stations.filter((s) => s.status === '在线')
  const ops = state.operations.filter((o) => {
    const def = releaseDef(o)
    if (!def || def.kind !== 'normal' || !connected.some((s) => s.id === o.stationId)) return false
    if (stationFilter !== '全部' && o.stationId !== stationFilter) return false
    return !query || def.name.includes(query)
  })

  if (!wf) return <div className="page">未找到实验流程</div>

  const addStep = (operationId: string) => {
    const op = state.operations.find((o) => o.id === operationId)
    const def = op && releaseDef(op)
    if (!op || !def) return
    const prev = wf.steps[wf.steps.length - 1]
    const newStep: WorkflowStep = { id: uid('step'), stationId: op.stationId, operationId: op.id, revision: op.revision, name: def.name, x: 0, y: 0, inputs: stepsInputs(def, prev), outputs: structuredClone(def.outputs) }
    save({ ...wf, ...chain([...wf.steps, newStep]) })
    setSelected(newStep.id)
    setPicker(false)
  }

  const patchStep = (sid: string, next: (s: WorkflowStep) => WorkflowStep) => save({ ...wf, steps: wf.steps.map((s) => (s.id === sid ? next(s) : s)) })
  const patchInput = (key: string, p: Partial<StepInput>) => step && patchStep(step.id, (s) => ({ ...s, inputs: s.inputs.map((i) => (i.key === key ? { ...i, ...p } : i)) }))
  const check = () => {
    const errors = stepCheck(state, wf)
    setMessage(errors.length ? errors : ['检查通过，可以发布'])
    return !errors.length
  }
  const stepOp = step && state.operations.find((o) => o.id === step.operationId)
  const latest = stepOp && releaseDef(stepOp)
  const upstream = step ? wf.steps.slice(0, wf.steps.indexOf(step)) : []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="page" style={{ paddingBottom: 8, flex: 'none' }}>
        <div className="crumb"><Link to="/workflows">实验流程</Link> / 编辑实验流程</div>
        <div className="page-head" style={{ marginBottom: 8 }}>
          <input className="field" style={{ fontSize: 22, fontWeight: 700, border: 0, paddingLeft: 0, width: 'min(520px, 60%)' }} value={wf.name} onChange={(e) => save({ ...wf, name: e.target.value })} />
          <div className="btn-row">
            <button className="btn" onClick={() => setPicker(true)}>添加步骤</button>
            <button className="btn" onClick={check}>检查</button>
            <button className="btn primary" disabled={wf.status === '已发布'} onClick={() => { if (check()) { write({ ...wf, status: '已发布', revision: wf.revision + 1 }); setMessage(['已发布，新建实验时可以选用']) } }}>发布</button>
            <button className="btn danger-outline" aria-label="删除" onClick={() => {
              if (confirm('删除后这条实验流程不再出现在列表里，已经用它创建的实验不受影响。确认删除？')) {
                setState((s) => ({ ...s, workflows: s.workflows.filter((w) => w.id !== wf.id) }))
                nav('/workflows')
              }
            }}>删除</button>
          </div>
        </div>
        <div className="hint">修改会自动保存为草稿。</div>
        {message.map((m) => <div key={m} className={`hint ${m.includes('可以发布') || m.includes('可以选用') ? 'ok' : 'msg'}`}>{m}</div>)}
      </div>
      <div className="editor">
        <div className="canvas" style={{ overflow: 'auto' }}>
          <div style={{ position: 'absolute', top: 12, left: 16, color: '#8b93a7' }}>流程图</div>
          <div style={{ position: 'absolute', top: 12, right: 16, color: '#8b93a7', fontSize: 12 }}>
            {wf.steps.length} 步 · {wf.handoff ? 1 : 0} 处交接 · {wf.status}{wf.revision ? ` · 修订 ${wf.revision}` : ''}
          </div>
          <div style={{ position: 'relative', width: (wf.steps.length * 320 + 120) * zoom, height: 500 * zoom }}>
            <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
              {wf.edges.map((e) => {
                const a = wf.steps.find((s) => s.id === e.from)
                const b = wf.steps.find((s) => s.id === e.to)
                if (!a || !b) return null
                const h = wf.handoff?.fromStepId === a.id
                return <g key={`${e.from}-${e.to}`}>
                  <line x1={(a.x + 250) * zoom} y1={(a.y + 70) * zoom} x2={b.x * zoom} y2={(b.y + 70) * zoom} stroke={h ? '#d48806' : '#8b93a7'} strokeWidth="2" strokeDasharray={h ? '6 4' : undefined} />
                  {h && <text x={(a.x + 285) * zoom} y={(a.y + 60) * zoom} textAnchor="middle" fontSize="11" fill="#d48806">交接</text>}
                </g>
              })}
            </svg>
            {wf.steps.map((s, i) => {
              const station = state.stations.find((st) => st.id === s.stationId)
              const op = state.operations.find((o) => o.id === s.operationId)
              const stale = !op || !releaseDef(op) || op.revision !== s.revision
              return (
                <button key={s.id} className={`node ${selected === s.id ? 'selected' : ''}`}
                  style={{ left: s.x * zoom, top: s.y * zoom, transform: `scale(${zoom})`, transformOrigin: 'top left', textAlign: 'left' }}
                  onClick={() => setSelected(s.id)}>
                  <div className="st">{i + 1}. {station?.name}</div>
                  <div className="ports">
                    <span className="port"><i className={wf.edges.some((e) => e.to === s.id) ? 'on' : ''} /> 上一步</span>
                    <span className="port">下一步 <i className={wf.edges.some((e) => e.from === s.id) ? 'on' : ''} /></span>
                  </div>
                  <div className="op">{s.name}</div>
                  <div className="hint">{stale ? <span className="err">工站操作有变更</span> : `修订 ${s.revision}`}</div>
                </button>
              )
            })}
          </div>
          <div className="zoom">
            <button onClick={() => setZoom((z) => Math.min(1.4, z + 0.1))}>+</button>
            <button onClick={() => setZoom((z) => Math.max(0.5, z - 0.1))}>−</button>
            <button onClick={() => setZoom(1)}>⤢</button>
          </div>
        </div>
        <aside className="side-panel">
          <div className="row-between"><b>步骤详情</b>{step && <button className="btn linkish" onClick={() => {
            const steps = wf.steps.filter((s) => s.id !== step.id)
            save({ ...wf, ...chain(steps), handoff: wf.handoff?.fromStepId === step.id ? null : wf.handoff })
            setSelected(steps[steps.length - 1]?.id || '')
          }}>移除</button>}</div>
          {!step && <p className="muted">选择一个步骤查看输入来源。</p>}
          {step && (
            <>
              <h3 style={{ marginBottom: 0 }}>{step.name}</h3>
              <div className="muted">{state.stations.find((s) => s.id === step.stationId)?.name} · <Link to={`/console/${step.stationId}/workflows/${step.operationId}`}>到工站查看</Link></div>
              {stepOp && latest && stepOp.revision !== step.revision && (
                <div className="banner warn" style={{ marginTop: 10 }}>
                  工站操作已发布修订 {stepOp.revision}。
                  <button className="btn linkish" onClick={() => patchStep(step.id, (s) => ({
                    ...s, name: latest.name, revision: stepOp.revision, outputs: structuredClone(latest.outputs),
                    inputs: stepsInputs(latest, upstream[upstream.length - 1]).map((n) => { const o = s.inputs.find((x) => x.key === n.key); return o ? { ...n, source: o.source, fixedValue: o.fixedValue, previousOutput: o.previousOutput } : n }),
                  }))}>刷新该步骤</button>
                </div>
              )}
              <h4>输入</h4>
              {step.inputs.map((input) => (
                <div key={input.key} style={{ marginBottom: 14 }}>
                  <label className="lbl">{input.label}{input.unit ? ` (${input.unit})` : ''}</label>
                  <select className="field full" value={input.source} onChange={(e) => patchInput(input.key, { source: e.target.value as InputSource })}>
                    <option value="unset">不设置</option>
                    <option value="fixed">固定值</option>
                    <option value="experiment">创建实验时填写</option>
                    <option value="previous" disabled={!upstream.length}>使用上游步骤的输出</option>
                  </select>
                  {input.source === 'fixed' && <div style={{ marginTop: 6 }}><FieldInput spec={input} value={input.fixedValue} materials={state.materials.filter((m) => m.stationId === step.stationId)} onChange={(v) => patchInput(input.key, { fixedValue: v })} /></div>}
                  {input.source === 'previous' && (
                    <select className="field full" style={{ marginTop: 6 }} value={input.previousOutput} onChange={(e) => patchInput(input.key, { previousOutput: e.target.value })}>
                      <option value="">选择上游输出</option>
                      {upstream.flatMap((p) => p.outputs.map((o) => <option key={`${p.id}.${o.key}`} value={`${p.id}.${o.key}`}>{p.name} · {o.label}</option>))}
                    </select>
                  )}
                  {input.source !== 'fixed' && <div className="hint">{input.key} · {fieldHint(input)}</div>}
                </div>
              ))}
              <h4>输出</h4>
              {step.outputs.map((o) => <div key={o.key} className="detail-line"><span>{o.label}</span><b>{o.unit || '—'}</b></div>)}
              <h4>物料交接</h4>
              {wf.handoff ? (
                <div className="hint">{wf.steps.find((s) => s.id === wf.handoff!.fromStepId)?.name} 的产出送往 {state.stations.find((s) => s.id === wf.handoff?.toStationId)?.name}，{wf.handoff.method}</div>
              ) : <div className="hint">尚未配置交接。</div>}
              <div className="btn-row" style={{ marginTop: 8 }}>
                <button className="btn" disabled={wf.steps.length < 2} onClick={() => setHandoffOpen(true)}>编辑交接</button>
                {wf.handoff && <button className="btn linkish" onClick={() => save({ ...wf, handoff: null })}>清除</button>}
              </div>
            </>
          )}
        </aside>
      </div>

      {picker && (
        <Modal title="选择工站操作" onClose={() => setPicker(false)} wide>
          <input className="field full" placeholder="搜索工站操作名称" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="btn-row" style={{ margin: '12px 0' }}>
            {['全部', ...connected.map((s) => s.id)].map((sid) => (
              <button key={sid} className={`btn ${stationFilter === sid ? 'primary' : ''}`} onClick={() => setStationFilter(sid)}>{sid === '全部' ? sid : state.stations.find((s) => s.id === sid)?.name}</button>
            ))}
          </div>
          {!ops.length && <p className="muted">没有已发布的工站操作。</p>}
          {ops.map((op) => (
            <div key={op.id} className="card row-between" style={{ marginBottom: 10 }}>
              <div>
                <b>{state.stations.find((s) => s.id === op.stationId)?.name} · {op.def.name}</b>
                <div className="muted">{op.def.description}</div>
                <div className="pills"><span className="pill green">已发布</span><span className="pill">修订 {op.revision}</span><span className="hint">{op.def.inputs.length} 项输入 · {op.def.outputs.length} 项输出</span></div>
              </div>
              <button className="btn" aria-label={`添加${op.def.name}`} onClick={() => addStep(op.id)}>+</button>
            </div>
          ))}
        </Modal>
      )}
      {handoffOpen && <HandoffModal wf={wf} onClose={() => setHandoffOpen(false)} onSave={(handoff) => { save({ ...wf, handoff }); setHandoffOpen(false) }} />}
    </div>
  )
}

function HandoffModal({ wf, onClose, onSave }: { wf: Workflow; onClose: () => void; onSave: (h: Workflow['handoff']) => void }) {
  const { state } = useStore()
  const [from, setFrom] = useState(wf.steps.slice(0, -1).find((s) => s.id === wf.handoff?.fromStepId)?.id ?? wf.steps[0].id)
  const i = wf.steps.findIndex((s) => s.id === from)
  const to = wf.steps[i + 1]
  const station = state.stations.find((s) => s.id === to.stationId)
  const templates = state.templates.filter((t) => t.stationId === to.stationId)
  const [target, setTarget] = useState(wf.handoff?.targetMaterial || '')
  const [method, setMethod] = useState(wf.handoff?.method || '人工交接')
  const chosen = templates.find((t) => t.id === target)?.id ?? templates[0]?.id ?? ''
  return (
    <Modal title="交接设置" onClose={onClose} wide>
      <div className="section-title">来源与去向</div>
      <div className="grid2">
        <label className="field-block"><span className="lbl">来源步骤</span>
          <select className="field full" value={from} onChange={(e) => setFrom(e.target.value)}>
            {wf.steps.slice(0, -1).map((s, n) => <option key={s.id} value={s.id}>{n + 1}. {s.name}</option>)}
          </select>
        </label>
        <div className="field-block"><span className="lbl">收货工站</span><b>{station?.name}</b><div className="hint">由下一步骤决定</div></div>
      </div>
      <div className="section-title" style={{ marginTop: 16 }}>目标物料对应</div>
      <div className="row-between">
        <span>sample</span>
        <select className="field" value={chosen} onChange={(e) => setTarget(e.target.value)}>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      <div className="section-title" style={{ marginTop: 16 }}>搬运方式</div>
      <select className="field full" value={method} onChange={(e) => setMethod(e.target.value as '人工交接' | '设备搬运')}>
        <option>人工交接</option>
        <option>设备搬运</option>
      </select>
      <p className="hint">收货工站交接策略：{station?.config.handoffPolicy}{method === '设备搬运' ? ` · 转运路由：${station?.config.transportRoute}` : ''}</p>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>取消</button>
        <button className="btn primary" onClick={() => onSave({ fromStepId: from, toStationId: to.stationId, material: 'sample', targetMaterial: chosen, method })}>保存交接设置</button>
      </div>
    </Modal>
  )
}
