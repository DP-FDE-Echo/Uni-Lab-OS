import { labSeed } from './lab'
import { uuid } from './lib'
import { createTask, historicalTask, inputKVs, outputKVs, faultedTask, stepsInputs } from './runtime'
import type { AppState, Experiment, StepRun, Workflow, WorkflowStep } from './types'

const opById = (id: string) => labSeed.operations.find((o) => o.id === id)!

function workflow(id: string, name: string, status: Workflow['status'], updatedAt: string): Workflow {
  const a = opById('op-mix')
  const b = opById('op-visc')
  const s1: WorkflowStep = { id: `${id}-1`, stationId: a.stationId, operationId: a.id, revision: a.revision, name: a.def.name, x: 120, y: 220, inputs: stepsInputs(a.def), outputs: a.def.outputs }
  const s2: WorkflowStep = { id: `${id}-2`, stationId: b.stationId, operationId: b.id, revision: b.revision, name: b.def.name, x: 460, y: 220, inputs: stepsInputs(b.def, s1), outputs: b.def.outputs }
  s2.inputs = s2.inputs.map((i) => (i.source === 'previous' ? i : { ...i, source: 'fixed', fixedValue: i.defaultValue ?? '' }))
  return {
    id, name, status, revision: 1, updatedAt, steps: [s1, s2], edges: [{ from: s1.id, to: s2.id }],
    handoff: { fromStepId: s1.id, toStationId: 'st-visc', material: 'sample', targetMaterial: 'visc_vial_20ml', method: '人工交接' },
  }
}

const workflows = [
  workflow('wf-demo', '光刻胶配液与黏度检测 · 使用示例', '草稿', '2026-11-13 09:10:00'),
  workflow('wf-pub', '光刻胶配液与黏度检测', '已发布', '2026-11-12 18:20:00'),
]
const pub = workflows[1]

function experiment(id: string, name: string, purpose: string, sample: string, updatedAt: string, extra: Partial<Experiment> = {}): Experiment {
  return {
    id, name, projectId: 'proj-1', purpose, workflowId: 'wf-pub', snapshot: null, status: '草稿', updatedAt, createdBy: '实验管理员',
    wizardStep: 2, preflightAt: '', cancelReason: '', handoff: null, notes: [], results: [], runs: [],
    tasks: [{ id: `${id}-task`, name: `样品 ${sample}`, note: '23 ℃，搅拌 10 分钟，黏度重复测量 3 次', inputs: { sample_id: sample, reagent_a_g: '8', reagent_b_g: '11.6', reagent_c_g: '0.4', stir_minutes: '10', temperature_c: '23', speed_mode: '标准' } }],
    ...extra,
  }
}

const draft = experiment('exp-draft', '光刻胶配液与黏度复测 · 示例批次', '验证 23 ℃、搅拌 10 分钟条件下的配液黏度', 'PR-20261113-01', '2026-11-13 09:24:00')
const snapshot = () => ({ ...structuredClone(pub), steps: pub.steps.map((s) => ({ ...structuredClone(s), frozen: structuredClone(opById(s.operationId).def) })) })
const running = experiment('exp-run', '光刻胶配液与黏度检测 · 第一批', '首批样品配液并复测黏度', 'PR-20261113-01', '2026-11-13 10:38:00', { status: '等待', wizardStep: 4, preflightAt: '10:12:41', snapshot: snapshot() })
const done = experiment('exp-done', '光刻胶配液与黏度检测 · 对照批', '对照批次完成后查看输出', 'PR-20261112-01', '2026-11-13 10:35:00', { status: '成功', wizardStep: 4, preflightAt: '09:40:00', snapshot: snapshot() })

const state: AppState = {
  ...labSeed,
  users: [
    { username: '实验管理员', password: '12345678', role: '管理员', status: '启用' },
    { username: '研究员李明', password: '12345678', role: '普通用户', status: '启用' },
    { username: '研究员陈佳', password: '12345678', role: '普通用户', status: '启用' },
  ],
  session: null,
  projects: [{ id: 'proj-1', name: '光刻胶工艺优化', description: '比较不同配液条件下的样品黏度' }],
  workflows,
  experiments: [draft, running, done],
  stationTasks: [],
  audits: [],
  todos: [],
}

function seedRun(exp: Experiment, index: number, at: string, duration: string, inputs: Record<string, string>): StepRun {
  const step = pub.steps[index]
  const op = opById(step.operationId)
  const t = historicalTask(state, op, inputs, { id: uuid(`${exp.id}-${index}`), at, duration, experimentId: exp.id })
  t.description = `${exp.name} · ${exp.tasks[0].name}`
  state.stationTasks.push(t)
  return { taskId: exp.tasks[0].id, stepId: step.id, name: step.name, stationId: step.stationId, stationName: state.stations.find((s) => s.id === step.stationId)!.name, index: index + 1, status: '已完成', stationTaskId: t.id, inputs: inputKVs(t.def, t.inputs), outputs: outputKVs(t.def, t.outputs), duration }
}

const doneA = seedRun(done, 0, '2026-11-13 09:41:00', '6 分 08 秒', done.tasks[0].inputs)
const doneB = seedRun(done, 1, '2026-11-13 10:20:00', '4 分 20 秒', { sample_id: 'PR-20261112-01', repeat: '3', target_site: 'B01' })
done.runs = [doneA, doneB]
done.results = [{ taskId: done.tasks[0].id, steps: done.runs.map((r) => ({ name: r.name, stationName: r.stationName, outputs: r.outputs })) }]
done.notes = [{ id: 'note-2', author: '实验管理员', time: '2026-11-13 10:36', content: '对照批黏度结果稳定，标准差 0.1 mPa·s。', taskId: done.tasks[0].id }]
done.handoff = { from: '配液工站', to: '黏度检测工站', sample: done.tasks[0].name, method: '人工交接', status: '已签收', received: 1, total: 1 }

const runA = seedRun(running, 0, '2026-11-13 10:13:00', '6 分 12 秒', running.tasks[0].inputs)
const second = pub.steps[1]
running.runs = [runA, { taskId: running.tasks[0].id, stepId: second.id, name: second.name, stationId: second.stationId, stationName: '黏度检测工站', index: 2, status: '等待', stationTaskId: '', inputs: [], outputs: [], duration: '' }]
running.handoff = { from: '配液工站', to: '黏度检测工站', sample: running.tasks[0].name, method: '人工交接', status: '等待领搬运', received: 0, total: 1 }
running.notes = [{ id: 'note-1', author: '实验管理员', time: '2026-11-13 10:30', content: '配液样品外观均匀，未见明显气泡。记录温度 23 ℃。待黏度复测。', taskId: running.tasks[0].id }]
state.todos.push({ id: 'todo-1', kind: '物料交接', experimentId: 'exp-run', experimentName: running.name, taskName: running.tasks[0].name, stationName: '黏度检测工站' })

const weigh = opById('op-weigh')
const old = historicalTask(state, weigh, { sample_id: 'ASSAY-2026-000', volume_ul: '100' }, { id: uuid('weigh-old'), at: '2026-11-12 19:00:00', duration: '3 分 40 秒' })
const faulted = createTask(state, { op: weigh, inputs: { sample_id: 'ASSAY-2026-000B', volume_ul: '100' }, runMode: 'normal', id: uuid('weigh-fault'), description: '联调试跑' })
state.stationTasks.push(old, faultedTask(faulted))

export const seed = state
