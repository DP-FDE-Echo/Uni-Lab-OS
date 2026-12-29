import { useState, type ReactNode } from 'react'
import { fieldHint, isRequired } from './lib'
import type { Check, Preflight } from './runtime'
import type { FieldSpec, Material } from './types'

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  return (
    <div className="modal-mask" onMouseDown={onClose}>
      <div className={`modal modal-rel ${wide ? 'wide' : ''}`} onMouseDown={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose} aria-label="关闭">×</button>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}

const GREEN = ['成功', '已完成', '在线', '启用', '已发布', '可用', '通过', '可运行', '已签收', '已生效', '空闲', '已验收']
const BLUE = ['运行', '运行中', '草稿', '管理员', '运行时检查']
const ORANGE = ['等待', '等待领搬运', '搬运中', '取消中', '排队中', '暂不可用', '阻塞', '待核对', '待应用', '已暂停', '等待处理', '等待单步', '警告', '待检测', '未发布']
const RED = ['失败', '超时', '无效', '故障', '编译错误', '不可派发']

export function StatusPill({ status }: { status: string }) {
  const tone = GREEN.includes(status) ? 'green' : BLUE.includes(status) ? 'blue' : ORANGE.includes(status) ? 'orange' : RED.includes(status) ? 'red' : 'gray'
  return <span className={`pill ${tone}`}><i className="dot" />{status}</span>
}

export function FieldInput({ spec, value, onChange, materials = [] }: { spec: FieldSpec; value: string; onChange: (v: string) => void; materials?: Material[] }) {
  const common = { className: 'field full', value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }
  let input: ReactNode
  if (spec.type === 'enum' || spec.type === 'boolean' || spec.type === 'resource') {
    const options = spec.type === 'boolean' ? [['true', '是'], ['false', '否']]
      : spec.type === 'resource' ? materials.filter((m) => !spec.templates || spec.templates.includes(m.templateId)).map((m) => [m.id, `${m.name} / ${m.barcode}`])
        : (spec.options ?? []).map((o) => [o, o])
    input = (
      <select {...common}>
        <option value="">请选择</option>
        {options.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
    )
  } else if (spec.type === 'list' || spec.type === 'dict') {
    input = <textarea {...common} rows={2} />
  } else {
    input = <input {...common} inputMode={spec.type === 'number' || spec.type === 'integer' ? 'decimal' : undefined} />
  }
  return (
    <label className="field-block">
      <span className="lbl">
        {isRequired(spec) && <span className="req">*</span>}
        {spec.label}{spec.unit ? ` (${spec.unit})` : ''} <span className="muted">{spec.key}</span>
      </span>
      {input}
      <span className="hint">{spec.description ? `${spec.description} · ` : ''}{fieldHint(spec)}</span>
    </label>
  )
}

export function Checks({ result }: { result: Preflight }) {
  const order: Check['status'][] = ['无效', '阻塞', '运行时检查', '通过']
  const sorted = [...result.checks].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))
  return (
    <div className="checks">
      {sorted.map((c, i) => (
        <div key={i} className="check-line">
          <StatusPill status={c.status} />
          <div><b>{c.label}</b><div className="muted">{c.message}</div></div>
        </div>
      ))}
    </div>
  )
}

export function ReasonModal({ title, text, confirmText, onClose, onConfirm, extra }: {
  title: string; text: string; confirmText: string; onClose: () => void; onConfirm: (reason: string) => void; extra?: string
}) {
  const [reason, setReason] = useState('')
  const [ok, setOk] = useState(!extra)
  return (
    <Modal title={title} onClose={onClose}>
      <p className="banner">{text}</p>
      <label className="lbl"><span className="req">*</span>原因</label>
      <textarea className="field full" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      {extra && <label className="inline-check" style={{ marginTop: 10 }}><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />{extra}</label>}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>返回</button>
        <button className="btn primary" disabled={!reason.trim() || !ok} onClick={() => { onConfirm(reason.trim()); onClose() }}>{confirmText}</button>
      </div>
    </Modal>
  )
}

export function Line({ k, v }: { k: ReactNode; v: ReactNode }) {
  return <div className="detail-line"><span>{k}</span><b className="result-val">{v}</b></div>
}

export function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <span className="inline-check">
      <button type="button" className={`switch ${on ? 'on' : ''}`} onClick={onClick} aria-label={label} aria-pressed={on}><i /></button>
      {label}
    </span>
  )
}
