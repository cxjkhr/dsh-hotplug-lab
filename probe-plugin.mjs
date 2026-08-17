import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

function resolveDshModule(specifier) {
  const require = createRequire(import.meta.url)
  const bases = []
  for (const candidate of [process.env.DSH_LAB_DSH_BIN, process.argv[1]]) {
    if (candidate) bases.push(path.resolve(path.dirname(candidate), '..'))
  }
  try {
    bases.push(path.resolve(path.dirname(require.resolve('@deepseek-ai/dsh/lib/bin.js')), '..'))
  } catch {}
  for (const base of bases) {
    try {
      return require.resolve(specifier, { paths: [base] })
    } catch {}
  }
  return require.resolve(specifier)
}

const { defineTool } = await import(pathToFileURL(resolveDshModule('@deepseek-ai/dsh-tools')).href)
const { createUserMessage } = await import(pathToFileURL(resolveDshModule('@deepseek-ai/dsh-llm')).href)

export const name = 'hotplug-probe'
export const inject = ['tools']

async function readPrevious(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return {}
  }
}

async function atomicJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  try {
    await rename(temp, file)
  } catch (error) {
    if (error?.code !== 'EEXIST' && error?.code !== 'EPERM') throw error
    await unlink(file).catch(() => {})
    await rename(temp, file)
  }
}

function waitWithAbort(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new Error('aborted'))
      return
    }
    const timer = setTimeout(done, ms)
    function done() {
      signal.removeEventListener('abort', aborted)
      resolve()
    }
    function aborted() {
      clearTimeout(timer)
      signal.removeEventListener('abort', aborted)
      reject(signal.reason ?? new Error('aborted'))
    }
    signal.addEventListener('abort', aborted, { once: true })
  })
}

export async function apply(ctx, config = {}) {
  const statusFile = config.statusFile
  if (!statusFile) throw new Error('hotplug-probe requires config.statusFile')
  const commandFile = config.commandFile
  const resultFile = config.resultFile

  const previous = await readPrevious(statusFile)
  const generation = randomUUID().slice(0, 8).toUpperCase()
  const mountedAt = new Date().toISOString()
  const version = String(config.version ?? 'ALPHA')
  let ticks = 0
  let alive = true
  let credentialStatus = { configured: false, source: null, writable: null }
  let modelCatalog = []
  let lastCommandId = previous.lastCommandId ?? null

  const inspectRuntime = () => {
    let schemas = []
    try {
      schemas = ctx.tools.schemas()
    } catch {
      schemas = []
    }
    const llm = ctx.get('llm')
    let providers = []
    let defaultModel = null
    try {
      providers = llm?.listProviders().map((provider) => ({ id: provider.id, name: provider.name })) ?? []
    } catch {
      providers = []
    }
    try {
      defaultModel = ctx.get('agentDefaultModel')?.currentSelection() ?? null
    } catch {
      defaultModel = null
    }
    return {
      toolCount: schemas.length,
      toolNames: schemas.map((schema) => schema.name).sort(),
      providers,
      modelCatalog,
      defaultModel,
      credentials: { qwen: credentialStatus },
      services: {
        sessions: Boolean(ctx.get('sessions')),
        systemPrompt: Boolean(ctx.get('systemPrompt')),
        agentLoop: Boolean(ctx.get('agentLoop')),
        llm: Boolean(ctx.get('llm')),
        skills: Boolean(ctx.get('skills')),
      },
    }
  }

  const inspectCredential = async () => {
    try {
      const described = await ctx.get('credentials')?.describe('DASHSCOPE_API_KEY')
      credentialStatus = described
        ? { configured: Boolean(described.configured), source: described.source ?? null, writable: described.writable ?? null }
        : { configured: false, source: null, writable: null }
    } catch {
      credentialStatus = { configured: false, source: 'unavailable', writable: null }
    }
  }

  const inspectModelCatalog = async () => {
    const llm = ctx.get('llm')
    if (!llm) {
      modelCatalog = []
      return
    }
    const next = []
    for (const provider of llm.listProviders()) {
      try {
        const models = await llm.listModels(provider.id)
        const entries = []
        for (const model of models) {
          try {
            const resolved = await llm.resolveModelInfo(provider.id, model.id)
            entries.push({
              id: model.id,
              name: model.name,
              inputModalities: model.inputModalities ?? null,
              resolvedInputModalities: resolved.inputModalities ?? null,
            })
          } catch (error) {
            entries.push({ id: model.id, name: model.name, error: String(error?.message ?? error).slice(0, 240) })
          }
        }
        next.push({ id: provider.id, name: provider.name, models: entries })
      } catch (error) {
        next.push({ id: provider.id, name: provider.name, error: String(error?.message ?? error).slice(0, 240) })
      }
    }
    modelCatalog = next
  }

  const snapshot = (phase = 'mounted') => ({
    phase,
    version,
    revision: Number(config.revision ?? 0),
    generation,
    pid: process.pid,
    mountedAt,
    heartbeatAt: new Date().toISOString(),
    ticks,
    mountCount: Number(previous.mountCount ?? 0) + 1,
    disposeCount: Number(previous.disposeCount ?? 0),
    lastDisposedAt: previous.lastDisposedAt ?? null,
    lastCommandId,
    ...inspectRuntime(),
  })

  await inspectCredential()
  await inspectModelCatalog()
  await atomicJson(statusFile, snapshot())
  const timer = setInterval(() => {
    if (!alive) return
    ticks += 1
    void Promise.all([inspectCredential(), inspectModelCatalog()]).then(() => atomicJson(statusFile, snapshot())).catch(() => {})
  }, 1_000)
  timer.unref?.()

  const processProviderCommand = async () => {
    if (!alive || !commandFile || !resultFile) return
    const command = await readPrevious(commandFile)
    if (!command?.id || command.id === lastCommandId || command.action !== 'llm-probe') return
    lastCommandId = command.id
    const started = performance.now()
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(new Error('provider probe timeout')), 25_000)
    timeout.unref?.()
    let response = ''
    let finish = null
    let usage = null
    try {
      const llm = ctx.get('llm')
      if (!llm) throw new Error('LLM runtime is unavailable')
      const message = createUserMessage({
        content: [{ type: 'text', text: String(command.prompt ?? '只回复两个字：重组').slice(0, 80) }],
        source: { kind: 'user' },
      })
      for await (const chunk of llm.stream({
        provider: String(command.provider),
        model: String(command.model),
        messages: [message],
        maxTokens: 12,
        temperature: 0,
        signal: controller.signal,
      })) {
        if (chunk.type === 'text-delta') response += chunk.text
        if (chunk.type === 'usage') usage = chunk.usage
        if (chunk.type === 'finish') {
          finish = chunk.reason
          if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
            const failure = chunk.reason.failure
            throw new Error(`${failure.code}: ${failure.message}`)
          }
        }
      }
      await atomicJson(resultFile, {
        id: command.id,
        ok: true,
        provider: String(command.provider),
        model: String(command.model),
        response: response.trim().slice(0, 160),
        finish: finish?.kind ?? null,
        usage,
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
        pid: process.pid,
        completedAt: new Date().toISOString(),
      })
    } catch (error) {
      const safe = String(error?.message ?? error).replace(/sk-[a-zA-Z0-9_-]+/g, '[REDACTED]').slice(0, 400)
      await atomicJson(resultFile, {
        id: command.id,
        ok: false,
        provider: String(command.provider ?? ''),
        model: String(command.model ?? ''),
        response: response.trim().slice(0, 160),
        finish: finish?.kind ?? 'error',
        usage,
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
        pid: process.pid,
        completedAt: new Date().toISOString(),
        error: safe,
      })
    } finally {
      clearTimeout(timeout)
      await atomicJson(statusFile, snapshot()).catch(() => {})
    }
  }
  const commandTimer = setInterval(() => { void processProviderCommand().catch(() => {}) }, 300)
  commandTimer.unref?.()

  const outputSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      version: { type: 'string', required: true },
      generation: { type: 'string', required: true },
      revision: { type: 'integer', required: true },
      ticks: { type: 'integer', required: true },
      mountedAt: { type: 'string', required: true },
    },
  }

  ctx.tools.register(defineTool({
    name: 'hotplug_probe',
    description: 'Read the live identity and heartbeat of the DSH Hot-Plug Lab probe module.',
    parameters: {},
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    execute() {
      return { version, generation, revision: Number(config.revision ?? 0), ticks, mountedAt }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'hotplug_sleep',
    description: 'Run a cancellable task inside the hot-plug probe. Useful for unplugging the module while work is in flight.',
    parameters: {
      seconds: {
        type: 'number',
        required: true,
        description: 'Duration in seconds, from 0.2 to 30.',
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args, exec) {
      const seconds = Math.max(0.2, Math.min(30, args.seconds))
      await waitWithAbort(Math.round(seconds * 1_000), exec.signal)
      return { version, generation, revision: Number(config.revision ?? 0), ticks, mountedAt }
    },
  }))

  ctx.effect(() => async () => {
    alive = false
    clearInterval(timer)
    clearInterval(commandTimer)
    const latest = await readPrevious(statusFile)
    await atomicJson(statusFile, {
      ...latest,
      phase: 'disposed',
      heartbeatAt: new Date().toISOString(),
      disposeCount: Number(latest.disposeCount ?? previous.disposeCount ?? 0) + 1,
      lastDisposedAt: new Date().toISOString(),
      ticks,
    })
  }, `hotplug-probe:${generation}`)
}
