import { ChatOpenAI } from '@langchain/openai'
import { Annotation, StateGraph, START, END } from '@langchain/langgraph'
import { generateImage } from './openrouter'
import { updateCategory, getCategory, getSession, saveImage } from './store'
import { withRetry, isRetryableError } from './retry'
import { AgentEvent, Category } from './types'

type EventCallback = (event: AgentEvent) => void

const REASONING_MODEL = process.env.REASONING_MODEL || 'deepseek/deepseek-chat'
const IMAGE_MODEL = process.env.IMAGE_MODEL || 'black-forest-labs/flux-schnell'
const OPENROUTER_BASE_URL = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1'
const API_KEY = process.env.OPENROUTER_API_KEY || ''

const llm = new ChatOpenAI({
  model: REASONING_MODEL,
  configuration: { baseURL: OPENROUTER_BASE_URL },
  apiKey: API_KEY,
  temperature: 0.8,
  maxTokens: 4000,
})

function emit(
  cb: EventCallback,
  type: AgentEvent['type'],
  agent: AgentEvent['agent'],
  category: Category,
  message: string,
  data?: Record<string, unknown>,
) {
  cb({
    type, agent,
    categoryId: category.id,
    categoryName: category.name,
    message, data,
    timestamp: new Date().toISOString(),
  })
}

const GraphState = Annotation.Root({
  category: Annotation<Category>(),
  targetCount: Annotation<number>(),
  currentCount: Annotation<number>(),
  needed: Annotation<number>(),
  prompts: Annotation<string[]>(),
  currentPromptIndex: Annotation<number>(),
  status: Annotation<string>(),
  error: Annotation<string>(),
})

async function countNode(state: typeof GraphState.State) {
  const { category, targetCount } = state
  console.log(`[Counting] 🔢 ${category.name}: current count = ${category.currentCount}`)
  emit(emitCb, 'log', 'counting', category, `Counting agent: current count = ${category.currentCount}`)

  const currentCount = category.currentCount
  const needed = targetCount - currentCount

  if (needed <= 0) {
    console.log(`[${category.name}] ✅ Target already reached (${currentCount}/${targetCount}), skipping`)
    emit(emitCb, 'complete', 'counting', category, 'Target already reached, skipping')
    await updateCategory(category.id, { status: 'completed' })
    return { currentCount, needed, status: 'completed' }
  }

  return { currentCount, needed, status: 'reasoning' }
}

async function reasonNode(state: typeof GraphState.State) {
  const { category, targetCount, currentCount } = state
  console.log(`[Reasoning] 🧠 Analyzing category "${category.name}": target=${targetCount}, current=${currentCount}`)
  emit(emitCb, 'log', 'reasoning', category, 'Reasoning agent: analyzing category...')

  const systemPrompt = `You are a creative prompt engineer specializing in image generation prompts.
Return ONLY a valid JSON array of strings. No markdown, no code fences.`

  const catLower = category.name.toLowerCase()
  const is2DCategory = catLower.includes('anime') || catLower.includes('2d')

  let userPrompt = `Category: "${category.name}"
Description: "${category.description}"
Current images: ${currentCount}
Target images: ${targetCount}
Images needed: ${targetCount - currentCount}

Generate exactly ${Math.max(1, targetCount - currentCount)} diverse, detailed image prompts for this category.
Each prompt should be detailed (50-100 words), describing a unique scene, style, or concept within the category.`

  if (is2DCategory) {
    userPrompt += `\n\nIMPORTANT: This is a 2D animation category. ALL prompts MUST describe 2D animated style artwork — NOT 3D, NOT photorealistic, NOT realistic. Use terms like "2D animation", "cel shading", "anime art style", "flat shading", "hand-drawn style", "illustration style". Never generate prompts that would result in 3D renders or realistic imagery.`
  }

  userPrompt += `\nReturn ONLY a JSON array of strings. Example: ["prompt 1", "prompt 2"]`

  const response = await withRetry(() => llm.invoke([
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ]), { label: 'reasonNode.llm', baseDelay: 2000, maxDelay: 60000, maxRetries: 10 })

  const text = typeof response.content === 'string' ? response.content : JSON.stringify(response.content)

  let prompts: string[] = []
  try {
    const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*$/g, '').trim()
    prompts = JSON.parse(cleaned)
    if (!Array.isArray(prompts)) throw new Error('Not an array')
  } catch {
    emit(emitCb, 'error', 'reasoning', category, 'Failed to parse prompts', { raw: text })
    throw new Error('Reasoning agent: failed to parse prompts')
  }

  console.log(`[${category.name}] 📝 Reasoning agent returned ${prompts.length} prompts`)
  emit(emitCb, 'log', 'reasoning', category, `Generated ${prompts.length} prompts`)
  for (let i = 0; i < prompts.length; i++) {
    emit(emitCb, 'log', 'reasoning', category, `Prompt ${i + 1}: ${prompts[i].slice(0, 120)}...`, { prompt: prompts[i], index: i + 1 })
  }

  return { prompts, currentPromptIndex: 0, status: 'generating' }
}

// Detect if an error is a content-moderation rejection from the image API
function isContentModerated(err: Error): boolean {
  return err.message.includes('Content Moderated') ||
    err.message.includes('content_moderation') ||
    err.message.includes('Moderation Reasons') ||
    err.message.includes('Content Policy')
}

// Use LLM to rewrite a prompt that was flagged by moderation
async function sanitizePrompt(flaggedPrompt: string, moderationReasons: string): Promise<string> {
  console.log(`[Moderation] 🔄 Sanitizing prompt. Reasons: ${moderationReasons}`)
  const response = await withRetry(() => llm.invoke([
    {
      role: 'system',
      content: `You are a prompt rewriter for AI image generation. 
You receive a prompt that was rejected by content moderation and the reasons for rejection.
Rewrite the prompt to be safe and acceptable while keeping the core creative intent.
Remove or replace: violence, gore, weapons, explicit content, hate, illegal activity.
Do NOT add any explanation. Return ONLY the rewritten prompt as plain text.`,
    },
    {
      role: 'user',
      content: `Rejected prompt: "${flaggedPrompt}"
Moderation reasons: ${moderationReasons}

Rewrite this prompt to avoid these issues while preserving the artistic style and theme.`,
    },
  ]), { label: 'sanitizePrompt.llm', baseDelay: 2000, maxDelay: 60000, maxRetries: 10 })
  const sanitized = (typeof response.content === 'string' ? response.content : JSON.stringify(response.content)).trim()
  console.log(`[Moderation] ✅ Sanitized prompt: ${sanitized.slice(0, 120)}...`)
  return sanitized
}

async function generateNode(state: typeof GraphState.State) {
  const { category, prompts, currentPromptIndex, targetCount } = state
  const prompt = prompts[currentPromptIndex]

  const session = await getSession()
  if (session.status === 'paused') {
    console.log(`[${category.name}] ⏸️ Paused at prompt ${currentPromptIndex + 1}/${prompts.length}`)
    emit(emitCb, 'log', 'reasoning', category, 'Generation paused')
    return { status: 'paused' }
  }
  if (session.status === 'idle') {
    console.log(`[${category.name}] ⏹️ Cancelled at prompt ${currentPromptIndex + 1}/${prompts.length}`)
    emit(emitCb, 'log', 'reasoning', category, 'Generation cancelled')
    return { status: 'completed' }
  }

  const fresh = await getCategory(category.id)
  if (!fresh || fresh.currentCount >= targetCount) {
    console.log(`[${category.name}] ✅ Target reached at prompt ${currentPromptIndex + 1}/${prompts.length}`)
    emit(emitCb, 'complete', 'counting', category, 'Target reached, stopping')
    return { status: 'completed' }
  }

  console.log(`[${category.name}] 🖼️ Generating image ${currentPromptIndex + 1}/${prompts.length}...`)
  emit(emitCb, 'log', 'image', category, `Generating image for prompt: "${prompt.slice(0, 60)}..."`)

  // ── Retry: moderation (prompt sanitize) + network/server (exponential backoff) ──
  const MAX_MODERATION_RETRIES = 3
  const MAX_NETWORK_RETRIES = 30
  let currentPrompt = prompt
  let imageUrl = ''
  let moderationAttempts = 0

  for (let attempt = 1; attempt <= MAX_NETWORK_RETRIES; attempt++) {
    try {
      const result = await generateImage({ model: IMAGE_MODEL, prompt: currentPrompt })
      imageUrl = result[0]?.url || ''
      if (!imageUrl) throw new Error('Image generation returned no URL')
      break
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err))

      if (isContentModerated(error)) {
        moderationAttempts++
        if (moderationAttempts >= MAX_MODERATION_RETRIES) {
          emit(emitCb, 'error', 'image', category,
            `❌ Image still moderated after ${MAX_MODERATION_RETRIES} attempts — skipping prompt`,
            { prompt: currentPrompt })
          return { currentPromptIndex: currentPromptIndex + 1 }
        }
        const reasonMatch = error.message.match(/"Moderation Reasons":\s*\[(.*?)\]/)
        const reasons = reasonMatch ? reasonMatch[1].replace(/"/g, '') : 'content policy violation'

        emit(emitCb, 'log', 'image', category,
          `⚠️ Image moderated (attempt ${moderationAttempts}/${MAX_MODERATION_RETRIES}) — Reason: ${reasons}. Rewriting prompt...`,
          { prompt: currentPrompt, attempt, reasons })
        console.log(`[${category.name}] ⚠️ Moderated (attempt ${moderationAttempts}): ${reasons}`)

        currentPrompt = await sanitizePrompt(currentPrompt, reasons)
        emit(emitCb, 'log', 'image', category,
          `🔄 Retry ${moderationAttempts + 1}/${MAX_MODERATION_RETRIES} with sanitized prompt: "${currentPrompt.slice(0, 80)}..."`,
          { prompt: currentPrompt })
        continue
      }

      if (isRetryableError(error)) {
        const exp = Math.min(2000 * Math.pow(2, attempt - 1), 120000)
        const jitter = Math.random() * 0.3 * exp
        const delay = Math.round(exp + jitter)
        const isNet = error.message.toLowerCase().includes('network') || error.message.toLowerCase().includes('fetch')
        const tag = isNet ? '🌐 Network' : '⚠️ Provider'
        console.log(`[${category.name}] ${tag} error (attempt ${attempt}/${MAX_NETWORK_RETRIES}), retrying in ${delay}ms: ${error.message.slice(0, 100)}`)
        emit(emitCb, 'log', 'image', category,
          `${tag} error — retrying in ${Math.round(delay / 1000)}s (attempt ${attempt}/${MAX_NETWORK_RETRIES})...`)
        await new Promise(r => setTimeout(r, delay))
        continue
      }

      throw error
    }
  }
  // ─────────────────────────────────────────────────────────────────────────

  await Promise.all([
    updateCategory(category.id, {
      currentCount: fresh.currentCount + 1,
      imagesGenerated: fresh.imagesGenerated + 1,
      promptsGenerated: currentPromptIndex + 1,
    }),
    saveImage({
      categoryId: category.id,
      categoryName: category.name,
      url: imageUrl,
      prompt,
    }),
  ])

  console.log(`[ImageGen] ✅ Image created for "${category.name}": total now ${fresh.currentCount + 1}`)
  emit(emitCb, 'progress', 'image', category, 'Image generated', { imageUrl, prompt })

  return { currentPromptIndex: currentPromptIndex + 1 }
}

function router(state: typeof GraphState.State): string {
  if (state.status === 'completed' || state.status === 'paused' || state.status === 'error') {
    return 'done'
  }
  if (state.currentPromptIndex < state.prompts.length) {
    return 'next'
  }
  return 'done'
}

let emitCb: EventCallback = () => {}

const agentApp = new StateGraph(GraphState)
  .addNode('count', countNode)
  .addNode('reason', reasonNode)
  .addNode('generate', generateNode)
  .addEdge(START, 'count')
  .addConditionalEdges('count', (s) => s.status === 'completed' ? 'done' : 'reason', {
    reason: 'reason',
    done: END,
  })
  .addEdge('reason', 'generate')
  .addConditionalEdges('generate', router, {
    next: 'generate',
    done: END,
  })
  .compile()

export async function processCategory(
  category: Category,
  targetCount: number,
  onEvent: EventCallback,
): Promise<void> {
  emitCb = onEvent
  const label = `[${category.name}]`
  console.log(`${label} 🚀 Starting processing. Target: ${targetCount}, Current: ${category.currentCount}`)
  await updateCategory(category.id, { status: 'generating', error: undefined })

  try {
    const result = await agentApp.invoke({
      category,
      targetCount,
      currentCount: category.currentCount,
      needed: 0,
      prompts: [],
      currentPromptIndex: 0,
      status: 'counting',
      error: '',
    }, { recursionLimit: 100 })

    if (result.status === 'error') {
      throw new Error(result.error || 'Unknown error')
    }

    const final = await getCategory(category.id)
    console.log(`${label} ✅ Done. Total images: ${final?.currentCount ?? 0}`)

    if (result.status !== 'paused') {
      await updateCategory(category.id, { status: 'completed' })
      emit(emitCb, 'complete', 'reasoning', category, 'Category processing complete')
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    console.error(`${label} ❌ Error: ${msg}`)
    await updateCategory(category.id, { status: 'error', error: msg })
    emit(emitCb, 'error', 'reasoning', category, msg)
  }
}
