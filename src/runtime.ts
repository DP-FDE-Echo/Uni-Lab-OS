import { calls, convert, evalCondition, isPublished, nowText, round, uid, uuid, validateField, walk } from './lib'
import type {
  AppState, Condition, Device, Experiment, FieldSpec, Job, KV, Material, Operation, ReagentStock, RunMode,
  SourceSpec, Stack, Station, StationTask, StepInput, StepRun, Workflow, WorkflowDef, WorkflowNode, WorkflowStep,
} from './types'

export type Check = { label: string; status: '通过' | '阻塞' | '无效' | '运行时检查'; message: string }
export type Preflight = { status: '可运行' | '暂不可用' | '无效'; checks: Check[] }

const ACTIVE: StationTask['status'][] = ['排队中', '运行中', '取消中']
export const isActive = (t: StationTask) => ACTIVE.includes(t.status)

export function releaseDef(op: Operation) {
  return isPublished(op) && op.release ? op.release.def : null
}

export function stepsInputs(def: WorkflowDef, prev?: WorkflowStep): StepInput[] {
  return def.inputs.map((spec) => {
    const match = prev?.outputs.find((o) => o.key === spec.key)
    return {
      ...spec,
      source: match ? 'previous' : 'experiment',
      fixedValue: spec.defaultValue ?? '',
      previousOutput: match ? `${prev!.id}.${match.key}` : '',
    }
  })
}

export function experimentFields(wf: Workflow | undefined | null) {
  const fields: (FieldSpec & { inputKey: string; stepName: string })[] = []
  const seen = new Set<string>()
  for (const step of wf?.steps ?? []) {
    for (const input of step.inputs) {
      if (input.source !== 'experiment') continue
      const inputKey = seen.has(input.key) ? `${step.id}.${input.key}` : input.key
      seen.add(input.key)
      fields.push({ ...input, inputKey, stepName: step.name })
    }
  }
  return fields
}

export function usedByTask(s: AppState, materialId: string) {
  return s.stationTasks.find((t) => isActive(t) && Object.values(t.bindings).includes(materialId))
}

export function reserved(s: AppState, stockId: string, except?: string) {
  return round(s.stationTasks
    .filter((t) => isActive(t) && t.id !== except)
    .flatMap((t) => t.reservations)
    .filter((r) => r.stockId === stockId)
    .reduce((a, r) => a + r.amount, 0))
}
export const available = (s: AppState, stock: ReagentStock, except?: string) => round(stock.amount - reserved(s, stock.id, except))

export const siteOccupant = (s: AppState, stackId: string, site: string) => s.materials.find((m) => m.stackId === stackId && m.site === site)

export function placementError(s: AppState, templateId: string, stackId: string, siteId: string) {
  const stack = s.stacks.find((x) => x.id === stackId)
  const site = stack?.sites.find((x) => x.id === siteId)
  const tpl = s.templates.find((t) => t.id === templateId)
  if (!stack || !site || !tpl) return '库位或物料模板不存在'
  if (site.disabled) return `库位 ${site.label} 已停用`
  if (!site.allowed.includes(templateId)) return `库位 ${site.label} 不允许放置${tpl.name}`
  if (tpl.size.some((v, i) => v > site.size[i])) return `${tpl.name}超出库位 ${site.label} 的可用空间`
  if (siteOccupant(s, stackId, siteId)) return `库位 ${site.label} 已被占用`
  return ''
}

export function freeSites(s: AppState, stationId: string, templateId: string) {
  return s.stacks.filter((st) => st.stationId === stationId).flatMap((st) =>
    st.sites.filter((site) => site.visible && !placementError(s, templateId, st.id, site.id)).map((site) => ({ stack: st, site })))
}

export const stackName = (s: AppState, m: Material) => {
  const st = s.stacks.find((x) => x.id === m.stackId)
  return st && m.site ? `${st.name} / ${m.site}` : '已离架'
}

export function resolveStack(n: WorkflowNode, s: AppState): Stack | undefined {
  const id = n.source?.mount ?? n.io?.mount ?? n.transfer?.mount
  return s.stacks.find((x) => x.id === id)
}

// ---------- compile ----------

export function compile(s: AppState, op: Operation, def: WorkflowDef): string[] {
  const errors: string[] = []
  if (!def.name.trim()) errors.push('invalid_workflow_declaration：工作流名称不能为空')
  const keys = new Set<string>()
  for (const f of def.inputs) {
    if (!/^[A-Za-z_]\w*$/.test(f.key)) errors.push(`invalid_workflow_parameters：输入参数名 ${f.key} 不合法`)
    if (keys.has(f.key)) errors.push(`invalid_workflow_parameters：输入参数 ${f.key} 重复`)
    keys.add(f.key)
    if (f.defaultValue) {
      const err = validateField(f, f.defaultValue)
      if (err) errors.push(`invalid_annotation：默认值不合法，${err}`)
    }
  }
  let runnable = 0
  walk(def.nodes, (n) => {
    if (n.disabled) return
    if (n.kind === 'action') {
      runnable++
      const dtype = n.device ? s.devices.find((d) => d.id === n.device)?.typeId : n.deviceType
      const type = s.deviceTypes.find((t) => t.id === dtype && t.stationId === op.stationId)
      if (!type?.actions.some((a) => a.key === n.action)) errors.push(`template_catalog_mismatch：「${n.title}」的设备或动作不存在`)
      if (n.confirmTimeout && !n.device) errors.push(`invalid_manual_confirmation：「${n.title}」未固定设备实例，不能设置人工确认`)
      if (n.transfer && !resolveStack(n, s)) errors.push(`invalid_action_arguments：「${n.title}」的目标载架不存在`)
    }
    if (n.kind === 'source' && n.source?.quantityKey) {
      const input = def.inputs.find((f) => f.key === n.source!.quantityKey)
      if (input?.defaultValue === undefined) errors.push(`invalid_quantity_requirement：「${n.title}」引用的用量输入必须保留默认值`)
    }
    if (n.kind === 'call') {
      runnable++
      const child = s.operations.find((o) => o.id === n.call)
      if (!child) errors.push(`composite_child_not_found：找不到被调用的实验操作`)
      else if (child.def.kind !== 'experiment_operation') errors.push('composite_child_not_experiment_operation：只能调用实验操作')
      else if (child.id === op.id || calls(child.def.nodes).includes(op.id)) errors.push('composite_recursive_reference：实验操作存在循环调用')
    }
    if (n.kind === 'loop' && !(n.maxIterations && n.maxIterations > 0)) errors.push(`invalid_repeat_until：「${n.title}」需要正整数的最大迭代次数`)
    if (n.kind === 'io' || n.kind === 'human' || n.kind === 'inventory') runnable++
    for (const v of Object.values(n.params ?? {})) {
      if (v.startsWith('$') && !keys.has(v.slice(1))) errors.push(`invalid_action_arguments：「${n.title}」引用了不存在的输入 ${v.slice(1)}`)
    }
  })
  if (!runnable) errors.push('invalid_workflow_declaration：至少需要一个可执行节点')
  return errors
}

export function newUuidNodes(nodes: WorkflowNode[]): WorkflowNode[] {
  const map = new Map<string, string>()
  walk(nodes, (n) => map.set(n.uuid, uuid()))
  let text = JSON.stringify(nodes)
  for (const [a, b] of map) text = text.split(a).join(b)
  return JSON.parse(text) as WorkflowNode[]
}

export function publish(s: AppState, opId: string): AppState {
  const op = s.operations.find((o) => o.id === opId)!
  const at = nowText()
  return {
    ...s,
    operations: s.operations.map((o) => {
      if (o.id === opId) return { ...o, release: { revision: o.revision, def: structuredClone(o.def), at }, updatedAt: at, notice: undefined }
      if (op.def.kind === 'experiment_operation' && calls(o.def.nodes).includes(opId)) {
        return { ...o, revision: o.revision + 1, updatedAt: at, notice: `引用的实验操作「${op.def.name}」已更新，本工作流已自动切换到新版本，需要重新发布` }
      }
      return o
    }),
  }
}

// ---------- preflight ----------

function findMaterial(s: AppState, stationId: string, spec: SourceSpec, taskId?: string) {
  const candidates = s.materials.filter((m) => m.stationId === stationId && m.stackId === spec.mount && m.templateId === spec.template &&
    m.status === '可用' && (!spec.site || m.site === spec.site))
  return candidates.find((m) => {
    if (spec.custody === '共享来源') return true
    const owner = usedByTask(s, m.id)
    return !owner || owner.id === taskId
  })
}

function need(spec: SourceSpec, inputs: Record<string, string>) {
  return spec.quantityKey ? Number(inputs[spec.quantityKey] || 0) : spec.quantity ?? 0
}

function stockNeed(s: AppState, material: Material, spec: SourceSpec, inputs: Record<string, string>) {
  const q = need(spec, inputs)
  if (!q) return { stock: undefined, amount: 0 }
  const stock = s.stocks.find((x) => x.materialId === material.id)
  if (!stock) return { error: `${material.name} 没有登记试剂余量` }
  const amount = convert(q, spec.unit ?? stock.unit, stock.unit, stock)
  if (amount === null) return { error: `${material.name} 的单位 ${stock.unit} 无法与 ${spec.unit} 换算` }
  return { stock, amount: round(amount) }
}

function devicesFor(s: AppState, stationId: string, n: WorkflowNode) {
  return s.devices.filter((d) => d.stationId === stationId && (n.device ? d.id === n.device : d.typeId === n.deviceType))
}
const dispatchable = (d: Device) => d.online && !d.blockReason

function expand(s: AppState, nodes: WorkflowNode[]): WorkflowNode[] {
  const list: WorkflowNode[] = []
  for (const n of nodes) {
    if (n.disabled) continue
    if (n.kind === 'call') {
      const child = s.operations.find((o) => o.id === n.call)
      if (child) list.push(...expand(s, child.def.nodes))
      continue
    }
    list.push(n, ...expand(s, n.children ?? []), ...expand(s, n.elseChildren ?? []))
  }
  return list
}

export function runtimeAllowed(st: Station, op: Operation, mode: RunMode) {
  const cap = st.config.capabilities
  if (!isPublished(op) && !cap.can_run_unpublished) return '工站不允许运行未发布的工作流'
  if (mode !== 'normal' && !cap.can_debug) return '工站未开启单步调试权限'
  return ''
}

export function preflight(s: AppState, op: Operation, inputs: Record<string, string>, def = op.def, mode: RunMode = 'normal', center = false): Preflight {
  const checks: Check[] = []
  const add = (label: string, status: Check['status'], message: string) => checks.push({ label, status, message })
  const st = s.stations.find((x) => x.id === op.stationId)!

  const inputErrors = def.inputs.map((f) => validateField(f, inputs[f.key] ?? '')).filter(Boolean)
  for (const f of def.inputs.filter((x) => x.type === 'resource' && inputs[x.key])) {
    const m = s.materials.find((x) => x.id === inputs[f.key])
    if (!m || (f.templates && !f.templates.includes(m.templateId))) inputErrors.push(`「${f.label}」选择的物料不符合模板要求`)
  }
  if (inputErrors.length) inputErrors.forEach((e) => add('输入', '无效', e))
  else add('输入', '通过', `${def.inputs.length} 项输入符合要求`)

  if (!center) {
    if (op.compile === 'draft_invalid') add('工作流', '无效', '工作流存在编译错误')
    const deny = runtimeAllowed(st, op, mode)
    if (deny) add('运行权限', '无效', deny)
  }
  if (center && (st.status !== '在线' || !st.config.centerEnabled)) add('工站连接', '阻塞', `${st.name}未接入实验中心`)

  const active = s.stationTasks.filter((t) => t.stationId === st.id && isActive(t))
  if (mode === 'step' && active.length) add('单步准入', '无效', '存在其他活动任务，不能提交单步任务（debug_task_conflict）')
  if (mode !== 'step' && active.some((t) => t.runMode === 'step')) add('单步准入', '阻塞', '单步任务运行期间不能提交其他任务（debug_task_conflict）')

  const nodes = expand(s, def.nodes)
  const seen = new Set<string>()
  for (const n of nodes.filter((x) => x.kind === 'action')) {
    const k = n.device || n.deviceType || ''
    if (seen.has(k)) continue
    seen.add(k)
    const list = devicesFor(s, st.id, n)
    if (!list.length) add('设备', '无效', `启动图中找不到设备 ${k}`)
    else if (!list.some(dispatchable)) add('设备', '阻塞', `${list[0].name}不可派发：${list[0].blockReason || '离线'}`)
    else if (list.filter(dispatchable).every((d) => s.stationTasks.some((t) => t.locks.includes(d.id)))) add('设备', '阻塞', `${list.find(dispatchable)!.name}的执行锁被超时任务持有`)
    else add('设备', '通过', `${list.find(dispatchable)!.name}可派发`)
  }
  for (const n of nodes.filter((x) => x.kind === 'source' && x.source)) {
    const spec = n.source!
    const where = `${resolveStack(n, s)?.name ?? spec.mount}${spec.site ? ` / ${spec.site}` : ''}`
    if (spec.replenish) { add('物料来源', '运行时检查', `${n.title}：执行到该步骤时检查余量`); continue }
    const m = findMaterial(s, st.id, spec)
    if (!m) { add('物料来源', '阻塞', `${where} 没有可用的${s.templates.find((t) => t.id === spec.template)?.name ?? spec.template}`); continue }
    const r = stockNeed(s, m, spec, inputs)
    if ('error' in r && r.error) { add('试剂库存', '无效', r.error); continue }
    if (r.stock && available(s, r.stock) < r.amount!) add('试剂库存', '阻塞', `${r.stock.name}可用 ${available(s, r.stock)} ${r.stock.unit}，需要 ${r.amount}`)
    else if (r.stock) add('试剂库存', '通过', `${r.stock.name}可用 ${available(s, r.stock)} ${r.stock.unit}，需要 ${r.amount}`)
    else add('物料来源', '通过', `${m.name}位于 ${where}`)
  }
  for (const n of nodes.filter((x) => x.kind === 'io' && x.io?.mode === 'load')) {
    const err = placementError(s, n.io!.template, n.io!.mount, n.io!.site)
    add('库位', err ? '阻塞' : '通过', err || `上料库位 ${n.io!.site} 空闲`)
  }
  const status = checks.some((c) => c.status === '无效') ? '无效' : checks.some((c) => c.status === '阻塞') ? '暂不可用' : '可运行'
  return { status, checks }
}

// ---------- build jobs ----------

type Vars = Record<string, string>

function resolve(v: string, vars: Vars) {
  if (v.startsWith('$')) return vars[v.slice(1)] ?? v
  return v.replace(/\$([A-Za-z_]\w*)/g, (all, k: string) => vars[k] ?? all)
}

function buildJobs(s: AppState, nodes: WorkflowNode[], vars: Vars, taskId: string): Job[] {
  const jobs: Job[] = []
  const visit = (list: WorkflowNode[], path: string[], scope: Vars, prefix: string, gate?: Job['gate'], iteration?: Job['iteration']) => {
    for (const n of list) {
      const here = nodeJob(n, path, scope, prefix, gate, iteration)
      if (n.disabled) { jobs.push({ ...here, status: '已跳过', blockReason: '节点已禁用' }); continue }
      switch (n.kind) {
        case 'group': case 'lock':
          visit(n.children ?? [], [...path, n.kind === 'lock' ? `资源锁 ${n.lock}` : n.title], scope, prefix, gate, iteration); break
        case 'parallel':
          (n.children ?? []).forEach((c, i) => visit([c], [...path, `${n.title} · 分支 ${i + 1}`], scope, prefix, gate, iteration)); break
        case 'call': {
          const child = s.operations.find((o) => o.id === n.call)
          if (!child) break
          const childVars = { ...scope }
          for (const f of child.def.inputs) childVars[f.key] = f.defaultValue ?? ''
          for (const [k, v] of Object.entries(n.params ?? {})) childVars[k] = resolve(v, scope)
          visit(child.def.nodes, [...path, `实验操作 · ${child.def.name}`], childVars, `${prefix}${n.uuid}:`, gate, iteration)
          break
        }
        case 'if': {
          const c = { ...n.condition!, value: resolve(n.condition!.value, scope) }
          visit(n.children ?? [], [...path, `${n.title} · 是`], scope, prefix, c, iteration)
          visit(n.elseChildren ?? [], [...path, `${n.title} · 否`], scope, prefix, { ...c, negate: true }, iteration)
          break
        }
        case 'loop': {
          const max = n.maxIterations ?? 1
          const until: Condition = { ...n.condition!, value: resolve(n.condition!.value, scope) }
          const count = Math.min(max, 10)
          for (let i = 1; i <= count; i++) visit(n.children ?? [], [...path, `${n.title} · 第 ${i} 轮`], scope, `${prefix}${i}:`, gate, { index: i, max: count, loopUuid: n.uuid, until })
          break
        }
        default: jobs.push(here)
      }
    }
  }
  const nodeJob = (n: WorkflowNode, path: string[], scope: Vars, prefix: string, gate?: Job['gate'], iteration?: Job['iteration']): Job => ({
    id: uuid(`${taskId}:${prefix}${n.uuid}`), nodeUuid: n.uuid, kind: n.kind, title: n.title, path,
    deviceId: n.device ?? '', action: n.action ?? n.service ?? n.io?.mode ?? n.kind, status: '未开始',
    params: Object.fromEntries(Object.entries(n.params ?? {}).map(([k, v]) => [k, resolve(v, scope)])),
    feedback: [], result: {}, error: '', blockReason: '', node: structuredClone(n), progress: 0, gate, iteration,
  })
  visit(nodes, [], vars, '', undefined, undefined)
  return jobs
}

export function executableNodes(s: AppState, def: WorkflowDef) {
  return expand(s, def.nodes).filter((n) => ['action', 'io', 'human', 'inventory'].includes(n.kind))
}

function event(t: StationTask, text: string) {
  t.events = [{ time: nowText(), text }, ...t.events].slice(0, 100)
}

export function fillInputs(def: WorkflowDef, inputs: Record<string, string>) {
  return Object.fromEntries(def.inputs.map((f) => [f.key, inputs[f.key] || f.defaultValue || '']))
}

export function createTask(s: AppState, o: {
  op: Operation; def?: WorkflowDef; revision?: number; inputs: Record<string, string>; runMode: RunMode
  priority?: 'normal' | 'high'; description?: string; target?: string; experimentId?: string; id?: string
}): StationTask {
  const def = structuredClone(o.def ?? o.op.def)
  const inputs = fillInputs(def, o.inputs)
  const st = s.stations.find((x) => x.id === o.op.stationId)!
  const id = o.id ?? uuid()
  let jobs = buildJobs(s, def.nodes, inputs, id)
  if (o.runMode === 'single_node') {
    const target = jobs.find((j) => j.nodeUuid === o.target)
    const source = target?.node.transfer?.source
    jobs = jobs.filter((j) => j === target || (source && j.nodeUuid === source)).map((j) => ({ ...j, gate: undefined, iteration: undefined }))
  }
  const t: StationTask = {
    id, stationId: st.id, operationId: o.op.id, name: def.name, revision: o.revision ?? o.op.revision, def,
    runMode: o.runMode, runtimeMode: st.config.runtimeMode, priority: o.priority ?? 'normal', description: o.description ?? '',
    status: '排队中', control: o.runMode === 'step' ? 'step_waiting' : '', inputs, outputs: {}, jobs, bindings: {}, reservations: [],
    events: [], traceId: uuid().replace(/-/g, ''), createdAt: nowText(), ticks: 0, duration: '', experimentId: o.experimentId ?? '',
    recorded: st.config.recordTasks, locks: [], allowedSteps: 0,
  }
  event(t, `创建任务，冻结修订 ${t.revision}`)
  return t
}

function audit(s: AppState, stationId: string, text: string) {
  s.audits = [{ id: uid('audit'), stationId, time: nowText(), text }, ...s.audits].slice(0, 200)
}

function matLog(m: Material, text: string) {
  m.revision++
  m.history = [{ time: nowText(), text }, ...m.history]
}

function stockChange(stock: ReagentStock, delta: number, text: string) {
  stock.amount = round(Math.max(0, Math.min(stock.capacity, stock.amount + delta)))
  stock.version++
  stock.updatedAt = nowText()
  stock.history = [{ time: stock.updatedAt, text, delta: round(delta) }, ...stock.history]
}

const varsOf = (t: StationTask, j?: Job): Vars => {
  const vars: Vars = { ...t.inputs }
  for (const job of t.jobs) if (job.status === '成功') Object.assign(vars, job.result)
  if (j?.iteration) vars.iteration = String(j.iteration.index)
  return vars
}

function outputValue(t: StationTask, sample: string, type: FieldSpec['type']) {
  const vars = varsOf(t)
  if (sample.startsWith('$sum:')) {
    const sum = sample.slice(5).split(',').reduce((a, k) => a + Number(vars[k] || 0), 0)
    return t.runtimeMode === 'dry-run' ? '0' : String(round(sum))
  }
  if (t.runtimeMode === 'dry-run' && !sample.startsWith('$')) return type === 'string' ? '（模拟值）' : type === 'boolean' ? 'true' : '0'
  return resolve(sample, vars)
}

export function outputKVs(def: WorkflowDef, values: Record<string, string>): KV[] {
  return def.outputs.map((o) => ({ key: o.key, label: o.unit ? `${o.label} (${o.unit})` : o.label, value: values[o.key] ?? '' }))
}
export function inputKVs(def: WorkflowDef, values: Record<string, string>, s?: AppState): KV[] {
  return def.inputs.map((f) => ({
    key: f.key, label: f.unit ? `${f.label} (${f.unit})` : f.label,
    value: (f.type === 'resource' ? s?.materials.find((m) => m.id === values[f.key])?.name : undefined) ?? values[f.key] ?? '',
  }))
}

function finish(s: AppState, t: StationTask, status: StationTask['status']) {
  const holder = t.jobs.find((j) => j.deviceId && j.status === '运行中') ?? t.jobs.findLast((j) => j.deviceId && j.status === '成功')
  t.status = status
  t.control = ''
  t.reservations = []
  t.duration = `${Math.max(1, t.ticks) * 2} 秒`
  for (const j of t.jobs) {
    if (j.status === '未开始' || j.status === '运行中') j.status = status === '成功' ? '已跳过' : '取消'
    if (j.manual === 'pending') j.manual = undefined
  }
  if (status === '成功') t.outputs = Object.fromEntries(t.def.outputs.map((o) => [o.key, outputValue(t, o.sample, o.type)]))
  for (const d of s.devices) if (d.stationId === t.stationId && d.state === '运行中') d.state = '空闲'
  t.locks = status === '超时' && holder ? [holder.deviceId] : []
  event(t, `任务${status}`)
}

function fail(s: AppState, t: StationTask, j: Job, error: string, uncertain = false) {
  j.status = uncertain ? '待核对' : '失败'
  j.error = error
  j.progress = 0
  t.control = 'error_waiting'
  const d = s.devices.find((x) => x.id === j.deviceId)
  if (d && d.state === '运行中') d.state = '故障'
  event(t, `${j.title}：${error}`)
}

function bindSource(t: StationTask, j: Job, m: Material, amount: number, stock?: ReagentStock) {
  const spec = j.node.source!
  t.bindings[j.nodeUuid] = m.id
  if (stock && amount > 0) t.reservations = [...t.reservations.filter((r) => r.source !== j.nodeUuid), { stockId: stock.id, amount, source: j.nodeUuid, consumeNode: spec.consumeNode ?? '' }]
  j.result = { material: m.id, site: m.site, sufficient: 'true' }
  j.status = '成功'
}

// Returns false when the task must wait.
function startJob(s: AppState, t: StationTask, j: Job): boolean {
  const n = j.node
  if (n.kind === 'source' && n.source) {
    const spec = n.source
    const m = findMaterial(s, t.stationId, spec, t.id)
    if (!m && spec.replenish && s.materials.some((x) => x.stackId === spec.mount && x.site === spec.site)) {
      j.blockReason = '物料正被其他任务占用'
      return false
    }
    const r = m ? stockNeed(s, m, spec, t.inputs) : undefined
    if (r && 'error' in r && r.error) { fail(s, t, j, r.error); return false }
    const enough = !!m && (!r?.stock || available(s, r.stock, t.id) >= r.amount!)
    if (enough) { bindSource(t, j, m!, r?.amount ?? 0, r?.stock); return true }
    if (!spec.replenish) { fail(s, t, j, m ? `${m.name} 可用余量不足` : '来源库位没有可用物料'); return false }
    j.status = '成功'
    j.result = { sufficient: 'false' }
    const stack = s.stacks.find((x) => x.id === spec.mount)
    const ioNode: WorkflowNode = m && r?.stock
      ? { uuid: uuid(), kind: 'io', title: `补液：${m.name}`, confirmTimeout: 1800, params: { source: n.uuid, material: m.id },
          io: { mode: 'refill', template: spec.template, mount: spec.mount, site: m.site, unit: r.stock.unit, quantity: round(Math.min(r.stock.capacity - r.stock.amount, Math.max(r.amount! * 5, r.amount!))) } }
      : { uuid: uuid(), kind: 'io', title: `装入新物料到 ${spec.site}`, confirmTimeout: 1800, params: { source: n.uuid },
          io: { mode: 'load', template: spec.template, mount: spec.mount, site: spec.site || stack!.sites[0].id, unit: spec.unit, quantity: need(spec, t.inputs) * 5 } }
    const job: Job = { ...j, id: uuid(), nodeUuid: ioNode.uuid, kind: 'io', title: ioNode.title, path: [...j.path, '缺料分支'], action: ioNode.io!.mode, status: '未开始', params: { ...ioNode.params }, feedback: [], result: {}, node: structuredClone(ioNode) }
    t.jobs.splice(t.jobs.indexOf(j) + 1, 0, job)
    event(t, `${j.title}：余量不足，进入缺料分支`)
    return true
  }
  if (n.kind === 'action') {
    const list = devicesFor(s, t.stationId, n)
    const isLocked = (x: Device) => s.stationTasks.some((o) => o.id !== t.id && o.locks.includes(x.id))
    const d = list.find((x) => dispatchable(x) && !isLocked(x)) ?? list.find(dispatchable)
    if (!d) { j.blockReason = `设备 ${list[0]?.name ?? n.device} 不可派发`; return false }
    const lockedBy = s.stationTasks.find((x) => x.id !== t.id && x.locks.includes(d.id))
    if (lockedBy) { j.blockReason = `${d.name} 的执行锁仍被任务 ${lockedBy.id.slice(0, 8)} 持有`; return false }
    j.deviceId = d.id
    for (const [k, v] of Object.entries(j.params)) if (v.startsWith('@')) j.params[k] = t.bindings[v.slice(1)] ?? v.slice(1)
    if (n.transfer) {
      const m = s.materials.find((x) => x.id === t.bindings[n.transfer!.source])
      if (!m) { fail(s, t, j, '没有绑定要搬运的物料'); return false }
      const err = placementError(s, m.templateId, n.transfer.mount, n.transfer.site)
      if (err) { j.blockReason = err; return false }
    }
    j.blockReason = ''
    j.status = '运行中'
    if (n.confirmTimeout && j.manual !== 'approved') { j.manual = 'pending'; t.control = 'manual'; event(t, `等待人工确认：${j.title}`); return false }
    d.state = '运行中'
    j.feedback = [`已派发给 ${d.name}`, ...(t.runtimeMode === 'dry-run' ? ['dry-run：生成模拟回执'] : ['设备已接受指令'])]
    return false
  }
  if (n.kind === 'io' || n.kind === 'human') {
    j.status = '运行中'
    j.manual = 'pending'
    t.control = 'manual'
    event(t, `等待人工处理：${j.title}`)
    return false
  }
  if (n.kind === 'inventory') {
    j.status = '运行中'
    j.feedback = [`调用库存服务 ${n.service}`]
    return false
  }
  j.status = '已跳过'
  return true
}

function completeJob(s: AppState, t: StationTask, j: Job) {
  const n = j.node
  const d = s.devices.find((x) => x.id === j.deviceId)
  if (n.kind === 'inventory') {
    if (n.service === 'mark_used') {
      const m = s.materials.find((x) => x.id === j.params.material)
      if (m && t.runtimeMode === 'normal') { m.status = '已使用'; matLog(m, `任务 ${t.id.slice(0, 8)} 标记为已使用`) }
      j.result = { success: 'true', material: m?.name ?? '' }
    } else {
      const site = t.inputs.target_site ?? ''
      const occupied = s.materials.some((m) => m.stationId === t.stationId && m.site === site)
      j.result = { occupied: String(occupied), site }
    }
  } else if (d) {
    const type = s.deviceTypes.find((x) => x.id === d.typeId)
    const action = type?.actions.find((a) => a.key === n.action)
    j.result = Object.fromEntries((action?.returns ?? ['success']).map((k) => {
      if (k === 'success') return [k, 'true']
      const o = t.def.outputs.find((x) => x.key === k)
      if (o) return [k, outputValue(t, o.sample, o.type)]
      if (k === 'resource') return [k, t.bindings[n.transfer?.source ?? ''] ?? '']
      if (k === 'site') return [k, n.transfer?.site ?? '']
      if (k === 'message') return [k, t.runtimeMode === 'dry-run' ? '（模拟值）' : `${action?.name}完成`]
      return [k, t.runtimeMode === 'dry-run' ? '0' : Object.values(j.params)[0] ?? '1']
    }))
    d.state = '空闲'
    if (n.transfer) {
      const m = s.materials.find((x) => x.id === t.bindings[n.transfer!.source])
      if (m && t.runtimeMode === 'normal') {
        const from = stackName(s, m)
        m.stackId = n.transfer.mount
        m.site = n.transfer.site
        matLog(m, `${from} → ${stackName(s, m)}`)
      }
    }
  }
  j.status = '成功'
  j.feedback = [...j.feedback, '完成']
  for (const r of t.reservations.filter((x) => x.consumeNode === n.uuid)) {
    const stock = s.stocks.find((x) => x.id === r.stockId)
    if (stock && t.runtimeMode === 'normal') stockChange(stock, -r.amount, `任务 ${t.id.slice(0, 8)}「${j.title}」消耗 ${r.amount} ${stock.unit}`)
  }
  t.reservations = t.reservations.filter((x) => x.consumeNode !== n.uuid)
  for (const id of Object.values(t.bindings)) {
    const m = s.materials.find((x) => x.id === id)
    if (m?.usedWells !== undefined && n.action === 'aliquot' && t.runtimeMode === 'normal') { m.usedWells++; matLog(m, '消耗 1 支吸头') }
  }
  if (j.iteration) {
    const it = j.iteration
    const rest = t.jobs.filter((x) => x.iteration?.loopUuid === it.loopUuid && x.iteration.index === it.index && x.status === '未开始')
    if (!rest.length) {
      if (evalCondition(it.until, varsOf(t, j))) {
        for (const x of t.jobs) if (x.iteration?.loopUuid === it.loopUuid && x.status === '未开始') { x.status = '已跳过'; x.blockReason = '循环已满足退出条件' }
      } else if (it.index === it.max) {
        fail(s, t, j, '循环达到最大迭代次数仍未满足退出条件')
        return
      }
    }
  }
  if (t.runMode === 'step') { t.allowedSteps = 0; t.control = 'step_waiting' }
}

function stepTask(s: AppState, t: StationTask) {
  t.ticks++
  if (t.status === '排队中') { t.status = '运行中'; event(t, '开始调度') }
  const running = t.jobs.find((j) => j.status === '运行中')
  if (running) {
    if (running.manual === 'pending') return
    running.progress++
    if (running.progress >= 2) completeJob(s, t, running)
    return
  }
  if (t.status === '取消中') { finish(s, t, '取消'); return }
  if (t.control === 'paused' || t.control === 'error_waiting' || t.control === 'manual') return
  if (t.control === 'step_waiting' && t.allowedSteps <= 0) {
    if (!t.jobs.some((j) => j.status === '未开始')) finish(s, t, '成功')
    return
  }
  for (const j of t.jobs) {
    if (j.status !== '未开始') continue
    if (j.gate) {
      const r = evalCondition(j.gate, varsOf(t, j))
      if (r === null) { fail(s, t, j, `条件求值失败：${j.gate.key}`); return }
      if (r === !!j.gate.negate) { j.status = '已跳过'; j.blockReason = '未选中的分支'; continue }
    }
    if (!startJob(s, t, j)) return
    if (j.kind === 'source' && j.result.sufficient === 'false') {
      const next = t.jobs[t.jobs.indexOf(j) + 1]
      if (next) startJob(s, t, next)
      return
    }
  }
  if (t.jobs.every((j) => j.status === '成功' || j.status === '已跳过')) finish(s, t, '成功')
}

function canProgress(t: StationTask) {
  if (t.jobs.some((j) => j.status === '运行中' && j.manual !== 'pending')) return true
  return !t.control || (t.control === 'step_waiting' && !t.jobs.some((j) => j.status === '未开始'))
}

function needsSync(s: AppState, e: Experiment) {
  if (!e.snapshot || !['运行', '等待', '取消中'].includes(e.status)) return false
  return e.runs.some((r, i) => {
    if (r.status === '已完成' || r.status === '失败') return false
    if (r.stationTaskId) { const t = s.stationTasks.find((x) => x.id === r.stationTaskId); return !t || !isActive(t) }
    if (e.status !== '运行' && e.status !== '等待' || r.status !== '等待' || (e.handoff && e.handoff.status !== '已签收')) return false
    return (e.runs[i - 1]?.taskId !== r.taskId || e.runs[i - 1].status === '已完成') && s.stations.find((st) => st.id === r.stationId)?.status === '在线'
  })
}

export function tick(prev: AppState): AppState {
  const pendingSync = prev.experiments.some((e) => needsSync(prev, e))
  if (!prev.stationTasks.some((t) => isActive(t) && canProgress(t)) && !pendingSync) return prev
  const s = structuredClone(prev)
  for (const st of s.stations) {
    const queue = s.stationTasks.filter((t) => t.stationId === st.id && isActive(t))
    const head = queue.find((t) => t.status !== '排队中') ?? queue[0]
    if (head) stepTask(s, head)
  }
  s.experiments = s.experiments.map((e) => syncExperiment(s, e))
  return s
}

// ---------- task commands ----------

export function withTask(prev: AppState, id: string, fn: (s: AppState, t: StationTask) => void): AppState {
  const s = structuredClone(prev)
  const t = s.stationTasks.find((x) => x.id === id)
  if (t) fn(s, t)
  s.experiments = s.experiments.map((e) => syncExperiment(s, e))
  return s
}

export const pauseTask = (s: AppState, id: string) => withTask(s, id, (_, t) => { t.control = 'paused'; event(t, '暂停：停止派发后续作业') })
export const resumeTask = (s: AppState, id: string) => withTask(s, id, (_, t) => {
  t.runMode = t.runMode === 'step' ? 'normal' : t.runMode
  t.control = ''
  event(t, '继续自动调度')
})
export const cancelTask = (s: AppState, id: string, reason = '操作员取消') => withTask(s, id, (st, t) => {
  event(t, `取消请求：${reason}`)
  if (t.status === '排队中' || t.control === 'error_waiting' || t.control === 'manual') { finish(st, t, '取消'); return }
  t.status = '取消中'
  t.control = ''
})
export const nextStep = (s: AppState, id: string) => withTask(s, id, (_, t) => { t.allowedSteps = 1; t.control = ''; event(t, '单步推进') })
export const toStepMode = (s: AppState, id: string) => withTask(s, id, (_, t) => { t.runMode = 'step'; t.control = 'step_waiting'; t.allowedSteps = 0; event(t, '切换为单步') })
export const simulateFault = (s: AppState, id: string, uncertain: boolean) => withTask(s, id, (st, t) => {
  const running = t.jobs.find((x) => x.status === '运行中')
  const j = running ? (running.kind === 'action' ? running : undefined) : t.jobs.find((x) => x.status === '未开始')
  if (!j || j.kind !== 'action') return
  if (t.status === '排队中') t.status = '运行中'
  fail(st, t, j, uncertain ? '设备应答超时，无法确认动作是否完成' : '设备报告执行失败', uncertain)
})

export const simulateTimeout = (s: AppState, id: string) => withTask(s, id, (st, t) => {
  const j = t.jobs.find((x) => x.status === '运行中' && x.kind === 'action')
  if (!j) return
  j.error = '设备动作超时，任务结束并保留执行锁'
  event(t, `${j.title}：${j.error}`)
  finish(st, t, '超时')
})

export function recover(s: AppState, id: string, choice: 'retry' | 'skip' | 'abort' | 'settle' | 'resolve', reason: string) {
  return withTask(s, id, (st, t) => {
    const j = t.jobs.find((x) => x.status === '失败' || x.status === '待核对')
    if (!j) return
    audit(st, t.stationId, `${t.name} / ${j.title}：${({ retry: '重试', skip: '跳过', abort: '终止任务', settle: '物料转移结算', resolve: '处置未知结果' })[choice]}，原因：${reason}`)
    const d = st.devices.find((x) => x.id === j.deviceId)
    if (d) d.state = '空闲'
    event(t, `人工介入：${reason}`)
    if (choice === 'abort' || choice === 'resolve') { if (choice === 'resolve') j.status = '取消'; finish(st, t, choice === 'abort' ? '失败' : '取消'); return }
    t.control = ''
    j.error = ''
    if (choice === 'settle' && j.node.transfer) {
      const m = st.materials.find((x) => x.id === t.bindings[j.node.transfer!.source])
      if (m && !placementError(st, m.templateId, j.node.transfer.mount, j.node.transfer.site)) { m.stackId = j.node.transfer.mount; m.site = j.node.transfer.site; matLog(m, `人工结算到 ${stackName(st, m)}：${reason}`) }
      j.status = '成功'
      j.feedback.push('人工结算完成')
      return
    }
    j.status = choice === 'retry' ? '未开始' : '已跳过'
    if (choice === 'skip') { j.blockReason = '人工跳过'; if (j.iteration) for (const x of t.jobs) if (x.iteration?.loopUuid === j.iteration.loopUuid && x.status === '未开始') x.status = '已跳过' }
    if (t.runMode === 'step') t.allowedSteps = 1
  })
}

export const releaseLocks = (s: AppState, id: string, reason: string) => withTask(s, id, (st, t) => {
  audit(st, t.stationId, `强制释放 ${t.name} 的执行锁，原因：${reason}`)
  t.locks = []
  event(t, `强制释放执行锁：${reason}`)
})

export function decide(s: AppState, id: string, approve: boolean, answers: Record<string, string> = {}) {
  return withTask(s, id, (st, t) => {
    const j = t.jobs.find((x) => x.manual === 'pending')
    if (!j) return
    if (!approve) {
      j.manual = 'rejected'
      event(t, `拒绝：${j.title}`)
      finish(st, t, '取消')
      return
    }
    j.manual = 'approved'
    t.control = ''
    event(t, `人工确认：${j.title}`)
    const n = j.node
    if (n.kind === 'action') {
      const d = st.devices.find((x) => x.id === j.deviceId)
      if (d) d.state = '运行中'
      j.feedback = ['人工确认通过，已派发']
      return
    }
    if (n.kind === 'human') {
      j.result = { ...answers }
      j.status = '成功'
      if (t.runMode === 'step') t.control = 'step_waiting'
      return
    }
    const io = n.io!
    const sourceUuid = j.params.source
    const sourceJob = t.jobs.find((x) => x.nodeUuid === sourceUuid)
    let m: Material | undefined
    const apply = t.runtimeMode === 'normal'
    if (io.mode === 'load') {
      const err = placementError(st, io.template, io.mount, io.site)
      if (err) { fail(st, t, j, err); return }
      const tpl = st.templates.find((x) => x.id === io.template)!
      m = { id: uuid(), stationId: t.stationId, name: `新装入${tpl.name}`, barcode: `NEW-${Date.now().toString().slice(-8)}`, barcodeType: 'Code 128', lot: '人工上料', templateId: io.template, stackId: io.mount, site: io.site, status: '可用', registered: false, revision: 1, history: [{ time: nowText(), text: `任务 ${t.id.slice(0, 8)} 人工上料` }] }
      if (apply) {
        st.materials.push(m)
        const reagent = st.reagents.find((r) => r.stationId === t.stationId)
        if (sourceUuid && reagent && io.quantity && io.unit && tpl.maxVolumeUl) {
          const cap = convert(tpl.maxVolumeUl, 'µL', io.unit) ?? io.quantity
          const amount = Math.min(cap, io.quantity)
          st.stocks.push({ id: uuid(), stationId: t.stationId, reagentId: reagent.id, materialId: m.id, name: reagent.name, amount, unit: io.unit, capacity: cap, state: reagent.state, density: reagent.density, concentration: '', note: '', updatedAt: nowText(), version: 1, history: [{ time: nowText(), text: `随上料登记 ${amount} ${io.unit}`, delta: amount }] })
        }
      }
    } else if (io.mode === 'unload') {
      m = siteOccupant(st, io.mount, io.site)
      if (m && apply) {
        st.materials = st.materials.filter((x) => x.id !== m!.id)
        st.stocks = st.stocks.filter((x) => x.materialId !== m!.id)
        audit(st, t.stationId, `任务 ${t.id.slice(0, 8)} 卸下 ${m.name}（连同内容物移除）`)
      }
    } else if (io.mode === 'refill') {
      m = st.materials.find((x) => x.id === j.params.material)
      const stock = st.stocks.find((x) => x.materialId === m?.id)
      if (stock && apply) stockChange(stock, io.quantity ?? 0, `任务 ${t.id.slice(0, 8)} 人工补液 ${io.quantity} ${io.unit}`)
    }
    j.result = { success: 'true', material: m?.name ?? '' }
    j.status = '成功'
    if (sourceJob && m) {
      if (!apply) {
        // dry-run keeps the inventory untouched; bind whichever material exists for the remaining chain
        t.bindings[sourceUuid] = st.materials.some((x) => x.id === m!.id) ? m.id : st.materials.find((x) => x.templateId === io.template)?.id ?? ''
      } else {
        const r = stockNeed(st, m, sourceJob.node.source!, t.inputs)
        if ('error' in r && r.error) { fail(st, t, sourceJob, r.error); return }
        if (r.stock && available(st, r.stock, t.id) < r.amount!) { fail(st, t, sourceJob, '补料后余量仍不足'); return }
        bindSource(t, sourceJob, m, r.amount ?? 0, r.stock)
        sourceJob.result.sufficient = 'false'
      }
    }
    if (t.runMode === 'step') t.control = 'step_waiting'
  })
}

// ---------- experiments ----------

function stepInputsFor(wf: Workflow, step: WorkflowStep, task: Experiment['tasks'][number], runs: StepRun[]) {
  const fields = experimentFields(wf)
  const values: Record<string, string> = {}
  for (const input of step.inputs) {
    if (input.source === 'fixed') values[input.key] = input.fixedValue
    else if (input.source === 'experiment') {
      const key = fields.find((f) => f.inputKey === `${step.id}.${input.key}`)?.inputKey ?? input.key
      values[input.key] = task.inputs[key] || input.defaultValue || ''
    } else if (input.source === 'previous') {
      const idx = input.previousOutput.lastIndexOf('.')
      const run = runs.find((r) => r.taskId === task.id && r.stepId === input.previousOutput.slice(0, idx))
      values[input.key] = run?.outputs.find((o) => o.key === input.previousOutput.slice(idx + 1))?.value ?? ''
    } else values[input.key] = input.defaultValue ?? ''
  }
  return values
}

export function stepCheck(s: AppState, wf: Workflow): string[] {
  const errors: string[] = []
  if (!wf.steps.length) errors.push('至少添加一个步骤')
  wf.steps.forEach((step, i) => {
    const op = s.operations.find((o) => o.id === step.operationId)
    if (!op || !isPublished(op)) errors.push(`步骤「${step.name}」的工站操作未发布或已删除`)
    else if (op.revision !== step.revision) errors.push(`步骤「${step.name}」的工站操作已更新到修订 ${op.revision}，请刷新该步骤`)
    for (const input of step.inputs) {
      if (input.source === 'unset' && input.defaultValue === undefined && !input.nullable) errors.push(`步骤「${step.name}」的必填输入「${input.label}」没有来源`)
      if (input.source === 'fixed') { const e = validateField(input, input.fixedValue); if (e) errors.push(`步骤「${step.name}」：${e}`) }
      if (input.source === 'previous') {
        const ok = wf.steps.slice(0, i).some((p) => p.outputs.some((o) => `${p.id}.${o.key}` === input.previousOutput))
        if (!ok) errors.push(`步骤「${step.name}」的输入「${input.label}」没有选择有效的上游输出`)
      }
    }
  })
  if (wf.handoff) {
    const i = wf.steps.findIndex((x) => x.id === wf.handoff!.fromStepId)
    if (i < 0 || wf.steps[i + 1]?.stationId !== wf.handoff.toStationId) errors.push('交接设置与步骤顺序不一致：收货工站应为来源步骤的下一步')
  }
  return errors
}

export function experimentPreflight(s: AppState, exp: Experiment): Preflight {
  const wf = s.workflows.find((w) => w.id === exp.workflowId)
  const checks: Check[] = []
  if (!wf || wf.status !== '已发布') return { status: '无效', checks: [{ label: '实验流程', status: '无效', message: '请选择已发布的实验流程' }] }
  for (const e of stepCheck(s, wf)) checks.push({ label: '实验流程', status: '无效', message: e })
  if (!exp.tasks.length) checks.push({ label: '任务', status: '无效', message: '至少添加一个任务' })
  const fields = experimentFields(wf)
  const shown = new Set<string>()
  exp.tasks.forEach((task, ti) => {
    for (const f of fields) {
      const e = validateField(f, task.inputs[f.inputKey])
      if (e) checks.push({ label: `任务 ${ti + 1}`, status: '无效', message: e })
    }
    for (const step of wf.steps) {
      const op = s.operations.find((o) => o.id === step.operationId)
      const def = op && releaseDef(op)
      if (!op || !def) continue
      const values = stepInputsFor(wf, step, task, [])
      const relaxed = { ...def, inputs: def.inputs.filter((f) => step.inputs.find((i) => i.key === f.key)?.source !== 'previous') }
      for (const c of preflight(s, op, values, relaxed, 'normal', true).checks) {
        if (c.label === '输入' && c.status === '无效') continue
        const k = `${step.id}${c.message}`
        if (shown.has(k)) continue
        shown.add(k)
        checks.push({ ...c, label: `${step.name} · ${c.label}` })
      }
    }
  })
  const status = checks.some((c) => c.status === '无效') ? '无效' : checks.some((c) => c.status === '阻塞') ? '暂不可用' : '可运行'
  return { status, checks }
}

function dispatch(s: AppState, exp: Experiment, run: StepRun, step: WorkflowStep) {
  const wf = exp.snapshot!
  const op = s.operations.find((o) => o.id === step.operationId)
  const task = exp.tasks.find((t) => t.id === run.taskId)!
  const def = step.frozen ?? op?.release?.def
  if (!op || !def) { run.status = '失败'; return }
  const inputs = stepInputsFor(wf, step, task, exp.runs)
  const st = s.stations.find((x) => x.id === step.stationId)!
  run.inputs = inputKVs(def, inputs, s)
  if (st.status !== '在线') { run.status = '等待'; return }
  const created = createTask(s, { op, def, revision: step.revision, inputs, runMode: 'normal', description: `${exp.name} · ${task.name}`, experimentId: exp.id })
  s.stationTasks = [...s.stationTasks, created]
  run.stationTaskId = created.id
  run.status = '排队中'
}

export function submitExperiment(prev: AppState, expId: string): AppState {
  const s = structuredClone(prev)
  const exp = s.experiments.find((e) => e.id === expId)!
  const wf = structuredClone(s.workflows.find((w) => w.id === exp.workflowId)!)
  for (const step of wf.steps) step.frozen = structuredClone(s.operations.find((o) => o.id === step.operationId)?.release?.def)
  exp.snapshot = wf
  exp.status = '运行'
  exp.wizardStep = 4
  exp.updatedAt = nowText()
  exp.handoff = null
  exp.results = []
  exp.runs = exp.tasks.flatMap((task) => wf.steps.map((step, i) => ({
    taskId: task.id, stepId: step.id, name: step.name, stationId: step.stationId,
    stationName: s.stations.find((x) => x.id === step.stationId)?.name ?? '', index: i + 1,
    status: '未开始' as const, stationTaskId: '', inputs: [], outputs: [], duration: '',
  })))
  syncExperiment(s, exp)
  return s
}

function syncExperiment(s: AppState, exp: Experiment): Experiment {
  if (!exp.snapshot || !['运行', '等待', '取消中'].includes(exp.status)) return exp
  const wf = exp.snapshot
  let busy = false
  let waiting = false
  let failed = false
  for (const task of exp.tasks) {
    const runs = exp.runs.filter((r) => r.taskId === task.id)
    for (let i = 0; i < runs.length; i++) {
      const run = runs[i]
      const step = wf.steps[i]
      const st = s.stationTasks.find((t) => t.id === run.stationTaskId)
      if (run.stationTaskId && !st && run.status !== '已完成') run.status = '失败'
      if (st) {
        if (st.status === '排队中') run.status = '排队中'
        else if (st.status === '运行中' || st.status === '取消中') run.status = st.control ? '等待' : '运行中'
        else if (st.status === '成功') { run.status = '已完成'; run.outputs = outputKVs(st.def, st.outputs); run.duration = st.duration }
        else { run.status = '失败'; run.duration = st.duration }
      }
      if (run.status === '已完成' || run.status === '已跳过') continue
      if (run.status === '失败') { failed = true; break }
      if (!st) {
        if (exp.status === '取消中') break
        const h = wf.handoff
        if (i > 0 && h && runs[i - 1].stepId === h.fromStepId && exp.handoff?.status !== '已签收') {
          if (!exp.handoff) {
            exp.handoff = { from: runs[i - 1].stationName, to: run.stationName, sample: task.name, method: h.method, status: '等待领搬运', received: 0, total: exp.tasks.length }
            s.todos = [...s.todos.filter((t) => t.experimentId !== exp.id), { id: uid('todo'), kind: '物料交接', experimentId: exp.id, experimentName: exp.name, taskName: task.name, stationName: run.stationName }]
          }
          run.status = '等待'
          waiting = true
          break
        }
        dispatch(s, exp, run, step)
      }
      const status = run.status as StepRun['status']
      if (status === '等待') waiting = true
      else if (status === '失败') failed = true
      else busy = true
      break
    }
  }
  if (exp.status === '取消中') {
    if (!exp.runs.some((r) => s.stationTasks.some((t) => t.id === r.stationTaskId && isActive(t)))) exp.status = '取消'
    return exp
  }
  if (failed && !busy) {
    exp.status = '失败'
    s.todos = s.todos.filter((t) => t.experimentId !== exp.id)
  } else if (exp.runs.every((r) => r.status === '已完成' || r.status === '已跳过')) {
    exp.status = '成功'
    exp.results = exp.tasks.map((t) => ({ taskId: t.id, steps: exp.runs.filter((r) => r.taskId === t.id).map((r) => ({ name: r.name, stationName: r.stationName, outputs: r.outputs })) }))
  } else if (exp.status !== (busy || !waiting ? '运行' : '等待')) {
    exp.status = busy || !waiting ? '运行' : '等待'
    exp.updatedAt = nowText()
  }
  return exp
}

export function advanceHandoff(prev: AppState, expId: string): AppState {
  const s = structuredClone(prev)
  const exp = s.experiments.find((e) => e.id === expId)
  if (!exp?.handoff) return prev
  exp.updatedAt = nowText()
  if (exp.handoff.status === '等待领搬运') exp.handoff.status = '搬运中'
  else {
    exp.handoff.status = '已签收'
    exp.handoff.received = exp.handoff.total
    s.todos = s.todos.filter((t) => t.experimentId !== expId)
    syncExperiment(s, exp)
  }
  return s
}

export function cancelExperiment(prev: AppState, expId: string, reason: string): AppState {
  const s = structuredClone(prev)
  const exp = s.experiments.find((e) => e.id === expId)!
  exp.cancelReason = reason
  exp.status = '取消中'
  exp.updatedAt = nowText()
  exp.handoff = exp.handoff?.status === '已签收' ? exp.handoff : null
  s.todos = s.todos.filter((t) => t.experimentId !== expId)
  syncExperiment(s, exp)
  return s
}

export function runningCount(s: AppState, stationId: string) {
  return s.stationTasks.filter((t) => t.stationId === stationId && isActive(t)).length
}

export function stationSubtitle(s: AppState, st: Station) {
  if (st.status !== '在线') return st.status === '未接入' ? '未接入实验中心，工站独立运行' : '离线'
  const n = runningCount(s, st.id)
  return n ? `在线，有 ${n} 个进行中的任务` : '在线，等待任务'
}

export function currentTaskOf(s: AppState, deviceId: string) {
  for (const t of s.stationTasks) {
    if (!isActive(t)) continue
    const j = t.jobs.find((x) => x.deviceId === deviceId && (x.status === '运行中' || x.status === '失败' || x.status === '待核对'))
    if (j) return { task: t, job: j }
  }
  return null
}

// Seed helper: produce a finished task without touching inventory.
export function historicalTask(s: AppState, op: Operation, inputs: Record<string, string>, o: { id: string; at: string; duration: string; experimentId?: string }): StationTask {
  const t = createTask(s, { op, inputs, runMode: 'normal', id: o.id, experimentId: o.experimentId })
  t.status = '成功'
  t.createdAt = o.at
  t.duration = o.duration
  for (const j of t.jobs) {
    if (j.status === '已跳过') continue
    if (j.gate && evalCondition(j.gate, t.inputs) === !!j.gate.negate) { j.status = '已跳过'; j.blockReason = '未选中的分支'; continue }
    j.status = '成功'
    j.feedback = ['已派发', '完成']
    j.result = { success: 'true' }
    if (!j.deviceId && j.node.deviceType) j.deviceId = devicesFor(s, t.stationId, j.node)[0]?.id ?? ''
  }
  t.outputs = Object.fromEntries(t.def.outputs.map((x) => [x.key, outputValue(t, x.sample, x.type)]))
  t.events = [{ time: o.at, text: '任务成功' }, { time: o.at, text: `创建任务，冻结修订 ${t.revision}` }]
  return t
}

export function faultedTask(t: StationTask): StationTask {
  t.status = '运行中'
  t.control = 'error_waiting'
  t.createdAt = '2026-11-13 08:40:00'
  const stop = t.jobs.findIndex((j) => j.action === 'aliquot')
  for (const j of t.jobs.slice(0, stop)) {
    if (j.kind === 'source') { t.bindings[j.nodeUuid] = ({ stock_vial: 'stock_vial_001', aliquot_vial: 'aliquot_vial_001', tip_box: 'tip_box_001' } as Record<string, string>)[j.node.source!.template] }
    j.status = '已跳过'
    j.blockReason = '联调时已在现场完成准备'
    if (j.action === 'weigh') { j.status = '成功'; j.blockReason = ''; j.result = { measured_mass_g: '12.5' }; j.feedback = ['已派发', '完成'] }
  }
  const j = t.jobs[stop]
  j.status = '失败'
  j.error = '移液站报告故障码 E21：吸头检测失败'
  t.reservations = [{ stockId: 'stock-w', amount: 100, source: t.jobs[2].nodeUuid, consumeNode: j.nodeUuid }]
  t.events = [{ time: t.createdAt, text: `${j.title}：${j.error}` }, { time: t.createdAt, text: `创建任务，冻结修订 ${t.revision}` }]
  return t
}

export function deviceActionTask(s: AppState, d: Device, actionKey: string, params: Record<string, string>): StationTask {
  const type = s.deviceTypes.find((t) => t.id === d.typeId)!
  const a = type.actions.find((x) => x.key === actionKey)!
  const def: WorkflowDef = {
    name: `${d.name} · ${a.name}`, description: '设备单动作', tags: ['单动作'], kind: 'normal', inputs: a.params, outputs: [],
    nodes: [{ uuid: uuid(), kind: 'action', title: a.name, device: d.id, action: a.key, params: Object.fromEntries(a.params.map((p) => [p.key, `$${p.key}`])), confirmTimeout: a.alwaysConfirm ? 3600 : undefined }],
  }
  const op: Operation = { id: '', uuid: uuid(), stationId: d.stationId, file: '', revision: 0, def, draft: null, compile: 'applied', diagnostics: [], release: null, updatedAt: '' }
  return createTask(s, { op, inputs: params, runMode: 'normal', description: '直接执行单个设备动作' })
}

export function resetStation(prev: AppState, seed: AppState, stationId: string): AppState {
  const keep = <T extends { stationId: string }>(a: T[], b: T[]) => [...a.filter((x) => x.stationId !== stationId), ...structuredClone(b.filter((x) => x.stationId === stationId))]
  const s: AppState = {
    ...prev,
    devices: keep(prev.devices, seed.devices),
    stacks: keep(prev.stacks, seed.stacks),
    materials: keep(prev.materials, seed.materials),
    reagents: keep(prev.reagents, seed.reagents),
    stocks: keep(prev.stocks, seed.stocks),
    stationTasks: prev.stationTasks.filter((t) => t.stationId !== stationId),
    audits: [{ id: uid('audit'), stationId, time: nowText(), text: '重置本地数据，库存恢复为启动图初始状态' }, ...prev.audits.filter((a) => a.stationId !== stationId)],
  }
  return s
}
