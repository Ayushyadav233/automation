import { ChatOpenAI } from '@langchain/openai'
import { Annotation, StateGraph, START, END } from '@langchain/langgraph'
import { generateImage } from './openrouter'
import { updateCategory, getCategory, getSession, saveImage } from './store'
import { withRetry, isRetryableError } from './retry'
import { overlayTextOnImage } from './text-overlay'
import { sanitize, downloadImage, ensureDir, publicPath, urlPath } from './fs-utils'
import path from 'path'
import fs from 'fs/promises'
import { AgentEvent, Category } from './types'

function extractJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw.trim())
    if (Array.isArray(parsed)) return parsed
  } catch { /* fall through */ }
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fenceMatch) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim())
      if (Array.isArray(parsed)) return parsed
    } catch { /* fall through */ }
  }
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')
  if (start !== -1 && end !== -1 && end > start) {
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1))
      if (Array.isArray(parsed)) return parsed
    } catch { /* fall through */ }
  }
  const stringMatches = raw.match(/"([^"]+)"/g)
  if (stringMatches && stringMatches.length > 0) {
    return stringMatches.map(s => s.slice(1, -1))
  }
  throw new Error('Could not extract JSON array from response')
}

type EventCallback = (event: AgentEvent) => void

const REASONING_MODEL = process.env.REASONING_MODEL || 'deepseek/deepseek-chat'
const IMAGE_MODEL = process.env.IMAGE_MODEL || 'black-forest-labs/flux-schnell'
const LLM_API_BASE = process.env.LLM_API_BASE || 'https://openrouter.ai/api/v1'
const LLM_API_KEY = process.env.LLM_API_KEY || ''

const llm = new ChatOpenAI({
  model: REASONING_MODEL,
  configuration: { baseURL: LLM_API_BASE },
  apiKey: LLM_API_KEY,
  temperature: 0.8,
  maxTokens: 4000,
})

const creativeLLM = new ChatOpenAI({
  model: REASONING_MODEL,
  configuration: { baseURL: LLM_API_BASE },
  apiKey: LLM_API_KEY,
  temperature: 1.3,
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
  suvicharTexts: Annotation<string[]>(),
  currentPromptIndex: Annotation<number>(),
  status: Annotation<string>(),
  error: Annotation<string>(),
  batchDone: Annotation<boolean>(),
})

async function countNode(state: typeof GraphState.State) {
  const { category, targetCount } = state
  const fresh = await getCategory(category.id)
  const currentCount = fresh?.currentCount ?? category.currentCount
  console.log(`[Counting] 🔢 ${category.name}: current count = ${currentCount}`)
  emit(emitCb, 'log', 'counting', category, `Counting agent: current count = ${currentCount}`)

  const needed = targetCount - currentCount

  if (needed <= 0) {
    console.log(`[${category.name}] ✅ Target already reached (${currentCount}/${targetCount}), skipping`)
    emit(emitCb, 'complete', 'counting', category, 'Target already reached, skipping')
    await updateCategory(category.id, { status: 'completed' })
    return { currentCount, needed, status: 'completed', batchDone: false }
  }

  return { currentCount, needed, status: 'reasoning', batchDone: false }
}

async function reasonNode(state: typeof GraphState.State) {
  const { category, targetCount, currentCount } = state
  console.log(`[Reasoning] 🧠 Analyzing category "${category.name}": target=${targetCount}, current=${currentCount}`)
  emit(emitCb, 'log', 'reasoning', category, 'Reasoning agent: analyzing category...')

  const catLower = category.name.toLowerCase()
  const isSuvicharCategory = catLower.includes('suvichar')
  const is2DCategory = !isSuvicharCategory && (catLower.includes('anime') || catLower.includes('2d'))

  const needed = Math.max(1, targetCount - currentCount)

  if (isSuvicharCategory) {
    return await suvicharReasonNode(category, needed, emitCb)
  }

  const systemPrompt = `You are a professional anime and cinematic concept artist. You write highly detailed, visually rich image generation prompts for a FLUX image model.
Every prompt must describe a MASTERPIECE-LEVEL image — dramatic lighting, intricate details, rich colors, cinematic composition, premium quality.
Return ONLY a valid JSON array of strings. No markdown, no code fences.`

  let userPrompt = `Category: "${category.name}"
Description: "${category.description}"
Current images: ${currentCount}
Target images: ${targetCount}
Images needed: ${needed}

Generate exactly ${needed} PRO-level image prompts for this category.

CRITICAL — STRICT CONSISTENCY RULES:
- EVERY prompt MUST be directly and clearly about "${category.name}" — no other topic, no unrelated themes
- ALL prompts must strictly follow the category description: "${category.description}"
- NEVER drift to other categories, generic scenes, or unrelated subjects
- Every prompt must be immediately recognizable as belonging to "${category.name}"
- Maintain a CONSISTENT visual style and theme ACROSS all prompts — they should feel like they belong to the same collection

Each prompt MUST be extremely detailed (80-150 words) with:
- Dramatic lighting and shadows (volumetric lighting, rim light, moody atmosphere)
- Rich color palette and contrast
- Intricate textures and fine details
- Cinematic camera angles and composition
- Emotional atmosphere and mood
This is NOT for children — create mature, serious, visually stunning artwork descriptions.`

  if (is2DCategory) {
    userPrompt += `\n\nIMPORTANT: This is a PURE 2D ANIME category. STRICTLY NO 3D, no photorealistic, no CGI, no realistic renders, no 3D modeling, no Blender/CGI style, no semi-realistic, no Unreal Engine style. ALL images MUST be pure 2D hand-drawn anime art style — think top-tier animation like Studio Ghibli, Makoto Shinkai films, Attack on Titan, Demon Slayer, vintage 80s-90s anime aesthetic. Use terms like "anime key visual", "cel shaded", "sakuga animation style", "anime movie quality", "intricate linework", "vibrant anime colors", "flat shading", "hand-drawn illustration", "2D animation cel". Include action scenes, intense expressions, dramatic battle poses, epic landscapes. NEVER generate childish/cute/chibi style unless the category explicitly demands it. NEVER generate 3D, photorealistic, or CGI style images.`
  }

  userPrompt += `\nReturn ONLY a JSON array of strings. Example: ["prompt 1", "prompt 2"]`

  const response = await withRetry(() => llm.invoke([
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ]), { label: 'reasonNode.llm', baseDelay: 2000, maxDelay: 60000, maxRetries: 10 })

  const text = typeof response.content === 'string' ? response.content : JSON.stringify(response.content)

  let prompts: string[] = []
  try {
    prompts = extractJsonArray(text)
  } catch {
    emit(emitCb, 'error', 'reasoning', category, 'Failed to parse prompts', { raw: text })
    throw new Error('Reasoning agent: failed to parse prompts')
  }

  console.log(`[${category.name}] 📝 Reasoning agent returned ${prompts.length} prompts`)
  emit(emitCb, 'log', 'reasoning', category, `Generated ${prompts.length} prompts`)
  for (let i = 0; i < prompts.length; i++) {
    emit(emitCb, 'log', 'reasoning', category, `Prompt ${i + 1}: ${prompts[i].slice(0, 120)}...`, { prompt: prompts[i], index: i + 1 })
  }

  return { prompts, suvicharTexts: [], currentPromptIndex: 0, status: 'generating' }
}

const SUVICHAR_TOPICS = [
  'जीवन और सफलता', 'शिक्षा और ज्ञान', 'प्रेम और करुणा', 'साहस और धैर्य',
  'समय और परिश्रम', 'सत्य और ईमानदारी', 'मित्रता और संबंध', 'स्वास्थ्य और खुशी',
  'सपने और लक्ष्य', 'कर्म और भाग्य', 'विनम्रता और क्षमा', 'आत्मविश्वास और दृढ़ता',
  'परिवार और समाज', 'प्रकृति और पर्यावरण', 'धैर्य और संतोष', 'नवाचार और रचनात्मकता',
]

async function suvicharReasonNode(
  category: Category,
  needed: number,
  cb: EventCallback,
) {
  emit(cb, 'log', 'suvichar', category, 'Hindi Suvichar category detected — generating suvichar quotes...')

  const batchSize = Math.min(needed, 10)
  const topicPool = SUVICHAR_TOPICS.slice(0, batchSize)
  const topicAssignments = topicPool.map((t, i) => `Suvichar ${i + 1} topic: ${t}`).join('\n')

  const suvicharSystemPrompt = `You are an expert Hindi suvichar (quote) writer. You write fresh, original, diverse, and deeply meaningful Hindi sayings.

Rules:
- Each suvichar MUST be on a DIFFERENT assigned topic
- Use creative metaphors, imagery, and cultural references
- Avoid clichés and overused sayings
- Each should feel unique in tone — some uplifting, some reflective, some philosophical
- Write in natural, flowing Hindi (Devanagari script)
- Return ONLY a valid JSON array of strings. No markdown, no code fences.`

  const suvicharUserPrompt = `Generate exactly ${batchSize} Hindi suvichar (सुविचार) quotes.

Category description: "${category.description}"

Topic assignments (each suvichar MUST use its assigned topic):
${topicAssignments}

Each suvichar: 10-20 words, inspiring, original, diverse in tone and style.
Current images count in category: ${category.currentCount}

Return ONLY a JSON array of strings. Example: ["पहला सुविचार", "दूसरा सुविचार"]`

  const suvicharResponse = await withRetry(() => creativeLLM.invoke([
    { role: 'system', content: suvicharSystemPrompt },
    { role: 'user', content: suvicharUserPrompt },
  ]), { label: 'suvicharReasonNode.llm', baseDelay: 2000, maxDelay: 60000, maxRetries: 10 })

  const suvicharText = typeof suvicharResponse.content === 'string' ? suvicharResponse.content : JSON.stringify(suvicharResponse.content)

  let suvicharTexts: string[] = []
  try {
    suvicharTexts = extractJsonArray(suvicharText)
  } catch {
    emit(cb, 'error', 'suvichar', category, 'Failed to parse suvichar quotes', { raw: suvicharText })
    throw new Error('Suvichar agent: failed to parse quotes')
  }

  emit(cb, 'log', 'suvichar', category, `Generated ${suvicharTexts.length} Hindi suvichar quotes`)
  for (let i = 0; i < suvicharTexts.length; i++) {
    emit(cb, 'log', 'suvichar', category, `Suvichar ${i + 1}: ${suvicharTexts[i]}`,
      { suvicharText: suvicharTexts[i], index: i + 1 })
  }

  const bgSystemPrompt = `You are a professional digital artist creating stunning background scenes. Each prompt must be visually rich — dramatic lighting, detailed textures, cinematic depth.
Return ONLY a valid JSON array of strings. No markdown, no code fences.`

  const bgUserPrompt = `Generate exactly ${suvicharTexts.length} background image prompts.
Each prompt pairs with a specific Hindi suvichar quote below — match the visual mood to the quote's theme.

Suvichar quotes (in order):
${suvicharTexts.map((s, i) => `${i + 1}. "${s}"`).join('\n')}

Requirements for each prompt:
- 60-100 words, ultra-detailed, describing a cinematic UNIQUE visual scene
- Masterpiece-level quality — dramatic lighting, rich textures, deep colors, premium composition
- Follow the mood of its paired suvichar (joyful, serene, spiritual, energetic, etc.)
- Use diverse art styles — watercolor, oil painting, digital art, photograph, vector art, mandala art, ink wash, etc.
- Vary color palettes — warm golds, cool blues, lush greens, sunset oranges, monochrome, pastels
- Ensure the bottom third of the image has a clear, uncluttered area for text overlay (soft gradient, open sky, water, blurred foreground, solid color backdrop)
- NO text in the image — purely visual backgrounds
- EVERY prompt must be visually DISTINCT from the others — different scene, style, colors, composition

Return ONLY a JSON array of strings. Example: ["prompt 1", "prompt 2"]`

  const bgResponse = await withRetry(() => creativeLLM.invoke([
    { role: 'system', content: bgSystemPrompt },
    { role: 'user', content: bgUserPrompt },
  ]), { label: 'suvicharBgPrompt.llm', baseDelay: 2000, maxDelay: 60000, maxRetries: 10 })

  const bgText = typeof bgResponse.content === 'string' ? bgResponse.content : JSON.stringify(bgResponse.content)

  let prompts: string[] = []
  try {
    prompts = extractJsonArray(bgText)
  } catch {
    emit(cb, 'error', 'suvichar', category, 'Failed to parse background prompts', { raw: bgText })
    throw new Error('Suvichar agent: failed to parse background prompts')
  }

  console.log(`[${category.name}] 🖼️ Background prompts generated: ${prompts.length}`)
  for (let i = 0; i < prompts.length; i++) {
    emit(cb, 'log', 'suvichar', category, `Background ${i + 1}: ${prompts[i].slice(0, 120)}...`,
      { prompt: prompts[i], index: i + 1 })
  }

  return { prompts, suvicharTexts, currentPromptIndex: 0, status: 'generating', batchDone: false }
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
  const { category, prompts, suvicharTexts, currentPromptIndex, targetCount } = state
  const prompt = prompts[currentPromptIndex]
  const suvicharText = suvicharTexts?.[currentPromptIndex]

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

  const localImageUrl = imageUrl.replace(/https?:\/\/[^\/]+/, 'http://127.0.0.1:8188')

  if (suvicharText) {
    emit(emitCb, 'log', 'suvichar', category, `Overlaying suvichar text on image...`)

    const slug = sanitize(category.name)

    const uniqueId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const overlayPromise = overlayTextOnImage(localImageUrl, suvicharText, slug, uniqueId)

    const saved = await saveImage({
      categoryId: category.id,
      categoryName: category.name,
      url: imageUrl,
      prompt,
      suvicharText,
    })

    await updateCategory(category.id, {
      currentCount: fresh.currentCount + 1,
      imagesGenerated: fresh.imagesGenerated + 1,
      promptsGenerated: currentPromptIndex + 1,
    })

    console.log(`[ImageGen] ✅ Image created for "${category.name}": total now ${fresh.currentCount + 1}`)
    emit(emitCb, 'progress', 'image', category, 'Image generated', { id: saved.id, imageUrl, prompt, suvicharText })

    try {
      const result = await overlayPromise
      if (result?.publicUrl) {
        emit(emitCb, 'log', 'suvichar', category, `Suvichar text overlaid successfully`, { suvicharText, finalUrl: result.publicUrl })
        const { updateImageUrl, updateImageData } = await import('./store')
        await Promise.all([
          updateImageUrl(saved.id, result.publicUrl).catch(() => {}),
          (async () => {
            try {
              const overlayBuffer = await fs.readFile(result.filePath)
              const overlayExt = path.extname(result.filePath).toLowerCase()
              const mimeMap: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }
              await updateImageData(saved.id, overlayBuffer, mimeMap[overlayExt] || 'image/jpeg')
            } catch {}
          })(),
        ])
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error'
      console.error(`[${category.name}] ❌ Text overlay failed: ${msg}`)
      emit(emitCb, 'error', 'suvichar', category, `Text overlay finalization failed: ${msg}`)
    }
  } else {
    const slug = sanitize(category.name)
    const uniqueId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const outputDir = publicPath(`generated/images/${slug}`)
    await ensureDir(outputDir)
    const tempPath = path.join(outputDir, uniqueId)
    const downloadedPath = await downloadImage(localImageUrl, tempPath)
    const localFilename = path.basename(downloadedPath)
    const localUrl = urlPath(`generated/images/${slug}/${localFilename}`)
    const imageBuffer = await fs.readFile(downloadedPath)
    const ext = path.extname(downloadedPath).toLowerCase()
    const mimeMap: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }
    const mimeType = mimeMap[ext] || 'image/jpeg'

    const saved = await saveImage({
      categoryId: category.id,
      categoryName: category.name,
      url: localUrl,
      prompt,
      imageBuffer,
      mimeType,
    })

    await updateCategory(category.id, {
      currentCount: fresh.currentCount + 1,
      imagesGenerated: fresh.imagesGenerated + 1,
      promptsGenerated: currentPromptIndex + 1,
    })

    console.log(`[ImageGen] ✅ Image created for "${category.name}": total now ${fresh.currentCount + 1}`)
    emit(emitCb, 'progress', 'image', category, 'Image generated', { id: saved.id, imageUrl: localUrl, prompt })
  }

  const isLastPrompt = currentPromptIndex + 1 >= prompts.length
  const existingCount = fresh?.currentCount ?? state.currentCount
  const moreImagesNeeded = isLastPrompt && existingCount + 1 < targetCount

  return { currentPromptIndex: currentPromptIndex + 1, batchDone: moreImagesNeeded }
}

function router(state: typeof GraphState.State): string {
  if (state.status === 'completed' || state.status === 'paused' || state.status === 'error') {
    return 'done'
  }
  if (state.batchDone) {
    return 'more'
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
    more: 'count',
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
  const startingCat = await getCategory(category.id)
  if (startingCat) {
    emit(emitCb, 'progress', 'reasoning', startingCat, 'Processing started', { category: startingCat })
  }

  try {
    const result = await agentApp.invoke({
      category,
      targetCount,
      currentCount: category.currentCount,
      needed: 0,
      prompts: [],
      suvicharTexts: [],
      currentPromptIndex: 0,
      status: 'counting',
      error: '',
      batchDone: false,
    }, { recursionLimit: 10000 })

    if (result.status === 'error') {
      throw new Error(result.error || 'Unknown error')
    }

    const final = await getCategory(category.id)
    console.log(`${label} ✅ Done. Total images: ${final?.currentCount ?? 0}`)

    if (result.status !== 'paused') {
      await updateCategory(category.id, { status: 'completed' })
      const doneCat = await getCategory(category.id)
      if (doneCat) {
        emit(emitCb, 'progress', 'reasoning', doneCat, 'Processing complete', { category: doneCat })
      }
      emit(emitCb, 'complete', 'reasoning', category, 'Category processing complete')
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    console.error(`${label} ❌ Error: ${msg}`)
    await updateCategory(category.id, { status: 'error', error: msg })
    const errCat = await getCategory(category.id)
    if (errCat) {
      emit(emitCb, 'progress', 'reasoning', errCat, 'Processing error', { category: errCat })
    }
    emit(emitCb, 'error', 'reasoning', category, msg)
  }
}
