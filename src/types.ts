export type Role = '管理员' | '普通用户'
export type AccountStatus = '启用' | '停用'

export type User = {
  username: string
  password: string
  role: Role
  status: AccountStatus
}

export type Project = {
  id: string
  name: string
  description: string
}

export type WorkflowStatus = '草稿' | '已发布'

export type InputSource = 'unset' | 'fixed' | 'experiment' | 'previous'

export type FieldType = 'string' | 'integer' | 'number' | 'boolean' | 'enum' | 'list' | 'dict' | 'resource'

export type FieldSpec = {
  key: string
  label: string
  type: FieldType
  unit?: string
  min?: number
  max?: number
  minLength?: number
  maxLength?: number
  options?: string[]
  templates?: string[]
  defaultValue?: string
  nullable?: boolean
  description?: string
}

export type OutputSpec = {
  key: string
  label: string
  type: FieldType
  unit?: string
  kind?: '实测值' | '指令值' | '记录'
  sample: string
}

export type StepInput = FieldSpec & {
  source: InputSource
  fixedValue: string
  previousOutput: string
}

export type WorkflowStep = {
  id: string
  stationId: string
  operationId: string
  revision: number
  name: string
  x: number
  y: number
  inputs: StepInput[]
  outputs: OutputSpec[]
  frozen?: WorkflowDef
}

export type Handoff = {
  fromStepId: string
  toStationId: string
  material: string
  targetMaterial: string
  method: '人工交接' | '设备搬运'
}

export type Workflow = {
  id: string
  name: string
  status: WorkflowStatus
  revision: number
  updatedAt: string
  steps: WorkflowStep[]
  handoff: Handoff | null
  edges: { from: string; to: string }[]
}

export type RuntimeMode = 'dry-run' | 'normal'
export type TwinMode = 'sim' | 'twin' | 'real'

export type Capabilities = {
  can_edit_definitions: boolean
  can_view_drafts: boolean
  can_run_unpublished: boolean
  can_debug: boolean
  can_execute_device_actions: boolean
}

export type StationConfig = {
  runtimeMode: RuntimeMode
  twinMode: TwinMode
  graph: string
  backendPort: number
  rosDomainId: number
  runtimeRosDomainId: number
  database: 'SQLite' | 'PostgreSQL'
  logLevel: 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR'
  recordTasks: boolean
  centerEnabled: boolean
  inventoryEnabled: boolean
  centerEndpoint: string
  httpBaseUrl: string
  publicHttpBaseUrl: string
  handoffPolicy: string
  transportRoute: string
  capabilities: Capabilities
}

export type Station = {
  id: string
  uuid: string
  instanceUuid: string
  name: string
  status: '在线' | '离线' | '未接入'
  pkg: { name: string; version: string; namespace: string }
  deck: { name: string; w: number; h: number }
  config: StationConfig
  pendingConfig: StationConfig | null
  startedAt: string
}

export type NodeKind =
  | 'action'
  | 'source'
  | 'io'
  | 'human'
  | 'inventory'
  | 'call'
  | 'group'
  | 'parallel'
  | 'if'
  | 'loop'
  | 'lock'

export type FlowRole = '主样品' | '分装样品' | '试剂' | '耗材'

export type SourceSpec = {
  template: string
  mount: string
  site: string
  role: FlowRole
  custody: '任务独占' | '共享来源'
  replenish?: boolean
  quantityKey?: string
  quantity?: number
  unit?: string
  consumeNode?: string
}

export type IoSpec = {
  mode: 'load' | 'unload' | 'refill'
  template: string
  mount: string
  site: string
  quantity?: number
  unit?: string
  reagentId?: string
}

export type Condition = { key: string; op: '==' | '!=' | '>' | '>=' | '<'; value: string }

export type WorkflowNode = {
  uuid: string
  kind: NodeKind
  title: string
  description?: string
  disabled?: boolean
  confirmTimeout?: number
  device?: string
  deviceType?: string
  action?: string
  params?: Record<string, string>
  transfer?: { source: string; mount: string; site: string }
  source?: SourceSpec
  io?: IoSpec
  form?: FieldSpec[]
  service?: string
  call?: string
  condition?: Condition
  maxIterations?: number
  lock?: string
  children?: WorkflowNode[]
  elseChildren?: WorkflowNode[]
}

export type WorkflowDef = {
  name: string
  description: string
  tags: string[]
  kind: 'normal' | 'experiment_operation'
  inputs: FieldSpec[]
  outputs: OutputSpec[]
  nodes: WorkflowNode[]
}

export type CompileState = 'applied' | 'unapplied_graph' | 'draft_invalid'

export type Operation = {
  id: string
  uuid: string
  stationId: string
  file: string
  revision: number
  def: WorkflowDef
  draft: WorkflowDef | null
  compile: CompileState
  diagnostics: string[]
  release: { revision: number; def: WorkflowDef; at: string } | null
  updatedAt: string
  notice?: string
}

export type DeviceAction = {
  key: string
  name: string
  description: string
  params: FieldSpec[]
  returns: string[]
  alwaysConfirm?: boolean
}

export type DeviceType = {
  id: string
  stationId: string
  name: string
  category: string[]
  description: string
  version: string
  protocol: string
  actions: DeviceAction[]
}

export type Device = {
  id: string
  stationId: string
  typeId: string
  name: string
  online: boolean
  blockReason: string
  state: '空闲' | '运行中' | '故障' | '离线' | '未知'
  props: { label: string; value: string }[]
  config: Record<string, string>
  x: number
  y: number
  level: '已定义' | '已加载' | '已连接' | '已联调' | '已验收'
}

export type ExperimentStatus = '草稿' | '等待' | '运行' | '成功' | '失败' | '取消' | '取消中'

export type TaskInput = Record<string, string>

export type ExperimentTask = {
  id: string
  name: string
  note: string
  inputs: TaskInput
}

export type StepRunStatus = '未开始' | '排队中' | '运行中' | '等待' | '已完成' | '失败' | '已跳过'

export type KV = { key?: string; label: string; value: string }

export type StepRun = {
  taskId: string
  stepId: string
  name: string
  stationId: string
  stationName: string
  index: number
  status: StepRunStatus
  stationTaskId: string
  inputs: KV[]
  outputs: KV[]
  duration: string
}

export type ExperimentNote = {
  id: string
  author: string
  time: string
  content: string
  taskId: string
}

export type Experiment = {
  id: string
  name: string
  projectId: string
  purpose: string
  workflowId: string
  snapshot: Workflow | null
  status: ExperimentStatus
  updatedAt: string
  createdBy: string
  tasks: ExperimentTask[]
  wizardStep: number
  preflightAt: string
  cancelReason: string
  handoff: {
    from: string
    to: string
    sample: string
    method: Handoff['method']
    status: '等待领搬运' | '搬运中' | '已签收'
    received: number
    total: number
  } | null
  runs: StepRun[]
  notes: ExperimentNote[]
  results: {
    taskId: string
    steps: { name: string; stationName: string; outputs: KV[] }[]
  }[]
}

export type MaterialKind = '容器' | '瓶子' | '孔板' | '吸头盒' | '弹夹' | '片状物料' | '组装成品' | '夹具'

export type MaterialTemplate = {
  id: string
  stationId: string
  name: string
  kind: MaterialKind
  category: string[]
  description: string
  version: string
  size: [number, number, number]
  maxVolumeUl?: number
  workingVolumeUl?: number
  wells?: { rows: number; cols: number }
  model: string
}

export type MaterialStatus = '可用' | '已使用' | '待检测' | '报废'

export type Material = {
  id: string
  stationId: string
  name: string
  barcode: string
  barcodeType: string
  lot: string
  templateId: string
  stackId: string
  site: string
  status: MaterialStatus
  registered: boolean
  revision: number
  usedWells?: number
  attrs?: Record<string, string>
  history: { time: string; text: string }[]
}

export type Site = {
  id: string
  label: string
  x: number
  y: number
  z: number
  size: [number, number, number]
  allowed: string[]
  visible: boolean
  disabled?: boolean
  group?: string
  description?: string
}

export type Stack = {
  id: string
  stationId: string
  name: string
  template: string
  barcode: string
  deviceId: string
  x: number
  y: number
  cols: number
  layout: string
  registered: boolean
  sites: Site[]
}

export type Reagent = {
  id: string
  stationId: string
  name: string
  englishName: string
  aliases: string
  cas: string
  state: string
  formula: string
  smiles: string
  mw: string
  density: string
  description: string
}

export type ReagentStock = {
  id: string
  stationId: string
  reagentId: string
  materialId: string
  name: string
  amount: number
  unit: string
  capacity: number
  state: string
  density: string
  concentration: string
  note: string
  updatedAt: string
  version: number
  history: { time: string; text: string; delta?: number }[]
}

export type RunMode = 'normal' | 'step' | 'single_node'

export type StationTaskStatus = '排队中' | '运行中' | '取消中' | '成功' | '失败' | '取消' | '超时'

export type JobStatus = '未开始' | '运行中' | '成功' | '失败' | '已跳过' | '取消' | '待核对'

export type Job = {
  id: string
  nodeUuid: string
  kind: NodeKind
  title: string
  path: string[]
  deviceId: string
  action: string
  status: JobStatus
  params: Record<string, string>
  feedback: string[]
  result: Record<string, string>
  error: string
  blockReason: string
  node: WorkflowNode
  progress: number
  gate?: Condition & { negate?: boolean }
  iteration?: { index: number; max: number; loopUuid: string; until: Condition }
  manual?: 'pending' | 'approved' | 'rejected'
}

export type StationTask = {
  id: string
  stationId: string
  operationId: string
  name: string
  revision: number
  def: WorkflowDef
  runMode: RunMode
  runtimeMode: RuntimeMode
  priority: 'normal' | 'high'
  description: string
  status: StationTaskStatus
  control: '' | 'paused' | 'error_waiting' | 'manual' | 'step_waiting'
  inputs: Record<string, string>
  outputs: Record<string, string>
  jobs: Job[]
  bindings: Record<string, string>
  reservations: { stockId: string; amount: number; source: string; consumeNode: string }[]
  events: { time: string; text: string }[]
  traceId: string
  createdAt: string
  ticks: number
  duration: string
  experimentId: string
  recorded: boolean
  locks: string[]
  allowedSteps: number
}

export type TodoItem = {
  id: string
  kind: string
  experimentId: string
  experimentName: string
  taskName: string
  stationName: string
}

export type AuditItem = { id: string; stationId: string; time: string; text: string }

export type AppState = {
  users: User[]
  session: string | null
  projects: Project[]
  workflows: Workflow[]
  stations: Station[]
  operations: Operation[]
  deviceTypes: DeviceType[]
  devices: Device[]
  templates: MaterialTemplate[]
  experiments: Experiment[]
  stacks: Stack[]
  materials: Material[]
  reagents: Reagent[]
  stocks: ReagentStock[]
  stationTasks: StationTask[]
  audits: AuditItem[]
  todos: TodoItem[]
}
