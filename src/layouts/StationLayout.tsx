import { useState } from 'react'
import { NavLink, Navigate, Outlet, useNavigate, useParams } from 'react-router-dom'
import { IconClock, IconCube, IconDrop, IconFlow, IconGear, IconHome, IconPlus, LogoMark } from '../icons'
import { runModeLabel } from '../lib'
import { NewTaskModal } from '../pages/station/TasksPage'
import { isActive } from '../runtime'
import { useStore } from '../store'
import type { RunMode } from '../types'

const items = [
  { to: 'overview', label: '总览', icon: IconHome },
  { to: 'workflows', label: '工作流', icon: IconFlow },
  { to: 'tasks', label: '任务', icon: IconClock },
  { to: 'materials', label: '设备与物料', icon: IconCube },
  { to: 'reagents', label: '试剂', icon: IconDrop },
]

export function StationLayout() {
  const { stationId } = useParams()
  const { state } = useStore()
  const nav = useNavigate()
  const [mode, setMode] = useState<RunMode | null>(null)
  const [menu, setMenu] = useState(false)
  const station = state.stations.find((s) => s.id === stationId)
  if (!station) return <Navigate to="/stations" replace />
  const base = `/console/${stationId}`
  const attention = state.stationTasks.filter((t) => t.stationId === stationId && isActive(t) && (t.control === 'manual' || t.control === 'error_waiting')).length

  return (
    <div className="shell station-shell">
      <aside className="sidebar">
        <div className="brand">
          <LogoMark />
          <div>
            <strong>Uni-Lab</strong>
            <span>{station.name}</span>
          </div>
          <button className="icon-btn" style={{ marginLeft: 'auto' }} onClick={() => nav('/stations')} aria-label="返回实验中心">‹</button>
        </div>
        <div className="new-task">
          <button className="btn primary" onClick={() => setMode('normal')}><IconPlus /> 新建任务</button>
          <button className="btn primary caret" aria-label="选择运行方式" onClick={() => setMenu((v) => !v)}>▾</button>
          {menu && (
            <div className="menu">
              {(['normal', 'step', 'single_node'] as RunMode[]).map((m) => (
                <button key={m} disabled={m !== 'normal' && !station.config.capabilities.can_debug} onClick={() => { setMenu(false); setMode(m) }}>{runModeLabel[m]}运行</button>
              ))}
            </div>
          )}
        </div>
        <nav className="nav">
          {items.map((item) => (
            <NavLink key={item.to} to={`${base}/${item.to}`} className={({ isActive: on }) => (on ? 'active' : '')}>
              <item.icon />
              {item.label}
              {item.to === 'tasks' && attention > 0 && <span className="badge">{attention}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="side-foot nav">
          <NavLink to={`${base}/settings`} className={({ isActive: on }) => (on ? 'active' : '')}>
            <IconGear /> 设置
          </NavLink>
        </div>
      </aside>
      <div className="station-body" key={stationId}>
        <Outlet />
      </div>
      {mode && <NewTaskModal mode={mode} onClose={() => setMode(null)} />}
    </div>
  )
}
