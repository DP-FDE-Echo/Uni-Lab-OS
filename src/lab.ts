import { uuid } from './lib'
import type {
  AppState, Device, DeviceAction, DeviceType, FieldSpec, Material, MaterialTemplate, Operation, OutputSpec,
  Reagent, ReagentStock, Site, Stack, Station, StationConfig, WorkflowDef, WorkflowNode,
} from './types'

const T0 = '2026-11-12 18:00:00'

const f = (key: string, label: string, type: FieldSpec['type'], extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, type, ...extra })
const act = (key: string, name: string, description: string, params: FieldSpec[], returns: string[], alwaysConfirm = false): DeviceAction => ({ key, name, description, params, returns, alwaysConfirm })
const mat = (key: string, label: string, templates: string[]) => f(key, label, 'resource', { templates })

function sites(labels: string[], allowed: string[], cols: number, size: [number, number, number], extra: Partial<Site> = {}): Site[] {
  return labels.map((label, i) => ({
    id: label, label, allowed, size, visible: true,
    x: 10 + (i % cols) * (size[0] + 15), y: 10 + Math.floor(i / cols) * (size[1] + 15), z: 0, ...extra,
  }))
}

function node(id: string, kind: WorkflowNode['kind'], title: string, extra: Partial<WorkflowNode> = {}): WorkflowNode {
  return { uuid: uuid(id), kind, title, ...extra }
}
const device = (id: string, title: string, dev: string, action: string, params: Record<string, string> = {}, extra: Partial<WorkflowNode> = {}) =>
  node(id, 'action', title, { device: dev, action, params, ...extra })
const source = (id: string, title: string, spec: NonNullable<WorkflowNode['source']>) => node(id, 'source', title, { source: spec })
const move = (id: string, title: string, dev: string, src: string, mount: string, site: string) =>
  device(id, title, dev, 'transfer', { resource: `@${src}`, target_site: site }, { transfer: { source: src, mount, site } })

function op(id: string, stationId: string, file: string, def: WorkflowDef, published: boolean, revision = 2): Operation {
  return {
    id, uuid: uuid(`wf:${id}`), stationId, file, revision, def, draft: null, compile: 'applied', diagnostics: [],
    release: published ? { revision, def: structuredClone(def), at: T0 } : null, updatedAt: T0,
  }
}

function config(i: number, extra: Partial<StationConfig> = {}): StationConfig {
  return {
    runtimeMode: 'normal', twinMode: 'sim', graph: 'deployment/graphs/integration.json', backendPort: 18410 + i,
    rosDomainId: 21 + i * 2, runtimeRosDomainId: 22 + i * 2, database: 'SQLite', logLevel: 'INFO', recordTasks: true,
    centerEnabled: true, inventoryEnabled: true, centerEndpoint: 'https://center.example.com',
    httpBaseUrl: `http://192.168.1.${20 + i}:${18410 + i}`, publicHttpBaseUrl: `https://station-0${i + 1}.lab.example.com`,
    handoffPolicy: 'policies/handoff.json', transportRoute: 'policies/routes.json',
    capabilities: { can_edit_definitions: true, can_view_drafts: true, can_run_unpublished: true, can_debug: true, can_execute_device_actions: true },
    ...extra,
  }
}

function station(id: string, name: string, pkg: string, i: number): Station {
  return {
    id, uuid: uuid(`st:${id}`), instanceUuid: uuid(`inst:${id}`), name, status: '在线',
    pkg: { name: pkg, version: '1.1.0', namespace: `community.${pkg}` },
    deck: { name: `${name}主工作台`, w: 1200, h: 600 },
    config: config(i), pendingConfig: null, startedAt: '2026-11-13 08:30:00',
  }
}

const VIAL = [30, 30, 60] as [number, number, number]
const SLOT = [40, 40, 70] as [number, number, number]

const MIX = 'st-mix'
const VISC = 'st-visc'
const WEIGH = 'st-weigh'

const stations = [
  station(MIX, '配液工站', 'mix_lab', 0),
  station(VISC, '黏度检测工站', 'visc_lab', 1),
  station(WEIGH, '称量分装工站', 'demo_lab', 2),
]
stations[2].config.centerEnabled = false
stations[2].config.inventoryEnabled = false
stations[2].status = '未接入'

const robotActions = (tpls: string[]) => [
  act('home', '回零', '机械臂回到安全原点', [], ['success']),
  act('transfer', '搬运', '从来源库位搬到目标库位，成功后更新库存位置', [mat('resource', '搬运物料', tpls), f('target_site', '目标库位', 'string')], ['success', 'resource', 'site']),
  act('reset', '复位', '故障后清除告警', [], ['success']),
]

const deviceTypes: DeviceType[] = [
  { id: 'mix_robot', stationId: MIX, name: '四轴机械臂', category: ['搬运', '机械臂'], description: '在台面各工位间搬运样品瓶', version: '1.1.0', protocol: 'PLC / OPC UA', actions: robotActions(['sample_vial_20ml']) },
  { id: 'balance', stationId: MIX, name: '电子天平', category: ['分析检测', '称量'], description: '读取容器质量', version: '1.0.0', protocol: '串口', actions: [
    act('tare', '去皮', '将当前读数清零', [], ['success']),
    act('weigh', '称量', '读取实测质量，单位 g', [mat('vial', '称量容器', ['sample_vial_20ml'])], ['success', 'measured_mass_g']),
  ] },
  { id: 'doser', stationId: MIX, name: '投料泵', category: ['液体处理', '泵'], description: '按质量定量投料', version: '1.0.0', protocol: 'TCP', actions: [
    act('dose', '定量投料', '按目标质量投料，单位 g，允许 0 到 20', [f('mass_g', '目标质量', 'number', { unit: 'g', min: 0, max: 20, defaultValue: '5' })], ['success', 'commanded_mass_g']),
    act('stop', '停止', '立即停止泵', [], ['success']),
  ] },
  { id: 'stirrer', stationId: MIX, name: '磁力搅拌器', category: ['反应', '搅拌'], description: '恒温搅拌样品', version: '1.2.0', protocol: '上位机 API / SDK', actions: [
    act('stir', '恒温搅拌', '按温度和时间搅拌', [
      f('temperature_c', '温度', 'number', { unit: '℃', min: 10, max: 80, defaultValue: '23' }),
      f('minutes', '时间', 'integer', { unit: 'min', min: 1, max: 120, defaultValue: '10' }),
    ], ['success', 'actual_temperature_c']),
  ] },
  { id: 'viscometer', stationId: VISC, name: '旋转黏度计', category: ['分析检测', '黏度'], description: '测量液体黏度', version: '2.0.1', protocol: '上位机 HTTP', actions: [
    act('calibrate', '校准', '用标准液校准', [], ['success'], true),
    act('measure', '测量黏度', '重复测量并返回平均值，单位 mPa·s', [f('repeat', '测量次数', 'integer', { unit: '次', min: 1, max: 10, defaultValue: '3' })], ['success', 'viscosity_mpas', 'stddev_mpas']),
    act('clean', '清洗转子', '清洗测量转子', [], ['success']),
  ] },
  { id: 'visc_robot', stationId: VISC, name: '取放机械臂', category: ['搬运', '机械臂'], description: '在检测位与成品架间搬运', version: '1.0.0', protocol: '串口', actions: robotActions(['visc_vial_20ml']) },
  { id: 'transport_robot', stationId: WEIGH, name: '搬运机器人', category: ['搬运', 'simulation'], description: '演示用模拟搬运机器人', version: '0.1.0', protocol: '模拟设备', actions: robotActions(['stock_vial', 'aliquot_vial']) },
  { id: 'balance_station_sim', stationId: WEIGH, name: '天平站', category: ['分析检测', '称量'], description: '称量母液瓶', version: '0.1.0', protocol: '模拟设备', actions: [
    act('weigh', '称量母液瓶', '返回模拟称量质量', [mat('resource', '母液瓶', ['stock_vial'])], ['success', 'measured_mass_g']),
  ] },
  { id: 'pipette_station_sim', stationId: WEIGH, name: '移液站', category: ['液体处理', '移液'], description: '按体积分装', version: '0.1.0', protocol: '模拟设备', actions: [
    act('aliquot', '分装', '单位 µL，允许 1 到 5000', [f('volume_ul', '分装体积', 'integer', { unit: 'µL', min: 1, max: 5000, defaultValue: '200' })], ['success', 'commanded_volume_ul']),
  ] },
  { id: 'cap_station_sim', stationId: WEIGH, name: '封盖站', category: ['封装'], description: '给分装瓶盖盖', version: '0.1.0', protocol: '模拟设备', actions: [
    act('close_cap', '封盖', '封盖并记录样品编号', [f('sample_id', '样品编号', 'string', { defaultValue: '' })], ['success', 'message']),
  ] },
]

const dev = (id: string, stationId: string, typeId: string, name: string, x: number, y: number, props: Device['props'], extra: Partial<Device> = {}): Device => ({
  id, stationId, typeId, name, online: true, blockReason: '', state: '空闲', props, x, y, level: '已验收',
  config: { endpoint: 'sim://local', command_timeout_seconds: '120', auto_connect: 'false' }, ...extra,
})

const devices: Device[] = [
  dev('mix_robot_01', MIX, 'mix_robot', '配液机械臂', 520, 300, [{ label: '夹爪', value: '空载' }, { label: '故障码', value: '0' }]),
  dev('balance_01', MIX, 'balance', '电子天平', 380, 120, [{ label: '读数', value: '0.000 g' }], { config: { port: 'COM3', baudrate: '9600', timeout: '2.0' } }),
  dev('doser_01', MIX, 'doser', '一号投料泵', 640, 110, [{ label: '转速', value: '0 rpm' }]),
  dev('doser_02', MIX, 'doser', '二号投料泵', 820, 110, [{ label: '转速', value: '0 rpm' }], { online: false, state: '离线', blockReason: '连接超时，等待重新注册', level: '已联调' }),
  dev('stirrer_01', MIX, 'stirrer', '磁力搅拌器', 950, 330, [{ label: '温度', value: '22.8 ℃' }, { label: '转速', value: '0 rpm' }]),
  dev('viscometer_01', VISC, 'viscometer', '黏度计', 560, 180, [{ label: '样品温度', value: '23.0 ℃' }], { config: { base_url: 'http://10.0.0.12:8000', credential_env: 'VISC_TOKEN' } }),
  dev('visc_robot_01', VISC, 'visc_robot', '检测机械臂', 560, 420, [{ label: '夹爪', value: '空载' }]),
  dev('transport_robot_01', WEIGH, 'transport_robot', '搬运机器人', 580, 420, [{ label: '夹爪', value: '空载' }], { level: '已联调' }),
  dev('balance_station_01', WEIGH, 'balance_station_sim', '天平站 1', 420, 120, [{ label: '读数', value: '0.0 g' }], { level: '已联调' }),
  dev('pipette_station_01', WEIGH, 'pipette_station_sim', '移液站 1', 700, 120, [{ label: '吸头', value: '未装' }], { state: '故障', level: '已联调', props: [{ label: '吸头', value: '未装' }, { label: '故障码', value: 'E21' }] }),
  dev('cap_station_01', WEIGH, 'cap_station_sim', '封盖站 1', 980, 140, [{ label: '状态码', value: '0' }], { level: '已联调' }),
]

const tpl = (id: string, stationId: string, name: string, kind: MaterialTemplate['kind'], extra: Partial<MaterialTemplate> = {}): MaterialTemplate => ({
  id, stationId, name, kind, category: ['container', id], description: `${name}，可在工站台面内转运`, version: '1.0.0',
  size: VIAL, maxVolumeUl: 20000, workingVolumeUl: 16000, model: '外接盒（仅用于页面布局）', ...extra,
})

const templates: MaterialTemplate[] = [
  tpl('sample_vial_20ml', MIX, '20 mL 样品瓶', '瓶子'),
  tpl('reagent_bottle_500ml', MIX, '500 mL 试剂瓶', '瓶子', { category: ['container', 'liquid_reagent'], size: [70, 70, 120], maxVolumeUl: 500000, workingVolumeUl: 450000, model: 'USD 轻量模型' }),
  tpl('powder_jar', MIX, '100 g 粉料罐', '容器', { category: ['container', 'powder_reagent'], size: [60, 60, 80], maxVolumeUl: 150000, workingVolumeUl: 120000 }),
  tpl('visc_vial_20ml', VISC, '配液样品瓶', '瓶子'),
  tpl('plate_96', VISC, '96 孔校准板', '孔板', { category: ['plate'], size: [127, 85, 14], maxVolumeUl: undefined, workingVolumeUl: undefined, wells: { rows: 8, cols: 12 } }),
  tpl('lid_plate', VISC, '板盖', '夹具', { category: ['fixture'], size: [128, 86, 8], maxVolumeUl: undefined, workingVolumeUl: undefined }),
  tpl('stock_vial', WEIGH, '标准样品母液瓶', '瓶子', { maxVolumeUl: 10000, workingVolumeUl: 8000 }),
  tpl('aliquot_vial', WEIGH, '分装样品瓶', '瓶子', { maxVolumeUl: 6000, workingVolumeUl: 5000 }),
  tpl('tip_box', WEIGH, '200 µL 吸头盒', '吸头盒', { category: ['tip_rack'], size: [127, 85, 60], maxVolumeUl: undefined, workingVolumeUl: undefined, wells: { rows: 8, cols: 12 } }),
]

const rack = (id: string, stationId: string, name: string, template: string, list: Site[], x: number, y: number, cols = 2, deviceId = ''): Stack => ({
  id, stationId, name, template, barcode: deviceId ? '' : `RACK-${id.toUpperCase()}`, deviceId, x, y, cols, layout: '行优先 row-major', registered: false, sites: list,
})

const stacks: Stack[] = [
  rack('sample_rack_01', MIX, '配液样品暂存架', 'sample_rack_6', sites(['A01', 'A02', 'A03', 'A04', 'A05', 'A06'], ['sample_vial_20ml'], 3, SLOT), 80, 80, 3),
  rack('reagent_rack_01', MIX, '试剂架', 'reagent_rack_3', sites(['R01', 'R02', 'R03'], ['reagent_bottle_500ml', 'powder_jar'], 3, [80, 80, 140]), 80, 380, 3),
  rack('balance_mount', MIX, '称量位', 'balance_mount_1', sites(['BAL1'], ['sample_vial_20ml'], 1, SLOT), 380, 120, 1, 'balance_01'),
  rack('stir_mount', MIX, '搅拌位', 'stir_mount_2', sites(['ST1', 'ST2'], ['sample_vial_20ml'], 2, SLOT, { group: 'stir_targets' }), 950, 330, 2, 'stirrer_01'),
  rack('gripper_mix', MIX, '夹爪', 'gripper_1', sites(['GRIPPER'], ['sample_vial_20ml'], 1, SLOT, { visible: false, description: '机械臂夹持位' }), 520, 300, 1, 'mix_robot_01'),
  rack('visc_in', VISC, '待检样品架', 'visc_rack_4', sites(['IN1', 'IN2', 'IN3', 'IN4'], ['visc_vial_20ml'], 2, SLOT), 80, 80),
  rack('visc_out', VISC, '检测完成架', 'visc_rack_4', sites(['B01', 'B02', 'B03', 'B04'], ['visc_vial_20ml'], 2, SLOT), 900, 80),
  rack('visc_aux', VISC, '校准耗材位', 'plate_carrier_2', sites(['P01', 'P02'], ['plate_96', 'lid_plate'], 1, [130, 90, 20]), 80, 380, 1),
  rack('visc_mount', VISC, '测量位', 'visc_mount_1', sites(['M01'], ['visc_vial_20ml'], 1, SLOT), 560, 180, 1, 'viscometer_01'),
  rack('source_rack', WEIGH, '原料载架', 'source_rack_2', [...sites(['S01'], ['stock_vial'], 1, SLOT), ...sites(['E01'], ['aliquot_vial'], 1, SLOT, { x: 70 })], 80, 80),
  rack('tip_warehouse', WEIGH, '吸头仓', 'tip_warehouse_1', sites(['T01'], ['tip_box'], 1, [130, 90, 70]), 80, 380, 1),
  rack('balance_process_rack', WEIGH, '称量工艺位', 'balance_process_rack', sites(['BAL1'], ['stock_vial'], 1, SLOT), 420, 120, 1, 'balance_station_01'),
  rack('pipette_process_rack', WEIGH, '移液工艺位', 'pipette_process_rack', [...sites(['PIP_S'], ['stock_vial'], 1, SLOT), ...sites(['PIP_T'], ['aliquot_vial'], 1, SLOT, { x: 70, group: 'pipette_target_sites' })], 700, 120, 2, 'pipette_station_01'),
  rack('cap_process_rack', WEIGH, '封盖工艺位', 'cap_process_rack', sites(['CAP1'], ['aliquot_vial'], 1, SLOT), 980, 140, 1, 'cap_station_01'),
  rack('finished_rack', WEIGH, '成品区', 'finished_rack_2', [...sites(['F01'], ['aliquot_vial'], 1, SLOT), ...sites(['F02'], ['aliquot_vial'], 1, SLOT, { x: 70, disabled: true, description: '被机械结构占用，已停用' })], 900, 400),
  rack('used_rack', WEIGH, '已用母液区', 'used_rack_1', sites(['U01'], ['stock_vial'], 1, SLOT), 380, 400, 1),
]

const m = (id: string, stationId: string, name: string, barcode: string, templateId: string, stackId: string, site: string, extra: Partial<Material> = {}): Material => ({
  id, stationId, name, barcode, barcodeType: 'Code 128', lot: 'LOT-202611', templateId, stackId, site, status: '可用',
  registered: false, revision: 1, history: [{ time: T0, text: `按启动图登记于 ${site}` }], ...extra,
})

const materials: Material[] = [
  m('mat-1', MIX, '配液样品 02', 'PR-20261112-02', 'sample_vial_20ml', 'sample_rack_01', 'A01', { status: '待检测' }),
  m('mat-2', MIX, '空样品瓶 01', 'EMPTY-001', 'sample_vial_20ml', 'sample_rack_01', 'A02'),
  m('mat-3', MIX, '空样品瓶 02', 'EMPTY-002', 'sample_vial_20ml', 'sample_rack_01', 'A03'),
  m('mat-4', MIX, '空样品瓶 03', 'EMPTY-003', 'sample_vial_20ml', 'sample_rack_01', 'A04'),
  m('mat-5', MIX, '试剂 A 储液瓶', 'REAGENT-A01', 'reagent_bottle_500ml', 'reagent_rack_01', 'R01'),
  m('mat-6', MIX, '试剂 B 储液瓶', 'REAGENT-B01', 'reagent_bottle_500ml', 'reagent_rack_01', 'R02'),
  m('mat-7', MIX, '试剂 C 粉料罐', 'REAGENT-C01', 'powder_jar', 'reagent_rack_01', 'R03'),
  m('vmat-1', VISC, '对照样品瓶', 'VC-0001', 'visc_vial_20ml', 'visc_out', 'B02', { status: '已使用', registered: true }),
  m('vmat-2', VISC, '待检空瓶', 'VC-0002', 'visc_vial_20ml', 'visc_in', 'IN1'),
  m('vmat-3', VISC, '校准板 01', 'PL-0001', 'plate_96', 'visc_aux', 'P01', { usedWells: 24 }),
  m('vmat-4', VISC, '板盖 01', 'LID-0001', 'lid_plate', 'visc_aux', 'P02', { barcodeType: 'Data Matrix' }),
  m('stock_vial_001', WEIGH, '标准样品母液 001', 'ASSAY-STOCK-001', 'stock_vial', 'source_rack', 'S01'),
  m('aliquot_vial_001', WEIGH, '空分装瓶 001', 'ASSAY-EMPTY-001', 'aliquot_vial', 'source_rack', 'E01'),
  m('tip_box_001', WEIGH, '吸头盒 001', 'TIP-001', 'tip_box', 'tip_warehouse', 'T01', { usedWells: 12 }),
]

const rg = (id: string, stationId: string, name: string, englishName: string, cas: string, formula: string, mw: string, density: string, state = '液体', smiles = ''): Reagent => ({
  id, stationId, name, englishName, aliases: '', cas, state, formula, smiles, mw, density, description: '',
})
const reagents: Reagent[] = [
  rg('rg-a', MIX, '试剂 A（乙醇）', 'ethanol', '64-17-5', 'C2H6O', '46.07', '0.789', '液体', 'CCO'),
  rg('rg-b', MIX, '试剂 B（异丙醇）', 'isopropanol', '67-63-0', 'C3H8O', '60.10', '0.786', '液体', 'CC(C)O'),
  rg('rg-c', MIX, '试剂 C（柠檬酸）', 'citric acid', '77-92-9', 'C6H8O7', '192.12', '1.66', '固体'),
  rg('rg-v', VISC, '标准黏度液', 'viscosity standard', '—', '—', '—', '0.920'),
  rg('rg-w', WEIGH, '标准样品母液', 'stock solution', '—', '—', '—', '1.000'),
]

const stock = (id: string, stationId: string, reagentId: string, materialId: string, amount: number, unit: string, capacity: number, extra: Partial<ReagentStock> = {}): ReagentStock => {
  const r = reagents.find((x) => x.id === reagentId)!
  return {
    id, stationId, reagentId, materialId, name: r.name, amount, unit, capacity, state: r.state, density: r.density,
    concentration: '', note: '', updatedAt: T0, version: 1, history: [{ time: T0, text: `录入库存 ${amount} ${unit}`, delta: amount }], ...extra,
  }
}
const stocks: ReagentStock[] = [
  stock('stock-a', MIX, 'rg-a', 'mat-5', 420, 'mL', 500),
  stock('stock-b', MIX, 'rg-b', 'mat-6', 360, 'mL', 500),
  stock('stock-c', MIX, 'rg-c', 'mat-7', 80, 'g', 100),
  stock('stock-w', WEIGH, 'rg-w', 'stock_vial_001', 150, 'µL', 10000),
]

const out = (key: string, label: string, type: OutputSpec['type'], sample: string, unit?: string, kind: OutputSpec['kind'] = '记录'): OutputSpec => ({ key, label, type, sample, unit, kind })

const stirOp = op('op-stir', MIX, 'mix_lab/experiment_operations/heat_stir.py', {
  name: '恒温搅拌', description: '按给定温度和时间搅拌，并回报实测温度', tags: ['搅拌'], kind: 'experiment_operation',
  inputs: [
    f('temperature_c', '温度', 'number', { unit: '℃', min: 10, max: 80, defaultValue: '23' }),
    f('stir_minutes', '搅拌时间', 'integer', { unit: 'min', min: 1, max: 120, defaultValue: '10' }),
  ],
  outputs: [out('actual_temperature_c', '实测温度', 'number', '23.1', '℃', '实测值')],
  nodes: [device('stir-1', '开始恒温搅拌', 'stirrer_01', 'stir', { temperature_c: '$temperature_c', minutes: '$stir_minutes' })],
}, true)

const reagentSource = (k: 'a' | 'b' | 'c', site: string, consume: string) => source(`mix-src-${k}`, `选取试剂 ${k.toUpperCase()}`, {
  template: k === 'c' ? 'powder_jar' : 'reagent_bottle_500ml', mount: 'reagent_rack_01', site, role: '试剂', custody: '共享来源',
  quantityKey: `reagent_${k}_g`, unit: 'g', consumeNode: uuid(consume),
})
const sid = (id: string) => uuid(id)

const mixOp = op('op-mix', MIX, 'mix_lab/workflows/dose_and_stir.py', {
  name: '定量投料与恒温搅拌', description: '取空样品瓶，按质量投入三种试剂并恒温搅拌', tags: ['配液'], kind: 'normal',
  inputs: [
    f('sample_id', '样品编号', 'string', { minLength: 3, maxLength: 32 }),
    f('reagent_a_g', '试剂 A 投料量', 'number', { unit: 'g', min: 0, max: 20, defaultValue: '8' }),
    f('reagent_b_g', '试剂 B 投料量', 'number', { unit: 'g', min: 0, max: 20, defaultValue: '11.6' }),
    f('reagent_c_g', '试剂 C 投料量', 'number', { unit: 'g', min: 0, max: 5, defaultValue: '0.4' }),
    f('stir_minutes', '搅拌时间', 'integer', { unit: 'min', min: 1, max: 120, defaultValue: '10' }),
    f('temperature_c', '温度', 'number', { unit: '℃', min: 10, max: 80, defaultValue: '23' }),
    f('speed_mode', '搅拌档位', 'enum', { options: ['标准', '低速'], defaultValue: '标准' }),
  ],
  outputs: [
    out('sample_id', '样品编号', 'string', '$sample_id'),
    out('total_mass_g', '配液总量', 'number', '$sum:reagent_a_g,reagent_b_g,reagent_c_g', 'g', '指令值'),
    out('measured_mass_g', '实测质量', 'number', '$sum:reagent_a_g,reagent_b_g,reagent_c_g', 'g', '实测值'),
    out('exit_site', '出站位置', 'string', '配液样品暂存架'),
  ],
  nodes: [
    source('mix-vial', '选取空样品瓶', { template: 'sample_vial_20ml', mount: 'sample_rack_01', site: 'A02', role: '主样品', custody: '任务独占' }),
    reagentSource('a', 'R01', 'mix-da'), reagentSource('b', 'R02', 'mix-db'), reagentSource('c', 'R03', 'mix-dc'),
    node('mix-g1', 'group', '定量投料', { children: [
      move('mix-mv1', '样品瓶送到称量位', 'mix_robot_01', sid('mix-vial'), 'balance_mount', 'BAL1'),
      device('mix-da', '投入试剂 A', 'doser_01', 'dose', { mass_g: '$reagent_a_g' }),
      device('mix-db', '投入试剂 B', '', 'dose', { mass_g: '$reagent_b_g' }, { deviceType: 'doser', description: '由运行时分配一台同类型投料泵' }),
      device('mix-dc', '投入试剂 C', 'doser_01', 'dose', { mass_g: '$reagent_c_g' }),
      device('mix-w', '称量成品', 'balance_01', 'weigh', { vial: `@${sid('mix-vial')}` }),
    ] }),
    move('mix-mv2', '样品瓶送到搅拌位', 'mix_robot_01', sid('mix-vial'), 'stir_mount', 'ST1'),
    node('mix-call', 'call', '调用恒温搅拌', { call: 'op-stir', params: { temperature_c: '$temperature_c', stir_minutes: '$stir_minutes' } }),
    move('mix-mv3', '样品瓶放回暂存架', 'mix_robot_01', sid('mix-vial'), 'sample_rack_01', 'A02'),
  ],
}, true, 3)

const loopOp = op('op-cal', MIX, 'mix_lab/workflows/balance_check.py', {
  name: '天平稳定性校验', description: '循环称量直到读数稳定，并检查校验模式', tags: ['校验'], kind: 'normal',
  inputs: [
    f('mode', '校验模式', 'enum', { options: ['快速', '完整'], defaultValue: '快速' }),
    f('settle_rounds', '期望稳定轮次', 'integer', { unit: '轮', min: 1, max: 10, defaultValue: '2' }),
    f('record_trace', '记录曲线', 'boolean', { defaultValue: 'true' }),
    f('weights', '参考砝码', 'list', { defaultValue: '[1, 5, 10]' }),
  ],
  outputs: [out('measured_mass_g', '校验读数', 'number', '10.002', 'g', '实测值')],
  nodes: [
    node('cal-p', 'parallel', '并行准备', { children: [
      device('cal-home', '机械臂回零', 'mix_robot_01', 'home'),
      device('cal-tare', '天平去皮', 'balance_01', 'tare'),
    ] }),
    node('cal-if', 'if', '按模式选择', {
      condition: { key: 'mode', op: '==', value: '完整' },
      children: [device('cal-reset', '机械臂复位', 'mix_robot_01', 'reset')],
      elseChildren: [device('cal-stop', '确认投料泵停止', 'doser_01', 'stop')],
    }),
    node('cal-lock', 'lock', '独占校验会话', { lock: 'calibration_session', children: [
      node('cal-loop', 'loop', '直到读数稳定', {
        maxIterations: 4, condition: { key: 'iteration', op: '>=', value: '$settle_rounds' },
        children: [device('cal-w', '称量', 'balance_01', 'weigh', { vial: 'reference' })],
      }),
    ] }),
    device('cal-skip', '备用去皮', 'balance_01', 'tare', {}, { disabled: true }),
  ],
}, false)

const viscOp = op('op-visc', VISC, 'visc_lab/workflows/measure_viscosity.py', {
  name: '样品黏度复测', description: '装样后重复测量黏度并放回检测完成架', tags: ['检测'], kind: 'normal',
  inputs: [
    f('sample_id', '样品编号', 'string', { minLength: 3, maxLength: 32 }),
    f('repeat', '测量次数', 'integer', { unit: '次', min: 1, max: 10, defaultValue: '3' }),
    f('target_site', '检测完成库位', 'enum', { options: ['B01', 'B03', 'B04'], defaultValue: 'B01' }),
  ],
  outputs: [
    out('sample_id', '样品编号', 'string', '$sample_id'),
    out('viscosity_mpas', '平均黏度', 'number', '12.1', 'mPa·s', '实测值'),
    out('stddev_mpas', '标准差', 'number', '0.1', 'mPa·s', '实测值'),
    out('storage_site', '存放位置', 'string', '$target_site'),
  ],
  nodes: [
    device('v-m', '测量黏度', 'viscometer_01', 'measure', { repeat: '$repeat' }),
    device('v-c', '清洗转子', 'viscometer_01', 'clean'),
    node('v-loc', 'inventory', '核对完成库位是否空闲', { service: 'site_occupant' }),
  ],
}, true)

const checkOp = op('op-visc-check', VISC, 'visc_lab/workflows/daily_check.py', {
  name: '黏度计日常校验', description: '人工确认校准后，填写外观判定并按结果分支', tags: ['校验'], kind: 'normal',
  inputs: [
    f('plate', '校准板', 'resource', { templates: ['plate_96'] }),
    f('options', '附加参数', 'dict', { defaultValue: '{"warmup_s": 30}' }),
    f('remark', '备注', 'string', { nullable: true }),
  ],
  outputs: [out('outcome', '外观判定', 'string', '$outcome')],
  nodes: [
    device('c-cal', '校准黏度计', 'viscometer_01', 'calibrate', {}, { confirmTimeout: 3600 }),
    node('c-form', 'human', '填写样品外观', {
      confirmTimeout: 1800,
      form: [f('outcome', '外观', 'enum', { options: ['合格', '不合格'] }), f('note', '备注', 'string', { defaultValue: '' })],
    }),
    node('c-if', 'if', '根据外观判定', {
      condition: { key: 'outcome', op: '==', value: '合格' },
      children: [device('c-m', '复测一遍', 'viscometer_01', 'measure', { repeat: '1' })],
      elseChildren: [node('c-used', 'inventory', '标记校准板已使用', { service: 'mark_used', params: { material: '$plate' } })],
    }),
  ],
}, false)

const capOp = op('op-cap', WEIGH, 'demo_lab/experiment_operations/cap_and_store.py', {
  name: '封盖并回库', description: '把分装瓶送去封盖，再放到成品库位', tags: ['封装'], kind: 'experiment_operation',
  inputs: [f('sample_id', '样品编号', 'string', { defaultValue: 'ASSAY-2026-001' })],
  outputs: [out('message', '封盖说明', 'string', '已封盖 $sample_id')],
  nodes: [
    device('cap-1', '封盖', 'cap_station_01', 'close_cap', { sample_id: '$sample_id' }),
  ],
}, true)

const weighOp = op('op-weigh', WEIGH, 'demo_lab/workflows/weigh_aliquot.py', {
  name: '标准样品称量分装', description: '母液不足时人工补液后分装，再封盖回库', tags: ['演示', '补料'], kind: 'normal',
  inputs: [
    f('sample_id', '样品编号', 'string', { defaultValue: 'ASSAY-2026-001' }),
    f('volume_ul', '分装体积', 'integer', { unit: 'µL', min: 1, max: 5000, defaultValue: '200' }),
  ],
  outputs: [
    out('measured_mass_g', '实测质量', 'number', '12.5', 'g', '实测值'),
    out('commanded_volume_ul', '指令体积', 'integer', '$volume_ul', 'µL', '指令值'),
  ],
  nodes: [
    source('w-empty', '选取空分装瓶', { template: 'aliquot_vial', mount: 'source_rack', site: 'E01', role: '分装样品', custody: '任务独占' }),
    source('w-tip', '选取吸头盒', { template: 'tip_box', mount: 'tip_warehouse', site: 'T01', role: '耗材', custody: '共享来源' }),
    source('w-stock', '选取母液瓶', { template: 'stock_vial', mount: 'source_rack', site: 'S01', role: '试剂', custody: '任务独占', replenish: true, quantityKey: 'volume_ul', unit: 'µL', consumeNode: sid('w-alq') }),
    node('w-par', 'parallel', '同时准备', { children: [
      move('w-m1', '母液瓶送到天平', 'transport_robot_01', sid('w-stock'), 'balance_process_rack', 'BAL1'),
      move('w-m2', '分装瓶送到移液位', 'transport_robot_01', sid('w-empty'), 'pipette_process_rack', 'PIP_T'),
    ] }),
    device('w-weigh', '称量母液瓶', 'balance_station_01', 'weigh', { resource: `@${sid('w-stock')}` }),
    move('w-m3', '母液瓶送到移液位', 'transport_robot_01', sid('w-stock'), 'pipette_process_rack', 'PIP_S'),
    device('w-alq', '分装', 'pipette_station_01', 'aliquot', { volume_ul: '$volume_ul' }),
    move('w-m4', '分装瓶送到封盖位', 'transport_robot_01', sid('w-empty'), 'cap_process_rack', 'CAP1'),
    node('w-cap', 'call', '调用封盖并回库', { call: 'op-cap', params: { sample_id: '$sample_id' } }),
    move('w-m5', '成品放入成品区', 'transport_robot_01', sid('w-empty'), 'finished_rack', 'F01'),
    move('w-m6', '母液放入已用区', 'transport_robot_01', sid('w-stock'), 'used_rack', 'U01'),
  ],
}, true)

const ioOp = op('op-io', MIX, 'mix_lab/workflows/load_and_unload.py', {
  name: '样品瓶上下料演练', description: '人工装入一只新样品瓶，搅拌后取走', tags: ['上下料'], kind: 'normal',
  inputs: [f('temperature_c', '温度', 'number', { unit: '℃', min: 10, max: 80, defaultValue: '25' })],
  outputs: [out('message', '结果', 'string', '上下料完成')],
  nodes: [
    node('io-load', 'io', '装入新样品瓶', { confirmTimeout: 1800, io: { mode: 'load', template: 'sample_vial_20ml', mount: 'stir_mount', site: 'ST2' } }),
    device('io-stir', '短时搅拌', 'stirrer_01', 'stir', { temperature_c: '$temperature_c', minutes: '2' }),
    node('io-unload', 'io', '取走样品瓶', { confirmTimeout: 1800, io: { mode: 'unload', template: 'sample_vial_20ml', mount: 'stir_mount', site: 'ST2' } }),
  ],
}, false)

export const labSeed: Pick<AppState, 'stations' | 'deviceTypes' | 'devices' | 'templates' | 'stacks' | 'materials' | 'reagents' | 'stocks' | 'operations'> = {
  stations, deviceTypes, devices, templates, stacks, materials, reagents, stocks,
  operations: [mixOp, stirOp, loopOp, ioOp, viscOp, checkOp, weighOp, capOp],
}
