import http from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import {
  access,
  cp,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { createReadStream, existsSync, openSync, closeSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const RUNTIME = path.join(ROOT, 'runtime')
const LOGS = path.join(RUNTIME, 'logs')
const DSH_HOME = path.join(RUNTIME, 'dsh-home')
const WORKSPACE = path.join(RUNTIME, 'workspace')
const PROFILE_DIR = path.join(DSH_HOME, 'profiles', 'web')
const PROFILE_MANIFEST = path.join(PROFILE_DIR, 'package.json')
const PATCH_FILE = path.join(PROFILE_DIR, 'cordis.patch.yml')
const STATE_FILE = path.join(RUNTIME, 'state.json')
const PID_FILE = path.join(RUNTIME, 'dsh.pid')
const CONTROLLER_PID_FILE = path.join(RUNTIME, 'controller.pid')
const PROBE_STATUS_FILE = path.join(RUNTIME, 'probe-status.json')
const PROVIDER_COMMAND_FILE = path.join(RUNTIME, 'provider-command.json')
const PROVIDER_RESULT_FILE = path.join(RUNTIME, 'provider-result.json')
const CREDENTIALS_FILE = path.join(DSH_HOME, '.credentials.yaml')
const DSH_STDOUT = path.join(LOGS, 'dsh.stdout.log')
const DSH_STDERR = path.join(LOGS, 'dsh.stderr.log')
const PROBE_PLUGIN = path.join(ROOT, 'probe-plugin.mjs')
const WAREHOUSE_DIR = path.join(RUNTIME, 'warehouse', 'inbox')
const WAREHOUSE_INSTALLED_DIR = path.join(RUNTIME, 'warehouse', 'installed')
const WAREHOUSE_PACKED_DIR = path.join(RUNTIME, 'warehouse', 'packages')
const WAREHOUSE_PACK_STAGING_DIR = path.join(RUNTIME, 'warehouse', 'pack-staging')

function resolveNodeExe() {
  return process.env.DSH_LAB_NODE_EXE || process.execPath
}

function resolveDshBin() {
  const relativeEntry = path.join('@deepseek-ai', 'dsh', 'lib', 'bin.js')
  const candidates = []
  if (process.env.DSH_LAB_DSH_BIN) candidates.push(process.env.DSH_LAB_DSH_BIN)
  try {
    candidates.push(createRequire(import.meta.url).resolve('@deepseek-ai/dsh/lib/bin.js'))
  } catch {}
  if (process.platform === 'win32' && process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, 'npm', 'node_modules', relativeEntry))
  }
  candidates.push(path.join(path.dirname(process.execPath), 'node_modules', relativeEntry))
  candidates.push(path.join(path.dirname(process.execPath), 'lib', 'node_modules', relativeEntry))
  candidates.push(path.join(path.dirname(path.dirname(process.execPath)), 'lib', 'node_modules', relativeEntry))
  const npmCli = path.join(path.dirname(path.dirname(process.execPath)), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  if (existsSync(npmCli)) {
    const result = spawnSync(process.execPath, [npmCli, 'root', '-g'], { encoding: 'utf8', windowsHide: true })
    if (result.status === 0 && result.stdout) {
      candidates.push(path.join(result.stdout.trim(), relativeEntry))
    }
  }
  candidates.push(path.join('/usr/local/lib/node_modules', relativeEntry))
  candidates.push(path.join('/usr/lib/node_modules', relativeEntry))
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate
  }
  return null
}

const DSH_NOT_FOUND_HINT = 'DSH CLI was not found. Install it with `npm install -g @deepseek-ai/dsh`, or set DSH_LAB_DSH_BIN to the full path of @deepseek-ai/dsh/lib/bin.js, then restart the lab.'

const NODE_EXE = resolveNodeExe()
const DSH_BIN = resolveDshBin()
const CONTROL_HOST = '127.0.0.1'
const CONTROL_PORT = Number.parseInt(process.env.DSH_LAB_CONTROL_PORT ?? '3091', 10) || 3091
const DSH_HOST = '127.0.0.1'
const DSH_PORT = Number.parseInt(process.env.DSH_LAB_DSH_PORT ?? '3081', 10) || 3081
const PRODUCTION_URL = process.env.DSH_LAB_PRODUCTION_URL
  ?? `http://${process.env.DSH_LAB_PRODUCTION_HOST ?? '127.0.0.1'}:${Number.parseInt(process.env.DSH_LAB_PRODUCTION_PORT ?? '3080', 10) || 3080}`
const PRODUCTION_HOME = process.env.DSH_LAB_PRODUCTION_HOME ?? path.join(homedir(), '.dsh')
const PRODUCTION_PROFILE = process.env.DSH_LAB_PRODUCTION_PROFILE ?? 'web'

const QWEN_PROVIDER = 'qwen-dashscope'
const QWEN_MODEL = 'qwen-plus'
const QWEN_CREDENTIAL_REF = 'DASHSCOPE_API_KEY'
const DEEPSEEK_PROVIDER = 'deepseek-official'
const DEEPSEEK_MODEL = 'deepseek-v4-flash'
const PROVIDER_MANAGED_IDS = new Set(['llm-pi-ai', 'agent-default-model'])

const COMPONENTS = [
  { id: 'hotplug-probe', label: 'Probe Reactor', group: 'LAB', risk: 'safe' },
  { id: 'llm-deepseek', label: 'LLM Provider', group: 'EDGE', risk: 'safe' },
  { id: 'system-prompt', label: 'System Prompt', group: 'LOGIC', risk: 'medium' },
  { id: 'agent-loop', label: 'Agent Loop', group: 'LOGIC', risk: 'medium' },
  { id: 'tools', label: 'Tool Registry', group: 'CORE', risk: 'high' },
  { id: 'api-gateway', label: 'API Gateway', group: 'CORE', risk: 'high' },
  { id: 'session', label: 'Session Engine', group: 'CORE', risk: 'high' },
  { id: 'storage-json', label: 'JSON Storage', group: 'STATE', risk: 'high' },
  { id: 'webserver', label: 'Web Server', group: 'SURFACE', risk: 'high' },
  { id: 'tool-fs', label: 'File Tools', group: 'VISIBLE TOOL', risk: 'safe', panel: 'observable' },
  { id: 'tool-web', label: 'Web Tools', group: 'VISIBLE TOOL', risk: 'safe', panel: 'observable' },
  { id: 'tool-pwsh', label: 'PowerShell Tool', group: 'VISIBLE TOOL', risk: 'safe', panel: 'observable' },
  { id: 'ui-sidebar', label: 'Sidebar UI', group: 'VISIBLE UI', risk: 'medium', panel: 'observable', reloadPreview: true },
  { id: 'ui-settings', label: 'Settings UI', group: 'VISIBLE UI', risk: 'medium', panel: 'observable', reloadPreview: true },
  { id: 'ui-conversation', label: 'Conversation UI', group: 'VISIBLE UI', risk: 'medium', panel: 'observable', reloadPreview: true },
]

const defaultModules = Object.fromEntries(COMPONENTS.map((item) => [item.id, true]))
const defaultProviderComposition = {
  active: 'deepseek',
  deepseekMounted: true,
  qwenMounted: false,
  phase: 'idle',
  mode: 'seamless',
  target: null,
  steps: [],
  lastError: null,
  lastProbe: null,
  pidBefore: null,
  pidAfter: null,
  pidUnchanged: null,
  completedAt: null,
}
const defaultState = {
  revision: 0,
  probeVersion: 'ALPHA',
  modules: defaultModules,
  catalogOverrides: {},
  builds: [],
  importedPackages: [],
  stats: {},
  providerComposition: defaultProviderComposition,
  updatedAt: new Date().toISOString(),
  events: [],
}

let state = structuredClone(defaultState)
let childRef = null
let mutationQueue = Promise.resolve()
let profileReady = false
let catalogRows = []

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function exists(target) {
  try {
    await access(target)
    return true
  } catch {
    return false
  }
}

async function atomicWrite(target, content) {
  await mkdir(path.dirname(target), { recursive: true })
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temp, content, 'utf8')
  try {
    await rename(temp, target)
  } catch (error) {
    if (error?.code !== 'EEXIST' && error?.code !== 'EPERM') throw error
    await unlink(target).catch(() => {})
    await rename(temp, target)
  }
}

function normalizeState(raw) {
  const providerComposition = {
    ...structuredClone(defaultProviderComposition),
    ...(raw?.providerComposition ?? {}),
    steps: Array.isArray(raw?.providerComposition?.steps) ? raw.providerComposition.steps.slice(-12) : [],
  }
  return {
    ...structuredClone(defaultState),
    ...raw,
    modules: { ...defaultModules, ...(raw?.modules ?? {}) },
    catalogOverrides: { ...(raw?.catalogOverrides ?? {}) },
    builds: Array.isArray(raw?.builds) ? raw.builds.slice(-40) : [],
    importedPackages: Array.isArray(raw?.importedPackages) ? raw.importedPackages.slice(-100) : [],
    stats: raw?.stats && typeof raw.stats === 'object' ? raw.stats : {},
    providerComposition,
    events: Array.isArray(raw?.events)
      ? raw.events.filter((event) => !/\?{3,}/.test(`${event?.title ?? ''}${event?.detail ?? ''}`)).slice(-160)
      : [],
  }
}

async function loadState() {
  try {
    state = normalizeState(JSON.parse(await readFile(STATE_FILE, 'utf8')))
  } catch {
    state = structuredClone(defaultState)
  }
}

async function saveState() {
  state.updatedAt = new Date().toISOString()
  await atomicWrite(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`)
}

function addEvent(kind, title, detail = '') {
  const event = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    time: new Date().toISOString(),
    kind,
    title,
    detail,
  }
  state.events.push(event)
  state.events = state.events.slice(-160)
  return event
}

function yamlQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

function safeErrorMessage(error) {
  return String(error?.message ?? error ?? 'unknown error')
    .replace(/sk-[a-zA-Z0-9_-]+/g, '[REDACTED]')
    .slice(0, 500)
}

function tailText(value, maxLength = 4_000) {
  const text = String(value ?? '').replace(/sk-[a-zA-Z0-9_-]+/g, '[REDACTED]')
  return text.length > maxLength ? text.slice(-maxLength) : text
}

function runCommand(command, args, { cwd = ROOT, env = process.env, timeoutMs = 180_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    const collect = (current, chunk) => tailText(`${current}${chunk}`, 40_000)
    child.stdout.on('data', (chunk) => { stdout = collect(stdout, chunk) })
    child.stderr.on('data', (chunk) => { stderr = collect(stderr, chunk) })
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`command timed out after ${timeoutMs}ms`))
    }, timeoutMs)
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      resolve({ code, signal, stdout, stderr })
    })
  })
}

const LOCKED_IDS = new Set([
  'timer', 'hmr', 'client-hmr', 'modules', 'connection', 'client-runtime',
  'cordis-client-runner', 'web-startup', 'web-runtime',
])

const DEPENDENCY_HINTS = {
  'hotplug-probe': ['tools'],
  'agent-loop': ['sessions', 'tools', 'systemPrompt'],
  'api-gateway': ['sessions', 'tools', 'workspaceRegistry'],
  'tool-fs': ['tools'],
  'tool-web': ['tools'],
  'tool-pwsh': ['tools'],
  'session-persistence-jsonl': ['sessions'],
  'session-title': ['sessions'],
  'session-title-llm': ['sessionTitle', 'sessions'],
  'tool-subagent': ['tools', 'subagent'],
  'tool-workflow': ['tools'],
  'ui-conversation': ['remote'],
  'ui-sidebar': ['remote'],
}

const PRESETS = [
  {
    id: 'minimal',
    name: '极简 DSH',
    glyph: 'MIN',
    description: '保留模型、会话和基本界面，拔掉扩展工具与子代理。',
    changes: {
      'tool-fs': false, 'tool-web': false, 'tool-pwsh': false, 'tool-jobs': false,
      'tool-workflow': false, 'tool-subagent': false, 'tool-subagent-control': false,
      'tool-subagent-list-agents': false, 'tool-subagent-fork': false,
      'tool-subagent-report': false, 'tool-ralph': false, 'tool-str-replace-editor': false,
    },
  },
  {
    id: 'full-tools',
    name: '全工具 DSH',
    glyph: 'MAX',
    description: '文件、网页、PowerShell、工作流、目标和子代理工具全部装入。',
    changes: {
      'tool-fs': true, 'tool-web': true, 'tool-pwsh': true, 'tool-jobs': true,
      'tool-workflow': true, 'tool-todo': true, 'tool-goal': true,
      'tool-subagent': true, 'tool-subagent-control': true,
      'tool-subagent-list-agents': true, 'tool-subagent-fork': true,
      'tool-subagent-report': true, 'tool-ralph': true, 'tool-str-replace-editor': true,
    },
  },
  {
    id: 'writing',
    name: '纯写作 DSH',
    glyph: 'TXT',
    description: '保留会话与网页搜索，移除终端、文件编辑、工作流和子代理。',
    changes: {
      'tool-bash': false, 'tool-pwsh': false, 'tool-fs': false, 'tool-fs-search': false,
      'tool-web': true, 'tool-jobs': false, 'tool-workflow': false,
      'tool-subagent': false, 'tool-subagent-control': false,
      'tool-subagent-list-agents': false, 'tool-subagent-fork': false,
      'tool-subagent-report': false, 'tool-ralph': false, 'tool-str-replace-editor': false,
    },
  },
  {
    id: 'stress',
    name: '高危压力测试机',
    glyph: 'ERR',
    description: '同时拔掉工具、会话、API 与 Web 表面，只保留救援控制器和 HMR 底盘。',
    warning: '不要在该方案保持装载时重启 DSH；先用 RESTORE ALL 恢复。',
    changes: { tools: false, session: false, 'api-gateway': false, webserver: false },
  },
]

function cleanYamlScalar(value = '') {
  const trimmed = value.trim()
  if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function classifyCatalogRow(id) {
  if (LOCKED_IDS.has(id)) return 'Chassis'
  if (id.startsWith('ui-') || id.startsWith('client-') || ['locale', 'modules', 'connection'].includes(id)) return 'Surface'
  if (id === 'tools' || id.startsWith('tool-')) return 'Tool'
  if (id.startsWith('llm') || id.includes('model')) return 'Model'
  if (id.startsWith('session') || id.startsWith('storage') || id === 'workspace') return 'State'
  if (id.includes('sandbox') || id.includes('permission') || id === 'approval' || id === 'credentials') return 'Security'
  if (id.startsWith('agent') || id.startsWith('subagent') || id.startsWith('workflow') || id === 'jobs') return 'Agent'
  return 'Service'
}

function riskForCatalogRow(id, category) {
  if (LOCKED_IDS.has(id)) return 'locked'
  if (['tools', 'session', 'api-gateway', 'webserver', 'storage', 'storage-json', 'system-prompt', 'agent-loop'].includes(id)) return 'high'
  if (category === 'Security' || category === 'State') return 'high'
  if (category === 'Surface' || category === 'Agent') return 'medium'
  return 'safe'
}

function parseCatalogDump(text) {
  const rows = []
  let current = null
  for (const line of String(text).split(/\r?\n/)) {
    const idMatch = line.match(/^- id:\s*([^\s#]+)/)
    if (idMatch) {
      if (current) rows.push(current)
      current = { id: cleanYamlScalar(idMatch[1]), packageName: '', baseDisabled: false, inject: [] }
      continue
    }
    if (!current) continue
    const nameMatch = line.match(/^  name:\s*(.+)$/)
    if (nameMatch) current.packageName = cleanYamlScalar(nameMatch[1])
    const disabledMatch = line.match(/^  disabled:\s*(true|false)/)
    if (disabledMatch) current.baseDisabled = disabledMatch[1] === 'true'
    const injectMatch = line.match(/^  inject:\s*\[(.*)\]/)
    if (injectMatch) current.inject = injectMatch[1].split(',').map((item) => cleanYamlScalar(item)).filter(Boolean)
  }
  if (current) rows.push(current)
  const seen = new Set()
  return rows.filter((row) => row.id && !seen.has(row.id) && seen.add(row.id))
}

function refreshCatalog() {
  if (!profileReady || !DSH_BIN) return catalogRows
  const result = spawnSync(NODE_EXE, [DSH_BIN, '--profile', 'web', '--dump-default-config'], {
    cwd: WORKSPACE,
    env: { ...process.env, DSH_HOME, NO_COLOR: '1', FORCE_COLOR: '0' },
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 5 * 1024 * 1024,
  })
  if (result.status === 0) {
    catalogRows = parseCatalogDump(result.stdout)
    if (!catalogRows.some((row) => row.id === 'hotplug-probe')) {
      catalogRows.push({
        id: 'hotplug-probe',
        packageName: pathToFileURL(PROBE_PLUGIN).href,
        baseDisabled: false,
        inject: ['tools'],
      })
    }
  }
  return catalogRows
}

function desiredEnabled(row) {
  if (Object.hasOwn(state.modules, row.id)) return Boolean(state.modules[row.id])
  if (Object.hasOwn(state.catalogOverrides, row.id)) return Boolean(state.catalogOverrides[row.id])
  return !row.baseDisabled
}

function catalogView(runtimeObservations = new Map(), manualPackages = new Set()) {
  const curated = new Map(COMPONENTS.map((item) => [item.id, item]))
  return catalogRows.map((row) => {
    const category = classifyCatalogRow(row.id)
    const enabled = desiredEnabled(row)
    const stats = state.stats[row.id] ?? { insertions: 0, ejections: 0, failures: 0 }
    const imported = state.importedPackages.find((item) => item.status === 'installed' && item.componentIds?.includes(row.id))
    const manualMatch = !imported && manualPackages.has(row.packageName)
    const runtime = runtimeObservations.get(row.id) ?? null
    const stored = Boolean(imported && !enabled && !stats.insertions && !stats.ejections)
    let status = LOCKED_IDS.has(row.id)
      ? 'locked'
      : enabled
        ? 'inserted'
        : stored || row.baseDisabled && !Object.hasOwn(state.catalogOverrides, row.id)
          ? 'stored'
          : 'ejected'
    if (imported && enabled) {
      status = runtime?.ready
        ? 'inserted'
        : runtime?.routeAvailable
          ? 'faulted'
          : runtime
            ? 'starting'
            : 'requested'
    }
    return {
      ...row,
      label: curated.get(row.id)?.label ?? row.id,
      packageName: imported?.manifest?.name ?? row.packageName,
      category,
      risk: riskForCatalogRow(row.id, category),
      locked: LOCKED_IDS.has(row.id),
      desiredEnabled: enabled,
      status,
      runtime,
      dependencies: DEPENDENCY_HINTS[row.id] ?? row.inject,
      version: imported?.manifest?.version ?? '0.1.0-rc.6',
      importedPackageId: imported?.id ?? (manualMatch ? `manual:${row.packageName}` : null),
      manualInstall: manualMatch,
      requiresPreviewReload: Boolean(imported),
      stats,
    }
  })
}

function recordStat(id, kind) {
  const stats = state.stats[id] ?? { insertions: 0, ejections: 0, failures: 0, lastChangedAt: null }
  if (kind === 'insert') stats.insertions += 1
  if (kind === 'eject') stats.ejections += 1
  if (kind === 'failure') stats.failures += 1
  stats.lastChangedAt = new Date().toISOString()
  state.stats[id] = stats
}

function renderPatch() {
  const lines = [
    '# DSH Hot-Plug Lab — machine-owned experiment patch.',
    '# The controller rewrites this file; edit state through http://127.0.0.1:3091.',
    '',
  ]

  const composition = state.providerComposition

  lines.push('- id: llm-pi-ai')
  lines.push('  disabled: false')
  lines.push('  config:')
  if (composition.qwenMounted) {
    lines.push('    providers:')
    lines.push(`      ${QWEN_PROVIDER}:`)
    lines.push('        displayName: Qwen DashScope')
    lines.push(`        apiKeyEnv: ${QWEN_CREDENTIAL_REF}`)
    lines.push('        api: openai-completions')
    lines.push('        baseURL: https://dashscope.aliyuncs.com/compatible-mode/v1')
    lines.push('        models:')
    lines.push(`          - id: ${QWEN_MODEL}`)
    lines.push('            name: Qwen Plus')
    lines.push('            contextWindow: 131072')
    lines.push('            maxTokens: 8192')
    lines.push('            input:')
    lines.push('              - text')
    lines.push('            reasoningEfforts: false')
  } else {
    lines.push('    providers: {}')
  }
  lines.push('')

  lines.push('- id: agent-default-model')
  if (composition.active === 'none') {
    lines.push('  disabled: true')
  } else {
    const activeProvider = composition.active === 'qwen' ? QWEN_PROVIDER : DEEPSEEK_PROVIDER
    const activeModel = composition.active === 'qwen' ? QWEN_MODEL : DEEPSEEK_MODEL
    lines.push('  disabled: false')
    lines.push('  config:')
    lines.push(`    provider: ${activeProvider}`)
    lines.push(`    model: ${activeModel}`)
  }
  lines.push('')

  lines.push('- id: llm-deepseek')
  lines.push(`  disabled: ${composition.deepseekMounted ? 'false' : 'true'}`)
  lines.push('')

  for (const component of COMPONENTS) {
    if (component.id === 'hotplug-probe' || component.id === 'llm-deepseek') continue
    lines.push(`- id: ${component.id}`)
    lines.push(`  disabled: ${state.modules[component.id] ? 'false' : 'true'}`)
    lines.push('')
  }

  for (const [id, enabled] of Object.entries(state.catalogOverrides)) {
    if (Object.hasOwn(state.modules, id) || id === 'hotplug-probe' || PROVIDER_MANAGED_IDS.has(id)) continue
    lines.push(`- id: ${id}`)
    lines.push(`  disabled: ${enabled ? 'false' : 'true'}`)
    lines.push('')
  }

  lines.push('- insert:')
  lines.push('    - id: hotplug-probe')
  lines.push(`      name: ${yamlQuote(pathToFileURL(PROBE_PLUGIN).href)}`)
  lines.push(`      disabled: ${state.modules['hotplug-probe'] ? 'false' : 'true'}`)
  lines.push('      config:')
  lines.push(`        statusFile: ${yamlQuote(PROBE_STATUS_FILE.replaceAll('\\', '/'))}`)
  lines.push(`        version: ${yamlQuote(state.probeVersion)}`)
  lines.push(`        revision: ${state.revision}`)
  lines.push(`        commandFile: ${yamlQuote(PROVIDER_COMMAND_FILE.replaceAll('\\', '/'))}`)
  lines.push(`        resultFile: ${yamlQuote(PROVIDER_RESULT_FILE.replaceAll('\\', '/'))}`)
  lines.push('')
  return `${lines.join('\n')}\n`
}

async function profileIsReady() {
  profileReady = await exists(PROFILE_MANIFEST)
  return profileReady
}

async function applyPatch({ announce = true } = {}) {
  if (!(await profileIsReady())) return false
  state.revision += 1
  await atomicWrite(PATCH_FILE, renderPatch())
  if (announce) {
    addEvent('patch', 'PATCH COMMITTED', `revision ${state.revision} written to isolated profile`)
  }
  await saveState()
  return true
}

async function waitForProfileAndPatch() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (await profileIsReady()) {
      await applyPatch()
      refreshCatalog()
      addEvent('system', 'PROFILE LINKED', 'web profile discovered; hot-reload patch is live')
      await saveState()
      return true
    }
    await sleep(250)
  }
  addEvent('error', 'PROFILE TIMEOUT', 'DSH did not create the isolated web profile')
  await saveState()
  return false
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function readPid() {
  try {
    const pid = Number.parseInt((await readFile(PID_FILE, 'utf8')).trim(), 10)
    return Number.isInteger(pid) ? pid : null
  } catch {
    return null
  }
}

async function currentPid() {
  if (childRef && isPidAlive(childRef.pid)) return childRef.pid
  const pid = await readPid()
  return isPidAlive(pid) ? pid : null
}

async function startLab() {
  const existing = await currentPid()
  if (existing) {
    addEvent('system', 'START IGNORED', `isolated DSH is already running as PID ${existing}`)
    await saveState()
    return { pid: existing, reused: true }
  }

  if (!DSH_BIN) {
    addEvent('error', 'DSH NOT FOUND', DSH_NOT_FOUND_HINT)
    await saveState()
    throw Object.assign(new Error(DSH_NOT_FOUND_HINT), { statusCode: 503 })
  }

  await mkdir(LOGS, { recursive: true })
  await mkdir(WORKSPACE, { recursive: true })
  await mkdir(DSH_HOME, { recursive: true })

  if (await profileIsReady()) await applyPatch({ announce: false })

  const stdoutFd = openSync(DSH_STDOUT, 'a')
  const stderrFd = openSync(DSH_STDERR, 'a')
  const child = spawn(NODE_EXE, [DSH_BIN, 'web', '--host', DSH_HOST, '--port', String(DSH_PORT)], {
    cwd: WORKSPACE,
    env: {
      ...process.env,
      DSH_HOME,
      NO_COLOR: '1',
      FORCE_COLOR: '0',
    },
    detached: false,
    windowsHide: true,
    stdio: ['ignore', stdoutFd, stderrFd],
  })

  childRef = child
  await atomicWrite(PID_FILE, `${child.pid}\n`)
  addEvent('power', 'DSH CORE START', `PID ${child.pid} · port ${DSH_PORT}`)
  await saveState()

  child.once('exit', async (code, signal) => {
    closeSync(stdoutFd)
    closeSync(stderrFd)
    if (childRef === child) childRef = null
    await unlink(PID_FILE).catch(() => {})
    addEvent(code === 0 ? 'power' : 'error', 'DSH CORE EXIT', `code ${code ?? 'null'} · signal ${signal ?? 'none'}`)
    await saveState().catch(() => {})
  })

  child.once('error', async (error) => {
    addEvent('error', 'DSH SPAWN FAILED', error.message)
    await saveState().catch(() => {})
  })

  if (!profileReady) void waitForProfileAndPatch()
  return { pid: child.pid, reused: false }
}

async function stopLab() {
  const pid = await currentPid()
  if (!pid) {
    addEvent('power', 'STOP IGNORED', 'isolated DSH is already offline')
    await saveState()
    return { stopped: false }
  }

  try {
    process.kill(pid)
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error
  }

  for (let attempt = 0; attempt < 30 && isPidAlive(pid); attempt += 1) await sleep(100)
  if (isPidAlive(pid)) {
    process.kill(pid, 'SIGKILL')
    for (let attempt = 0; attempt < 20 && isPidAlive(pid); attempt += 1) await sleep(100)
  }
  await unlink(PID_FILE).catch(() => {})
  if (childRef?.pid === pid) childRef = null
  addEvent('power', 'DSH CORE STOP', `PID ${pid} terminated`)
  await saveState()
  return { stopped: true, pid }
}

async function restartLab() {
  const bootBridgeIds = ['system-prompt', 'agent-loop', 'tools', 'api-gateway', 'session', 'storage-json', 'webserver']
  const snapshot = new Map(bootBridgeIds.map((id) => [id, Boolean(state.modules[id])]))
  const bridged = bootBridgeIds.filter((id) => !snapshot.get(id))
  if (bridged.length) {
    for (const id of bridged) state.modules[id] = true
    addEvent('system', 'TEMPORARY BOOT BRIDGE', `${bridged.join(', ')} inserted for cold start`)
    await applyPatch({ announce: false })
    await saveState()
  }
  try {
    await stopLab()
    await sleep(350)
    const result = await startLab()
    if (bridged.length) await waitForLabOnline()
    return result
  } finally {
    if (bridged.length) {
      for (const [id, enabled] of snapshot) state.modules[id] = enabled
      addEvent('patch', 'BOOT BRIDGE RELEASED', `${bridged.join(', ')} restored to pre-restart state`)
      await applyPatch({ announce: false }).catch(() => {})
      await saveState().catch(() => {})
    }
  }
}

async function probeHttp() {
  const started = performance.now()
  try {
    const response = await fetch(`http://${DSH_HOST}:${DSH_PORT}/`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(900),
    })
    return {
      online: true,
      status: response.status,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
    }
  } catch (error) {
    return { online: false, status: null, latencyMs: null, error: error?.name ?? 'unreachable' }
  }
}

async function probeProduction(target = PRODUCTION_URL) {
  let url = target
  try {
    url = new URL(target).toString()
  } catch {
    url = `http://127.0.0.1:${Number.parseInt(target, 10) || 3080}`
  }
  const started = performance.now()
  try {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(900),
    })
    return {
      url,
      online: true,
      status: response.status,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
    }
  } catch (error) {
    return { url, online: false, status: null, latencyMs: null, error: error?.name ?? 'unreachable' }
  }
}

function watchPortFromUrl(target) {
  try {
    return Number.parseInt(new URL(target).port, 10) || 80
  } catch {
    return Number.parseInt(target, 10) || 3080
  }
}

let productionPidCache = { pid: null, port: null, at: 0 }

function productionListenerPid(target = PRODUCTION_URL) {
  const port = watchPortFromUrl(target)
  if (process.platform !== 'win32') return null
  if (productionPidCache.port === port && Date.now() - productionPidCache.at < 5_000) return productionPidCache.pid
  let pid = null
  const result = spawnSync('netstat', ['-ano', '-p', 'TCP'], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  })
  if (result.status === 0) {
    const wanted = String(port)
    for (const line of String(result.stdout).split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/)
      if (parts.length >= 5 && parts[3] === 'LISTENING' && parts[1].split(':').pop() === wanted) {
        const parsed = Number.parseInt(parts[4], 10)
        if (Number.isInteger(parsed)) {
          pid = parsed
          break
        }
      }
    }
  }
  productionPidCache = { pid, port, at: Date.now() }
  return pid
}

async function probeImportedRuntime(record) {
  if (record?.manifest?.name !== '@anionex/dsh-vision-toolkit') return null
  const route = '/_dsh/vision-toolkit/settings'
  try {
    const response = await fetch(`http://${DSH_HOST}:${DSH_PORT}${route}`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(1_500),
    })
    if (!response.ok) {
      return { kind: 'vision-toolkit', route, routeAvailable: false, ready: false, httpStatus: response.status }
    }
    const body = await response.json()
    const runtime = body?.value?.runtime ?? null
    return {
      kind: 'vision-toolkit',
      route,
      routeAvailable: true,
      ready: body?.ok === true && runtime?.ready === true,
      lastError: runtime?.lastError ?? body?.error?.message ?? null,
      runtime,
    }
  } catch (error) {
    return {
      kind: 'vision-toolkit',
      route,
      routeAvailable: false,
      ready: false,
      lastError: error?.name === 'TimeoutError' ? 'runtime health route timed out' : null,
    }
  }
}

async function importedRuntimeObservations() {
  const installed = state.importedPackages.filter((record) => record.status === 'installed')
  const pairs = await Promise.all(installed.map(async (record) => [record, await probeImportedRuntime(record)]))
  const result = new Map()
  for (const [record, observation] of pairs) {
    if (!observation) continue
    for (const componentId of record.componentIds ?? []) result.set(componentId, observation)
  }
  return result
}

async function waitForImportedRuntime(record, timeoutMs = 11 * 60 * 1000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    last = await probeImportedRuntime(record)
    if (last === null || last.ready) return last
    if (last.routeAvailable && last.lastError) throw new Error(`plugin runtime failed: ${last.lastError}`)
    await sleep(500)
  }
  throw new Error(`plugin runtime readiness timed out: ${last?.route ?? record.manifest?.name}`)
}

async function readJson(target) {
  try {
    return JSON.parse(await readFile(target, 'utf8'))
  } catch {
    return null
  }
}

async function tailFile(target, maxBytes = 30_000) {
  try {
    const info = await stat(target)
    const handle = await open(target, 'r')
    try {
      const size = Math.min(info.size, maxBytes)
      const buffer = Buffer.alloc(size)
      await handle.read(buffer, 0, size, Math.max(0, info.size - size))
      return buffer.toString('utf8').split(/\r?\n/).filter(Boolean).slice(-80)
    } finally {
      await handle.close()
    }
  } catch {
    return []
  }
}

async function qwenCredentialStatus() {
  try {
    const text = await readFile(CREDENTIALS_FILE, 'utf8')
    const configured = new RegExp(`^\\s*${QWEN_CREDENTIAL_REF}\\s*:`, 'm').test(text)
    return { ref: QWEN_CREDENTIAL_REF, configured, source: configured ? 'isolated-store' : null }
  } catch (error) {
    if (error?.code === 'ENOENT') return { ref: QWEN_CREDENTIAL_REF, configured: false, source: null }
    return { ref: QWEN_CREDENTIAL_REF, configured: false, source: 'unreadable' }
  }
}

function providerRouteIds(probe) {
  return Array.isArray(probe?.providers) ? probe.providers.map((provider) => provider.id) : []
}

async function waitForProviderObservation(predicate, description, timeoutMs = 12_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const probe = await readJson(PROBE_STATUS_FILE)
    const fresh = probe?.heartbeatAt && Date.now() - Date.parse(probe.heartbeatAt) < 4_000
    if (fresh && predicate(probe)) return probe
    await sleep(250)
  }
  throw new Error(`provider observation timeout: ${description}`)
}

function beginProviderTransition(target, mode) {
  const qwen = target === 'qwen'
  const labels = qwen
    ? mode === 'break-first'
      ? [
          ['eject', '拔出 DeepSeek adapter'],
          ['gap', '观察 NO ADAPTER 故障窗口'],
          ['insert', '插入 Qwen DashScope route'],
          ['probe', '发送真实最小请求'],
          ['switch', '切换 Agent 默认模型'],
        ]
      : [
          ['seal', '确认隔离凭据'],
          ['insert', '并行插入 Qwen DashScope route'],
          ['probe', '发送真实最小请求'],
          ['switch', '切换 Agent 默认模型'],
          ['eject', '拔出 DeepSeek adapter'],
        ]
    : [
        ['insert', '重新插入 DeepSeek adapter'],
        ['switch', '切回 Agent 默认模型'],
        ['verify', '确认 DeepSeek route 在线'],
        ['eject', '释放 Qwen DashScope route'],
      ]
  state.providerComposition = {
    ...state.providerComposition,
    phase: 'running',
    mode,
    target,
    steps: labels.map(([id, label]) => ({ id, label, status: 'pending', detail: '' })),
    lastError: null,
    pidBefore: null,
    pidAfter: null,
    pidUnchanged: null,
    completedAt: null,
  }
}

async function markProviderStep(id, status, detail = '') {
  const step = state.providerComposition.steps.find((item) => item.id === id && item.status !== 'complete')
    ?? state.providerComposition.steps.find((item) => item.id === id)
  if (step) {
    step.status = status
    step.detail = detail
  }
  await saveState()
}

async function patchProviderComposition(changes, title, detail) {
  Object.assign(state.providerComposition, changes)
  state.modules['llm-deepseek'] = Boolean(state.providerComposition.deepseekMounted)
  addEvent('swap', title, detail)
  const patched = await applyPatch({ announce: false })
  if (!patched) throw new Error('isolated profile is not ready for provider recomposition')
}

async function runProviderProbe(provider, model) {
  const pid = await currentPid()
  if (!pid) throw new Error('isolated DSH is offline')
  const id = `llm-probe-${randomUUID()}`
  await atomicWrite(PROVIDER_COMMAND_FILE, `${JSON.stringify({
    id,
    action: 'llm-probe',
    provider,
    model,
    prompt: '只回复两个字：重组',
    createdAt: new Date().toISOString(),
  }, null, 2)}\n`)
  const deadline = Date.now() + 35_000
  while (Date.now() < deadline) {
    const result = await readJson(PROVIDER_RESULT_FILE)
    if (result?.id === id) {
      const safe = {
        id: result.id,
        ok: Boolean(result.ok),
        provider: result.provider,
        model: result.model,
        response: String(result.response ?? '').slice(0, 160),
        finish: result.finish ?? null,
        usage: result.usage ?? null,
        latencyMs: result.latencyMs ?? null,
        pid: result.pid ?? null,
        completedAt: result.completedAt ?? new Date().toISOString(),
        error: result.error ? safeErrorMessage(result.error) : null,
      }
      state.providerComposition.lastProbe = safe
      await saveState()
      if (!safe.ok) throw new Error(safe.error || 'provider probe failed')
      return safe
    }
    await sleep(250)
  }
  throw new Error('provider probe timed out')
}

async function recomposeProvider(body = {}) {
  const target = body?.target === 'deepseek' ? 'deepseek' : 'qwen'
  const mode = body?.mode === 'break-first' ? 'break-first' : 'seamless'
  const pidBefore = await currentPid()
  if (!pidBefore) throw Object.assign(new Error('isolated DSH is offline'), { statusCode: 409 })

  const previous = structuredClone(state.providerComposition)
  beginProviderTransition(target, mode)
  state.providerComposition.pidBefore = pidBefore
  addEvent('swap', 'PROVIDER RECOMPOSITION START', `${target.toUpperCase()} · ${mode} · PID ${pidBefore}`)
  await saveState()

  try {
    if (target === 'qwen') {
      const credential = await qwenCredentialStatus()
      if (!credential.configured) throw Object.assign(new Error(`${QWEN_CREDENTIAL_REF} is not configured in the isolated credential store`), { statusCode: 409 })

      if (mode === 'break-first') {
        await markProviderStep('eject', 'running', 'disposing deepseek-official')
        await patchProviderComposition({ deepseekMounted: false }, 'PROVIDER EJECT', `${DEEPSEEK_PROVIDER} disposed before replacement`)
        await waitForProviderObservation((probe) => !providerRouteIds(probe).includes(DEEPSEEK_PROVIDER), 'DeepSeek route removed')
        await markProviderStep('eject', 'complete', 'deepseek-official route removed')
        await markProviderStep('gap', 'running', 'no production provider route')
        await sleep(1_100)
        await markProviderStep('gap', 'complete', 'failure window captured; host PID stayed alive')
      } else {
        await markProviderStep('seal', 'running', 'checking credential metadata only')
        await markProviderStep('seal', 'complete', `${QWEN_CREDENTIAL_REF} configured · value sealed`)
      }

      await markProviderStep('insert', 'running', 'mounting qwen-dashscope beside current adapter')
      await patchProviderComposition({ qwenMounted: true }, 'PROVIDER INSERT', `${QWEN_PROVIDER}/${QWEN_MODEL} mounted through llm-pi-ai`)
      await waitForProviderObservation((probe) => providerRouteIds(probe).includes(QWEN_PROVIDER), 'Qwen route registered')
      await markProviderStep('insert', 'complete', 'qwen-dashscope route observed live')

      await markProviderStep('probe', 'running', 'streaming a two-character response through DSH')
      const probe = await runProviderProbe(QWEN_PROVIDER, QWEN_MODEL)
      await markProviderStep('probe', 'complete', `${probe.response || '(empty)'} · ${probe.latencyMs ?? '—'} ms`)

      await markProviderStep('switch', 'running', 'updating agent-default-model')
      await patchProviderComposition({ active: 'qwen' }, 'DEFAULT MODEL SWITCH', `${QWEN_PROVIDER}/${QWEN_MODEL}`)
      await waitForProviderObservation((probeStatus) => probeStatus?.defaultModel?.provider === QWEN_PROVIDER && probeStatus?.defaultModel?.model === QWEN_MODEL, 'Qwen selected as default')
      await markProviderStep('switch', 'complete', `${QWEN_PROVIDER}/${QWEN_MODEL} is the observed default`)

      if (mode !== 'break-first') {
        await markProviderStep('eject', 'running', 'disposing old adapter after Qwen proof')
        await patchProviderComposition({ deepseekMounted: false }, 'PROVIDER EJECT', `${DEEPSEEK_PROVIDER} removed after cutover`)
        await waitForProviderObservation((probeStatus) => !providerRouteIds(probeStatus).includes(DEEPSEEK_PROVIDER) && providerRouteIds(probeStatus).includes(QWEN_PROVIDER), 'only Qwen route remains')
        await markProviderStep('eject', 'complete', 'old route gone; Qwen route still live')
      }
    } else {
      await markProviderStep('insert', 'running', 'mounting deepseek-official before cutback')
      await patchProviderComposition({ deepseekMounted: true }, 'PROVIDER INSERT', `${DEEPSEEK_PROVIDER} mounted beside Qwen`)
      await waitForProviderObservation((probe) => providerRouteIds(probe).includes(DEEPSEEK_PROVIDER), 'DeepSeek route registered')
      await markProviderStep('insert', 'complete', 'deepseek-official route observed live')

      await markProviderStep('switch', 'running', 'updating agent-default-model')
      await patchProviderComposition({ active: 'deepseek' }, 'DEFAULT MODEL SWITCH', `${DEEPSEEK_PROVIDER}/${DEEPSEEK_MODEL}`)
      await waitForProviderObservation((probe) => probe?.defaultModel?.provider === DEEPSEEK_PROVIDER, 'DeepSeek selected as default')
      await markProviderStep('switch', 'complete', `${DEEPSEEK_PROVIDER}/${DEEPSEEK_MODEL} is the observed default`)

      await markProviderStep('verify', 'running', 'checking route roster and PID continuity')
      await waitForProviderObservation((probe) => providerRouteIds(probe).includes(DEEPSEEK_PROVIDER), 'DeepSeek route remains online')
      await markProviderStep('verify', 'complete', 'DeepSeek route ready for new requests')

      await markProviderStep('eject', 'running', 'releasing qwen-dashscope route')
      await patchProviderComposition({ qwenMounted: false }, 'PROVIDER EJECT', `${QWEN_PROVIDER} route released`)
      await waitForProviderObservation((probe) => !providerRouteIds(probe).includes(QWEN_PROVIDER), 'Qwen route removed')
      await markProviderStep('eject', 'complete', 'qwen-dashscope route removed')
    }

    const pidAfter = await currentPid()
    state.providerComposition.phase = 'complete'
    state.providerComposition.target = null
    state.providerComposition.pidAfter = pidAfter
    state.providerComposition.pidUnchanged = pidAfter === pidBefore
    state.providerComposition.completedAt = new Date().toISOString()
    addEvent('swap', 'PROVIDER RECOMPOSITION COMPLETE', `${target.toUpperCase()} active · PID ${pidBefore} → ${pidAfter}`)
    await saveState()
    return { target, mode, pidBefore, pidAfter, pidUnchanged: pidAfter === pidBefore, probe: state.providerComposition.lastProbe }
  } catch (error) {
    const message = safeErrorMessage(error)
    state.providerComposition = {
      ...previous,
      phase: 'failed',
      target,
      mode,
      lastError: message,
      pidBefore,
      pidAfter: await currentPid(),
      completedAt: new Date().toISOString(),
      steps: state.providerComposition.steps.map((step) => step.status === 'running' ? { ...step, status: 'failed', detail: message } : step),
    }
    state.modules['llm-deepseek'] = Boolean(state.providerComposition.deepseekMounted)
    addEvent('error', 'PROVIDER RECOMPOSITION ROLLBACK', message)
    await applyPatch({ announce: false }).catch(() => {})
    await saveState()
    throw Object.assign(new Error(message), { statusCode: error?.statusCode ?? 500 })
  }
}

async function providerCartridge(body = {}) {
  const provider = body?.provider === 'deepseek' ? 'deepseek' : body?.provider === 'qwen' ? 'qwen' : null
  const action = body?.action === 'eject' ? 'eject' : body?.action === 'select' ? 'select' : null
  if (!provider || !action) throw Object.assign(new Error('provider and action are required'), { statusCode: 400 })
  const pidBefore = await currentPid()
  if (!pidBefore) throw Object.assign(new Error('isolated DSH is offline'), { statusCode: 409 })

  const previous = structuredClone(state.providerComposition)
  state.providerComposition = {
    ...state.providerComposition,
    phase: 'running',
    mode: 'cartridge',
    target: provider,
    steps: [{ id: action, label: `${action} ${provider}`, status: 'running', detail: 'reactor cartridge command' }],
    lastError: null,
    pidBefore,
    pidAfter: null,
    pidUnchanged: null,
    completedAt: null,
  }
  addEvent('swap', 'REACTOR CARTRIDGE COMMAND', `${provider.toUpperCase()} · ${action.toUpperCase()} · PID ${pidBefore}`)
  await saveState()

  try {
    if (action === 'select') {
      if (provider === 'qwen') {
        const credential = await qwenCredentialStatus()
        if (!credential.configured) throw Object.assign(new Error(`${QWEN_CREDENTIAL_REF} is not configured in the isolated credential store`), { statusCode: 409 })
        if (!state.providerComposition.qwenMounted) {
          await patchProviderComposition({ qwenMounted: true }, 'QWEN CARTRIDGE INSERT', `${QWEN_PROVIDER}/${QWEN_MODEL} mounted; existing provider kept online`)
          await waitForProviderObservation((probe) => providerRouteIds(probe).includes(QWEN_PROVIDER), 'Qwen cartridge inserted')
          await runProviderProbe(QWEN_PROVIDER, QWEN_MODEL)
          recordStat(QWEN_PROVIDER, 'insert')
        }
        if (state.providerComposition.active !== 'qwen') {
          await patchProviderComposition({ active: 'qwen' }, 'ACTIVE PROVIDER SELECT', `${QWEN_PROVIDER}/${QWEN_MODEL}`)
          await waitForProviderObservation((probe) => probe?.defaultModel?.provider === QWEN_PROVIDER, 'Qwen selected on active bus')
        }
      } else {
        if (!state.providerComposition.deepseekMounted) {
          await patchProviderComposition({ deepseekMounted: true }, 'DEEPSEEK CARTRIDGE INSERT', `${DEEPSEEK_PROVIDER}/${DEEPSEEK_MODEL} mounted; existing provider kept online`)
          await waitForProviderObservation((probe) => providerRouteIds(probe).includes(DEEPSEEK_PROVIDER), 'DeepSeek cartridge inserted')
          recordStat('llm-deepseek', 'insert')
        }
        if (state.providerComposition.active !== 'deepseek') {
          await patchProviderComposition({ active: 'deepseek' }, 'ACTIVE PROVIDER SELECT', `${DEEPSEEK_PROVIDER}/${DEEPSEEK_MODEL}`)
          await waitForProviderObservation((probe) => probe?.defaultModel?.provider === DEEPSEEK_PROVIDER, 'DeepSeek selected on active bus')
        }
      }
    } else {
      const mounted = provider === 'qwen' ? state.providerComposition.qwenMounted : state.providerComposition.deepseekMounted
      if (mounted) {
        const other = provider === 'qwen' ? 'deepseek' : 'qwen'
        const otherMounted = other === 'qwen' ? state.providerComposition.qwenMounted : state.providerComposition.deepseekMounted
        const active = state.providerComposition.active === provider
          ? otherMounted ? other : 'none'
          : state.providerComposition.active
        const changes = provider === 'qwen'
          ? { qwenMounted: false, active }
          : { deepseekMounted: false, active }
        await patchProviderComposition(changes, 'PROVIDER CARTRIDGE EJECT', `${provider.toUpperCase()} removed · active bus ${active.toUpperCase()}`)
        const removedRoute = provider === 'qwen' ? QWEN_PROVIDER : DEEPSEEK_PROVIDER
        const expectedActiveRoute = active === 'qwen' ? QWEN_PROVIDER : active === 'deepseek' ? DEEPSEEK_PROVIDER : null
        await waitForProviderObservation((probe) => {
          if (providerRouteIds(probe).includes(removedRoute)) return false
          return expectedActiveRoute === null ? probe?.defaultModel == null : probe?.defaultModel?.provider === expectedActiveRoute
        }, `${provider} cartridge ejected`)
        recordStat(provider === 'qwen' ? QWEN_PROVIDER : 'llm-deepseek', 'eject')
      }
    }

    const pidAfter = await currentPid()
    state.providerComposition.phase = 'complete'
    state.providerComposition.target = null
    state.providerComposition.pidAfter = pidAfter
    state.providerComposition.pidUnchanged = pidAfter === pidBefore
    state.providerComposition.completedAt = new Date().toISOString()
    state.providerComposition.steps = state.providerComposition.steps.map((step) => ({ ...step, status: 'complete', detail: `active bus ${state.providerComposition.active}` }))
    addEvent('swap', 'REACTOR CARTRIDGE COMPLETE', `${provider.toUpperCase()} ${action} · active ${state.providerComposition.active.toUpperCase()} · PID ${pidBefore} → ${pidAfter}`)
    await saveState()
    return {
      provider,
      action,
      active: state.providerComposition.active,
      deepseekMounted: state.providerComposition.deepseekMounted,
      qwenMounted: state.providerComposition.qwenMounted,
      pidBefore,
      pidAfter,
      pidUnchanged: pidAfter === pidBefore,
      probe: state.providerComposition.lastProbe,
    }
  } catch (error) {
    const message = safeErrorMessage(error)
    state.providerComposition = {
      ...previous,
      phase: 'failed',
      target: provider,
      mode: 'cartridge',
      lastError: message,
      pidBefore,
      pidAfter: await currentPid(),
      completedAt: new Date().toISOString(),
      steps: [{ id: action, label: `${action} ${provider}`, status: 'failed', detail: message }],
    }
    state.modules['llm-deepseek'] = Boolean(state.providerComposition.deepseekMounted)
    addEvent('error', 'REACTOR CARTRIDGE ROLLBACK', message)
    await applyPatch({ announce: false }).catch(() => {})
    await saveState()
    throw Object.assign(new Error(message), { statusCode: error?.statusCode ?? 500 })
  }
}

async function testActiveProvider() {
  const active = state.providerComposition.active
  if (active === 'qwen') return runProviderProbe(QWEN_PROVIDER, QWEN_MODEL)
  if (active === 'deepseek') return runProviderProbe(DEEPSEEK_PROVIDER, DEEPSEEK_MODEL)
  throw Object.assign(new Error('no active provider is selected'), { statusCode: 409 })
}

function sameWatchTarget(left, right) {
  try {
    return new URL(left).host === new URL(right).host
  } catch {
    return false
  }
}

async function buildStatus(watchTarget = null) {
  const watch = watchTarget
    ? String(watchTarget).slice(0, 200)
    : PRODUCTION_URL
  const [pid, web, probe, production, stdoutLines, stderrLines, qwenCredential] = await Promise.all([
    currentPid(),
    probeHttp(),
    readJson(PROBE_STATUS_FILE),
    probeProduction(watch),
    tailFile(DSH_STDOUT),
    tailFile(DSH_STDERR),
    qwenCredentialStatus(),
  ])

  let snapshot = null
  try {
    const watchHost = new URL(production.url).hostname
    const localWatch = ['127.0.0.1', 'localhost', '::1'].includes(watchHost)
    if (localWatch && !sameWatchTarget(production.url, `http://${DSH_HOST}:${DSH_PORT}`)) {
      snapshot = await readProductionSnapshot()
    }
  } catch {}

  const probeAgeMs = probe?.heartbeatAt ? Date.now() - Date.parse(probe.heartbeatAt) : null
  const observedProbe = Boolean(pid && probe?.phase === 'mounted' && probeAgeMs !== null && probeAgeMs < 3_500)

  const observed = Object.fromEntries(COMPONENTS.map((component) => {
    let value = state.modules[component.id] ? 'requested-on' : 'requested-off'
    if (component.id === 'hotplug-probe') value = observedProbe ? 'online' : 'offline'
    if (component.id === 'webserver') value = web.online ? 'online' : 'offline'
    return [component.id, value]
  }))

  return {
    controller: {
      pid: process.pid,
      url: `http://${CONTROL_HOST}:${CONTROL_PORT}`,
      uptimeSec: Math.floor(process.uptime()),
    },
    lab: {
      pid,
      running: Boolean(pid),
      url: `http://${DSH_HOST}:${DSH_PORT}`,
      web,
      home: DSH_HOME,
      workspace: WORKSPACE,
      profileReady,
      nodeExe: NODE_EXE,
      dshBin: DSH_BIN,
    },
    patch: {
      revision: state.revision,
      updatedAt: state.updatedAt,
      file: PATCH_FILE,
    },
    modules: state.modules,
    components: COMPONENTS,
    observed,
    probe: probe ? { ...probe, ageMs: probeAgeMs, observedOnline: observedProbe } : null,
    probeVersion: state.probeVersion,
    providers: {
      composition: state.providerComposition,
      routes: Array.isArray(probe?.providers) ? probe.providers : [],
      defaultModel: probe?.defaultModel ?? null,
      qwenCredential,
    },
    production: {
      url: production.url,
      probe: production,
      pid: productionListenerPid(watch),
      snapshot,
      readonly: true,
    },
    events: state.events.slice(-80).reverse(),
    logs: {
      stdout: stdoutLines,
      stderr: stderrLines,
    },
  }
}

async function commitMutation(work) {
  const run = mutationQueue.then(work, work)
  mutationQueue = run.catch(() => {})
  return run
}

async function toggleComponent(id, explicit) {
  const component = COMPONENTS.find((item) => item.id === id)
  if (!component) throw Object.assign(new Error(`Unknown component: ${id}`), { statusCode: 404 })
  const next = typeof explicit === 'boolean' ? explicit : !state.modules[id]
  state.modules[id] = next
  if (id === 'llm-deepseek') {
    state.providerComposition.deepseekMounted = next
    if (!next && state.providerComposition.active === 'deepseek') state.providerComposition.active = state.providerComposition.qwenMounted ? 'qwen' : 'none'
    if (next && state.providerComposition.active === 'none') state.providerComposition.active = 'deepseek'
  }
  recordStat(id, next ? 'insert' : 'eject')
  addEvent(next ? 'insert' : 'eject', next ? 'MODULE INSERT' : 'MODULE EJECT', `${component.label} · ${id}`)
  const patched = await applyPatch()
  if (!patched) addEvent('warn', 'PATCH QUEUED', 'profile is not ready; state will apply on next boot')
  await saveState()
  return { id, enabled: next, patched }
}

async function swapProbe() {
  state.probeVersion = state.probeVersion === 'ALPHA' ? 'BETA' : 'ALPHA'
  addEvent('swap', 'LIVE MODULE SWAP', `Probe Reactor → ${state.probeVersion}`)
  const patched = await applyPatch()
  if (!patched) addEvent('warn', 'PATCH QUEUED', 'profile is not ready; state will apply on next boot')
  await saveState()
  return { version: state.probeVersion, patched }
}

async function resetModules() {
  state.modules = { ...defaultModules }
  state.catalogOverrides = {}
  state.probeVersion = 'ALPHA'
  state.providerComposition = structuredClone(defaultProviderComposition)
  addEvent('insert', 'FULL ARRAY RESTORE', 'curated modules online; catalog overrides cleared')
  const patched = await applyPatch()
  if (!patched) addEvent('warn', 'PATCH QUEUED', 'profile is not ready; state will apply on next boot')
  await saveState()
  return { patched }
}

async function toggleCatalogComponent(id, explicit) {
  const curated = COMPONENTS.find((item) => item.id === id)
  if (curated) return toggleComponent(id, explicit)
  const row = catalogRows.find((item) => item.id === id)
  if (!row) throw Object.assign(new Error(`Unknown catalog component: ${id}`), { statusCode: 404 })
  if (PROVIDER_MANAGED_IDS.has(id)) throw Object.assign(new Error(`${id} is controlled by the Provider Recomposition Bay`), { statusCode: 409 })
  if (LOCKED_IDS.has(id)) throw Object.assign(new Error(`${id} is a locked chassis component`), { statusCode: 409 })
  const next = typeof explicit === 'boolean' ? explicit : !desiredEnabled(row)
  state.catalogOverrides[id] = next
  recordStat(id, next ? 'insert' : 'eject')
  addEvent(next ? 'insert' : 'eject', next ? 'CABINET INSERT' : 'CABINET EJECT', `${id} · ${row.packageName || 'profile component'}`)
  const patched = await applyPatch()
  if (!patched) addEvent('warn', 'PATCH QUEUED', 'profile is not ready; cabinet state will apply on next boot')
  await saveState()
  const imported = state.importedPackages.find((item) => item.status === 'installed' && item.componentIds?.includes(id))
  let runtime = null
  if (next && imported) {
    addEvent('system', 'PLUGIN RUNTIME STARTING', `${imported.manifest?.name} · waiting for its own health surface`)
    await saveState()
    try {
      runtime = await waitForImportedRuntime(imported)
      if (runtime?.ready) {
        addEvent('insert', 'PLUGIN RUNTIME VERIFIED', `${imported.manifest?.name} · health ready · capability mounted`)
        await saveState()
      }
    } catch (error) {
      recordStat(id, 'failure')
      addEvent('error', 'PLUGIN RUNTIME FAILED', `${imported.manifest?.name} · ${safeErrorMessage(error)}`)
      await saveState()
      throw Object.assign(new Error(safeErrorMessage(error)), { statusCode: 424 })
    }
  }
  return { id, enabled: next, patched, runtime }
}

function publicBuild(build) {
  return {
    id: build.id,
    name: build.name,
    glyph: build.glyph ?? 'USR',
    description: build.description ?? '',
    warning: build.warning ?? null,
    createdAt: build.createdAt ?? null,
    builtin: Boolean(build.builtin),
    componentCount: build.snapshot
      ? Object.values(build.snapshot.modules ?? {}).filter(Boolean).length + Object.values(build.snapshot.catalogOverrides ?? {}).filter(Boolean).length
      : Object.keys(build.changes ?? {}).length,
  }
}

function parseDisabledIds(text) {
  const disabled = new Set()
  let currentId = null
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const idMatch = line.match(/^-\s+id:\s*['"]?([^\s'"]+)/)
    if (idMatch) {
      currentId = cleanYamlScalar(idMatch[1])
      continue
    }
    if (/^\s+disabled:\s*true\b/.test(line) && currentId) disabled.add(currentId)
  }
  return disabled
}

async function readProductionSnapshot() {
  try {
    const profileDir = path.join(PRODUCTION_HOME, 'profiles', PRODUCTION_PROFILE)
    const manifest = await readJson(path.join(profileDir, 'package.json'))
    const dependencies = manifest?.dependencies
    if (!dependencies || typeof dependencies !== 'object' || !Object.keys(dependencies).length) {
      return { available: false, reason: `no plugin dependencies found in ${PRODUCTION_HOME}` }
    }
    const disabledIds = new Set()
    for (const patchPath of [path.join(profileDir, 'cordis.patch.yml'), path.join(PRODUCTION_HOME, 'cordis.patch.yml')]) {
      try {
        for (const id of parseDisabledIds(await readFile(patchPath, 'utf8'))) disabledIds.add(id)
      } catch {}
    }
    const packages = []
    for (const [name, ref] of Object.entries(dependencies)) {
      if (name === '@deepseek-ai/dsh') continue
      const packageDir = path.join(profileDir, 'node_modules', ...name.split('/'))
      const pkg = await readJson(path.join(packageDir, 'package.json'))
      let componentIds = []
      const patchSpec = typeof pkg?.dsh?.bundle?.patch === 'string' ? pkg.dsh.bundle.patch : null
      if (patchSpec) {
        try {
          const patchText = await readFile(path.join(packageDir, patchSpec.replace(/^\.\/?/, '')), 'utf8')
          componentIds = [...new Set(patchText.split(/\r?\n/)
            .map((line) => line.match(/^\s*-\s+id:\s*['"]?([^\s'"]+)/)?.[1])
            .map((id) => id ? cleanYamlScalar(id) : null)
            .filter(Boolean))]
        } catch {}
      }
      packages.push({
        name,
        version: typeof pkg?.version === 'string' ? pkg.version : String(ref),
        description: typeof pkg?.description === 'string' ? pkg.description.slice(0, 160) : null,
        componentIds,
        mounted: componentIds.length > 0 && !componentIds.some((id) => disabledIds.has(id)),
      })
    }
    return { available: true, home: PRODUCTION_HOME, profile: PRODUCTION_PROFILE, packages }
  } catch (error) {
    return { available: false, reason: safeErrorMessage(error) }
  }
}

async function manualProfilePackages() {
  const manifest = await readJson(PROFILE_MANIFEST)
  const managed = new Set(
    state.importedPackages
      .filter((item) => item.status === 'installed' && item.manifest?.name)
      .map((item) => item.manifest.name),
  )
  const manual = new Set()
  for (const dependency of Object.keys(manifest?.dependencies ?? {})) {
    if (dependency === '@deepseek-ai/dsh' || managed.has(dependency)) continue
    manual.add(dependency)
  }
  return manual
}

async function cabinetPayload() {
  if (!catalogRows.length) refreshCatalog()
  const runtimeObservations = await importedRuntimeObservations()
  const manualPackages = await manualProfilePackages()
  return {
    catalog: catalogView(runtimeObservations, manualPackages),
    presets: PRESETS.map((preset) => publicBuild({ ...preset, builtin: true })),
    builds: state.builds.map(publicBuild),
    imports: state.importedPackages,
    stats: state.stats,
    dshVersion: '0.1.0-rc.6',
  }
}

async function saveBuild(body) {
  const name = String(body?.name ?? '').trim()
  if (!name || name.length > 40) throw Object.assign(new Error('build name must be 1-40 characters'), { statusCode: 400 })
  const build = {
    id: `build-${randomUUID().slice(0, 8)}`,
    name,
    glyph: 'USR',
    description: String(body?.description ?? '用户保存的装机方案').slice(0, 120),
    createdAt: new Date().toISOString(),
    snapshot: {
      modules: { ...state.modules },
      catalogOverrides: { ...state.catalogOverrides },
      probeVersion: state.probeVersion,
      providerComposition: structuredClone(state.providerComposition),
    },
  }
  state.builds.push(build)
  state.builds = state.builds.slice(-40)
  addEvent('system', 'BUILD SAVED', `${build.name} · ${build.id}`)
  await saveState()
  return publicBuild(build)
}

async function loadBuild(id) {
  const preset = PRESETS.find((item) => item.id === id)
  const custom = state.builds.find((item) => item.id === id)
  if (!preset && !custom) throw Object.assign(new Error(`Unknown build: ${id}`), { statusCode: 404 })

  if (preset) {
    state.modules = { ...defaultModules }
    state.catalogOverrides = {}
    for (const [componentId, enabled] of Object.entries(preset.changes)) {
      if (Object.hasOwn(state.modules, componentId)) state.modules[componentId] = enabled
      else state.catalogOverrides[componentId] = enabled
    }
    state.probeVersion = 'ALPHA'
  } else {
    state.modules = { ...defaultModules, ...(custom.snapshot?.modules ?? {}) }
    state.catalogOverrides = { ...(custom.snapshot?.catalogOverrides ?? {}) }
    state.probeVersion = custom.snapshot?.probeVersion ?? 'ALPHA'
    state.providerComposition = {
      ...structuredClone(defaultProviderComposition),
      ...(custom.snapshot?.providerComposition ?? {}),
    }
  }

  state.modules['llm-deepseek'] = Boolean(state.providerComposition.deepseekMounted)

  const name = preset?.name ?? custom.name
  addEvent(id === 'stress' ? 'warn' : 'swap', 'BUILD LOADED', `${name} · coordinated patch composition`)
  const patched = await applyPatch()
  if (!patched) addEvent('warn', 'BUILD QUEUED', 'profile is not ready; build will apply on next boot')
  await saveState()
  return { id, name, patched, warning: preset?.warning ?? null }
}

async function deleteBuild(id) {
  const index = state.builds.findIndex((item) => item.id === id)
  if (index < 0) throw Object.assign(new Error(`Unknown saved build: ${id}`), { statusCode: 404 })
  const [removed] = state.builds.splice(index, 1)
  addEvent('system', 'BUILD REMOVED', `${removed.name} · ${removed.id}`)
  await saveState()
  return { removed: id }
}

function archiveFailure(message, statusCode = 422) {
  return Object.assign(new Error(message), { statusCode })
}

function safeArchiveEntry(entry) {
  const normalized = String(entry).replaceAll('\\', '/').replace(/^\.\//, '')
  const segments = normalized.split('/').filter(Boolean)
  if (!normalized || normalized.includes('\0') || path.posix.isAbsolute(normalized) || /^[a-zA-Z]:/.test(normalized)) {
    throw archiveFailure(`unsafe archive path: ${entry}`)
  }
  if (segments.some((segment) => segment === '.' || segment === '..')) throw archiveFailure(`unsafe archive path: ${entry}`)
  return normalized
}

function inspectPluginArchive(target, filename) {
  if (!/\.(?:tar\.gz|tgz)$/i.test(filename)) throw archiveFailure('only .tar.gz or .tgz DSH packages can be auto-installed', 415)
  const list = spawnSync('tar', ['-tzf', target], { encoding: 'utf8', windowsHide: true, maxBuffer: 6 * 1024 * 1024 })
  if (list.status !== 0) throw archiveFailure(`cannot read gzip archive: ${tailText(list.stderr || list.stdout, 800)}`)
  const entries = list.stdout.split(/\r?\n/).filter(Boolean).map(safeArchiveEntry)
  if (!entries.length) throw archiveFailure('archive is empty')
  if (entries.length > 4_000) throw archiveFailure(`archive has too many entries (${entries.length}; max 4000)`)

  const verbose = spawnSync('tar', ['-tvzf', target], { encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 })
  if (verbose.status !== 0) throw archiveFailure(`cannot inspect archive entries: ${tailText(verbose.stderr || verbose.stdout, 800)}`)
  let unpackedBytes = 0
  for (const line of verbose.stdout.split(/\r?\n/).filter(Boolean)) {
    const type = line[0]
    if (!['-', 'd'].includes(type)) throw archiveFailure(`archive links and special files are not allowed (entry type ${type})`)
    const size = line.match(/^\S+\s+\d+\s+\S+\s+\S+\s+(\d+)\s+/)?.[1]
    if (size) unpackedBytes += Number(size)
  }
  if (unpackedBytes > 128 * 1024 * 1024) throw archiveFailure(`archive expands past the 128 MiB safety limit`)

  const manifestEntry = entries
    .filter((entry) => entry === 'package.json' || entry.endsWith('/package.json'))
    .sort((left, right) => left.split('/').length - right.split('/').length)[0]
  if (!manifestEntry) throw archiveFailure('package.json was not found in the archive')
  const packageRoot = path.posix.dirname(manifestEntry) === '.' ? '' : path.posix.dirname(manifestEntry)
  const manifestResult = spawnSync('tar', ['-xOzf', target, manifestEntry], { encoding: 'utf8', windowsHide: true, maxBuffer: 1024 * 1024 })
  if (manifestResult.status !== 0) throw archiveFailure('package.json could not be read')
  let parsed
  try {
    parsed = JSON.parse(manifestResult.stdout)
  } catch {
    throw archiveFailure('package.json is not valid JSON')
  }
  const name = typeof parsed.name === 'string' ? parsed.name.trim() : ''
  const version = typeof parsed.version === 'string' ? parsed.version.trim() : ''
  const patchSpec = typeof parsed?.dsh?.bundle?.patch === 'string' ? parsed.dsh.bundle.patch : ''
  if (!name || !version) throw archiveFailure('package.json must contain name and version')
  if (!patchSpec) throw archiveFailure('package.json is not a DSH plugin: dsh.bundle.patch is missing')

  const patchRelative = safeArchiveEntry(patchSpec.replace(/^\.\//, ''))
  const patchEntry = packageRoot ? `${packageRoot}/${patchRelative}` : patchRelative
  if (!entries.includes(patchEntry)) throw archiveFailure(`DSH bundle patch was not found: ${patchSpec}`)
  const patchResult = spawnSync('tar', ['-xOzf', target, patchEntry], { encoding: 'utf8', windowsHide: true, maxBuffer: 1024 * 1024 })
  if (patchResult.status !== 0) throw archiveFailure('DSH bundle patch could not be read')
  const componentIds = [...new Set(patchResult.stdout.split(/\r?\n/)
    .map((line) => line.match(/^\s*-\s+id:\s*([^\s#]+)/)?.[1])
    .map((id) => id ? cleanYamlScalar(id) : null)
    .filter(Boolean))]
  if (!componentIds.length) throw archiveFailure('DSH bundle patch does not insert any component IDs')

  return {
    manifest: {
      name,
      version,
      description: typeof parsed.description === 'string' ? parsed.description.slice(0, 160) : null,
    },
    packageRoot,
    componentIds,
    entryCount: entries.length,
    unpackedBytes,
  }
}

async function unpackPluginArchive(record, target, inspection) {
  await mkdir(WAREHOUSE_INSTALLED_DIR, { recursive: true })
  const container = path.join(WAREHOUSE_INSTALLED_DIR, record.sha256.slice(0, 12))
  const staging = `${container}.staging-${randomUUID()}`
  await mkdir(staging, { recursive: true })
  try {
    const extracted = await runCommand('tar', ['-xzf', target, '-C', staging], { timeoutMs: 60_000 })
    if (extracted.code !== 0) throw archiveFailure(`archive extraction failed: ${tailText(extracted.stderr || extracted.stdout, 1_200)}`)
    const stagedRoot = path.resolve(staging, ...inspection.packageRoot.split('/').filter(Boolean))
    const relative = path.relative(path.resolve(staging), stagedRoot)
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw archiveFailure('extracted package root escaped its install bay')
    const unpackedManifest = JSON.parse(await readFile(path.join(stagedRoot, 'package.json'), 'utf8'))
    if (unpackedManifest.name !== inspection.manifest.name || unpackedManifest.version !== inspection.manifest.version) {
      throw archiveFailure('extracted package manifest does not match the scanned manifest')
    }
    await rm(container, { recursive: true, force: true })
    await rename(staging, container)
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
    throw error
  }
  return path.resolve(container, ...inspection.packageRoot.split('/').filter(Boolean))
}

function packedPackagePath(record, inspection = record.manifest) {
  const name = String(inspection?.name ?? record.filename)
    .replace(/^@/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'dsh-plugin'
  const version = String(inspection?.version ?? '0.0.0').replace(/[^a-zA-Z0-9._-]+/g, '-')
  return safeWarehouseChild(WAREHOUSE_PACKED_DIR, `${record.sha256.slice(0, 12)}-${name}-${version}.tgz`)
}

async function packStandardNpmArchive(record, packageRoot, inspection) {
  await mkdir(WAREHOUSE_PACKED_DIR, { recursive: true })
  await mkdir(WAREHOUSE_PACK_STAGING_DIR, { recursive: true })
  const staging = safeWarehouseChild(WAREHOUSE_PACK_STAGING_DIR, `${record.sha256.slice(0, 12)}-${randomUUID()}`)
  const packageDir = path.join(staging, 'package')
  const target = packedPackagePath(record, inspection.manifest)
  await rm(staging, { recursive: true, force: true })
  await unlink(target).catch((error) => {
    if (error?.code !== 'ENOENT') throw error
  })
  await mkdir(staging, { recursive: true })
  try {
    await cp(packageRoot, packageDir, { recursive: true, force: false, errorOnExist: true })
    const packed = await runCommand('tar', ['-czf', target, '-C', staging, 'package'], { timeoutMs: 60_000 })
    if (packed.code !== 0) throw archiveFailure(`npm package creation failed: ${tailText(packed.stderr || packed.stdout, 1_200)}`)
    const check = spawnSync('tar', ['-tzf', target], { encoding: 'utf8', windowsHide: true, maxBuffer: 6 * 1024 * 1024 })
    if (check.status !== 0 || !check.stdout.split(/\r?\n/).includes('package/package.json')) {
      throw archiveFailure('generated npm package is missing package/package.json')
    }
    return target
  } catch (error) {
    await unlink(target).catch(() => {})
    throw error
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
  }
}

async function verifyInstalledPlugin(inspection) {
  const segments = inspection.manifest.name.split('/').filter(Boolean)
  const packageDir = path.join(PROFILE_DIR, 'node_modules', ...segments)
  const installedManifest = JSON.parse(await readFile(path.join(packageDir, 'package.json'), 'utf8'))
  if (installedManifest.name !== inspection.manifest.name || installedManifest.version !== inspection.manifest.version) {
    throw new Error(`installed manifest mismatch for ${inspection.manifest.name}`)
  }
  const main = typeof installedManifest.main === 'string' ? installedManifest.main : 'index.js'
  const dependencyNames = Object.keys(installedManifest.dependencies ?? {})
  const packageManifestUrl = pathToFileURL(path.join(packageDir, 'package.json')).href
  const entryUrl = pathToFileURL(path.join(packageDir, main)).href
  const script = [
    "import { createRequire } from 'node:module'",
    `const require = createRequire(${JSON.stringify(packageManifestUrl)})`,
    `const dependencies = ${JSON.stringify(dependencyNames)}.map(name => { try { return { name, path: require.resolve(name) } } catch { return { name, path: null, unresolved: true } } })`,
    `await import(${JSON.stringify(entryUrl)})`,
    "process.stdout.write(JSON.stringify({ importReady: true, dependencies }))",
  ].join(';')
  const probe = await runCommand(NODE_EXE, ['--input-type=module', '-e', script], {
    cwd: WORKSPACE,
    env: { ...process.env, DSH_HOME, NO_COLOR: '1', FORCE_COLOR: '0' },
    timeoutMs: 60_000,
  })
  if (probe.code !== 0) throw new Error(`installed plugin import probe failed: ${tailText(probe.stderr || probe.stdout, 2_000)}`)
  return tailText(probe.stdout, 2_000)
}

async function waitForLabOnline(timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if ((await probeHttp()).online) return true
    await sleep(250)
  }
  throw new Error('DSH did not come back online after plugin installation')
}

async function installImportedPackage(id) {
  const record = state.importedPackages.find((item) => item.id === id)
  if (!record) throw Object.assign(new Error(`Unknown imported package: ${id}`), { statusCode: 404 })
  if (record.status === 'installed') return record
  const target = path.join(WAREHOUSE_DIR, record.storedName)
  let inspection = null
  let packageRoot = null
  let packageArchive = null
  let dependencyAdded = false
  const previousOverrides = new Map()
  try {
    record.status = 'scanning'
    record.error = null
    record.install = { stage: 'archive-scan', startedAt: new Date().toISOString() }
    addEvent('system', 'PACKAGE SCAN', `${record.filename} · validating archive and DSH manifest`)
    await saveState()

    inspection = inspectPluginArchive(target, record.filename)
    record.manifest = inspection.manifest
    record.componentIds = inspection.componentIds
    record.install = { ...record.install, stage: 'unpacking', entryCount: inspection.entryCount, unpackedBytes: inspection.unpackedBytes }
    addEvent('system', 'PACKAGE VERIFIED', `${inspection.manifest.name}@${inspection.manifest.version} · ${inspection.componentIds.join(', ')}`)
    await saveState()

    packageRoot = await unpackPluginArchive(record, target, inspection)
    record.install = { ...record.install, stage: 'npm-pack', packageRoot }
    for (const componentId of inspection.componentIds) {
      previousOverrides.set(componentId, Object.hasOwn(state.catalogOverrides, componentId)
        ? { exists: true, value: state.catalogOverrides[componentId] }
        : { exists: false })
      state.catalogOverrides[componentId] = false
    }
    await applyPatch({ announce: false })
    addEvent('system', 'PACKAGE UNPACKED', `${inspection.manifest.name} · rebuilding a standard npm package`)
    await saveState()

    packageArchive = await packStandardNpmArchive(record, packageRoot, inspection)
    record.install = { ...record.install, stage: 'profile-install', packageArchive }
    addEvent('system', 'STANDARD NPM PACKAGE READY', `${inspection.manifest.name} · package/ layout verified · lifecycle scripts remain blocked`)
    await saveState()

    const before = await readJson(PROFILE_MANIFEST)
    if (Object.hasOwn(before?.dependencies ?? {}, inspection.manifest.name)) {
      throw Object.assign(new Error(`${inspection.manifest.name} is already installed in this profile`), { statusCode: 409 })
    }
    const installed = await runCommand(NODE_EXE, [
      DSH_BIN, 'plugin', '--profile', 'web', 'add', packageArchive,
      '--ignore-scripts', '--save-exact', '--reporter=append-only',
    ], {
      cwd: WORKSPACE,
      env: { ...process.env, DSH_HOME, NO_COLOR: '1', FORCE_COLOR: '0' },
      timeoutMs: 240_000,
    })
    if (installed.code !== 0) throw new Error(`profile dependency install failed: ${tailText(installed.stderr || installed.stdout, 2_000)}`)
    dependencyAdded = true
    const after = await readJson(PROFILE_MANIFEST)
    const dependencyRef = after?.dependencies?.[inspection.manifest.name]
    if (typeof dependencyRef !== 'string' || dependencyRef.startsWith('link:')) {
      throw new Error(`profile dependency was not installed as an npm package (received ${dependencyRef ?? 'missing'})`)
    }
    const moduleProbe = await verifyInstalledPlugin(inspection)
    record.install = {
      ...record.install,
      stage: 'host-restart',
      dependencyRef,
      moduleProbe,
      output: tailText(installed.stdout || installed.stderr, 2_000),
    }
    addEvent('system', 'PACKAGE DEPENDENCY INSTALLED', `${inspection.manifest.name}@${inspection.manifest.version} · restarting isolated host with chip ejected`)
    await saveState()

    await restartLab()
    await waitForLabOnline()
    refreshCatalog()
    const missingIds = inspection.componentIds.filter((componentId) => !catalogRows.some((row) => row.id === componentId))
    if (missingIds.length) throw new Error(`installed package did not publish expected components: ${missingIds.join(', ')}`)

    record.status = 'installed'
    record.installedAt = new Date().toISOString()
    record.executable = false
    record.install = { ...record.install, stage: 'ready-to-insert', completedAt: record.installedAt }
    addEvent('insert', 'PACKAGE INSTALLED · CHIP STORED', `${inspection.manifest.name}@${inspection.manifest.version} · ${inspection.componentIds.join(', ')} · not mounted`)
    await saveState()
    return record
  } catch (error) {
    for (const [componentId, previous] of previousOverrides) {
      if (previous.exists) state.catalogOverrides[componentId] = previous.value
      else delete state.catalogOverrides[componentId]
    }
    if (dependencyAdded && inspection?.manifest?.name) {
      await runCommand(NODE_EXE, [
        DSH_BIN, 'plugin', '--profile', 'web', 'remove', inspection.manifest.name,
        '--reporter=append-only',
      ], {
        cwd: WORKSPACE,
        env: { ...process.env, DSH_HOME, NO_COLOR: '1', FORCE_COLOR: '0' },
        timeoutMs: 120_000,
      }).catch(() => {})
      await restartLab().catch(() => {})
    }
    if (packageArchive) await unlink(packageArchive).catch(() => {})
    record.status = 'failed'
    record.error = safeErrorMessage(error)
    record.install = { ...(record.install ?? {}), stage: 'failed', failedAt: new Date().toISOString() }
    record.executable = false
    record.packageRoot = packageRoot
    record.componentIds = inspection?.componentIds ?? record.componentIds ?? []
    recordStat(record.id, 'failure')
    addEvent('error', 'PACKAGE INSTALL ROLLBACK', `${record.filename} · ${record.error}`)
    await applyPatch({ announce: false }).catch(() => {})
    await saveState()
    throw Object.assign(new Error(record.error), { statusCode: error?.statusCode ?? 500 })
  }
}

function safeWarehouseChild(baseDir, childName) {
  const base = path.resolve(baseDir)
  const target = path.resolve(base, childName)
  const relative = path.relative(base, target)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('refusing to remove an unsafe warehouse path')
  return target
}

function installedPackageContainer(record) {
  return safeWarehouseChild(WAREHOUSE_INSTALLED_DIR, record.sha256.slice(0, 12))
}

function archivedPackagePath(record) {
  if (path.basename(record.storedName) !== record.storedName) throw new Error('refusing to remove an unsafe archive path')
  return safeWarehouseChild(WAREHOUSE_DIR, record.storedName)
}

async function uninstallImportedPackage(id) {
  const record = state.importedPackages.find((item) => item.id === id)
  if (!record) throw Object.assign(new Error(`Unknown imported package: ${id}`), { statusCode: 404 })
  if (['scanning', 'installing', 'uninstalling', 'deleting'].includes(record.status)) {
    throw Object.assign(new Error(`${record.filename} is busy`), { statusCode: 409 })
  }
  if (record.status !== 'installed') {
    if (record.status === 'quarantined' && record.error) {
      record.error = null
      await saveState()
    }
    return record
  }

  const componentIds = Array.isArray(record.componentIds) ? record.componentIds : []
  const previousOverrides = new Map(componentIds.map((componentId) => [
    componentId,
    Object.hasOwn(state.catalogOverrides, componentId)
      ? { exists: true, value: state.catalogOverrides[componentId] }
      : { exists: false },
  ]))
  const packageRoot = record.install?.packageRoot
  const packageArchive = record.install?.packageArchive
  let dependencyRemoved = false
  try {
    record.status = 'uninstalling'
    record.install = { ...(record.install ?? {}), stage: 'eject-before-uninstall' }
    for (const componentId of componentIds) state.catalogOverrides[componentId] = false
    addEvent('eject', 'PACKAGE EJECT BEFORE UNINSTALL', `${record.manifest?.name ?? record.filename} · ${componentIds.join(', ')}`)
    await applyPatch({ announce: false })
    await saveState()
    await sleep(750)

    record.install = { ...record.install, stage: 'profile-remove' }
    await saveState()
    const profile = await readJson(PROFILE_MANIFEST)
    if (Object.hasOwn(profile?.dependencies ?? {}, record.manifest?.name ?? '')) {
      const removed = await runCommand(NODE_EXE, [
        DSH_BIN, 'plugin', '--profile', 'web', 'remove', record.manifest.name,
        '--reporter=append-only',
      ], {
        cwd: WORKSPACE,
        env: { ...process.env, DSH_HOME, NO_COLOR: '1', FORCE_COLOR: '0' },
        timeoutMs: 180_000,
      })
      if (removed.code !== 0) throw new Error(`profile dependency removal failed: ${tailText(removed.stderr || removed.stdout, 2_000)}`)
      dependencyRemoved = true
    }

    record.install = { ...record.install, stage: 'host-restart-after-remove' }
    addEvent('system', 'PACKAGE DEPENDENCY REMOVED', `${record.manifest?.name} · restarting isolated host`)
    await saveState()
    await restartLab()
    await waitForLabOnline()
    refreshCatalog()
    for (const componentId of componentIds) delete state.catalogOverrides[componentId]
    await rm(installedPackageContainer(record), { recursive: true, force: true })
    record.status = 'quarantined'
    record.executable = false
    record.error = null
    record.uninstalledAt = new Date().toISOString()
    delete record.installedAt
    record.install = { stage: 'uninstalled', completedAt: record.uninstalledAt }
    addEvent('eject', 'PACKAGE UNINSTALLED · ARCHIVE KEPT', `${record.manifest?.name} · compressed package remains available for reinstall`)
    await applyPatch({ announce: false })
    await saveState()
    if (packageArchive) await unlink(packageArchive).catch(() => {})
    return record
  } catch (error) {
    const rollbackSource = packageArchive || packageRoot
    if (dependencyRemoved && rollbackSource) {
      await runCommand(NODE_EXE, [
        DSH_BIN, 'plugin', '--profile', 'web', 'add', rollbackSource,
        '--ignore-scripts', '--save-exact', '--reporter=append-only',
      ], {
        cwd: WORKSPACE,
        env: { ...process.env, DSH_HOME, NO_COLOR: '1', FORCE_COLOR: '0' },
        timeoutMs: 180_000,
      }).catch(() => {})
      await restartLab().catch(() => {})
    }
    for (const [componentId, previous] of previousOverrides) {
      if (previous.exists) state.catalogOverrides[componentId] = previous.value
      else delete state.catalogOverrides[componentId]
    }
    record.status = 'installed'
    record.error = safeErrorMessage(error)
    record.install = { ...(record.install ?? {}), stage: 'uninstall-failed', failedAt: new Date().toISOString() }
    recordStat(record.id, 'failure')
    addEvent('error', 'PACKAGE UNINSTALL ROLLBACK', `${record.filename} · ${record.error}`)
    await applyPatch({ announce: false }).catch(() => {})
    await saveState()
    throw Object.assign(new Error(record.error), { statusCode: error?.statusCode ?? 500 })
  }
}

async function deleteImportedPackage(id) {
  let record = state.importedPackages.find((item) => item.id === id)
  if (!record) throw Object.assign(new Error(`Unknown imported package: ${id}`), { statusCode: 404 })
  if (['scanning', 'installing', 'uninstalling', 'deleting'].includes(record.status)) {
    throw Object.assign(new Error(`${record.filename} is busy`), { statusCode: 409 })
  }
  if (record.status === 'installed') record = await uninstallImportedPackage(id)
  record.status = 'deleting'
  await saveState()
  await unlink(archivedPackagePath(record)).catch((error) => {
    if (error?.code !== 'ENOENT') throw error
  })
  await rm(installedPackageContainer(record), { recursive: true, force: true })
  const packageArchive = packedPackagePath(record)
  await unlink(packageArchive).catch((error) => {
    if (error?.code !== 'ENOENT') throw error
  })
  state.importedPackages = state.importedPackages.filter((item) => item.id !== id)
  delete state.stats[id]
  addEvent('system', 'PACKAGE DELETED', `${record.filename} · archive, extracted files and collection record removed`)
  await saveState()
  return { removed: id, filename: record.filename }
}

async function importPackage(body) {
  const filename = path.basename(String(body?.filename ?? '')).replace(/[^a-zA-Z0-9._@+-]/g, '_')
  if (!filename) throw Object.assign(new Error('filename is required'), { statusCode: 400 })
  const data = Buffer.from(String(body?.dataBase64 ?? ''), 'base64')
  if (!data.length || data.length > 8 * 1024 * 1024) throw Object.assign(new Error('package must be between 1 byte and 8 MiB'), { statusCode: 413 })
  const hash = createHash('sha256').update(data).digest('hex')
  await mkdir(WAREHOUSE_DIR, { recursive: true })
  const storedName = `${hash.slice(0, 12)}-${filename}`
  const target = path.join(WAREHOUSE_DIR, storedName)
  await writeFile(target, data, { flag: 'wx' }).catch((error) => {
    if (error?.code !== 'EEXIST') throw error
  })

  let manifest = null
  if (filename.toLowerCase().endsWith('.json') && data.length < 1024 * 1024) {
    try {
      const parsed = JSON.parse(data.toString('utf8'))
      manifest = {
        name: typeof parsed.name === 'string' ? parsed.name : null,
        version: typeof parsed.version === 'string' ? parsed.version : null,
        description: typeof parsed.description === 'string' ? parsed.description.slice(0, 160) : null,
      }
    } catch {
      manifest = null
    }
  }

  const existing = state.importedPackages.find((item) => item.sha256 === hash)
  if (existing) return /\.(?:tar\.gz|tgz)$/i.test(existing.filename) ? installImportedPackage(existing.id) : existing
  const record = {
    id: `import-${hash.slice(0, 12)}`,
    filename,
    storedName,
    size: data.length,
    sha256: hash,
    importedAt: new Date().toISOString(),
    status: 'quarantined',
    manifest,
    executable: false,
  }
  state.importedPackages.push(record)
  state.importedPackages = state.importedPackages.slice(-100)
  addEvent('system', 'PACKAGE QUARANTINED', `${filename} · ${data.length} bytes · not executed`)
  await saveState()
  return /\.(?:tar\.gz|tgz)$/i.test(filename) ? installImportedPackage(record.id) : record
}

const NPM_SPEC_PATTERN = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*(@[a-zA-Z0-9][a-zA-Z0-9-._~+^]*)?$/

async function installRemote(body = {}) {
  const spec = String(body?.spec ?? '').trim()
  if (!spec || spec.length > 300) throw Object.assign(new Error('spec is required'), { statusCode: 400 })

  if (/^https?:\/\//i.test(spec)) {
    const target = new URL(spec)
    if (target.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(target.hostname)) {
      throw Object.assign(new Error('only https package URLs are allowed'), { statusCode: 400 })
    }
    const response = await fetch(target, { signal: AbortSignal.timeout(60_000), redirect: 'follow' })
    if (!response.ok) throw Object.assign(new Error(`download failed: HTTP ${response.status}`), { statusCode: 422 })
    const buffer = Buffer.from(await response.arrayBuffer())
    if (!buffer.length || buffer.length > 8 * 1024 * 1024) {
      throw Object.assign(new Error('package must be between 1 byte and 8 MiB'), { statusCode: 413 })
    }
    const filename = path.basename(decodeURIComponent(target.pathname)).replace(/[^a-zA-Z0-9._@+-]/g, '_') || 'package.tgz'
    return importPackage({ filename, dataBase64: buffer.toString('base64') })
  }

  if (!NPM_SPEC_PATTERN.test(spec)) throw Object.assign(new Error('invalid npm package spec (expected name or name@version)'), { statusCode: 400 })
  const npmCli = path.join(path.dirname(NODE_EXE), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  const staging = await mkdtemp(path.join(tmpdir(), 'dsh-lab-npm-'))
  try {
    const args = ['pack', spec, '--pack-destination', staging, '--ignore-scripts', '--json']
    const packed = existsSync(npmCli)
      ? await runCommand(NODE_EXE, [npmCli, ...args], { cwd: staging, timeoutMs: 180_000 })
      : await runCommand('npm', args, { cwd: staging, timeoutMs: 180_000 })
    if (packed.code !== 0) {
      throw Object.assign(new Error(`npm pack failed: ${tailText(packed.stderr || packed.stdout, 600)}`), { statusCode: 422 })
    }
    let filename = null
    try {
      const parsedPack = JSON.parse(packed.stdout)
      filename = Array.isArray(parsedPack) ? parsedPack[0]?.filename : parsedPack?.filename
    } catch {}
    if (!filename) filename = (await readdir(staging)).find((entry) => /\.(?:tgz|tar\.gz)$/i.test(entry)) ?? null
    if (!filename) throw Object.assign(new Error('npm pack produced no tarball'), { statusCode: 422 })
    const data = await readFile(path.join(staging, filename))
    return importPackage({ filename, dataBase64: data.toString('base64') })
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
  }
}

function sendJson(res, statusCode, body) {
  const payload = Buffer.from(JSON.stringify(body))
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(payload)
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 12 * 1024 * 1024) throw Object.assign(new Error('request body too large'), { statusCode: 413 })
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
])

async function serveStatic(urlPath, res) {
  const entry = staticFiles.get(urlPath)
  if (!entry) return false
  const [filename, type] = entry
  const target = path.join(ROOT, filename)
  const info = await stat(target)
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': info.size,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  })
  createReadStream(target).pipe(res)
  return true
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? `${CONTROL_HOST}:${CONTROL_PORT}`}`)
  try {
    if (req.method === 'GET' && await serveStatic(url.pathname, res)) return

    if (req.method === 'GET' && url.pathname === '/api/status') {
      sendJson(res, 200, await buildStatus(url.searchParams.get('watch')))
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/cabinet') {
      sendJson(res, 200, await cabinetPayload())
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/lab/start') {
      sendJson(res, 200, await commitMutation(restartLab))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/lab/stop') {
      sendJson(res, 200, await commitMutation(stopLab))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/lab/restart') {
      sendJson(res, 200, await commitMutation(restartLab))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/probe/swap') {
      sendJson(res, 200, await commitMutation(swapProbe))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/providers/recompose') {
      const body = await readBody(req)
      sendJson(res, 200, await commitMutation(() => recomposeProvider(body)))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/providers/cartridge') {
      const body = await readBody(req)
      sendJson(res, 200, await commitMutation(() => providerCartridge(body)))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/providers/test') {
      sendJson(res, 200, await commitMutation(testActiveProvider))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/reset') {
      sendJson(res, 200, await commitMutation(resetModules))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/builds/save') {
      const body = await readBody(req)
      sendJson(res, 200, await commitMutation(() => saveBuild(body)))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/warehouse/import') {
      const body = await readBody(req)
      sendJson(res, 200, await commitMutation(() => importPackage(body)))
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/warehouse/install-remote') {
      const body = await readBody(req)
      sendJson(res, 200, await commitMutation(() => installRemote(body)))
      return
    }

    const installPackageMatch = req.method === 'POST' && url.pathname.match(/^\/api\/warehouse\/([^/]+)\/install$/)
    if (installPackageMatch) {
      const id = decodeURIComponent(installPackageMatch[1])
      sendJson(res, 200, await commitMutation(() => installImportedPackage(id)))
      return
    }

    const uninstallPackageMatch = req.method === 'POST' && url.pathname.match(/^\/api\/warehouse\/([^/]+)\/uninstall$/)
    if (uninstallPackageMatch) {
      const id = decodeURIComponent(uninstallPackageMatch[1])
      sendJson(res, 200, await commitMutation(() => uninstallImportedPackage(id)))
      return
    }

    const deletePackageMatch = req.method === 'DELETE' && url.pathname.match(/^\/api\/warehouse\/([^/]+)$/)
    if (deletePackageMatch) {
      const id = decodeURIComponent(deletePackageMatch[1])
      sendJson(res, 200, await commitMutation(() => deleteImportedPackage(id)))
      return
    }

    const buildMatch = req.method === 'POST' && url.pathname.match(/^\/api\/builds\/([^/]+)\/load$/)
    if (buildMatch) {
      sendJson(res, 200, await commitMutation(() => loadBuild(decodeURIComponent(buildMatch[1]))))
      return
    }

    const deleteBuildMatch = req.method === 'DELETE' && url.pathname.match(/^\/api\/builds\/([^/]+)$/)
    if (deleteBuildMatch) {
      sendJson(res, 200, await commitMutation(() => deleteBuild(decodeURIComponent(deleteBuildMatch[1]))))
      return
    }

    const catalogMatch = req.method === 'POST' && url.pathname.match(/^\/api\/catalog\/([^/]+)$/)
    if (catalogMatch) {
      const body = await readBody(req)
      const id = decodeURIComponent(catalogMatch[1])
      sendJson(res, 200, await commitMutation(() => toggleCatalogComponent(id, body.enabled)))
      return
    }

    const toggleMatch = req.method === 'POST' && url.pathname.match(/^\/api\/component\/([^/]+)$/)
    if (toggleMatch) {
      const body = await readBody(req)
      const id = decodeURIComponent(toggleMatch[1])
      sendJson(res, 200, await commitMutation(() => toggleComponent(id, body.enabled)))
      return
    }

    sendJson(res, 404, { error: 'not found' })
  } catch (error) {
    const message = safeErrorMessage(error)
    addEvent('error', 'CONTROLLER ERROR', message)
    await saveState().catch(() => {})
    sendJson(res, error?.statusCode ?? 500, { error: message })
  }
})

await mkdir(LOGS, { recursive: true })
await loadState()
profileReady = await profileIsReady()
if (profileReady) refreshCatalog()
if (!DSH_BIN) addEvent('error', 'DSH NOT FOUND', DSH_NOT_FOUND_HINT)
await atomicWrite(CONTROLLER_PID_FILE, `${process.pid}\n`)

server.listen(CONTROL_PORT, CONTROL_HOST, async () => {
  addEvent('system', 'CONTROL DECK ONLINE', `http://${CONTROL_HOST}:${CONTROL_PORT}`)
  await saveState()
  await restartLab().catch(async (error) => {
    addEvent('error', 'AUTO START FAILED', error.message)
    await saveState()
  })
})

async function shutdown() {
  await unlink(CONTROLLER_PID_FILE).catch(() => {})
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1_500).unref()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
