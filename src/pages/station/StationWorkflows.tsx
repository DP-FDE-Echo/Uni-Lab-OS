import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { calls, conditionText, fieldHint, fieldTypeLabel, isPublished, mapNodes, nowText, shortId, uuid } from '../../lib'
import { compile, newUuidNodes, publish } from '../../runtime'
import { useStation } from '../../station'
import type { AppState, FieldSpec, Operation, WorkflowDef, WorkflowNode } from '../../types'
import { Modal, StatusPill } from '../../ui'
import { NewTaskModal } from './TasksPage'

const compileLabel = { applied: '已生效', unapplied_graph: '待应用', draft_invalid: '编译错误' } as const
const kindLabel: Record<WorkflowNode['kind'], string> = {
  action: '设备动作', source: '物料来源', io: '上下料', human: '人工填写', inventory: '库存命令', call: '实验操作',
  group: '分组', parallel: '并行', if: '条件', loop: '循环', lock: '资源锁',
}

function pyType(f: FieldSpec) {
  const t = { string: 'str', integer: 'int', number: 'float', boolean: 'bool', enum: `Literal[${(f.options ?? []).map((o) => JSON.stringify(o)).join(', ')}]`, list: 'list[float]', dict: 'dict[str, JSONValue]', resource: 'ResourceSlot' }[f.type]
  return f.nullable ? `${t} | None` : t
}

function pythonSource(op: Operation, def: WorkflowDef, s: AppState) {
  const lines: string[] = [`@workflow(workflow_uuid="${op.uuid}", displayname="${def.name}", workflow_type="${def.kind}")`, `def ${op.file.split('/').pop()!.replace('.py', '')}(`]
  if (def.inputs.length) lines.push('    *,')
  for (const f of def.inputs) {
    const c = [`title="${f.label}"`, f.unit && `unit="${f.unit}"`, f.min !== undefined && `ge=${f.min}`, f.max !== undefined && `le=${f.max}`, f.minLength !== undefined && `min_length=${f.minLength}`, f.maxLength !== undefined && `max_length=${f.maxLength}`].filter(Boolean)
    const d = f.defaultValue === undefined ? (f.nullable ? ' = None' : '') : ` = ${f.type === 'string' || f.type === 'enum' ? JSON.stringify(f.defaultValue) : f.type === 'boolean' ? (f.defaultValue === 'true' ? 'True' : 'False') : f.defaultValue}`
    lines.push(`    ${f.key}: Annotated[${pyType(f)}, Field(${c.join(', ')})]${d},`)
  }
  lines.push('):')
  const emit = (nodes: WorkflowNode[], depth: number) => {
    const pad = '    '.repeat(depth)
    for (const n of nodes) {
      if (n.kind !== 'parallel' && n.kind !== 'lock') {
        lines.push(`${pad}# [${n.title}]: ${n.description || kindLabel[n.kind]}`)
        lines.push(`${pad}# unilab:node_uuid=${n.uuid}${n.disabled ? ' disabled=true' : ''}${n.confirmTimeout && n.kind === 'action' ? ` manual_confirmation_timeout_seconds=${n.confirmTimeout}` : ''}`)
      }
      const args = Object.entries(n.params ?? {}).map(([k, v]) => `${k}=${v.startsWith('$') ? v.slice(1) : v.startsWith('@') ? 'source_' + v.slice(1, 5) : JSON.stringify(v)}`).join(', ')
      const v = `r_${n.uuid.slice(0, 4)}`
      const stmt = {
        action: `${v} = ${n.device || n.deviceType}.${n.action}(${args})`,
        source: `source_${n.uuid.slice(0, 4)} = material_source(resource_template=${n.source?.template}, mount=resource_ref("${n.source?.mount}"), site="${n.source?.site}"${n.source?.replenish ? ', supports_replenishment=True' : ''})`,
        io: `${v} = material_io(mode="${n.io?.mode}", mount=resource_ref("${n.io?.mount}"), site="${n.io?.site}")`,
        human: `${v} = human.form(prompt="${n.title}", fields=[...], timeout_seconds=${n.confirmTimeout ?? 86400})`,
        inventory: `${v} = inventory.${n.service}(${args})`,
        call: `${v} = ${s.operations.find((o) => o.id === n.call)?.file.split('/').pop()?.replace('.py', '') ?? 'missing'}(${args})`,
        group: `with group(name="${n.title}"):`,
        parallel: 'with parallel():',
        if: `if ${n.condition ? conditionText(n.condition) : ''}:`,
        loop: `with repeat_until(max_iterations=${n.maxIterations}, carry={"iteration": 1}) as loop:`,
        lock: `with resources("${n.lock}"):`,
      }[n.kind]
      lines.push(pad + stmt)
      if (n.children) emit(n.children, depth + 1)
      if (n.kind === 'loop' && n.condition) lines.push(`${pad}    until(${conditionText(n.condition).replace('$', '')})`)
      if (n.elseChildren?.length) { lines.push(`${pad}else:`); emit(n.elseChildren, depth + 1) }
    }
  }
  emit(def.nodes, 1)
  return lines.join('\n')
}

export function StationWorkflowsPage() {
  const { state, setState, station, base, operations, devices, deviceTypes } = useStation()
  const nav = useNavigate()
  const cap = station.config.capabilities
  const [modal, setModal] = useState<null | 'create' | 'import' | 'ai'>(null)
  const list = operations.filter((o) => cap.can_view_drafts || isPublished(o))

  return (
    <div className="reagent-page"><div className="reagent-card console-card">
      <div className="page-head">
        <div><h1>工作流</h1><div className="sub">已发布的普通工作流会被实验中心作为工站操作选用。</div></div>
        <div className="btn-row">
          <button className="btn" disabled={!cap.can_edit_definitions} onClick={() => setModal('import')}>导入</button>
          <button className="btn" disabled={!cap.can_edit_definitions} onClick={() => setModal('ai')}>AI 起草</button>
          <button className="btn primary" disabled={!cap.can_edit_definitions} onClick={() => setModal('create')}>+ 新建工作流</button>
        </div>
      </div>
      <div className="table-wrap"><table className="data">
        <thead><tr><th>工作流</th><th>类型</th><th>修订</th><th>编译</th><th>发布</th><th>更新时间</th></tr></thead>
        <tbody>{list.map((o) => (
          <tr key={o.id}>
            <td><Link to={`${base}/workflows/${o.id}`}>{o.def.name}</Link> {o.def.tags.map((t) => <span key={t} className="pill">{t}</span>)}<div className="muted">{o.def.description}</div></td>
            <td>{o.def.kind === 'normal' ? '普通工作流' : '实验操作'}</td>
            <td>{o.revision}</td>
            <td><StatusPill status={compileLabel[o.compile]} /></td>
            <td><StatusPill status={isPublished(o) ? '已发布' : '未发布'} /></td>
            <td>{o.updatedAt}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {modal && <CreateWorkflow kind={modal} onClose={() => setModal(null)} onCreate={(def, file) => {
        const id = uuid()
        const dir = def.kind === 'normal' ? 'workflows' : 'experiment_operations'
        const op: Operation = { id, uuid: id, stationId: station.id, file: `${station.pkg.name}/${dir}/${file}.py`, revision: 1, def, draft: null, compile: 'applied', diagnostics: [], release: null, updatedAt: nowText() }
        const errors = compile(state, op, def)
        if (errors.length) return errors[0]
        if (operations.some((o) => o.file === op.file)) return '同名工作流文件已存在'
        setState((s) => ({ ...s, operations: [...s.operations, op] }))
        nav(`${base}/workflows/${id}`)
        return ''
      }} devices={devices} deviceTypes={deviceTypes} />}
    </div></div>
  )
}

function CreateWorkflow({ kind, onClose, onCreate, devices, deviceTypes }: {
  kind: 'create' | 'import' | 'ai'; onClose: () => void; onCreate: (d: WorkflowDef, f: string) => string
  devices: AppState['devices']; deviceTypes: AppState['deviceTypes']
}) {
  const [name, setName] = useState('')
  const [file, setFile] = useState('')
  const [type, setType] = useState<WorkflowDef['kind']>('normal')
  const [req, setReq] = useState('')
  const [draft, setDraft] = useState<WorkflowDef | null>(null)
  const [error, setError] = useState('')
  const usable = devices.filter((d) => d.online)
  const [picked, setPicked] = useState<string[]>([])
  const options = usable.flatMap((d) => deviceTypes.find((t) => t.id === d.typeId)!.actions.filter((a) => a.params.every((p) => p.defaultValue !== undefined)).map((a) => ({ key: `${d.id}.${a.key}`, d, a })))

  const build = (keys: string[], title: string): WorkflowDef => {
    const inputs: FieldSpec[] = []
    const nodes = keys.map((k) => {
      const o = options.find((x) => x.key === k)!
      for (const p of o.a.params) if (!inputs.some((i) => i.key === p.key)) inputs.push({ ...p })
      return { uuid: uuid(), kind: 'action' as const, title: `${o.d.name} · ${o.a.name}`, device: o.d.id, action: o.a.key, params: Object.fromEntries(o.a.params.map((p) => [p.key, `$${p.key}`])), confirmTimeout: o.a.alwaysConfirm ? 3600 : undefined }
    })
    return { name: title, description: req, tags: kind === 'ai' ? ['AI 草稿'] : [], kind: type, inputs, outputs: [], nodes }
  }

  const suggest = () => {
    const scored = options.map((o) => ({ o, score: [...o.a.name].filter((c) => req.includes(c)).length + (req.includes(o.a.name) ? 10 : 0) + (req.includes(o.d.name) ? 2 : 0) }))
      .filter((x) => x.score >= 2).sort((a, b) => b.score - a.score)
    const exact = scored.filter(({ o }) => req.includes(o.a.name))
    const order = (o: (typeof options)[number]) => req.indexOf(o.a.name)
    const seen = new Set<string>()
    const keys = (exact.length ? exact.sort((a, b) => order(a.o) - order(b.o)) : scored).filter(({ o }) => !seen.has(o.a.name) && seen.add(o.a.name)).slice(0, 4).map(({ o }) => o.key)
    if (!keys.length) { setError('没有找到与需求匹配的设备动作，请写明设备或动作名称。'); setDraft(null); return }
    setError('')
    setDraft(build(keys, name.trim() || req.slice(0, 12)))
  }

  const submit = (def: WorkflowDef, f: string) => {
    if (!/^[a-z][a-z0-9_]*$/.test(f)) { setError('文件名只能使用小写字母、数字和下划线'); return }
    const err = onCreate(def, f)
    if (err) setError(err)
  }

  return (
    <Modal title={{ create: '新建工作流', import: '导入工作流', ai: 'AI 起草工作流' }[kind]} onClose={onClose} wide>
      {kind === 'import' ? <>
        <p className="hint">选择由本页面导出的工作流 JSON。导入时会生成新的工作流和节点 UUID，不会覆盖已有工作流。</p>
        <input type="file" accept=".json" onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f) return
          try {
            const parsed = JSON.parse(await f.text()) as WorkflowDef
            if (!parsed.name || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.inputs) || !Array.isArray(parsed.outputs)) throw new Error()
            submit({ ...parsed, tags: parsed.tags ?? [], kind: parsed.kind === 'experiment_operation' ? 'experiment_operation' : 'normal', nodes: newUuidNodes(parsed.nodes) }, `imported_${Date.now().toString(36)}`)
          } catch { setError('文件内容不是有效的工作流定义') }
        }} />
      </> : <>
        <div className="grid2">
          <label className="field-block"><span className="lbl">名称</span><input className="field full" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="field-block"><span className="lbl">文件名</span><input className="field full" placeholder="my_workflow" value={file} onChange={(e) => setFile(e.target.value)} /></label>
        </div>
        <label className="field-block" style={{ marginTop: 12 }}><span className="lbl">类型</span>
          <select className="field full" value={type} onChange={(e) => { setType(e.target.value as WorkflowDef['kind']); setDraft(null) }}>
            <option value="normal">普通工作流</option><option value="experiment_operation">实验操作（可复用子工作流）</option>
          </select>
        </label>
        <label className="field-block" style={{ marginTop: 12 }}><span className="lbl">{kind === 'ai' ? '实验需求' : '说明'}</span>
          <textarea className="field full" rows={3} placeholder={kind === 'ai' ? `例如：先让${options[0]?.d.name}执行${options[0]?.a.name}` : ''} value={req} onChange={(e) => setReq(e.target.value)} />
        </label>
        {kind === 'create' && <>
          <div className="section-title" style={{ marginTop: 14 }}>选择设备动作（按选择顺序执行）</div>
          <div className="pick-list">{options.map((o) => {
            const i = picked.indexOf(o.key)
            return <button key={o.key} className={`btn ${i >= 0 ? 'primary' : ''}`} onClick={() => setPicked((p) => i >= 0 ? p.filter((x) => x !== o.key) : [...p, o.key])}>{i >= 0 ? `${i + 1}. ` : ''}{o.d.name} · {o.a.name}</button>
          })}</div>
        </>}
        {kind === 'ai' && draft && <div className="banner" style={{ marginTop: 12 }}>
          <b>草稿建议</b>
          {draft.nodes.map((n, i) => <div key={n.uuid}>{i + 1}. {n.title}</div>)}
          <div className="hint">演示环境按设备清单做关键词匹配。保存为未发布草稿后，需要人工审查再发布。</div>
        </div>}
      </>}
      {error && <div className="err">{error}</div>}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>返回</button>
        {kind === 'create' && <button className="btn primary" disabled={!name.trim() || !picked.length} onClick={() => submit(build(picked, name.trim()), file)}>创建</button>}
        {kind === 'ai' && <>
          <button className="btn" disabled={!req.trim()} onClick={suggest}>生成草稿</button>
          <button className="btn primary" disabled={!draft} onClick={() => draft && submit({ ...draft, name: name.trim() || draft.name }, file || `ai_draft_${Date.now().toString(36)}`)}>保存草稿</button>
        </>}
      </div>
    </Modal>
  )
}

export function StationWorkflowPage() {
  const { id } = useParams()
  return <StationWorkflowDetail key={id} />
}

function StationWorkflowDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { state, setState, station, base, operations } = useStation()
  const op = operations.find((o) => o.id === id)
  const [edit, setEdit] = useState<WorkflowDef | null>(null)
  const [tab, setTab] = useState<'graph' | 'source'>('graph')
  const [run, setRun] = useState(false)
  const [msg, setMsg] = useState('')
  if (!op) return <div className="page">未找到工作流。<Link to={`${base}/workflows`}>返回</Link></div>
  const cap = station.config.capabilities
  const editable = cap.can_edit_definitions
  const def = edit ?? op.draft ?? op.def
  const parents = operations.filter((o) => calls(o.def.nodes).includes(op.id))
  const update = (patch: Partial<Operation>) => setState((s) => ({ ...s, operations: s.operations.map((o) => (o.id === op.id ? { ...o, ...patch, updatedAt: nowText() } : o)) }))
  const patchDef = (patch: Partial<WorkflowDef>) => setEdit({ ...def, ...patch })
  const patchNode = (u: string, patch: Partial<WorkflowNode>) => patchDef({ nodes: mapNodes(def.nodes, (n) => (n.uuid === u ? { ...n, ...patch } : n)) })
  const patchInput = (key: string, patch: Partial<FieldSpec>) => patchDef({ inputs: def.inputs.map((f) => (f.key === key ? { ...f, ...patch } : f)) })

  const saveDraft = () => {
    if (!edit) return
    const errors = compile(state, op, edit)
    update({ draft: edit, compile: errors.length ? 'draft_invalid' : 'unapplied_graph', diagnostics: errors })
    setEdit(null)
    setMsg(errors.length ? '草稿存在编译错误' : '草稿编译通过，等待应用')
  }
  const apply = () => {
    const next = op.draft!
    const changed = JSON.stringify([next.nodes, next.inputs, next.outputs, next.kind]) !== JSON.stringify([op.def.nodes, op.def.inputs, op.def.outputs, op.def.kind])
    update({ def: next, draft: null, compile: 'applied', diagnostics: [], revision: changed ? op.revision + 1 : op.revision })
    setMsg(changed ? `已应用修订 ${op.revision + 1}${op.release ? '，需要重新发布' : ''}` : '已应用，执行图没有变化')
  }
  const exportDef = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(op.def, null, 2)], { type: 'application/json' }))
    a.download = `${op.file.split('/').pop()!.replace('.py', '')}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const adds = state.devices.filter((d) => d.stationId === station.id).flatMap((d) => state.deviceTypes.find((t) => t.id === d.typeId)!.actions.filter((a) => a.params.every((p) => p.defaultValue !== undefined)).map((a) => ({ d, a })))

  return (
    <div className="reagent-page"><div className="reagent-card console-card">
      <div className="crumb"><Link to={`${base}/workflows`}>工作流</Link> / {shortId(op.uuid)}</div>
      <div className="page-head">
        <div>
          <h1 className="pills">{def.name}<StatusPill status={compileLabel[op.compile]} /><StatusPill status={isPublished(op) ? '已发布' : '未发布'} /></h1>
          <div className="sub">修订 {op.revision} · {def.kind === 'normal' ? '普通工作流' : '实验操作'} · <span className="mono">{op.file}</span></div>
        </div>
        <div className="btn-row">
          {edit ? <>
            <button className="btn" onClick={() => setEdit(null)}>放弃修改</button>
            <button className="btn primary" onClick={saveDraft}>提交草稿</button>
          </> : <>
            <button className="btn" disabled={!editable} onClick={() => { setMsg(''); setEdit(structuredClone(op.draft ?? op.def)) }}>编辑</button>
            {op.compile === 'unapplied_graph' && <button className="btn primary" onClick={apply}>应用新修订</button>}
            {op.draft && <button className="btn" onClick={() => update({ draft: null, compile: 'applied', diagnostics: [] })}>丢弃草稿</button>}
            <button className="btn" disabled={!editable || isPublished(op) || op.compile !== 'applied'} onClick={() => { setState((s) => publish(s, op.id)); setMsg(`已发布修订 ${op.revision}${parents.length ? '，引用它的上层工作流已刷新' : ''}`) }}>发布</button>
            <button className="btn primary" disabled={op.compile === 'draft_invalid'} onClick={() => setRun(true)}>运行</button>
          </>}
        </div>
      </div>
      {msg && <div className="banner">{msg}</div>}
      {op.notice && <div className="banner warn">{op.notice}</div>}
      {op.diagnostics.length > 0 && !edit && <div className="banner bad">{op.diagnostics.map((d) => <div key={d}>{d}</div>)}</div>}
      {op.release && !isPublished(op) && <div className="banner warn">当前修订尚未发布，实验中心会在重新发布后才能继续选用这个工作流。</div>}

      <div className="split">
        <div>
          <div className="tabs" style={{ marginBottom: 14 }}>
            <button className={tab === 'graph' ? 'on' : ''} onClick={() => setTab('graph')}>执行图</button>
            <button className={tab === 'source' ? 'on' : ''} onClick={() => setTab('source')}>源码</button>
          </div>
          {tab === 'source' ? <><pre className="code">{pythonSource(op, def, state)}</pre><div className="hint">按当前定义生成的 Python 源码预览。</div></> : <>
            <Nodes nodes={def.nodes} editing={!!edit} onPatch={patchNode} />
            {edit && (
              <div className="btn-row" style={{ marginTop: 12 }}>
                <select className="field" value="" onChange={(e) => {
                  const v = e.target.value
                  if (!v) return
                  let n: WorkflowNode
                  if (v.startsWith('call:')) {
                    const c = operations.find((o) => o.id === v.slice(5))!
                    n = { uuid: uuid(), kind: 'call', title: `调用${c.def.name}`, call: c.id, params: Object.fromEntries(c.def.inputs.filter((f) => def.inputs.some((i) => i.key === f.key)).map((f) => [f.key, `$${f.key}`])) }
                  } else {
                    const { d, a } = adds[Number(v)]
                    n = { uuid: uuid(), kind: 'action', title: `${d.name} · ${a.name}`, device: d.id, action: a.key, params: Object.fromEntries(a.params.map((p) => [p.key, def.inputs.some((i) => i.key === p.key) ? `$${p.key}` : p.defaultValue!])) }
                  }
                  patchDef({ nodes: [...def.nodes, n] })
                }}>
                  <option value="">+ 在末尾添加节点</option>
                  {operations.filter((o) => o.id !== op.id && o.def.kind === 'experiment_operation').map((o) => <option key={o.id} value={`call:${o.id}`}>实验操作：{o.def.name}</option>)}
                  {adds.map(({ d, a }, i) => <option key={i} value={i}>{d.name} · {a.name}</option>)}
                </select>
              </div>
            )}
          </>}
        </div>
        <aside className="stack">
          <div className="panel">
            <b>基本信息</b>
            {edit ? <>
              <label className="field-block"><span className="lbl">名称</span><input className="field full" value={def.name} onChange={(e) => patchDef({ name: e.target.value })} /></label>
              <label className="field-block" style={{ marginTop: 8 }}><span className="lbl">说明</span><textarea className="field full" value={def.description} onChange={(e) => patchDef({ description: e.target.value })} /></label>
              <label className="field-block" style={{ marginTop: 8 }}><span className="lbl">标签（逗号分隔）</span><input className="field full" value={def.tags.join(',')} onChange={(e) => patchDef({ tags: e.target.value ? e.target.value.split(',') : [] })} /></label>
            </> : <p className="muted">{def.description || '无说明'}</p>}
            {parents.length > 0 && <div className="hint">被引用：{parents.map((p) => <Link key={p.id} to={`${base}/workflows/${p.id}`}>{p.def.name} </Link>)}</div>}
          </div>
          <div className="panel">
            <b>输入</b>
            {!def.inputs.length && <div className="muted">无输入</div>}
            {def.inputs.map((f) => (
              <div key={f.key} className="event">
                <b>{f.label}</b> <span className="muted">{f.key}</span>
                <div className="hint">{fieldHint(f)}</div>
                {edit && (
                  <div className="mini-inputs">
                    <input className="field" aria-label={`${f.label}默认值`} placeholder="默认值（空为必填）" value={f.defaultValue ?? ''} onChange={(e) => patchInput(f.key, { defaultValue: e.target.value === '' ? undefined : e.target.value })} />
                    {(f.type === 'number' || f.type === 'integer') && <>
                      <input className="field" aria-label={`${f.label}下限`} placeholder="下限" value={f.min ?? ''} onChange={(e) => patchInput(f.key, { min: e.target.value === '' ? undefined : Number(e.target.value) })} />
                      <input className="field" aria-label={`${f.label}上限`} placeholder="上限" value={f.max ?? ''} onChange={(e) => patchInput(f.key, { max: e.target.value === '' ? undefined : Number(e.target.value) })} />
                    </>}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="panel">
            <b>输出</b>
            {!def.outputs.length && <div className="muted">无输出</div>}
            {def.outputs.map((o) => <div key={o.key} className="event"><b>{o.label}</b> <span className="muted">{o.key}</span><div className="hint">{fieldTypeLabel[o.type]}{o.unit ? ` · ${o.unit}` : ''} · {o.kind}</div></div>)}
          </div>
          {!edit && <div className="btn-row">
            <button className="btn" onClick={exportDef}>导出</button>
            <button className="btn danger-outline" disabled={!editable || parents.length > 0} title={parents.length ? '仍被上层工作流引用' : ''} onClick={() => {
              if (!confirm('删除后历史任务会保留。确认删除这个工作流？')) return
              setState((s) => ({ ...s, operations: s.operations.filter((o) => o.id !== op.id) }))
              nav(`${base}/workflows`)
            }}>删除</button>
          </div>}
        </aside>
      </div>
      {run && <NewTaskModal mode="normal" opId={op.id} onClose={() => setRun(false)} />}
    </div></div>
  )
}

function Nodes({ nodes, editing, onPatch }: { nodes: WorkflowNode[]; editing: boolean; onPatch: (u: string, p: Partial<WorkflowNode>) => void }) {
  const { state, base } = useStation()
  return (
    <div className="nodes">
      {nodes.map((n) => {
        const dev = state.devices.find((d) => d.id === n.device)
        const type = state.deviceTypes.find((t) => t.id === (dev?.typeId ?? n.deviceType))
        const action = type?.actions.find((a) => a.key === n.action)
        const container = !!n.children
        return (
          <div key={n.uuid} className={`wnode ${n.disabled ? 'off' : ''} k-${n.kind}`}>
            <div className="row-between">
              <div className="pills"><span className="pill blue">{kindLabel[n.kind]}</span><b>{n.title}</b>{n.disabled && <span className="pill">已禁用</span>}{n.confirmTimeout && n.kind === 'action' ? <span className="pill orange">人工确认</span> : null}</div>
              {editing && n.kind !== 'parallel' && n.kind !== 'lock' && (
                <div className="btn-row">
                  {n.kind === 'action' && n.device && <button className="btn linkish" onClick={() => onPatch(n.uuid, { confirmTimeout: n.confirmTimeout ? undefined : 600 })}>{n.confirmTimeout ? '取消确认' : '设为人工确认'}</button>}
                  <button className="btn linkish" onClick={() => onPatch(n.uuid, { disabled: !n.disabled })}>{n.disabled ? '启用' : '禁用'}</button>
                </div>
              )}
            </div>
            <div className="hint">
              {n.description && <>{n.description}<br /></>}
              {n.kind === 'action' && <>{dev?.name ?? `任一${type?.name}`} · {action?.name ?? n.action} {Object.entries(n.params ?? {}).map(([k, v]) => `${k}=${v.startsWith('@') ? '物料来源' : v.replace(/^\$/, '输入 ')}`).join(', ')}</>}
              {n.transfer && <div>搬运到 {state.stacks.find((s) => s.id === n.transfer!.mount)?.name} / {n.transfer.site}</div>}
              {n.source && <>{state.templates.find((t) => t.id === n.source!.template)?.name} · {state.stacks.find((s) => s.id === n.source!.mount)?.name} / {n.source.site} · {n.source.role} · {n.source.custody}
                {n.source.quantityKey && <div>用量预留：{n.source.quantityKey} ({n.source.unit})</div>}
                {n.source.replenish && <div>支持补料：不足时进入缺料分支，等待人工补液或上料</div>}</>}
              {n.io && <>{({ load: '上料', unload: '下料', refill: '补液' })[n.io.mode]} · {state.stacks.find((s) => s.id === n.io!.mount)?.name} / {n.io.site} · 等待人工确认</>}
              {n.form && <>表单：{n.form.map((f) => f.label).join('、')}</>}
              {n.service && <>InventoryCommands.{n.service}</>}
              {n.call && <Link to={`${base}/workflows/${n.call}`}>查看实验操作</Link>}
              {n.kind === 'if' && n.condition && <>条件 {conditionText(n.condition)}</>}
              {n.kind === 'loop' && n.condition && <>直到 {conditionText(n.condition).replace('$', '')}，最多 {n.maxIterations} 轮</>}
              {n.lock && <>在区间内独占 {n.lock}</>}
              {n.kind === 'parallel' && <>分支无先后依赖，共用设备时排队</>}
            </div>
            {editing && n.kind === 'loop' && <input className="field" style={{ width: 90, marginTop: 6 }} aria-label="最大迭代次数" value={n.maxIterations ?? ''} onChange={(e) => onPatch(n.uuid, { maxIterations: Number(e.target.value) || 0 })} />}
            {container && <Nodes nodes={n.children!} editing={editing} onPatch={onPatch} />}
            {n.elseChildren && <><div className="hint" style={{ marginTop: 8 }}>否则</div><Nodes nodes={n.elseChildren} editing={editing} onPatch={onPatch} /></>}
          </div>
        )
      })}
    </div>
  )
}
