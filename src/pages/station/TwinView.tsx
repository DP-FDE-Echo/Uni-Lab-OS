import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { basisLabel, shortId, twinLabel } from '../../lib'
import { currentTaskOf, isActive } from '../../runtime'
import { useStation } from '../../station'

export function TwinView({ initialReplay, onDevice, onStack }: { initialReplay: string; onDevice: (id: string) => void; onStack: (id: string) => void }) {
  const { state, station, base, devices, stacks, materials, tasks } = useStation()
  const recordings = tasks.filter((t) => t.recorded && !isActive(t)).reverse()
  const [replay, setReplay] = useState(recordings.some((r) => r.id === initialReplay) ? initialReplay : '')
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(!!replay)
  const [speed, setSpeed] = useState(1)
  const [angle, setAngle] = useState(-30)
  const rec = recordings.find((r) => r.id === replay)
  const frames = rec ? rec.jobs.filter((j) => j.deviceId && j.status !== '已跳过') : []

  useEffect(() => {
    if (!playing || !frames.length) return
    const timer = window.setInterval(() => setFrame((f) => (f + 1) % frames.length), 1200 / speed)
    return () => window.clearInterval(timer)
  }, [playing, frames.length, speed])

  const current = frames[Math.min(frame, Math.max(0, frames.length - 1))]
  const { w, h } = station.deck
  const scale = 0.55
  const mode = station.config.twinMode

  return (
    <div className="twin" onClick={(e) => e.stopPropagation()}>
      <div className="twin-stage">
        <div className="twin-deck" style={{ width: w * scale, height: h * scale, transform: `rotateX(58deg) rotateZ(${angle}deg)` }}>
          {stacks.filter((s) => !s.deviceId).map((s) => {
            const count = materials.filter((m) => m.stackId === s.id && m.site).length
            return (
              <button key={s.id} className="t3d rack3d" style={{ left: s.x * scale, top: s.y * scale }} onClick={() => onStack(s.id)} title={s.name}>
                <span className="t3d-top" /><span className="t3d-front" /><span className="t3d-side" />
                <em style={{ transform: `translate(-50%, -100%) rotateZ(${-angle}deg) rotateX(-58deg)` }}>{s.name} {count}/{s.sites.length}</em>
              </button>
            )
          })}
          {devices.map((d) => {
            const live = currentTaskOf(state, d.id)
            const on = rec ? current?.deviceId === d.id : live?.job.status === '运行中'
            const anim = on && mode !== 'real'
            return (
              <button key={d.id} className={`t3d dev3d ${on ? 'on' : ''} ${anim ? 'move' : ''} ${d.online ? '' : 'off'} ${d.state === '故障' ? 'fault' : ''}`} style={{ left: d.x * scale, top: d.y * scale }} onClick={() => onDevice(d.id)} title={d.name}>
                <span className="t3d-top" /><span className="t3d-front" /><span className="t3d-side" />
                <span className="t3d-arm" />
                <em style={{ transform: `translate(-50%, -100%) rotateZ(${-angle}deg) rotateX(-58deg)` }}>{d.name}</em>
              </button>
            )
          })}
        </div>
      </div>
      <div className="twin-bar">
        <div className="btn-row">
          <select className="field" aria-label="观测来源" value={replay} onChange={(e) => { setReplay(e.target.value); setFrame(0); setPlaying(!!e.target.value) }}>
            <option value="">实时</option>
            {recordings.map((r) => <option key={r.id} value={r.id}>{r.createdAt} · {r.name} · {shortId(r.id)}</option>)}
          </select>
          <span className={`pill ${rec ? 'orange' : 'green'}`}>{rec ? '回放' : '实时'}</span>
          <span className="pill">{twinLabel[mode]} · {basisLabel[mode]}</span>
          <label className="inline-check">视角<input type="range" min={-80} max={80} value={angle} onChange={(e) => setAngle(Number(e.target.value))} /></label>
        </div>
        {rec ? <>
          {frames.length ? <>
            <div className="btn-row" style={{ marginTop: 8 }}>
              <button className="btn" onClick={() => setPlaying((p) => !p)}>{playing ? '暂停' : '播放'}</button>
              <select className="field" aria-label="倍率" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                {[0.5, 1, 2, 4].map((v) => <option key={v} value={v}>{v}×</option>)}
              </select>
              <input className="grow" type="range" aria-label="时间轴" min={0} max={frames.length - 1} value={frame} onChange={(e) => { setPlaying(false); setFrame(Number(e.target.value)) }} />
              <span>{frame + 1}/{frames.length}</span>
            </div>
            <div className="timeline">
              {frames.map((f, i) => <button key={f.id + i} className={i === frame ? 'on' : ''} title={f.title} onClick={() => { setPlaying(false); setFrame(i) }} />)}
            </div>
            <div>当前动作：<b>{current?.title}</b> · {devices.find((d) => d.id === current?.deviceId)?.name} · <Link to={`${base}/tasks/${rec.id}`}>查看任务</Link></div>
            <div className="hint">回放只展示历史观测，不会重新执行任务或改写库存。</div>
          </> : <div className="muted">这次录制没有设备动作。</div>}
        </> : (
          <div className="hint">
            {devices.filter((d) => currentTaskOf(state, d.id)?.job.status === '运行中').map((d) => `${d.name}：${currentTaskOf(state, d.id)!.job.title}`).join('；') || '当前没有正在运动的设备。'}
            {mode === 'real' && ' 真机模式已关闭机构推演，只标注正在执行的设备。'}
            {' '}演示环境以外接盒近似设备外形。
          </div>
        )}
      </div>
    </div>
  )
}
