import { useParams } from 'react-router-dom'
import { useStore } from './store'

export function useStation() {
  const { stationId } = useParams()
  const { state, setState } = useStore()
  const station = state.stations.find((s) => s.id === stationId)!
  const own = <T extends { stationId: string }>(list: T[]) => list.filter((x) => x.stationId === stationId)
  return {
    state, setState, station, base: `/console/${stationId}`,
    operations: own(state.operations),
    devices: own(state.devices),
    deviceTypes: own(state.deviceTypes),
    templates: own(state.templates),
    stacks: own(state.stacks),
    materials: own(state.materials),
    reagents: own(state.reagents),
    stocks: own(state.stocks),
    tasks: own(state.stationTasks),
    audits: own(state.audits),
  }
}
