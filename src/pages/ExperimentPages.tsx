import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { shortId } from '../lib'
import { advanceHandoff, cancelExperiment, experimentFields, experimentPreflight, submitExperiment } from '../runtime'
import { useStore, nowText, uid } from '../store'
import type { Experiment, ExperimentTask, Workflow } from '../types'
import { Checks, FieldInput, Line, ReasonModal, StatusPill } from '../ui'

const defaults = (wf?: Workflow) => Object.fromEntries(experimentFields(wf).map((f) => [f.inputKey, f.defaultValue ?? '']))
const newTask = (wf: Workflow | undefined, n: number): ExperimentTask => ({ id: uid('task'), name: `样品 ${n}`, note: '', inputs: defaults(wf) })

export function ExperimentWizardPage() {
  const { id } = useParams()
  const { state, setState } = useStore()
  const nav = useNavigate()
  const exp = state.experiments.find((e) => e.id === id)
  const published = state.workflows.filter((w) => w.status === '已发布')
  if (!exp) return <div className="page">未找到实验</div>
  if (exp.status !== '草稿') return <Navigate to={`/experiments/${exp.id}`} replace />

  const update = (patch: Partial<Experiment>) => setState((s) => ({
    ...s, experiments: s.experiments.map((e) => (e.id === exp.id ? { ...e, ...patch, updatedAt: nowText() } : e)),
  }))
  const step = exp.wizardStep
  const wf = state.workflows.find((w) => w.id === exp.workflowId)
  const fields = experimentFields(wf)
  const check = step >= 3 ? experimentPreflight(state, exp) : null
  const patchTask = (tid: string, p: Partial<ExperimentTask>) => update({ tasks: exp.tasks.map((t) => (t.id === tid ? { ...t, ...p } : t)) })
  const ownerOf = (key: string) => wf?.steps.find((s) => s.inputs.some((i) => `${s.id}.${i.key}` === key || i.key === key))?.stationId

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="crumb"><Link to="/experiments">实验</Link> / 实验详情</div>
          <h1 style={{ fontSize: 24 }}>{exp.name} <StatusPill status={exp.status} /></h1>
          <div className="sub">最近更新 {exp.updatedAt}</div>
        </div>
        <button className="btn" onClick={() => nav('/experiments')}>返回列表</button>
      </div>
      <div className="steps">
        {['实验信息', '实验流程与任务', '运行前检查', '提交'].map((label, i) => {
          const n = i + 1
          return (
            <div key={label} style={{ display: 'flex', alignItems: 'center' }}>
              <div className={`s ${step > n ? 'done' : ''} ${step === n ? 'cur' : ''}`}><span className="n">{step > n ? '✓' : n}</span>{label}</div>
              {n < 4 && <span className="line" />}
            </div>
          )
        })}
      </div>

      {step === 1 && (
        <div className="panel">
          <label className="lbl"><span className="req">*</span>实验名称</label>
          <input className="field full" value={exp.name} onChange={(e) => update({ name: e.target.value })} />
          <label className="lbl" style={{ marginTop: 12 }}>实验目的</label>
          <textarea className="field full" style={{ minHeight: 80 }} value={exp.purpose} onChange={(e) => update({ purpose: e.target.value })} />
          <div className="footer-actions">
            <button className="btn primary" disabled={!exp.name.trim()} onClick={() => update({ wizardStep: 2 })}>下一步</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="panel">
          <label className="lbl">实验流程</label>
          <select className="field full" value={published.some((w) => w.id === exp.workflowId) ? exp.workflowId : ''} onChange={(e) => {
            const next = published.find((w) => w.id === e.target.value)
            update({ workflowId: e.target.value, tasks: exp.tasks.length ? exp.tasks.map((t) => ({ ...t, inputs: { ...defaults(next), ...Object.fromEntries(Object.entries(t.inputs).filter(([k]) => experimentFields(next).some((f) => f.inputKey === k))) } })) : [newTask(next, 1)] })
          }}>
            <option value="">请选择已发布的实验流程</option>
            {published.map((w) => <option key={w.id} value={w.id}>{w.name}（修订 {w.revision}）</option>)}
          </select>
          {wf?.status !== '已发布' && exp.workflowId && <div className="err">原实验流程当前不是已发布状态，请重新选择。</div>}
          {wf && <div className="hint">{wf.steps.map((s) => `${state.stations.find((x) => x.id === s.stationId)?.name}·${s.name}`).join(' → ')}</div>}
          <div className="row-between" style={{ marginTop: 18 }}>
            <div><b>实验任务</b><div className="muted">输入项由所选实验流程决定。</div></div>
            <button className="btn" disabled={!wf} onClick={() => update({ tasks: [...exp.tasks, newTask(wf, exp.tasks.length + 1)] })}>+ 添加任务</button>
          </div>
          {wf && exp.tasks.map((task, idx) => (
            <div key={task.id} className="panel" style={{ marginTop: 12 }}>
              <div className="row-between">
                <b>任务 {idx + 1} {task.name}</b>
                <div className="btn-row">
                  <button className="btn linkish" onClick={() => update({ tasks: [...exp.tasks, { ...structuredClone(task), id: uid('task'), name: `${task.name} 副本` }] })}>复制</button>
                  <button className="btn linkish" onClick={() => update({ tasks: exp.tasks.filter((t) => t.id !== task.id) })}>移除</button>
                </div>
              </div>
              <div className="grid2" style={{ marginTop: 12 }}>
                <label className="field-block"><span className="lbl">任务名称</span><input className="field full" value={task.name} onChange={(e) => patchTask(task.id, { name: e.target.value })} /></label>
                <label className="field-block"><span className="lbl">运行说明</span><input className="field full" value={task.note} onChange={(e) => patchTask(task.id, { note: e.target.value })} /></label>
              </div>
              <div className="row-between" style={{ margin: '14px 0 8px' }}>
                <b>输入</b>
                <button className="btn linkish" onClick={() => patchTask(task.id, { inputs: defaults(wf) })}>恢复默认值</button>
              </div>
              {!fields.length && <p className="muted">这条实验流程不需要在创建实验时填写输入。</p>}
              <div className="grid2">
                {fields.map((f) => (
                  <FieldInput key={f.inputKey} spec={{ ...f, description: f.stepName }} value={task.inputs[f.inputKey] ?? f.defaultValue ?? ''}
                    materials={state.materials.filter((m) => m.stationId === ownerOf(f.inputKey))}
                    onChange={(v) => patchTask(task.id, { inputs: { ...task.inputs, [f.inputKey]: v } })} />
                ))}
              </div>
            </div>
          ))}
          <div className="footer-actions">
            <button className="btn" onClick={() => update({ wizardStep: 1 })}>上一步</button>
            <button className="btn primary" disabled={wf?.status !== '已发布' || exp.tasks.length === 0} onClick={() => update({ wizardStep: 3, preflightAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }) })}>下一步</button>
          </div>
        </div>
      )}

      {step === 3 && check && (
        <div className="panel">
          <div className="row-between">
            <div className="pills"><b>运行前检查</b><StatusPill status={check.status} /></div>
            <button className="btn" onClick={() => update({ preflightAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }) })}>重新检查</button>
          </div>
          <Checks result={check} />
          <div className="hint">检查时间 {exp.preflightAt}。检查不占用资源，提交时会再次检查。</div>
          <div className="footer-actions">
            <button className="btn" onClick={() => update({ wizardStep: 2 })}>上一步</button>
            <button className="btn primary" disabled={check.status !== '可运行'} onClick={() => update({ wizardStep: 4 })}>下一步</button>
          </div>
        </div>
      )}

      {step === 4 && check && (
        <div className="panel">
          <b>提交确认</b>
          <p>实验流程：{wf?.name}（修订 {wf?.revision}）</p>
          <p>任务数：{exp.tasks.length}</p>
          {exp.tasks.map((t) => <div key={t.id} className="muted">{t.name}{t.note ? ` · ${t.note}` : ''}</div>)}
          {check.status !== '可运行' && <><div className="err">条件已变化，当前不能提交。</div><Checks result={{ ...check, checks: check.checks.filter((c) => c.status !== '通过') }} /></>}
          <div className="footer-actions">
            <button className="btn" onClick={() => update({ wizardStep: 3 })}>上一步</button>
            <button className="btn primary" disabled={check.status !== '可运行'} onClick={() => { setState((s) => submitExperiment(s, exp.id)); nav(`/experiments/${exp.id}`) }}>提交实验</button>
          </div>
        </div>
      )}
    </div>
  )
}

export function ExperimentDetailPage() {
  const { id } = useParams()
  return <ExperimentDetail key={id} />
}

function ExperimentDetail() {
  const { id } = useParams()
  const { state, setState } = useStore()
  const nav = useNavigate()
  const exp = state.experiments.find((e) => e.id === id)
  const [taskId, setTaskId] = useState('')
  const [openStep, setOpenStep] = useState<string | null>(exp?.runs.find((r) => r.status === '等待')?.stepId || exp?.runs[0]?.stepId || null)
  const [note, setNote] = useState('')
  const [linkTask, setLinkTask] = useState('')
  const [cancelOpen, setCancelOpen] = useState(false)
  if (!exp) return <div className="page">未找到实验</div>
  if (exp.status === '草稿') return <Navigate to={`/experiments/${exp.id}/wizard`} replace />

  const task = exp.tasks.find((t) => t.id === taskId) ?? exp.tasks[0]
  const runs = exp.runs.filter((r) => r.taskId === task?.id)
  const h = exp.handoff
  const taskStatus = (tid: string) => {
    const rs = exp.runs.filter((r) => r.taskId === tid)
    if (rs.some((r) => r.status === '失败')) return '失败'
    if (rs.length && rs.every((r) => r.status === '已完成')) return '成功'
    return exp.status
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="crumb"><Link to="/experiments">实验</Link> / 实验详情</div>
          <h1 style={{ fontSize: 24 }}>{exp.name} <StatusPill status={exp.status} /></h1>
          <div className="sub">最近更新 {exp.updatedAt}{exp.snapshot ? ` · ${exp.snapshot.name}（修订 ${exp.snapshot.revision}）` : ''}</div>
        </div>
        <div className="btn-row">
          <button className="btn" onClick={() => {
            const nid = uid('exp')
            setState((s) => ({ ...s, experiments: [{ ...structuredClone(exp), id: nid, name: `${exp.name} 副本`, status: '草稿', wizardStep: 1, updatedAt: nowText(), createdBy: s.session || '', snapshot: null, cancelReason: '', preflightAt: '', runs: [], results: [], notes: [], handoff: null }, ...s.experiments] }))
            nav(`/experiments/${nid}/wizard`)
          }}>复制实验</button>
          {(exp.status === '运行' || exp.status === '等待') && <button className="btn danger-outline" onClick={() => setCancelOpen(true)}>取消实验</button>}
        </div>
      </div>
      {exp.cancelReason && <div className="banner">取消原因：{exp.cancelReason}</div>}
      <div className="split">
        <div>
          {h && h.status !== '已签收' && (exp.status === '等待' || exp.status === '运行') && <>
            <b>待处理：物料交接</b>
            <div className="handoff-bar">
              <div>
                {h.from} → {h.to}　{h.sample}
                <span className="pill orange" style={{ marginLeft: 8 }}>{h.status}</span>
                <span className="muted"> {h.method} · 已签收 {h.received}/{h.total} 件</span>
              </div>
              <button className="btn primary" onClick={() => setState((s) => advanceHandoff(s, exp.id))}>{h.status === '等待领搬运' ? '开始搬运' : '确认签收'}</button>
            </div>
          </>}

          {exp.status === '成功' && <>
            <div className="row-between"><h3>实验结果</h3><span className="muted">{exp.results.length} 个成功的任务</span></div>
            {exp.results.map((block) => (
              <div className="panel" key={block.taskId} style={{ marginBottom: 16 }}>
                <b>{exp.tasks.find((x) => x.id === block.taskId)?.name}</b> <StatusPill status="成功" />
                {block.steps.map((st, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '180px 1fr', gap: 8, marginTop: 12 }}>
                    <div><b>{st.name}</b><div className="muted">{st.stationName}</div></div>
                    <div>{st.outputs.map((o) => <Line key={o.label} k={o.label} v={o.value} />)}</div>
                  </div>
                ))}
              </div>
            ))}
          </>}

          <h3>实验运行情况</h3>
          {exp.tasks.length > 1 && <div className="tabs" style={{ marginBottom: 12 }}>{exp.tasks.map((t) => <button key={t.id} className={t.id === task?.id ? 'on' : ''} onClick={() => setTaskId(t.id)}>{t.name}</button>)}</div>}
          <div><b>{task?.name}</b> {task && <StatusPill status={taskStatus(task.id)} />}</div>
          <div className="muted">{task?.note}</div>
          {runs.map((r) => {
            const st = state.stationTasks.find((t) => t.id === r.stationTaskId)
            const current = st?.jobs.find((j) => ['运行中', '失败', '待核对'].includes(j.status))
            return (
              <div key={r.stepId} className={`run-step ${openStep === r.stepId ? 'open' : ''}`}>
                <button className="btn linkish" style={{ width: '100%', textAlign: 'left', color: 'inherit' }} onClick={() => setOpenStep(openStep === r.stepId ? null : r.stepId)}>
                  <div className="row-between">
                    <div><b>{r.name}</b><div className="muted">{r.stationName} · 第 {r.index} 步{r.duration ? ` · ${r.duration}` : ''}</div></div>
                    <StatusPill status={r.status} />
                  </div>
                </button>
                {openStep === r.stepId && (
                  <div style={{ marginTop: 12 }}>
                    <div className="grid2">
                      <div><b>输入</b>{r.inputs.length ? r.inputs.map((i) => <Line key={i.label} k={i.label} v={i.value} />) : <div className="muted">{st ? '无输入' : '尚未分发'}</div>}</div>
                      <div><b>输出</b>{r.outputs.length ? r.outputs.map((o) => <Line key={o.label} k={o.label} v={o.value} />) : <div className="muted">{r.status === '已完成' ? '无输出' : '尚未产出'}</div>}</div>
                    </div>
                    {r.status !== '已完成' && (
                      <div className="empty-run">
                        {current ? <span className={current.error ? 'err' : ''}>当前作业：{current.title}{current.error ? ` · ${current.error}` : st?.control === 'manual' ? ' · 等待人工处理' : ''}</span>
                          : st ? `工站任务${st.status}` : r.status === '等待' ? '等待交接或工站恢复连接' : '等待前一步完成'}
                      </div>
                    )}
                    {r.stationTaskId && (
                      <div className="row-between" style={{ marginTop: 12 }}>
                        <span className="muted">工站任务 {shortId(r.stationTaskId)}</span>
                        <span>
                          {st && <Link to={`/console/${r.stationId}/tasks/${r.stationTaskId}`}>到工站查看</Link>}
                          {st?.recorded && r.status === '已完成' && <> · <Link to={`/console/${r.stationId}/materials?replay=${r.stationTaskId}`}>三维回放</Link></>}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <aside className="panel note-box">
          <div className="row-between"><b>实验记录</b><span className="muted">共 {exp.notes.length} 条</span></div>
          <textarea className="field" style={{ marginTop: 10 }} placeholder="记录观察、判断或过程说明，例如某一步的结果和现象" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="note-actions">
            <div className="row">
              <select className="field" style={{ flex: 1 }} value={linkTask} onChange={(e) => setLinkTask(e.target.value)}>
                <option value="">不关联任务</option>
                {exp.tasks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <button className="btn primary" onClick={() => {
              if (!note.trim()) return
              setState((s) => ({ ...s, experiments: s.experiments.map((e) => e.id === exp.id ? { ...e, notes: [{ id: uid('note'), author: s.session || '', time: nowText().slice(0, 16), content: note.trim(), taskId: linkTask }, ...e.notes] } : e) }))
              setNote('')
            }}>保存记录</button>
          </div>
          {exp.notes.length === 0 && <p className="muted">还没有实验记录。</p>}
          {exp.notes.map((n) => <div className="note-item" key={n.id}><div className="muted">{n.author}　{n.time}</div><div>{n.content}</div></div>)}
        </aside>
      </div>
      {cancelOpen && <ReasonModal title="取消实验" text="已被工站领取的步骤会继续完成，取消只阻止尚未分发的步骤。" confirmText="确认取消" onClose={() => setCancelOpen(false)} onConfirm={(r) => setState((s) => cancelExperiment(s, exp.id, r))} />}
    </div>
  )
}
