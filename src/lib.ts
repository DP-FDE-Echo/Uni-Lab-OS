import type { Condition, FieldSpec, FieldType, Operation, ReagentStock, WorkflowNode } from './types'

export function nowText() {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`
}

export function uuid(seedText?: string) {
  let h = 2166136261
  const src = seedText ?? `${Math.random()}${Date.now()}${Math.random()}`
  let out = ''
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < src.length; i++) {
      h ^= src.charCodeAt(i) + round
      h = Math.imul(h, 16777619) >>> 0
    }
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
    out += h.toString(16).padStart(8, '0')
  }
  return `${out.slice(0, 8)}-${out.slice(8, 12)}-4${out.slice(13, 16)}-a${out.slice(17, 20)}-${out.slice(20, 32)}`
}

export const shortId = (id: string) => (id ? id.slice(0, 8) : '—')

export const fieldTypeLabel: Record<FieldType, string> = {
  string: '文本',
  integer: '整数',
  number: '小数',
  boolean: '布尔',
  enum: '枚举',
  list: '列表',
  dict: '字典',
  resource: '物料',
}

export const isRequired = (f: FieldSpec) => f.defaultValue === undefined && !f.nullable

export function fieldHint(f: FieldSpec) {
  const parts = [fieldTypeLabel[f.type]]
  if (f.unit) parts.push(f.unit)
  if (f.min !== undefined || f.max !== undefined) parts.push(`范围 ${f.min ?? '不限'} ~ ${f.max ?? '不限'}`)
  if (f.minLength !== undefined || f.maxLength !== undefined) parts.push(`长度 ${f.minLength ?? 0} ~ ${f.maxLength ?? '不限'}`)
  if (f.defaultValue !== undefined) parts.push(`默认 ${f.defaultValue}`)
  if (isRequired(f)) parts.push('必填')
  return parts.join(' · ')
}

export function validateField(f: FieldSpec, raw: string | undefined): string {
  const v = (raw ?? '').trim()
  if (!v) return isRequired(f) ? `缺少必填输入「${f.label}」` : ''
  if (f.type === 'number' || f.type === 'integer') {
    const n = Number(v)
    if (!Number.isFinite(n)) return `「${f.label}」需要数字`
    if (f.type === 'integer' && !Number.isInteger(n)) return `「${f.label}」需要整数`
    if (f.min !== undefined && n < f.min) return `「${f.label}」不能小于 ${f.min}${f.unit ?? ''}`
    if (f.max !== undefined && n > f.max) return `「${f.label}」不能大于 ${f.max}${f.unit ?? ''}`
  }
  if (f.type === 'string') {
    if (f.minLength !== undefined && v.length < f.minLength) return `「${f.label}」至少 ${f.minLength} 个字符`
    if (f.maxLength !== undefined && v.length > f.maxLength) return `「${f.label}」最多 ${f.maxLength} 个字符`
  }
  if (f.type === 'boolean' && v !== 'true' && v !== 'false') return `「${f.label}」需要布尔值`
  if (f.type === 'enum' && f.options && !f.options.includes(v)) return `「${f.label}」不在可选值内`
  if (f.type === 'list' || f.type === 'dict') {
    try {
      const parsed: unknown = JSON.parse(v)
      const ok = f.type === 'list' ? Array.isArray(parsed) : !!parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      if (!ok) return `「${f.label}」格式不正确`
    } catch {
      return `「${f.label}」需要合法的 JSON`
    }
  }
  return ''
}

export const defaultInputs = (fields: FieldSpec[]) =>
  Object.fromEntries(fields.map((f) => [f.key, f.defaultValue ?? '']))

export const volumeUnits = ['µL', 'mL', 'L']
export const massUnits = ['µg', 'mg', 'g', 'kg']
export const countUnits = ['个']

const factor: Record<string, [string, number]> = {
  'µL': ['v', 1], mL: ['v', 1000], L: ['v', 1e6],
  µg: ['m', 1], mg: ['m', 1000], g: ['m', 1e6], kg: ['m', 1e9],
  个: ['c', 1],
}

export function unitsFor(state: string) {
  return state === '固体' ? [...massUnits, ...countUnits] : [...volumeUnits, ...massUnits]
}

export function convert(value: number, from: string, to: string, stock?: Pick<ReagentStock, 'state' | 'density' | 'concentration'>): number | null {
  if (from === to) return value
  const a = factor[from]
  const b = factor[to]
  if (!a || !b) return null
  if (a[0] === b[0]) return (value * a[1]) / b[1]
  const density = Number(stock?.density)
  if (!stock || stock.state !== '液体' || !(density > 0) || stock.concentration) return null
  if (a[0] === 'v' && b[0] === 'm') return (value * a[1] * density * 1000) / b[1]
  if (a[0] === 'm' && b[0] === 'v') return (value * a[1]) / (density * 1000) / b[1]
  return null
}

export const round = (n: number) => Math.round(n * 1000) / 1000

export function walk(nodes: WorkflowNode[], fn: (n: WorkflowNode) => void) {
  for (const n of nodes) {
    fn(n)
    if (n.children) walk(n.children, fn)
    if (n.elseChildren) walk(n.elseChildren, fn)
  }
}

export function mapNodes(nodes: WorkflowNode[], fn: (n: WorkflowNode) => WorkflowNode): WorkflowNode[] {
  return nodes.map((n) => {
    const m = fn(n)
    return {
      ...m,
      children: m.children ? mapNodes(m.children, fn) : undefined,
      elseChildren: m.elseChildren ? mapNodes(m.elseChildren, fn) : undefined,
    }
  })
}

export function calls(nodes: WorkflowNode[]) {
  const out: string[] = []
  walk(nodes, (n) => { if (n.call) out.push(n.call) })
  return out
}

export const isPublished = (op: Operation) => !!op.release && op.release.revision === op.revision

export function evalCondition(c: Condition, vars: Record<string, string>) {
  const left = vars[c.key]
  if (left === undefined) return null
  const both = Number(left)
  const right = Number(c.value)
  switch (c.op) {
    case '==': return left === c.value
    case '!=': return left !== c.value
    case '>': return Number.isFinite(both) ? both > right : null
    case '>=': return Number.isFinite(both) ? both >= right : null
    case '<': return Number.isFinite(both) ? both < right : null
  }
}

export const conditionText = (c: Condition) => `${c.key} ${c.op} ${c.value}`

export const runModeLabel = { normal: '普通', step: '单步', single_node: '单节点' } as const
export const twinLabel = { sim: '纯仿真', twin: '数字孪生', real: '真机' } as const
export const basisLabel = { sim: '模拟值 simulated', twin: '估计值 estimated', real: '实际读回 observed' } as const
