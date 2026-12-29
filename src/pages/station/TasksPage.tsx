import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { conditionText, defaultInputs, isPublished, runModeLabel, shortId, validateField } from '../../lib'
import {
  cancelTask, createTask, decide, executableNodes, inputKVs, isActive, nextStep, pauseTask, preflight,
  recover, releaseLocks, resumeTask, simulateFault, simulateTimeout, toStepMode, type Preflight,
} from '../../runtime'
import { useStation } from '../../station'
import type { Job, RunMode, StationTask } from '../../types'
import { Checks, FieldInput, Line, Modal, ReasonModal, StatusPill } from '../../ui'

const controlLabel: Record<StationTask['control'], string> = {
  '': '', paused: '已暂停', error_waiting: '等待处理', manual: '等待处理', step_waiting: '等待单步',
}

export function NewTaskModal({ mode: initialMode, opId, onClose }: { mode: RunMode; opId?: string; onClose: () => void }) {
  const { state, setState, station, base, operations, materials } = useStation()
  const nav = useNavigate()
  const list = operations.filter((o) => isPublished(o) || station.config.capabilities.can_view_drafts)
  const first = list.find((o) => o.id === opId) ?? list[0]
  const [mode, setMode] = useState(initialMode)
  const [id, setId] = useState(first?.id ?? '')
  const [inputs, setInputs] = useState<Record<string, string>>(first ? defaultInputs(first.def.inputs) : {})
  const [priority, setPriority] = useState<'normal' | 'high'>('normal')
  const [description, setDescription] = useState('')
  const [target, setTarget] = useState('')
  const [checked, setChecked] = useState(false)
  const op = list.find((o) => o.id === id)
  const nodes = op ? executableNodes(state, op.def) : []
  const node = target || nodes[0]?.uuid || ''
  const result: Preflight | null = checked && op ? preflight(state, op, inputs, op.def, mode) : null
  const change = (fn: () => void) => { fn(); setChecked(false) }

  return (
    <Modal title="新建任务" onClose={onClose} wide>
      {!op ? <p className="muted">没有可运行的工作流。</p> : (
        <>
          <div className="grid2">
            <label className="field-block"><span className="lbl">工作流</span>
              <select className="field full" value={id} onChange={(e) => change(() => {
                const next = list.find((o) => o.id === e.target.value)!
                setId(next.id); setInputs(defaultInputs(next.def.inputs)); setTarget('')
              })}>
                {list.map((o) => <option key={o.id} value={o.id}>{o.def.name}（修订 {o.revision}{isPublished(o) ? '' : '，未发布'}）</option>)}
              </select>
            </label>
            <label className="field-block"><span className="lbl">运行方式</span>
              <select className="field full" value={mode} onChange={(e) => change(() => setMode(e.target.value as RunMode))}>
                {(['normal', 'step', 'single_node'] as RunMode[]).map((m) => <option key={m} value={m} disabled={m !== 'normal' && !station.config.capabilities.can_debug}>{runModeLabel[m]}</option>)}
              </select>
            </label>
            <label className="field-block"><span className="lbl">优先级</span>
              <select className="field full" value={priority} onChange={(e) => setPriority(e.target.value as 'normal' | 'high')}>
                <option value="normal">普通</option>
                <option value="high">高</option>
              </select>
              <span className="hint">本工站按提交顺序串行执行，优先级不改变顺序。</span>
            </label>
            <label className="field-block"><span className="lbl">说明</span>
              <input className="field full" value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
          </div>
          {mode === 'single_node' && (
            <label className="field-block" style={{ marginTop: 12 }}><span className="lbl">目标节点</span>
              <select className="field full" value={node} onChange={(e) => setTarget(e.target.value)}>
                {nodes.map((n, i) => <option key={`${n.uuid}${i}`} value={n.uuid}>{n.title}</option>)}
              </select>
            </label>
          )}
          <div className="section-title" style={{ marginTop: 16 }}>输入</div>
          <div className="grid2">
            {op.def.inputs.map((f) => (
              <FieldInput key={f.key} spec={f} value={inputs[f.key] ?? ''} materials={materials} onChange={(v) => change(() => setInputs((p) => ({ ...p, [f.key]: v })))} />
            ))}
          </div>
          {result && (
            <div style={{ marginTop: 16 }}>
              <div className="row-between"><b>运行前检查</b><StatusPill status={result.status} /></div>
              <Checks result={result} />
            </div>
          )}
          <div className="modal-actions">
            <button className="btn" onClick={onClose}>返回</button>
            <button className="btn" onClick={() => setChecked(true)}>运行前检查</button>
            <button className="btn primary" disabled={result?.status !== '可运行'} onClick={() => {
              const task = createTask(state, { op, inputs, runMode: mode, priority, description, target: node })
              setState((s) => ({ ...s, stationTasks: [...s.stationTasks, task] }))
              onClose()
              nav(`${base}/tasks/${task.id}`)
            }}>提交任务</button>
          </div>
        </>
      )}
    </Modal>
  )
}

export function StationTasksPage() {
  const { base, tasks } = useStation()
  const [tab, setTab] = useState('全部')
  const [view, setView] = useState<'list' | 'matrix'>('list')
  const rows = [...tasks].reverse().filter((t) => tab === '全部' || (tab === '进行中' ? isActive(t) : !isActive(t)))
  return (
    <div className="reagent-page"><div className="reagent-card console-card">
      <div className="page-head">
        <h1>任务</h1>
        <div className="seg">
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>列表</button>
          <button className={view === 'matrix' ? 'on' : ''} onClick={() => setView('matrix')}>任务矩阵</button>
        </div>
      </div>
      <div className="tabs" style={{ marginBottom: 16 }}>
        {['全部', '进行中', '已结束'].map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {!rows.length && <p className="muted">没有任务。</p>}
      {rows.length > 0 && view === 'list' && (
        <div className="table-wrap"><table className="data">
          <thead><tr><th>任务</th><th>状态</th><th>进度</th><th>方式</th><th>来源</th><th>创建时间</th></tr></thead>
          <tbody>{rows.map((t) => {
            const done = t.jobs.filter((j) => ['成功', '已跳过'].includes(j.status)).length
            return (
              <tr key={t.id}>
                <td><Link to={`${base}/tasks/${t.id}`}>{t.name}</Link><div className="muted">{shortId(t.id)} · 修订 {t.revision}{t.description ? ` · ${t.description}` : ''}</div></td>
                <td><div className="pills"><StatusPill status={t.status} />{t.control && <StatusPill status={controlLabel[t.control]} />}</div></td>
                <td><div className="bar"><i style={{ width: `${(done / Math.max(1, t.jobs.length)) * 100}%` }} /></div><span className="muted">{done}/{t.jobs.length}</span></td>
                <td>{runModeLabel[t.runMode]}<div className="muted">{t.runtimeMode}</div></td>
                <td>{t.experimentId ? <Link to={`/experiments/${t.experimentId}`}>实验中心</Link> : t.operationId ? '本工站' : '单动作'}</td>
                <td>{t.createdAt}<div className="muted">{t.duration}</div></td>
              </tr>
            )
          })}</tbody>
        </table></div>
      )}
      {view === 'matrix' && rows.map((t) => (
        <div key={t.id} className="matrix-row">
          <Link to={`${base}/tasks/${t.id}`}>{t.name}<div className="muted">{shortId(t.id)}</div></Link>
          <div className="matrix">
            {t.jobs.map((j, i) => <span key={j.id + i} className={`cell c-${j.status}`} title={`${j.title}：${j.status}${j.blockReason || j.error ? `（${j.error || j.blockReason}）` : ''}`}>{i + 1}</span>)}
          </div>
          <StatusPill status={t.status} />
        </div>
      ))}
    </div></div>
  )
}

export function StationTaskPage() {
  const { id } = useParams()
  return <StationTaskDetail key={id} />
}

function StationTaskDetail() {
  const { id } = useParams()
  const { state, setState, base, station, tasks, devices, materials } = useStation()
  const t = tasks.find((x) => x.id === id)
  const [open, setOpen] = useState('')
  const [dialog, setDialog] = useState<null | 'retry' | 'skip' | 'abort' | 'settle' | 'resolve' | 'unlock' | 'cancel'>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [trace, setTrace] = useState(false)
  if (!t) return <div className="page">未找到任务。<Link to={`${base}/tasks`}>返回任务列表</Link></div>

  const active = isActive(t)
  const manual = t.jobs.find((j) => j.manual === 'pending' && j.status === '运行中')
  const failed = t.control === 'error_waiting' ? t.jobs.find((j) => j.status === '失败' || j.status === '待核对') : undefined
  const blocked = t.jobs.find((j) => j.status === '未开始' && j.blockReason && active)
  const ahead = tasks.filter((x) => x.id !== t.id && isActive(x) && (x.status !== '排队中' || tasks.indexOf(x) < tasks.indexOf(t)))
  const others = tasks.some((x) => x.id !== t.id && isActive(x))
  const canDebug = station.config.capabilities.can_debug
  const deviceName = (j: Job) => devices.find((d) => d.id === j.deviceId)?.name ?? (j.node.deviceType ? '运行时分配' : j.kind === 'action' ? '—' : '系统服务')
  const formErrors = manual?.node.form?.map((f) => validateField(f, answers[f.key])).filter(Boolean) ?? []

  const dialogs = {
    retry: ['重试作业', '确认设备已恢复安全状态后，重新执行这个作业。'],
    skip: ['跳过作业', '跳过后任务会继续执行后续作业，后续作业可能读不到本步结果。'],
    abort: ['终止任务', '任务将以失败结束，已发生的物料变化不会回滚。'],
    settle: ['物料转移结算', '仅在现场确认物料已经到达目标库位时使用，库存会更新到目标库位。'],
    resolve: ['处置未知结果', '核对现场后取消这个结果未知的作业，并结束任务。'],
    unlock: ['强制释放执行锁', '这只释放逻辑占用，不会停止设备。'],
    cancel: ['取消任务', '正在执行的设备动作会自然结束，后续作业不再派发。'],
  }

  return (
    <div className="reagent-page"><div className="reagent-card console-card">
      <div className="crumb"><Link to={`${base}/tasks`}>任务</Link> / {shortId(t.id)}</div>
      <div className="page-head">
        <div>
          <h1 className="pills">{t.name} <StatusPill status={t.status} />{t.control && <StatusPill status={controlLabel[t.control]} />}</h1>
          <div className="sub">{t.id}</div>
        </div>
        <div className="btn-row">
          {active && t.status === '运行中' && !t.control && t.runMode === 'normal' && <button className="btn" onClick={() => setState((s) => pauseTask(s, t.id))}>暂停</button>}
          {t.control === 'paused' && <button className="btn primary" onClick={() => setState((s) => resumeTask(s, t.id))}>继续</button>}
          {active && t.runMode === 'step' && t.control === 'step_waiting' && <>
            <button className="btn primary" disabled={t.allowedSteps > 0} onClick={() => setState((s) => nextStep(s, t.id))}>下一步</button>
            <button className="btn" onClick={() => setState((s) => resumeTask(s, t.id))}>恢复自动</button>
          </>}
          {canDebug && t.status === '运行中' && t.runMode === 'normal' && (!t.control || t.control === 'paused') &&
            <button className="btn" disabled={others} title={others ? '存在其他活动任务' : ''} onClick={() => setState((s) => toStepMode(s, t.id))}>切换为单步</button>}
          {active && t.status !== '取消中' && <button className="btn danger-outline" onClick={() => setDialog('cancel')}>取消任务</button>}
        </div>
      </div>

      {t.status === '排队中' && ahead.length > 0 && <div className="banner">排队中，前面还有 {ahead.length} 个任务。<Link to={`${base}/tasks/${ahead[0].id}`}>查看当前任务</Link></div>}
      {blocked && <div className="banner warn">「{blocked.title}」正在等待：{blocked.blockReason}</div>}
      {t.runtimeMode === 'dry-run' && <div className="banner">本任务在 dry-run 下运行，设备动作为模拟回执，不会改写库存。</div>}

      {manual && (
        <div className="panel attention">
          <div className="row-between"><b>{manual.kind === 'human' ? '需要填写' : '需要人工确认'}：{manual.title}</b><span className="muted">超时 {Math.round((manual.node.confirmTimeout ?? 3600) / 60)} 分钟后{manual.kind === 'human' ? '该步失败' : '取消任务'}</span></div>
          {manual.node.io && (
            <p>
              {manual.node.io.mode === 'refill' && `请现场补充 ${manual.node.io.quantity} ${manual.node.io.unit}。`}
              {manual.node.io.mode === 'load' && `请装入一件${state.templates.find((x) => x.id === manual.node.io!.template)?.name}。`}
              {manual.node.io.mode === 'unload' && '请取走该物料，系统会连同内容物移除记录。'}
              位置：{state.stacks.find((x) => x.id === manual.node.io!.mount)?.name} / {manual.node.io.site}。确认前库存保持不变。
            </p>
          )}
          {manual.kind === 'action' && <p>{deviceName(manual)} 即将执行该动作，请核对现场物料和安全状态。</p>}
          {manual.node.form && (
            <div className="grid2" style={{ marginTop: 12 }}>
              {manual.node.form.map((f) => <FieldInput key={f.key} spec={f} value={answers[f.key] ?? ''} onChange={(v) => setAnswers((a) => ({ ...a, [f.key]: v }))} />)}
            </div>
          )}
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn primary" disabled={formErrors.length > 0} onClick={() => { setState((s) => decide(s, t.id, true, answers)); setAnswers({}) }}>{manual.kind === 'human' ? '提交' : '批准'}</button>
            <button className="btn danger-outline" onClick={() => setState((s) => decide(s, t.id, false))}>拒绝并取消任务</button>
          </div>
        </div>
      )}

      {failed && (
        <div className="panel attention bad">
          <b>{failed.status === '待核对' ? '结果待核对' : '作业失败'}：{failed.title}</b>
          <p>{failed.error}</p>
          <div className="btn-row">
            {failed.status === '待核对' ? <>
              {failed.node.transfer && <button className="btn primary" onClick={() => setDialog('settle')}>已到目标位置，结算</button>}
              <button className="btn danger-outline" onClick={() => setDialog('resolve')}>取消该作业</button>
            </> : <>
              <button className="btn primary" onClick={() => setDialog('retry')}>重试</button>
              <button className="btn" onClick={() => setDialog('skip')}>跳过</button>
              <button className="btn danger-outline" onClick={() => setDialog('abort')}>终止</button>
            </>}
          </div>
        </div>
      )}

      {t.locks.length > 0 && (
        <div className="panel attention">
          <div className="row-between"><span>仍持有执行锁：{t.locks.map((l) => devices.find((d) => d.id === l)?.name).join('、')}</span><button className="btn danger-outline" onClick={() => setDialog('unlock')}>强制释放</button></div>
        </div>
      )}

      <div className="split">
        <div>
          <h3>执行明细</h3>
          <div className="hint" style={{ marginBottom: 10 }}>显示创建任务时冻结的执行图（修订 {t.revision}）。</div>
          {t.jobs.map((j, i) => (
            <div key={j.id + i} className="job">
              <button className="job-head" onClick={() => setOpen(open === j.id ? '' : j.id)}>
                <span className="job-no">{i + 1}</span>
                <span className="grow">
                  {j.path.length > 0 && <span className="job-path">{j.path.join(' / ')}</span>}
                  <b>{j.title}</b>
                  <span className="muted"> · {deviceName(j)} · {j.action}</span>
                  {(j.error || j.blockReason) && <span className={j.error ? 'err block' : 'hint block'}>{j.error || j.blockReason}</span>}
                </span>
                <StatusPill status={j.manual === 'pending' && j.status === '运行中' ? '等待处理' : j.status} />
              </button>
              {open === j.id && (
                <div className="job-body">
                  <Line k="作业 UUID" v={j.id} />
                  <Line k="节点 UUID" v={j.nodeUuid} />
                  {j.gate && <Line k="分支条件" v={`${j.gate.negate ? '不满足 ' : ''}${conditionText(j.gate)}`} />}
                  {j.iteration && <Line k="循环退出条件" v={`${conditionText(j.iteration.until)}（最多 ${j.iteration.max} 轮）`} />}
                  {Object.entries(j.params).map(([k, v]) => <Line key={k} k={`参数 ${k}`} v={materials.find((m) => m.id === v)?.name ?? v} />)}
                  {Object.entries(j.result).map(([k, v]) => <Line key={`r${k}`} k={`结果 ${k}`} v={materials.find((m) => m.id === v)?.name ?? v} />)}
                  <div className="hint">反馈：{j.feedback.join(' → ') || '无'}</div>
                </div>
              )}
            </div>
          ))}
        </div>
        <aside className="stack">
          <div className="panel">
            <Line k="运行方式" v={runModeLabel[t.runMode]} />
            <Line k="工站模式" v={t.runtimeMode} />
            <Line k="优先级" v={t.priority === 'high' ? '高' : '普通'} />
            <Line k="创建时间" v={t.createdAt} />
            <Line k="耗时" v={t.duration || '—'} />
            {t.description && <Line k="说明" v={t.description} />}
            {t.experimentId && <Line k="来源" v={<Link to={`/experiments/${t.experimentId}`}>查看实验</Link>} />}
            {t.operationId && state.operations.some((o) => o.id === t.operationId) && <Line k="工作流" v={<Link to={`${base}/workflows/${t.operationId}`}>查看当前定义</Link>} />}
            {t.recorded && !active && <Line k="录制" v={<Link to={`${base}/materials?replay=${t.id}`}>三维回放</Link>} />}
            <Line k="Trace" v={<button className="btn linkish" onClick={() => setTrace(true)}>{t.traceId.slice(0, 10)}</button>} />
          </div>
          <div className="panel">
            <b>输入</b>
            {inputKVs(t.def, t.inputs, state).map((x) => <Line key={x.key} k={x.label} v={x.value || '—'} />)}
            <b className="block" style={{ marginTop: 12 }}>输出</b>
            {t.status === '成功' && t.def.outputs.length ? t.def.outputs.map((o) => <Line key={o.key} k={<>{o.unit ? `${o.label} (${o.unit})` : o.label} {o.kind && o.kind !== '记录' && <span className="pill">{o.kind}</span>}</>} v={t.outputs[o.key]} />) : <div className="muted">尚未产出</div>}
            {t.reservations.length > 0 && <>
              <b className="block" style={{ marginTop: 12 }}>预留</b>
              {t.reservations.map((r) => { const st = state.stocks.find((x) => x.id === r.stockId); return <Line key={r.source} k={st?.name} v={`${r.amount} ${st?.unit}`} /> })}
            </>}
          </div>
          <div className="panel">
            <b>事件</b>
            {t.events.map((e, i) => <div key={i} className="event"><span className="muted">{e.time}</span><div>{e.text}</div></div>)}
          </div>
          {canDebug && station.config.twinMode === 'sim' && t.status === '运行中' && t.runMode !== 'step' && !t.control && (
            <div className="panel">
              <b>仿真演练</b>
              <div className="hint">在设备动作执行期间注入一次异常，用来演练处置流程。</div>
              <div className="btn-row" style={{ marginTop: 8 }}>
                <button className="btn" disabled={!t.jobs.some((j) => j.kind === 'action' && j.status === '运行中')} onClick={() => setState((s) => simulateFault(s, t.id, false))}>模拟失败</button>
                <button className="btn" disabled={!t.jobs.some((j) => j.kind === 'action' && j.status === '运行中')} onClick={() => setState((s) => simulateFault(s, t.id, true))}>模拟结果未知</button>
                <button className="btn" disabled={!t.jobs.some((j) => j.kind === 'action' && j.status === '运行中')} onClick={() => setState((s) => simulateTimeout(s, t.id))}>模拟超时</button>
              </div>
            </div>
          )}
        </aside>
      </div>

      {dialog && <ReasonModal title={dialogs[dialog][0]} text={dialogs[dialog][1]} confirmText="确认" extra={dialog === 'unlock' ? '已确认设备停止且现场安全' : undefined} onClose={() => setDialog(null)}
        onConfirm={(reason) => setState((s) => dialog === 'unlock' ? releaseLocks(s, t.id, reason) : dialog === 'cancel' ? cancelTask(s, t.id, reason) : recover(s, t.id, dialog, reason))} />}
      {trace && (
        <Modal title="Trace" onClose={() => setTrace(false)} wide>
          <div className="muted mono">{t.traceId}</div>
          {t.jobs.filter((j) => j.status !== '未开始').map((j, i, arr) => (
            <div key={j.id + i} className="trace-row"><span>{j.title}</span><div><i style={{ marginLeft: `${(i / arr.length) * 100}%`, width: `${100 / arr.length}%` }} className={`c-${j.status}`} /></div></div>
          ))}
          <div className="hint">演示环境用作业顺序生成链路视图。</div>
        </Modal>
      )}
    </div></div>
  )
}
