const positions = {
  'hotplug-probe': { x: 3, y: 5, eject: '-22px', rotate: '-1deg' },
  'llm-deepseek': { x: 3, y: 25, eject: '-24px', rotate: '-1deg' },
  'system-prompt': { x: 3, y: 48, eject: '-26px', rotate: '-1deg' },
  'agent-loop': { x: 3, y: 69, eject: '-28px', rotate: '-1deg' },
  'tools': { x: 25, y: 4, eject: '0px', rotate: '-1deg' },
  'api-gateway': { x: 25, y: 77, eject: '0px', rotate: '1deg' },
  'session': { x: 50, y: 6, eject: '18px', rotate: '1deg' },
  'storage-json': { x: 50, y: 76, eject: '20px', rotate: '1deg' },
  'webserver': { x: 58, y: 48, eject: '28px', rotate: '1deg' },
}

let dshBase = 'http://127.0.0.1:3081'

const descriptions = {
  'hotplug-probe': '真实心跳 + 两个实验工具；销毁可计数',
  'llm-deepseek': 'DeepSeek 模型适配器；下一次请求受影响',
  'system-prompt': '提示词装配层；决定上下文骨架',
  'agent-loop': 'Agent 工厂与运行循环',
  'tools': '工具注册、策略与执行流水线',
  'api-gateway': '浏览器与 Host 之间的 RPC 入口',
  'session': '会话持久化与事件记录',
  'storage-json': '实验实例的 JSON 存储后端',
  'webserver': '3081 HTTP 表面；拔掉后面板仍然存活',
  'tool-fs': 'read / write / edit 等文件能力',
  'tool-web': 'web_search 与 web_fetch 能力',
  'tool-pwsh': 'Windows PowerShell 执行能力',
  'ui-sidebar': '新会话、工作区和会话列表区域',
  'ui-settings': '设置入口及设置页面容器',
  'ui-conversation': '对话主区域与消息呈现',
}

const consequences = {
  'hotplug-probe': '心跳停止 / 工具自动注销',
  'llm-deepseek': '新模型请求失去 DeepSeek provider',
  'system-prompt': '新请求无法完成标准提示词装配',
  'agent-loop': '无法创建新的 Agent 运行循环',
  'tools': 'Probe 等工具依赖进入等待或卸载',
  'api-gateway': 'DSH Web 无法完成主机 RPC',
  'session': '会话能力链路被切断',
  'storage-json': 'JSON 持久化后端被移除',
  'webserver': '3081 立即不可达，DSH 进程仍可存活',
  'tool-fs': '文件工具从实时 roster 中消失',
  'tool-web': '搜索和抓取工具从 roster 中消失',
  'tool-pwsh': 'PowerShell 工具从 roster 中消失',
  'ui-sidebar': '刷新预览后侧边栏消失',
  'ui-settings': '刷新预览后设置入口或页面消失',
  'ui-conversation': '刷新预览后对话主区域消失',
}

const lifecycleEffects = {
  'hotplug-probe': {
    eject: ['dispose(plugin fiber)', 'heartbeat timer cleared', 'hotplug_probe / hotplug_sleep 自动注销'],
    insert: ['create(plugin fiber)', 'heartbeat timer started', '两个实验工具重新注册'],
    verdict: 'Probe 的心跳和 dispose 计数来自 DSH 进程内，是最直接的生命周期证据。',
  },
  'llm-deepseek': {
    eject: ['dispose(provider fiber)', 'DeepSeek adapter service removed', '新的模型分发找不到该 provider'],
    insert: ['mount(provider fiber)', 'adapter service published', '新的模型请求可再次选择 DeepSeek'],
    verdict: '已经开始的请求可能持有自己的快照；这里影响的是卸载之后的新分发。',
  },
  'system-prompt': {
    eject: ['dispose(prompt assembler)', 'prompt sections removed', '新的上下文装配链不再完整'],
    insert: ['mount(prompt assembler)', 'sections registered', '新请求恢复标准上下文骨架'],
    verdict: '页面仍能显示不代表提示词装配仍可用，应以新的请求验证。',
  },
  'agent-loop': {
    eject: ['dispose(agent factory)', 'loop service unpublished', '无法创建新的 Agent 运行循环'],
    insert: ['mount(agent factory)', 'loop service published', '新的 Agent 可以再次启动'],
    verdict: '旧页面和静态会话列表可能继续存在，但新的执行入口已经不同。',
  },
  'tools': {
    eject: ['dispose(ToolRuntime)', 'tool registry unpublished', '依赖 tools 的 Probe 跟随退出'],
    insert: ['mount(ToolRuntime)', 'registry published', 'Probe 等等待依赖的 fiber 重新激活'],
    verdict: '这是依赖级联示例：拔一个核心服务，会让依赖它的外围插件一起退出。',
  },
  'api-gateway': {
    eject: ['dispose(API gateway)', 'RPC dispatch removed', '网页外壳仍在，但 Host 操作失败'],
    insert: ['mount(API gateway)', 'RPC dispatch restored', '浏览器重新获得 Host 能力'],
    verdict: '静态 HTML 还在并不等于后端 API 仍可用。',
  },
  'session': {
    eject: ['dispose(session service)', 'event/log API removed', '新建、加载或追加会话失败'],
    insert: ['mount(session service)', 'event/log API restored', '会话能力重新上线'],
    verdict: '已经渲染到浏览器里的文字不会凭空消失，但会话后台已不可用。',
  },
  'storage-json': {
    eject: ['dispose(JSON backend)', 'storage backend unpublished', '新的持久化读写失去后端'],
    insert: ['mount(JSON backend)', 'storage backend published', 'JSON 持久化恢复'],
    verdict: '内存里的界面状态与磁盘持久化是两件事。',
  },
  'webserver': {
    eject: ['dispose(webserver fiber)', 'HTTP listener closed', '3081 offline；DSH Host PID 不变'],
    insert: ['mount(webserver fiber)', 'HTTP listener bound', '3081 恢复 200'],
    verdict: '控制台在独立的 3091 进程中，所以 Web Server 被拔掉后仍能执行救援。',
  },
  'tool-fs': {
    eject: ['dispose(file-tool fiber)', 'file schemas unregistered', 'read/write/edit 工具从 roster 消失'],
    insert: ['mount(file-tool fiber)', 'file schemas registered', '文件工具回到实时 roster'],
    verdict: '右侧工具总数和 LIVE TOOL ROSTER 都直接来自 DSH 内部的 ctx.tools.schemas()。',
  },
  'tool-web': {
    eject: ['dispose(web-tool fiber)', 'web schemas unregistered', 'web_search / web_fetch 消失'],
    insert: ['mount(web-tool fiber)', 'web schemas registered', '网页工具重新出现'],
    verdict: '模型是否调用工具另说；这里直接观测工具注册表中还有没有这些 schema。',
  },
  'tool-pwsh': {
    eject: ['dispose(pwsh-tool fiber)', 'PowerShell schema removed', '模型失去 PowerShell 执行入口'],
    insert: ['mount(pwsh-tool fiber)', 'PowerShell schema restored', 'PowerShell 工具重新可见'],
    verdict: '这是单工具级热拔，不需要把整个 Tool Registry 一起拆掉。',
  },
  'ui-sidebar': {
    eject: ['dispose(client roster row)', 'sidebar module removed', '预览刷新后侧边栏不再启动'],
    insert: ['mount(client roster row)', 'sidebar module restored', '预览刷新后侧边栏回来'],
    verdict: '这是客户端启动清单变化；已经加载的页面需要重新加载才能看到。',
  },
  'ui-settings': {
    eject: ['dispose(client roster row)', 'settings shell removed', '预览刷新后设置区域消失'],
    insert: ['mount(client roster row)', 'settings shell restored', '预览刷新后设置区域回来'],
    verdict: '前端模块热拔改变下一次页面启动装配，不会在旧 DOM 上瞬间删除节点。',
  },
  'ui-conversation': {
    eject: ['dispose(client roster row)', 'conversation module removed', '预览刷新后主对话区消失'],
    insert: ['mount(client roster row)', 'conversation module restored', '预览刷新后主对话区回来'],
    verdict: '适合拍“外壳还在，但主工作区被抽掉”的效果。',
  },
}

const grid = document.querySelector('#module-grid')
const observableGrid = document.querySelector('#observable-grid')
const wireLayer = document.querySelector('#wire-layer')
const toastStack = document.querySelector('#toast-stack')
const logDialog = document.querySelector('#log-dialog')
let current = null
let cards = new Map()
let busy = new Set()
let demoRunning = false
let cabinetData = null
let selectedChipId = null
let cabinetBusy = false
let providerBusy = false

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char])
}

function showToast(title, detail = '', isError = false) {
  const toast = document.createElement('div')
  toast.className = `toast${isError ? ' error' : ''}`
  toast.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span>`
  toastStack.append(toast)
  setTimeout(() => toast.remove(), 3_400)
}

async function api(path, body, method = 'POST') {
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`)
  return data
}

function impactChip(label, value, tone = '') {
  return `<span class="evidence-chip ${tone}"><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b></span>`
}

function statusValue(status, id) {
  if (!status) return '——'
  if (id === 'hotplug-probe') return status.probe?.observedOnline ? 'LIVE' : 'OFFLINE'
  if (id === 'webserver') return status.lab.web.online ? `HTTP ${status.lab.web.status}` : 'HTTP OFFLINE'
  if (id === 'tools') return `${status.modules.tools ? 'ON' : 'OFF'} · Probe ${status.probe?.observedOnline ? 'LIVE' : 'OFF'}`
  if (id.startsWith('tool-')) return `${status.probe?.toolCount ?? '—'} TOOLS`
  if (id === 'session') return status.probe?.services?.sessions ? 'SERVICE LIVE' : 'SERVICE OFFLINE'
  if (id.startsWith('ui-')) return status.modules[id] ? 'IN BOOT ROSTER' : 'REMOVED'
  return status.modules[id] ? 'ENABLED' : 'DISABLED'
}

function showImpact(id, enabled, before, after, phase = 'complete', special = null) {
  const hud = document.querySelector('#impact-hud')
  const component = current?.components.find((item) => item.id === id) ?? { label: id }
  const direction = enabled ? 'insert' : 'eject'
  const effect = lifecycleEffects[id] ?? {
    eject: ['dispose(component fiber)', 'service publication removed', 'dependents re-evaluate availability'],
    insert: ['mount(component fiber)', 'service publication restored', 'dependents re-evaluate availability'],
    verdict: '这张图鉴卡已写入 profile patch；是否完成运行时装载，以事件流和相关能力实测为准。',
  }
  const actionLabel = special === 'swap' ? 'LIVE SWAP' : enabled ? 'INSERT' : 'EJECT'
  const lifecycle = special === 'swap'
    ? ['update(config)', 'old fiber disposed', 'new fiber mounted · generation renewed']
    : effect[direction]

  document.querySelector('#impact-component').textContent = component.label
  const action = document.querySelector('#impact-action')
  action.textContent = actionLabel
  action.classList.toggle('insert', enabled || special === 'swap')
  const phaseEl = document.querySelector('#impact-phase')
  phaseEl.classList.toggle('complete', phase === 'complete')
  phaseEl.lastChild.textContent = phase === 'complete' ? ' VERIFIED' : ' APPLYING PATCH'

  const patchValue = special === 'swap'
    ? `${before?.probe?.version ?? '——'} → ${after?.probe?.version ?? '…'}`
    : `disabled: ${enabled ? 'false' : 'true'}`
  const steps = [
    ['01 // PATCH', 'Profile mutation', patchValue],
    ['02 // WATCH', 'HMR detects revision', `R${before?.patch?.revision ?? '—'} → R${after?.patch?.revision ?? '…'}`],
    ['03 // LIFECYCLE', lifecycle[0], lifecycle[1]],
    ['04 // RUNTIME', lifecycle[2], consequences[id] ?? 'runtime state changed'],
  ]
  document.querySelector('#impact-flow').innerHTML = steps.map(([stage, title, detail]) => `
    <div class="impact-node"><small>${escapeHtml(stage)}</small><strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span></div>
  `).join('')

  const samePid = before?.lab?.pid && before.lab.pid === after?.lab?.pid
  const chips = [
    impactChip('DSH PID', after?.lab?.pid ? `${before?.lab?.pid ?? '——'} → ${after.lab.pid}` : '——', samePid ? 'verified' : ''),
    impactChip('MODULE', `${statusValue(before, id)} → ${statusValue(after, id)}`, enabled ? 'verified' : 'failed'),
  ]
  if (id === 'hotplug-probe' || special === 'swap') {
    chips.push(impactChip('GENERATION', `${before?.probe?.generation ?? '——'} → ${after?.probe?.generation ?? '…'}`, 'verified'))
    chips.push(impactChip('DISPOSES', `${before?.probe?.disposeCount ?? 0} → ${after?.probe?.disposeCount ?? '…'}`, 'verified'))
  }
  if (id === 'tools') {
    chips.push(impactChip('DEPENDENT PROBE', after?.probe?.observedOnline ? 'LIVE' : 'CASCADE OFF', after?.probe?.observedOnline ? 'verified' : 'failed'))
  }
  if (id === 'webserver') {
    chips.push(impactChip('CONTROL 3091', 'STILL ONLINE', 'verified'))
  }
  if (id.startsWith('tool-')) {
    const beforeNames = before?.probe?.toolNames ?? []
    const afterNames = after?.probe?.toolNames ?? []
    const changed = enabled ? afterNames.filter((name) => !beforeNames.includes(name)) : beforeNames.filter((name) => !afterNames.includes(name))
    chips.push(impactChip('TOOL COUNT', `${before?.probe?.toolCount ?? '—'} → ${after?.probe?.toolCount ?? '…'}`, 'verified'))
    chips.push(impactChip(enabled ? 'RETURNED' : 'REMOVED', changed.slice(0, 4).join(', ') || 'waiting for roster', enabled ? 'verified' : 'failed'))
  }
  if (id === 'session') {
    chips.push(impactChip('SESSION SERVICE', after?.probe?.services?.sessions ? 'ONLINE' : 'OFFLINE', after?.probe?.services?.sessions ? 'verified' : 'failed'))
  }
  if (id.startsWith('ui-')) {
    chips.push(impactChip('DSH PREVIEW', 'AUTO RELOAD', 'verified'))
  }
  document.querySelector('#impact-evidence').innerHTML = chips.join('')
  document.querySelector('#impact-verdict').innerHTML = `<strong>结论 //</strong> ${escapeHtml(effect.verdict)}`
  hud.classList.add('visible')
}

function createCard(component, index) {
  if (component.panel === 'observable') {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'rack-module-card'
    button.dataset.id = component.id
    button.dataset.risk = component.risk
    button.innerHTML = `
      <div class="module-index"><span>V-${String(index + 1).padStart(2, '0')} // ${escapeHtml(component.group)}</span><span class="module-action">EJECT</span></div>
      <h3>${escapeHtml(component.label)}</h3>
      <p>${escapeHtml(descriptions[component.id])}</p>
      <div class="module-status"><span>PATCH: ENABLED</span><span>${escapeHtml(component.id)}</span></div>
    `
    button.addEventListener('click', () => toggleModule(component.id))
    observableGrid.append(button)
    cards.set(component.id, button)
    return
  }
  const pos = positions[component.id] ?? { x: 0, y: 0, eject: '20px', rotate: '1deg' }
  if (component.id === 'llm-deepseek') {
    const rack = document.createElement('section')
    rack.className = 'module-card provider-reactor-card'
    rack.dataset.id = component.id
    rack.dataset.risk = component.risk
    rack.style.left = `${pos.x}%`
    rack.style.top = `${pos.y}%`
    rack.innerHTML = `
      <div class="module-index"><span>M-${String(index + 1).padStart(2, '0')} // LLM HOT-SWAP SLOT</span><span class="reactor-provider-phase">READY</span></div>
      <div class="reactor-provider-chips">
        <div class="reactor-provider-chip" data-provider-chip="deepseek">
          <button class="reactor-provider-select" type="button" data-provider-select="deepseek" aria-label="装入并切换到 DeepSeek">
            <b>DS</b><span>DeepSeek<small>deepseek-official</small></span>
          </button>
          <button class="reactor-provider-eject" type="button" data-provider-eject="deepseek" aria-label="拔出 DeepSeek Provider">×</button>
          <em>OBSERVING</em>
        </div>
        <div class="reactor-provider-chip" data-provider-chip="qwen">
          <button class="reactor-provider-select" type="button" data-provider-select="qwen" aria-label="装入并切换到 Qwen">
            <b>QW</b><span>Qwen<small>qwen-plus</small></span>
          </button>
          <button class="reactor-provider-eject" type="button" data-provider-eject="qwen" aria-label="拔出 Qwen Provider">×</button>
          <em>OBSERVING</em>
        </div>
      </div>
      <div class="reactor-provider-footer"><span>ACTIVE BUS</span><strong id="reactor-provider-default">OBSERVING</strong></div>
    `
    rack.addEventListener('click', (event) => {
      const select = event.target.closest('[data-provider-select]')
      const eject = event.target.closest('[data-provider-eject]')
      if (select) providerCartridgeAction(select.dataset.providerSelect, 'select')
      if (eject) providerCartridgeAction(eject.dataset.providerEject, 'eject')
    })
    grid.append(rack)
    cards.set(component.id, rack)
    return
  }
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'module-card'
  button.dataset.id = component.id
  button.dataset.risk = component.risk
  button.style.left = `${pos.x}%`
  button.style.top = `${pos.y}%`
  button.style.setProperty('--eject-x', pos.eject)
  button.style.setProperty('--eject-r', pos.rotate)
  button.innerHTML = `
    <div class="module-index"><span>M-${String(index + 1).padStart(2, '0')} // ${escapeHtml(component.group)}</span><span class="module-action">CLICK TO EJECT</span></div>
    <h3>${escapeHtml(component.label)}</h3>
    <p>${escapeHtml(descriptions[component.id])}</p>
    <div class="module-status"><span>REQUESTED ON</span><span>${escapeHtml(component.id)}</span></div>
  `
  button.addEventListener('click', () => toggleModule(component.id))
  grid.append(button)
  cards.set(component.id, button)
}

function createWires(components) {
  wireLayer.textContent = ''
  const center = { x: 516, y: 360 }
  for (const component of components) {
    const pos = positions[component.id]
    if (!pos) continue
    const x = (pos.x / 100) * 1200 + 111
    const y = (pos.y / 100) * 720 + 52
    const bend = x < center.x ? center.x - 118 : center.x + 118
    const d = `M ${center.x} ${center.y} L ${bend} ${center.y} L ${bend} ${y} L ${x} ${y}`
    for (const className of ['wire', 'wire-glow']) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      path.setAttribute('d', d)
      path.setAttribute('class', className)
      path.dataset.id = component.id
      wireLayer.append(path)
    }
  }
}

function observedLabel(id, status) {
  if (status === 'online') return id === 'webserver' ? 'HTTP ONLINE' : 'OBSERVED LIVE'
  if (status === 'offline') return id === 'webserver' ? 'HTTP OFFLINE' : 'OBSERVED OFF'
  if (status === 'requested-on') return 'PATCH: ENABLED'
  return 'PATCH: DISABLED'
}

function updateCards(status) {
  for (const component of status.components) {
    const card = cards.get(component.id)
    if (!card) continue
    if (component.id === 'llm-deepseek') continue
    const enabled = Boolean(status.modules[component.id])
    const observed = status.observed[component.id]
    const observedOffline = component.id === 'hotplug-probe' && status.observed[component.id] === 'offline'
    card.classList.toggle('is-offline', !enabled || observedOffline)
    card.classList.toggle('is-busy', busy.has(component.id))
    card.querySelector('.module-action').textContent = enabled ? 'CLICK TO EJECT' : 'CLICK TO INSERT'
    const statusSpans = card.querySelectorAll('.module-status span')
    statusSpans[0].textContent = observedLabel(component.id, observed)
    card.title = enabled ? `点击拔出。后果：${consequences[component.id]}` : '点击重新插入'
    for (const wire of wireLayer.querySelectorAll(`[data-id="${CSS.escape(component.id)}"]`)) {
      wire.classList.toggle('offline', !enabled || observedOffline)
    }
  }
  updateReactorProviders(status)
}

function updateReactorProviders(status) {
  const rack = cards.get('llm-deepseek')
  if (!rack) return
  const providers = status.providers ?? {}
  const composition = providers.composition ?? {}
  const routeIds = (providers.routes ?? []).map((route) => route.id)
  const observed = providers.defaultModel?.provider
  const active = observed === 'qwen-dashscope' ? 'qwen' : observed === 'deepseek-official' ? 'deepseek' : composition.active
  const live = {
    deepseek: routeIds.includes('deepseek-official'),
    qwen: routeIds.includes('qwen-dashscope'),
  }
  const busyNow = providerBusy || composition.phase === 'running'

  for (const provider of ['deepseek', 'qwen']) {
    const chip = rack.querySelector(`[data-provider-chip="${provider}"]`)
    const select = chip.querySelector('[data-provider-select]')
    const eject = chip.querySelector('[data-provider-eject]')
    chip.classList.toggle('inserted', live[provider])
    chip.classList.toggle('active', live[provider] && active === provider)
    chip.classList.toggle('busy', busyNow && composition.target === provider)
    chip.querySelector('em').textContent = live[provider] ? (active === provider ? 'ACTIVE' : 'STANDBY') : 'EJECTED'
    select.disabled = busyNow
    select.setAttribute('aria-pressed', String(live[provider] && active === provider))
    eject.disabled = busyNow || !live[provider]
  }

  rack.classList.toggle('is-busy', busyNow)
  rack.classList.toggle('all-ejected', !live.deepseek && !live.qwen)
  rack.querySelector('.reactor-provider-phase').textContent = busyNow ? 'RECOMPOSING' : live.deepseek || live.qwen ? 'HOT' : 'NO ROUTE'
  rack.querySelector('#reactor-provider-default').textContent = active === 'qwen' ? 'QWEN' : active === 'deepseek' ? 'DEEPSEEK' : 'NONE'
  for (const wire of wireLayer.querySelectorAll('[data-id="llm-deepseek"]')) wire.classList.toggle('offline', !live.deepseek && !live.qwen)

  document.querySelector('#reactor-provider-active').textContent = active === 'qwen' ? 'QWEN' : active === 'deepseek' ? 'DEEPSEEK' : 'NONE'
  document.querySelector('#reactor-provider-routes').textContent = routeIds.length ? `${routeIds.length} LIVE` : '0 · OFFLINE'
  const probe = composition.lastProbe
  document.querySelector('#reactor-provider-response').textContent = probe?.ok ? `${probe.response || 'OK'} · ${probe.latencyMs ?? '—'}ms` : 'NOT TESTED'
}

function renderObservableTelemetry(status) {
  const probe = status.probe
  const sensorOnline = Boolean(probe?.observedOnline)
  const names = sensorOnline ? (probe?.toolNames ?? []) : []
  const liveToolCount = sensorOnline ? probe?.toolCount : 0
  document.querySelector('#rack-tool-count').textContent = liveToolCount ?? '——'
  document.querySelector('#tool-count').textContent = liveToolCount === undefined ? 'NO SIGNAL' : `${liveToolCount} LIVE`
  document.querySelector('#session-signal').textContent = probe?.services?.sessions ? 'ONLINE' : 'OFFLINE'
  document.querySelector('#tool-roster-list').innerHTML = names.length
    ? names.map((name) => `<span class="tool-token ${name.startsWith('hotplug_') ? 'lab' : ''}">${escapeHtml(name)}</span>`).join('')
    : '<span class="tool-token">NO TOOL SIGNAL</span>'
  for (const service of document.querySelectorAll('[data-service]')) {
    const online = Boolean(probe?.services?.[service.dataset.service])
    service.classList.toggle('offline', !online)
  }
  const previewState = document.querySelector('#preview-state')
  previewState.classList.toggle('offline', !status.lab.web.online)
  previewState.lastChild.textContent = status.lab.web.online ? ' ONLINE' : ' OFFLINE'
  document.querySelector('#preview-offline').classList.toggle('visible', !status.lab.web.online)
  document.querySelector('#preview-session-blocked').classList.toggle('visible', sensorOnline && !probe?.services?.sessions)
}

function reloadPreview() {
  const frame = document.querySelector('#dsh-preview')
  frame.src = `${dshBase}/?hotplugPreview=${Date.now()}`
}

function formatAge(ms) {
  if (ms === null || !Number.isFinite(ms)) return 'NO SIGNAL'
  if (ms < 1_500) return `${Math.max(0, Math.round(ms))} ms · LIVE`
  return `${(ms / 1_000).toFixed(1)} s · STALE`
}

function renderTimeline(events) {
  const timeline = document.querySelector('#timeline')
  if (!events.length) {
    timeline.innerHTML = '<p class="timeline-empty">等待第一条生命周期事件……</p>'
    return
  }
  timeline.innerHTML = events.slice(0, 40).map((event) => {
    const time = new Date(event.time).toLocaleTimeString('zh-CN', { hour12: false })
    return `<div class="timeline-row" data-kind="${escapeHtml(event.kind)}"><time>${time}</time><i></i><strong>${escapeHtml(event.title)}</strong><span>${escapeHtml(event.detail)}</span></div>`
  }).join('')
}

function renderLogs(logs) {
  const stdout = logs.stdout?.join('\n') ?? ''
  const stderr = logs.stderr?.join('\n') ?? ''
  document.querySelector('#raw-logs').textContent = `=== STDOUT ===\n${stdout || '(empty)'}\n\n=== STDERR ===\n${stderr || '(empty)'}`
}

function render(status) {
  current = status
  if (status.lab.url && status.lab.url !== dshBase) {
    dshBase = status.lab.url
    document.querySelector('#open-dsh').href = dshBase
    document.querySelector('#preview-open').href = `${dshBase}/`
    document.querySelector('#dsh-preview').src = `${dshBase}/`
  }
  document.querySelector('#metric-pid').textContent = status.lab.pid ?? 'OFFLINE'
  const prod = status.production
  if (prod) {
    const prodMetric = document.querySelector('#metric-prod')
    prodMetric.textContent = prod.probe.online ? `${prod.probe.status} · ${prod.probe.latencyMs} ms` : 'OFFLINE'
    prodMetric.style.color = prod.probe.online ? 'var(--green)' : 'var(--red)'
    let watchHost = ''
    try { watchHost = new URL(prod.url).host } catch { watchHost = prod.url }
    prodMetric.title = `${watchHost}${prod.pid ? ` · PID ${prod.pid}` : ''} · read-only watch`
  }

  productionSnapshot = status.production?.snapshot?.available ? status.production.snapshot : null
  const pluginsDash = document.querySelector('.plugins-dash')
  const wasProduction = pluginsDash.classList.contains('mode-production')
  pluginsDash.classList.toggle('mode-production', Boolean(productionSnapshot))
  document.querySelector('#production-banner').hidden = !productionSnapshot
  if (productionSnapshot) document.querySelector('#production-banner-home').textContent = productionSnapshot.home
  if (wasProduction !== Boolean(productionSnapshot)) renderPluginsStage()
  else if (productionSnapshot) renderPluginsStage()
  document.querySelector('#metric-latency').textContent = status.lab.web.online ? `${status.lab.web.latencyMs} ms` : 'NO ROUTE'
  document.querySelector('#metric-revision').textContent = `R${String(status.patch.revision).padStart(3, '0')}`
  document.querySelector('#metric-time').textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false })

  const core = document.querySelector('#dsh-core')
  core.classList.toggle('offline', !status.lab.running)
  document.querySelector('#core-state').textContent = status.lab.running ? (status.lab.web.online ? 'CORE ONLINE' : 'HOST ALIVE') : 'CORE OFFLINE'
  document.querySelector('#core-caption').textContent = status.lab.running
    ? (status.lab.web.online ? `3081 在线 · ${status.lab.web.latencyMs} ms` : '进程存活 · Web 表面不可达')
    : '隔离实例未运行'

  const probe = status.probe
  document.querySelector('#probe-generation').textContent = probe?.generation ?? 'NO SIGNAL'
  document.querySelector('#probe-version').textContent = `VERSION ${probe?.version ?? status.probeVersion ?? '——'}`
  document.querySelector('#probe-age').textContent = formatAge(probe?.ageMs ?? null)
  document.querySelector('#probe-mounts').textContent = probe?.mountCount ?? 0
  document.querySelector('#probe-disposes').textContent = probe?.disposeCount ?? 0
  document.querySelector('#web-route').textContent = status.lab.web.online ? `${status.lab.web.status} · ONLINE` : 'OFFLINE'

  updateCards(status)
  renderObservableTelemetry(status)
  renderTimeline(status.events)
  renderLogs(status.logs)
}

const WATCH_STORAGE_KEY = 'dsh-lab-watch-target'
let watchTarget = localStorage.getItem(WATCH_STORAGE_KEY) || 'http://127.0.0.1:3080'
let productionSnapshot = null

function normalizeWatchTarget(value) {
  if (/^https?:\/\//i.test(value)) return value
  const port = Number.parseInt(value, 10)
  if (Number.isInteger(port) && port > 0 && port < 65536) return `http://127.0.0.1:${port}`
  return null
}

function syncWatchSelect() {
  const select = document.querySelector('#watch-select')
  const known = [...select.options].some((option) => option.value === watchTarget)
  select.value = known ? watchTarget : 'custom'
}

function setupWatchSelect() {
  const select = document.querySelector('#watch-select')
  syncWatchSelect()
  select.addEventListener('change', () => {
    if (select.value === 'custom') {
      const answer = prompt('输入要监控的目标：端口（如 3000）或完整 URL（如 http://192.168.1.5:8000）', watchTarget)
      const normalized = answer ? normalizeWatchTarget(answer.trim()) : null
      if (!normalized) {
        syncWatchSelect()
        return
      }
      watchTarget = normalized
    } else {
      watchTarget = select.value
    }
    localStorage.setItem(WATCH_STORAGE_KEY, watchTarget)
    refresh({ quiet: false })
  })
}

async function refresh({ quiet = true } = {}) {
  try {
    const response = await fetch(`/api/status?watch=${encodeURIComponent(watchTarget)}`, { cache: 'no-store' })
    if (!response.ok) throw new Error(`status ${response.status}`)
    const status = await response.json()
    render(status)
    return status
  } catch (error) {
    if (!quiet) showToast('CONTROL LINK LOST', error.message, true)
  }
}

function statusCaption(status) {
  return ({
    inserted: 'INSERTED',
    requested: 'INSERT REQUESTED',
    starting: 'RUNTIME STARTING',
    faulted: 'RUNTIME FAULT',
    ejected: 'EJECTED',
    stored: 'STORED',
    locked: 'CHASSIS LOCK',
  })[status] ?? String(status).toUpperCase()
}

function readableSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MiB`
}

function selectedChip() {
  return cabinetData?.catalog.find((chip) => chip.id === selectedChipId) ?? null
}

function renderInspector(chip) {
  const inspector = document.querySelector('#chip-inspector')
  if (!chip) {
    inspector.innerHTML = '<small>CHIP INSPECTOR</small><h3>选择一张组件卡</h3><p>这里会显示版本、兼容性、依赖、插拔次数和故障记录。</p>'
    return
  }
  const dependencies = chip.dependencies?.length ? chip.dependencies.join(' · ') : '无显式依赖声明'
  const stats = chip.stats ?? {}
  const compatibility = chip.locked ? 'DSH rc.6 底盘级组件 · 为保持救援链路已锁定' : 'DSH 0.1.0-rc.6 · web profile patch'
  const runtimeState = chip.runtime
    ? chip.runtime.ready
      ? 'READY · health endpoint confirmed'
      : chip.runtime.routeAvailable
        ? `FAULT · ${chip.runtime.lastError || 'runtime reported not ready'}`
        : 'STARTING · waiting for health endpoint'
    : chip.importedPackageId
      ? 'REQUESTED · no package-specific health probe'
      : 'PROFILE MANAGED'
  inspector.innerHTML = `
    <small>CHIP INSPECTOR // ${escapeHtml(chip.category)}</small>
    <h3>${escapeHtml(chip.label)}</h3>
    <span class="inspector-state">${escapeHtml(chip.runtime?.ready ? 'RUNTIME READY' : statusCaption(chip.status))}</span>
    <p>${escapeHtml(chip.packageName || '内建 profile 组件')}</p>
    <div class="inspector-table">
      <div><span>COMPONENT ID</span><b>${escapeHtml(chip.id)}</b></div>
      <div><span>VERSION</span><b>${escapeHtml(chip.version)} · current</b></div>
      <div><span>COMPATIBILITY</span><b>${escapeHtml(compatibility)}</b></div>
      <div><span>DEPENDENCIES</span><b>${escapeHtml(dependencies)}</b></div>
      <div><span>RUNTIME PROOF</span><b>${escapeHtml(runtimeState)}</b></div>
      <div><span>LIFECYCLE</span><b>${stats.insertions ?? 0} inserts · ${stats.ejections ?? 0} ejects</b></div>
      <div><span>FAULT RECORD</span><b>${stats.failures ?? 0} recorded</b></div>
    </div>
    <button class="inspector-action" data-chip-action="${escapeHtml(chip.id)}" ${chip.locked ? 'disabled' : ''}>${chip.desiredEnabled ? 'EJECT FROM MAINBOARD' : 'INSERT INTO MAINBOARD'}</button>
  `
}

function renderBuilds() {
  if (!cabinetData) return
  const buildMarkup = (build) => `
    <article class="build-card ${build.id === 'stress' ? 'stress' : ''}">
      <span class="build-glyph">${escapeHtml(build.glyph)}</span>
      <h3>${escapeHtml(build.name)}</h3>
      <p>${escapeHtml(build.description)}</p>
      <small>${build.builtin ? 'BUILT-IN LOADOUT' : `SAVED ${new Date(build.createdAt).toLocaleString('zh-CN')}`} · ${build.componentCount} DELTAS/ACTIVE</small>
      <button type="button" data-load-build="${escapeHtml(build.id)}">${build.id === 'stress' ? '⚠ LOAD STRESS BUILD' : 'LOAD BUILD'}</button>
      ${build.builtin ? '' : `<button class="delete-build" type="button" data-delete-build="${escapeHtml(build.id)}">DELETE</button>`}
    </article>
  `
  document.querySelector('#preset-grid').innerHTML = cabinetData.presets.map(buildMarkup).join('')
  document.querySelector('#custom-builds').innerHTML = cabinetData.builds.length
    ? cabinetData.builds.map(buildMarkup).join('')
    : '<p class="catalog-empty">还没有自定义装机方案。调整芯片后，在右上角保存当前状态。</p>'
}

async function installRemotePackage() {
  const input = document.querySelector('#remote-install-spec')
  const button = document.querySelector('#remote-install-button')
  const spec = input.value.trim()
  if (!spec) return
  button.disabled = true
  button.textContent = '安装中…'
  try {
    const record = await api('/api/warehouse/install-remote', { spec })
    showToast(record.status === 'installed' ? 'PACKAGE INSTALLED' : 'PACKAGE QUARANTINED', `${record.manifest?.name ?? spec} · v${record.manifest?.version ?? '?'} · ${record.status}`)
    input.value = ''
  } catch (error) {
    showToast('REMOTE INSTALL FAILED', error.message, true)
  } finally {
    button.disabled = false
    button.textContent = '一键安装'
    await refreshCabinet({ quiet: false })
  }
}

function renderImports() {
  const imports = cabinetData?.imports ?? []
  document.querySelector('#vault-quarantine').textContent = imports.filter((item) => item.status !== 'installed').length
  const installedRecords = imports.filter((item) => item.status === 'installed')
  const manualNames = new Set((cabinetData?.catalog ?? []).filter((chip) => chip.manualInstall).map((chip) => chip.packageName))
  document.querySelector('#plugins-installed-count').textContent = installedRecords.length + manualNames.size
  document.querySelector('#plugins-stored-count').textContent = imports.length - installedRecords.length
  document.querySelector('#plugins-mounted-count').textContent = (cabinetData?.catalog ?? []).filter((chip) => chip.importedPackageId && chip.desiredEnabled).length
  const labels = {
    quarantined: 'QUARANTINED',
    scanning: 'SCANNING ARCHIVE',
    installing: 'INSTALLING PROFILE',
    installed: 'INSTALLED · CHIP STORED',
    uninstalling: 'UNINSTALLING PROFILE',
    deleting: 'DELETING PACKAGE',
    failed: 'INSTALL FAILED',
  }
  const stages = ['archive-scan', 'unpacking', 'npm-pack', 'profile-install', 'host-restart', 'ready-to-insert']
  document.querySelector('#import-grid').innerHTML = imports.length ? imports.map((item) => {
    const stageIndex = Math.max(0, stages.indexOf(item.install?.stage))
    const retryable = ['quarantined', 'failed'].includes(item.status) && /\.(?:tar\.gz|tgz)$/i.test(item.filename)
    const busy = ['scanning', 'installing', 'uninstalling', 'deleting'].includes(item.status)
    const actions = [
      retryable ? `<button type="button" data-install-package="${escapeHtml(item.id)}">${item.status === 'failed' ? 'RETRY INSTALL' : 'INSTALL NOW'}</button>` : '',
      item.status === 'installed' ? `<button type="button" data-uninstall-package="${escapeHtml(item.id)}">UNINSTALL</button>` : '',
      !busy ? `<button class="delete-package" type="button" data-delete-package="${escapeHtml(item.id)}">DELETE PACKAGE</button>` : '',
    ].filter(Boolean).join('')
    const installedComponents = (item.componentIds ?? []).map((id) => cabinetData.catalog.find((chip) => chip.id === id)).filter(Boolean)
    const runtimeReady = installedComponents.some((chip) => chip.runtime?.ready)
    const insertRequested = installedComponents.some((chip) => chip.desiredEnabled)
    const detail = item.status === 'installed'
      ? runtimeReady
        ? `${(item.componentIds ?? []).join(', ')} · runtime ready`
        : insertRequested
          ? `${(item.componentIds ?? []).join(', ')} · insert requested`
          : `${(item.componentIds ?? []).join(', ')} · 等待插入`
      : item.install?.stage === 'uninstalled'
        ? '已卸载 · 压缩包保留'
        : item.error || item.install?.stage || '等待扫描'
    return `
    <article class="import-card ${escapeHtml(item.status)}">
      <small>${escapeHtml(labels[item.status] || item.status.toUpperCase())}</small>
      <strong title="${escapeHtml(item.filename)}">${escapeHtml(item.manifest?.name || item.filename)}</strong>
      <span>${escapeHtml(item.manifest?.version ? `v${item.manifest.version} · ` : '')}${escapeHtml(readableSize(item.size))}</span>
      <span>SHA-256 ${escapeHtml(item.sha256.slice(0, 20))}…</span>
      <div class="install-rail" aria-label="安装进度">
        ${stages.map((stage, index) => `<i class="${index < stageIndex || item.status === 'installed' ? 'done' : index === stageIndex && !['failed', 'quarantined'].includes(item.status) ? 'current' : ''}" title="${escapeHtml(stage)}"></i>`).join('')}
      </div>
      <span>${escapeHtml(detail)}</span>
      <div class="import-actions">${actions}</div>
    </article>
  `}).join('') : '<p>尚未放入外部包。</p>'
}

function packageChips(record) {
  return (record.componentIds ?? [])
    .map((id) => cabinetData?.catalog.find((chip) => chip.id === id))
    .filter((chip) => chip && !chip.locked)
}

function renderPluginsStage() {
  const stage = document.querySelector('#plugins-stage-cards')
  if (!stage) return

  if (productionSnapshot) {
    const packages = productionSnapshot.packages
    document.querySelector('#plugins-core-count').textContent = packages.length
    document.querySelector('#plugins-core-caption').textContent = 'PRODUCTION SNAPSHOT'
    document.querySelector('#plugins-empty').style.display = packages.length ? 'none' : ''
    const total = packages.length
    const geometry = (index) => {
      const angle = (-90 + (360 / Math.max(total, 1)) * index) * Math.PI / 180
      return { x: 50 + 38 * Math.cos(angle), y: 50 + 35 * Math.sin(angle) }
    }
    stage.innerHTML = packages.map((record, index) => {
      const { x, y } = geometry(index)
      return `
        <article class="plugin-orbit-card ${record.mounted ? 'mounted' : ''}" style="left: ${x.toFixed(2)}%; top: ${y.toFixed(2)}%">
          <small>${record.mounted ? 'MOUNTED · READ ONLY' : record.componentIds.length ? 'DISABLED · READ ONLY' : 'INSTALLED · READ ONLY'}</small>
          <h3 title="${escapeHtml(record.name)}">${escapeHtml(record.name)}</h3>
          <span>v${escapeHtml(record.version)} · ${record.componentIds.length} CHIP${record.componentIds.length === 1 ? '' : 'S'}</span>
          <button type="button" disabled title="生产快照只读">READ ONLY</button>
        </article>
      `
    }).join('')
    document.querySelector('#plugins-wires').innerHTML = packages.map((record, index) => {
      const { x, y } = geometry(index)
      return `<line x1="${x.toFixed(2)}" y1="${y.toFixed(2)}" x2="50" y2="50" class="${record.mounted ? 'mounted' : ''}"></line>`
    }).join('')
    return
  }

  const installed = (cabinetData?.imports ?? []).filter((item) => item.status === 'installed')
  const manualGroups = new Map()
  for (const chip of cabinetData?.catalog ?? []) {
    if (!chip.manualInstall || !chip.packageName) continue
    if (!manualGroups.has(chip.packageName)) {
      manualGroups.set(chip.packageName, {
        id: `manual:${chip.packageName}`,
        manifest: { name: chip.packageName, version: chip.version ?? '0.0.0' },
        componentIds: [],
        manual: true,
      })
    }
    manualGroups.get(chip.packageName).componentIds.push(chip.id)
  }
  const stagePackages = [...installed, ...manualGroups.values()]
  const mountedChips = (cabinetData?.catalog ?? []).filter((chip) => chip.importedPackageId && chip.desiredEnabled).length

  document.querySelector('#plugins-core-count').textContent = stagePackages.length
  document.querySelector('#plugins-core-caption').textContent = stagePackages.length
    ? `${mountedChips} CHIP${mountedChips === 1 ? '' : 'S'} MOUNTED`
    : 'VAULT EMPTY'
  document.querySelector('#plugins-empty').style.display = stagePackages.length ? 'none' : ''

  const total = stagePackages.length
  const geometry = (index) => {
    const angle = (-90 + (360 / Math.max(total, 1)) * index) * Math.PI / 180
    return { x: 50 + 38 * Math.cos(angle), y: 50 + 35 * Math.sin(angle) }
  }

  stage.innerHTML = stagePackages.map((record, index) => {
    const { x, y } = geometry(index)
    const chips = packageChips(record)
    const mounted = chips.some((chip) => chip.desiredEnabled)
    const label = mounted ? 'MOUNTED · LIVE' : chips.length ? 'STORED · NOT MOUNTED' : 'NO CHIPS'
    return `
      <article class="plugin-orbit-card ${mounted ? 'mounted' : ''}" style="left: ${x.toFixed(2)}%; top: ${y.toFixed(2)}%">
        <small>${label}</small>
        <h3 title="${escapeHtml(record.manifest?.name ?? record.filename)}">${escapeHtml(record.manifest?.name ?? record.filename)}</h3>
        <span>v${escapeHtml(record.manifest?.version ?? '0.0.0')} · ${chips.length} CHIP${chips.length === 1 ? '' : 'S'}</span>
        <button type="button" data-package-toggle="${escapeHtml(record.id)}" ${chips.length ? '' : 'disabled'}>${mounted ? 'EJECT ALL' : 'INSERT ALL'}</button>
      </article>
    `
  }).join('')

  document.querySelector('#plugins-wires').innerHTML = stagePackages.map((record, index) => {
    const { x, y } = geometry(index)
    const mounted = packageChips(record).some((chip) => chip.desiredEnabled)
    return `<line x1="${x.toFixed(2)}" y1="${y.toFixed(2)}" x2="50" y2="50" class="${mounted ? 'mounted' : ''}"></line>`
  }).join('')
}

async function togglePackageChips(packageId) {
  if (cabinetBusy) return
  const record = cabinetData?.imports?.find((item) => item.id === packageId)
  if (!record) return
  const chips = packageChips(record)
  if (!chips.length) return
  const enable = !chips.some((chip) => chip.desiredEnabled)
  cabinetBusy = true
  try {
    for (const chip of chips) {
      await api(`/api/catalog/${encodeURIComponent(chip.id)}`, { enabled: enable })
    }
    showToast(enable ? 'PACKAGE CHIPS INSERTED' : 'PACKAGE CHIPS EJECTED', `${record.manifest?.name ?? record.filename} · ${chips.length} chip${chips.length === 1 ? '' : 's'}`)
    await wait(1_400)
    await Promise.all([refresh({ quiet: false }), refreshCabinet({ quiet: false })])
    if (chips.some((chip) => chip.requiresPreviewReload)) reloadPreview()
  } catch (error) {
    showToast('PACKAGE TOGGLE FAILED', error.message, true)
    await Promise.all([refresh({ quiet: true }), refreshCabinet({ quiet: false })])
  } finally {
    cabinetBusy = false
  }
}

function renderCabinet() {
  if (!cabinetData) return
  const categorySelect = document.querySelector('#cabinet-category')
  const previousCategory = categorySelect.value || 'all'
  const categories = [...new Set(cabinetData.catalog.map((chip) => chip.category))].sort()
  categorySelect.innerHTML = '<option value="all">ALL CATEGORIES</option>' + categories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category.toUpperCase())}</option>`).join('')
  categorySelect.value = categories.includes(previousCategory) ? previousCategory : 'all'

  const text = document.querySelector('#cabinet-search').value.trim().toLowerCase()
  const stateFilter = document.querySelector('#cabinet-state').value
  const categoryFilter = categorySelect.value
  const hideBuiltin = document.querySelector('#cabinet-hide-builtin').getAttribute('aria-pressed') === 'true'
  const visible = cabinetData.catalog.filter((chip) => {
    const haystack = [chip.id, chip.label, chip.packageName, chip.category, ...(chip.dependencies ?? [])].join(' ').toLowerCase()
    return (!hideBuiltin || chip.importedPackageId) && (!text || haystack.includes(text)) && (stateFilter === 'all' || chip.status === stateFilter) && (categoryFilter === 'all' || chip.category === categoryFilter)
  })

  const inserted = cabinetData.catalog.filter((chip) => ['inserted', 'locked'].includes(chip.status)).length
  const ejected = cabinetData.catalog.filter((chip) => !chip.desiredEnabled).length
  document.querySelector('#vault-total').textContent = cabinetData.catalog.length
  document.querySelector('#vault-inserted').textContent = inserted
  document.querySelector('#vault-ejected').textContent = ejected
  document.querySelector('#catalog-visible').textContent = `${visible.length} SHOWN`

  document.querySelector('#catalog-grid').innerHTML = visible.length ? visible.map((chip) => {
    const deps = chip.dependencies?.length ? chip.dependencies.join(' · ') : 'SELF-CONTAINED / NO DECLARED INJECT'
    const action = chip.locked ? 'LOCKED' : chip.desiredEnabled ? 'EJECT' : 'INSERT'
    const runtimeProof = chip.runtime
      ? chip.runtime.ready
        ? 'HEALTH: READY · CAPABILITY MOUNTED'
        : chip.runtime.routeAvailable
          ? `HEALTH: FAULT · ${chip.runtime.lastError || 'NOT READY'}`
          : 'HEALTH: STARTING · ROUTE PENDING'
      : chip.importedPackageId && chip.desiredEnabled
        ? 'HEALTH: INSERT REQUESTED'
        : null
    return `
      <article class="chip-card ${escapeHtml(chip.status)} ${selectedChipId === chip.id ? 'selected' : ''}" data-chip-id="${escapeHtml(chip.id)}" data-risk="${escapeHtml(chip.risk)}" draggable="${chip.locked ? 'false' : 'true'}" tabindex="0">
        <div class="chip-top"><small>${escapeHtml(chip.category.toUpperCase())} // ${escapeHtml(chip.id)}</small><span class="chip-state">${escapeHtml(chip.runtime?.ready ? 'RUNTIME READY' : statusCaption(chip.status))}</span></div>
        <h3 title="${escapeHtml(chip.label)}">${escapeHtml(chip.label)}</h3>
        <p class="chip-package">${escapeHtml(chip.packageName || 'internal profile component')}</p>
        <p class="chip-deps" title="${escapeHtml(deps)}">BUS: ${escapeHtml(deps)}</p>
        ${runtimeProof ? `<p class="chip-runtime" title="${escapeHtml(runtimeProof)}">${escapeHtml(runtimeProof)}</p>` : ''}
        <div class="chip-footer"><span>${chip.stats?.insertions ?? 0} IN / ${chip.stats?.ejections ?? 0} OUT</span><button type="button" data-chip-action="${escapeHtml(chip.id)}" ${chip.locked ? 'disabled' : ''}>${action}</button></div>
      </article>
    `
  }).join('') : '<p class="catalog-empty">没有匹配的组件卡。清除筛选条件再试。</p>'
  renderInspector(selectedChip())
  renderBuilds()
  renderImports()
  renderPluginsStage()
}

async function refreshCabinet({ quiet = true } = {}) {
  try {
    const response = await fetch('/api/cabinet', { cache: 'no-store' })
    if (!response.ok) throw new Error(`cabinet ${response.status}`)
    cabinetData = await response.json()
    if (selectedChipId && !cabinetData.catalog.some((chip) => chip.id === selectedChipId)) selectedChipId = null
    renderCabinet()
    return cabinetData
  } catch (error) {
    if (!quiet) showToast('CABINET LINK LOST', error.message, true)
  }
}

async function toggleCatalogChip(id, enabled) {
  if (cabinetBusy) return
  const chip = cabinetData?.catalog.find((item) => item.id === id)
  if (!chip || chip.locked) return
  cabinetBusy = true
  document.querySelector('#insertion-socket').classList.add('dragover')
  try {
    const next = enabled ?? !chip.desiredEnabled
    const result = await api(`/api/catalog/${encodeURIComponent(id)}`, { enabled: next })
    showToast(
      next ? result.runtime?.ready ? 'PLUGIN RUNTIME READY' : 'INSERT REQUESTED' : 'CHIP EJECTED',
      next ? result.runtime?.ready ? `${id} · health verified · capability mounted` : `${id} · profile patch committed` : `${id} · profile patch committed`,
    )
    await wait(1_650)
    await Promise.all([refresh({ quiet: false }), refreshCabinet({ quiet: false })])
    if (chip.requiresPreviewReload) reloadPreview()
  } catch (error) {
    showToast('CHIP OPERATION FAILED', error.message, true)
    await Promise.all([refresh({ quiet: true }), refreshCabinet({ quiet: false })])
  } finally {
    cabinetBusy = false
    document.querySelector('#insertion-socket').classList.remove('dragover')
  }
}

async function loadBuild(id) {
  if (cabinetBusy) return
  if (id === 'stress' && !confirm('高危方案会同时拔掉工具、会话、API 和 3081 Web 表面。3091 救援控制器会保留。继续吗？')) return
  cabinetBusy = true
  try {
    const result = await api(`/api/builds/${encodeURIComponent(id)}/load`)
    showToast('BUILD LOADED', result.warning || result.name)
    await wait(2_100)
    await Promise.all([refresh({ quiet: false }), refreshCabinet({ quiet: false })])
    reloadPreview()
  } catch (error) {
    showToast('BUILD LOAD FAILED', error.message, true)
  } finally {
    cabinetBusy = false
  }
}

function bytesToBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)))
  }
  return btoa(binary)
}

async function quarantineFile(file) {
  if (!file) return
  if (file.size > 8 * 1024 * 1024) {
    showToast('PACKAGE REJECTED', '文件超过 8 MiB 上限', true)
    return
  }
  const drop = document.querySelector('#package-drop')
  const title = drop.querySelector('strong')
  const detail = drop.querySelector('small')
  const originalTitle = title.textContent
  const originalDetail = detail.textContent
  drop.classList.add('dragover')
  drop.classList.add('installing')
  title.textContent = 'SCANNING / UNPACKING / INSTALLING…'
  detail.textContent = `${file.name} · 安装完成后仍保持拔出`
  try {
    const record = await api('/api/warehouse/import', { filename: file.name, dataBase64: bytesToBase64(await file.arrayBuffer()) })
    showToast(record.status === 'installed' ? 'PACKAGE INSTALLED' : 'PACKAGE QUARANTINED', record.status === 'installed' ? `${record.manifest?.name} · 芯片已入库，等待插入` : `${record.filename} · not executed`)
    await refreshCabinet({ quiet: false })
  } catch (error) {
    showToast('INSTALL FAILED', error.message, true)
    await refreshCabinet({ quiet: true })
  } finally {
    drop.classList.remove('dragover')
    drop.classList.remove('installing')
    title.textContent = originalTitle
    detail.textContent = originalDetail
  }
}

async function installStoredPackage(id) {
  if (cabinetBusy) return
  cabinetBusy = true
  try {
    const record = await api(`/api/warehouse/${encodeURIComponent(id)}/install`)
    showToast('PACKAGE INSTALLED', `${record.manifest?.name} · 芯片已入库，等待插入`)
  } catch (error) {
    showToast('INSTALL FAILED', error.message, true)
  } finally {
    cabinetBusy = false
    await Promise.all([refresh({ quiet: true }), refreshCabinet({ quiet: false })])
  }
}

async function uninstallStoredPackage(id) {
  if (cabinetBusy) return
  const record = cabinetData?.imports?.find((item) => item.id === id)
  if (!record || !confirm(`将从实验 Profile 卸载 ${record.manifest?.name || record.filename}，组件卡会消失；压缩包会保留，可重新安装。继续吗？`)) return
  cabinetBusy = true
  try {
    await api(`/api/warehouse/${encodeURIComponent(id)}/uninstall`)
    showToast('PACKAGE UNINSTALLED', `${record.manifest?.name || record.filename} · 压缩包仍在隔离仓`)
  } catch (error) {
    showToast('UNINSTALL FAILED', error.message, true)
  } finally {
    cabinetBusy = false
    await Promise.all([refresh({ quiet: true }), refreshCabinet({ quiet: false })])
    reloadPreview()
  }
}

async function deleteStoredPackage(id) {
  if (cabinetBusy) return
  const record = cabinetData?.imports?.find((item) => item.id === id)
  if (!record || !confirm(`将删除 ${record.manifest?.name || record.filename}。如果已安装，会先卸载，然后删除压缩包、解压目录和收藏记录；此操作不可撤销。继续吗？`)) return
  cabinetBusy = true
  try {
    const removed = await api(`/api/warehouse/${encodeURIComponent(id)}`, undefined, 'DELETE')
    showToast('PACKAGE DELETED', removed.filename)
  } catch (error) {
    showToast('DELETE FAILED', error.message, true)
  } finally {
    cabinetBusy = false
    await Promise.all([refresh({ quiet: true }), refreshCabinet({ quiet: false })])
    reloadPreview()
  }
}

function setupCabinetInteractions() {
  const grid = document.querySelector('#catalog-grid')
  const socket = document.querySelector('#insertion-socket')
  const drop = document.querySelector('#package-drop')
  const fileInput = document.querySelector('#package-file')

  grid.addEventListener('click', (event) => {
    const action = event.target.closest('[data-chip-action]')
    if (action) {
      event.stopPropagation()
      const chip = cabinetData?.catalog.find((item) => item.id === action.dataset.chipAction)
      if (chip) toggleCatalogChip(chip.id, !chip.desiredEnabled)
      return
    }
    const card = event.target.closest('[data-chip-id]')
    if (!card) return
    selectedChipId = card.dataset.chipId
    renderCabinet()
  })
  grid.addEventListener('keydown', (event) => {
    if (!['Enter', ' '].includes(event.key)) return
    const card = event.target.closest('[data-chip-id]')
    if (!card) return
    event.preventDefault()
    selectedChipId = card.dataset.chipId
    renderCabinet()
  })
  grid.addEventListener('dragstart', (event) => {
    const card = event.target.closest('[data-chip-id]')
    const chip = cabinetData?.catalog.find((item) => item.id === card?.dataset.chipId)
    if (!chip || chip.locked) return event.preventDefault()
    event.dataTransfer.setData('application/x-dsh-component', chip.id)
    event.dataTransfer.effectAllowed = 'move'
    selectedChipId = chip.id
  })
  socket.addEventListener('dragover', (event) => { event.preventDefault(); socket.classList.add('dragover'); event.dataTransfer.dropEffect = 'move' })
  socket.addEventListener('dragleave', () => socket.classList.remove('dragover'))
  socket.addEventListener('drop', (event) => {
    event.preventDefault()
    socket.classList.remove('dragover')
    const id = event.dataTransfer.getData('application/x-dsh-component')
    if (id) toggleCatalogChip(id, true)
  })
  document.querySelector('#chip-inspector').addEventListener('click', (event) => {
    const action = event.target.closest('[data-chip-action]')
    if (!action) return
    const chip = cabinetData?.catalog.find((item) => item.id === action.dataset.chipAction)
    if (chip) toggleCatalogChip(chip.id, !chip.desiredEnabled)
  })
  for (const selector of ['#cabinet-search', '#cabinet-category', '#cabinet-state']) {
    document.querySelector(selector).addEventListener(selector === '#cabinet-search' ? 'input' : 'change', renderCabinet)
  }
  const hideBuiltinButton = document.querySelector('#cabinet-hide-builtin')
  hideBuiltinButton.addEventListener('click', () => {
    const next = hideBuiltinButton.getAttribute('aria-pressed') !== 'true'
    hideBuiltinButton.setAttribute('aria-pressed', String(next))
    hideBuiltinButton.classList.toggle('active', next)
    renderCabinet()
  })
  document.querySelector('#plugins-stage-cards').addEventListener('click', (event) => {
    const button = event.target.closest('[data-package-toggle]')
    if (button) togglePackageChips(button.dataset.packageToggle)
  })
  document.querySelector('#remote-install-button').addEventListener('click', installRemotePackage)
  document.querySelector('#remote-install-spec').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') installRemotePackage()
  })
  document.querySelector('#preset-grid').addEventListener('click', (event) => {
    const button = event.target.closest('[data-load-build]')
    if (button) loadBuild(button.dataset.loadBuild)
  })
  document.querySelector('#custom-builds').addEventListener('click', (event) => {
    const remove = event.target.closest('[data-delete-build]')
    if (remove) {
      api(`/api/builds/${encodeURIComponent(remove.dataset.deleteBuild)}`, undefined, 'DELETE')
        .then(() => refreshCabinet({ quiet: false }))
        .catch((error) => showToast('DELETE FAILED', error.message, true))
      return
    }
    const button = event.target.closest('[data-load-build]')
    if (button) loadBuild(button.dataset.loadBuild)
  })
  document.querySelector('#import-grid').addEventListener('click', (event) => {
    const install = event.target.closest('[data-install-package]')
    if (install) return installStoredPackage(install.dataset.installPackage)
    const uninstall = event.target.closest('[data-uninstall-package]')
    if (uninstall) return uninstallStoredPackage(uninstall.dataset.uninstallPackage)
    const remove = event.target.closest('[data-delete-package]')
    if (remove) deleteStoredPackage(remove.dataset.deletePackage)
  })
  document.querySelector('#save-build-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    const input = document.querySelector('#save-build-name')
    const name = input.value.trim()
    if (!name) return input.focus()
    try {
      const saved = await api('/api/builds/save', { name })
      input.value = ''
      showToast('BUILD SAVED', saved.name)
      await refreshCabinet({ quiet: false })
    } catch (error) {
      showToast('SAVE FAILED', error.message, true)
    }
  })
  const chooseFile = () => fileInput.click()
  drop.addEventListener('click', (event) => { if (!event.target.closest('button')) chooseFile() })
  document.querySelector('#choose-package').addEventListener('click', chooseFile)
  fileInput.addEventListener('change', () => { quarantineFile(fileInput.files?.[0]); fileInput.value = '' })
  drop.addEventListener('dragover', (event) => { event.preventDefault(); drop.classList.add('dragover') })
  drop.addEventListener('dragleave', () => drop.classList.remove('dragover'))
  drop.addEventListener('drop', (event) => {
    event.preventDefault()
    drop.classList.remove('dragover')
    quarantineFile(event.dataTransfer.files?.[0])
  })
}

async function toggleModule(id) {
  if (busy.has(id) || !current) return
  busy.add(id)
  updateCards(current)
  const next = !current.modules[id]
  const before = structuredClone(current)
  showImpact(id, next, before, null, 'applying')
  try {
    await api(`/api/component/${encodeURIComponent(id)}`, { enabled: next })
    showToast(next ? 'MODULE INSERTED' : 'MODULE EJECTED', `${id} · ${consequences[id]}`)
  } catch (error) {
    showToast('PATCH FAILED', error.message, true)
  } finally {
    busy.delete(id)
    await wait(1_650)
    const after = await refresh({ quiet: false })
    await refreshCabinet({ quiet: false })
    if (after) showImpact(id, next, before, after)
    if (after?.components.find((component) => component.id === id)?.reloadPreview) reloadPreview()
  }
}

function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)) }

async function buttonAction(id, endpoint, success) {
  const button = document.querySelector(id)
  if (button.disabled) return
  button.disabled = true
  try {
    await api(endpoint)
    showToast(success, endpoint)
  } catch (error) {
    showToast('COMMAND FAILED', error.message, true)
  } finally {
    await wait(450)
    await Promise.all([refresh({ quiet: false }), refreshCabinet({ quiet: false })])
    button.disabled = false
  }
}

document.querySelector('#start-lab').addEventListener('click', () => buttonAction('#start-lab', '/api/lab/start', 'DSH CORE STARTING'))
document.querySelector('#stop-lab').addEventListener('click', () => buttonAction('#stop-lab', '/api/lab/stop', 'DSH CORE STOPPED'))
document.querySelector('#restart-lab').addEventListener('click', () => buttonAction('#restart-lab', '/api/lab/restart', 'DSH CORE RESTARTING'))
document.querySelector('#reset-array').addEventListener('click', () => buttonAction('#reset-array', '/api/reset', 'FULL ARRAY RESTORED'))

async function providerCartridgeAction(provider, action) {
  if (providerBusy) return
  providerBusy = true
  if (current) updateReactorProviders(current)
  const label = provider === 'qwen' ? 'Qwen' : 'DeepSeek'
  showToast(action === 'select' ? 'PROVIDER CHIP INSERT' : 'PROVIDER CHIP EJECT', `${label} · ${action === 'select' ? 'mount and select' : 'dispose route'}`)
  try {
    const result = await api('/api/providers/cartridge', { provider, action })
    const active = result.active === 'none' ? 'NO PROVIDER' : result.active.toUpperCase()
    showToast(action === 'select' ? 'PROVIDER ACTIVE' : 'PROVIDER EJECTED', `${label} · ACTIVE BUS ${active} · PID ${result.pidAfter}`)
  } catch (error) {
    showToast('PROVIDER ACTION ROLLED BACK', error.message, true)
  } finally {
    providerBusy = false
    await Promise.all([refresh({ quiet: false }), refreshCabinet({ quiet: false })])
  }
}

document.querySelector('#swap-probe').addEventListener('click', async (event) => {
  const button = event.currentTarget
  button.disabled = true
  const before = structuredClone(current)
  showImpact('hotplug-probe', true, before, null, 'applying', 'swap')
  try {
    const result = await api('/api/probe/swap')
    showToast('LIVE REPLACEMENT COMMITTED', `Probe Reactor → ${result.version}`)
  } catch (error) {
    showToast('SWAP FAILED', error.message, true)
  } finally {
    await wait(1_650)
    const after = await refresh({ quiet: false })
    if (after) showImpact('hotplug-probe', true, before, after, 'complete', 'swap')
    button.disabled = false
  }
})

document.querySelector('#toggle-logs').addEventListener('click', () => logDialog.showModal())
document.querySelector('#close-logs').addEventListener('click', () => logDialog.close())
document.querySelector('#close-impact').addEventListener('click', () => document.querySelector('#impact-hud').classList.remove('visible'))
document.querySelector('#reload-preview').addEventListener('click', reloadPreview)

document.querySelectorAll('.view-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.view-tab').forEach((item) => item.classList.toggle('active', item === tab))
    document.body.dataset.view = tab.dataset.view
    window.scrollTo({ top: 0 })
  })
})

async function setWithXray(id, enabled, pause = 2_400) {
  const before = structuredClone(current)
  showImpact(id, enabled, before, null, 'applying')
  await api(`/api/component/${encodeURIComponent(id)}`, { enabled })
  await wait(1_650)
  const [after] = await Promise.all([refresh({ quiet: false }), refreshCabinet({ quiet: false })])
  if (after) showImpact(id, enabled, before, after)
  await wait(Math.max(0, pause - 1_650))
}

document.querySelector('#demo-sequence').addEventListener('click', async (event) => {
  if (demoRunning) return
  demoRunning = true
  const button = event.currentTarget
  button.disabled = true
  const sequence = [
    ['hotplug-probe', false, 1_900],
    ['hotplug-probe', true, 1_900],
    ['swap', true, 2_000],
    ['llm-deepseek', false, 1_500],
    ['llm-deepseek', true, 1_500],
    ['webserver', false, 2_300],
    ['webserver', true, 2_800],
  ]
  showToast('AUTO DEMO START', 'Probe → live swap → LLM → Web Server')
  try {
    for (const [id, enabled, pause] of sequence) {
      if (id === 'swap') {
        const before = structuredClone(current)
        showImpact('hotplug-probe', true, before, null, 'applying', 'swap')
        await api('/api/probe/swap')
        await wait(1_650)
        const after = await refresh({ quiet: false })
        if (after) showImpact('hotplug-probe', true, before, after, 'complete', 'swap')
        await wait(Math.max(0, pause - 1_650))
      } else {
        await setWithXray(id, enabled, pause)
      }
    }
    showToast('AUTO DEMO COMPLETE', '全部演示模块已恢复在线')
  } catch (error) {
    showToast('AUTO DEMO INTERRUPTED', error.message, true)
  } finally {
    demoRunning = false
    button.disabled = false
    await refresh({ quiet: false })
  }
})

function initParticles() {
  const canvas = document.querySelector('#particle-field')
  const ctx = canvas.getContext('2d')
  const particles = Array.from({ length: 55 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random() * 1.2 + .2, v: Math.random() * .00008 + .000025 }))
  function resize() {
    const dpr = Math.min(devicePixelRatio, 2)
    canvas.width = innerWidth * dpr
    canvas.height = innerHeight * dpr
    canvas.style.width = `${innerWidth}px`
    canvas.style.height = `${innerHeight}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  function frame() {
    ctx.clearRect(0, 0, innerWidth, innerHeight)
    for (const particle of particles) {
      particle.y -= particle.v
      if (particle.y < -.02) particle.y = 1.02
      ctx.fillStyle = 'rgba(99,245,255,.38)'
      ctx.fillRect(particle.x * innerWidth, particle.y * innerHeight, particle.s, particle.s)
    }
    requestAnimationFrame(frame)
  }
  addEventListener('resize', resize)
  resize()
  frame()
}

async function bootstrap() {
  const [statusResponse, cabinetResponse] = await Promise.all([
    fetch('/api/status', { cache: 'no-store' }),
    fetch('/api/cabinet', { cache: 'no-store' }),
  ])
  const [status, cabinet] = await Promise.all([statusResponse.json(), cabinetResponse.json()])
  cabinetData = cabinet
  status.components.forEach(createCard)
  createWires(status.components)
  render(status)
  setupCabinetInteractions()
  setupWatchSelect()
  renderCabinet()
  initParticles()
  setInterval(() => refresh(), 1_000)
  setInterval(() => refreshCabinet(), 2_000)
  setInterval(() => { document.querySelector('#metric-time').textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false }) }, 1_000)
}

bootstrap().catch((error) => showToast('BOOT FAILED', error.message, true))
