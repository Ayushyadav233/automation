import { ChatOpenAI } from '@langchain/openai'
import { Annotation, StateGraph, START, END } from '@langchain/langgraph'
import { generateImage } from './openrouter'
import { textToSpeech } from './sarvam'
import { generateMusic } from './lyria'
import { updateCategory, getCategory, saveVideo, saveImage, getSession } from './store'
import { withRetry, isRetryableError } from './retry'
import { AgentEvent, Category, Scene } from './types'
import { sanitize, ensureDir, downloadImage, publicPath, urlPath } from './fs-utils'
import path from 'path'
import fs from 'fs/promises'


function extractJson<T = any>(raw: string): T {
  try {
    return JSON.parse(raw.trim())
  } catch { /* fall through */ }
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fenceMatch) {
    try {
      return JSON.parse(fenceMatch[1].trim())
    } catch { /* fall through */ }
  }
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start !== -1 && end !== -1 && end > start) {
    try {
      return JSON.parse(raw.slice(start, end + 1))
    } catch { /* fall through */ }
  }
  throw new Error('Could not extract JSON from response')
}

type EventCallback = (event: AgentEvent) => void

const REASONING_MODEL = process.env.REASONING_MODEL || 'deepseek/deepseek-chat'
const IMAGE_MODEL = process.env.IMAGE_MODEL || 'black-forest-labs/flux.2-klein-4b'
const VIDEO_MODEL = process.env.VIDEO_MODEL || 'bytedance/seedance-1-5-pro'
const HUGGINGFACE_API_BASE = process.env.HUGGINGFACE_API_BASE || ''
const VIDEO_API_BASE_URL = process.env.HUGGINGFACE_VIDEO_API_BASE || process.env.HUGGINGFACE_API_BASE || ''
const LLM_API_KEY = process.env.LLM_API_KEY || ''
const LLM_API_BASE = process.env.LLM_API_BASE || 'https://openrouter.ai/api/v1'

const llm = new ChatOpenAI({
  model: REASONING_MODEL,
  configuration: { baseURL: LLM_API_BASE },
  apiKey: LLM_API_KEY,
  temperature: 0.8,
  maxTokens: 4000,
})

function emit(
  cb: EventCallback, type: AgentEvent['type'], agent: AgentEvent['agent'],
  category: Category, message: string, data?: Record<string, unknown>,
) {
  cb({ type, agent, categoryId: category.id, categoryName: category.name, message, data, timestamp: new Date().toISOString() })
}

// Detect content moderation rejections
function isContentModerated(err: Error): boolean {
  return err.message.includes('Content Moderated') ||
    err.message.includes('content_moderation') ||
    err.message.includes('Moderation Reasons') ||
    err.message.includes('Content Policy')
}

// Rewrite a flagged prompt via LLM to pass moderation
async function sanitizePrompt(flaggedPrompt: string, moderationReasons: string): Promise<string> {
  console.log(`[Moderation] 🔄 Sanitizing video prompt. Reasons: ${moderationReasons}`)
  const response = await withRetry(() => llm.invoke([
    {
      role: 'system',
      content: `You are a prompt rewriter for AI image generation.
Rewrite prompts that failed content moderation, keeping the core creative theme but removing violence, gore, weapons, explicit or illegal content.
Return ONLY the rewritten prompt as plain text with no explanation.`,
    },
    {
      role: 'user',
      content: `Rejected prompt: "${flaggedPrompt}"
Moderation reasons: ${moderationReasons}
 
Rewrite to avoid these issues while preserving the artistic style and scene intent.`,
    },
  ]), { label: 'video.sanitizePrompt', baseDelay: 2000, maxDelay: 60000, maxRetries: 10 })
  const sanitized = (typeof response.content === 'string' ? response.content : JSON.stringify(response.content)).trim()
  console.log(`[Moderation] ✅ Sanitized: ${sanitized.slice(0, 120)}...`)
  return sanitized
}

const VideoState = Annotation.Root({
  category: Annotation<Category>(),
  maxLimit: Annotation<number>(),
  videoLength: Annotation<number>(),
  audioMode: Annotation<'dialogue' | 'music'>(),
  story: Annotation<string>(),
  scenes: Annotation<Scene[]>(),
  sceneRelationships: Annotation<boolean[]>(),
  sceneMusicPrompts: Annotation<string[]>(),
  sceneCharacterMap: Annotation<string[][]>(),
  currentSceneIdx: Annotation<number>(),
  currentImageIdx: Annotation<number>(),
  clipUrls: Annotation<string[]>(),
  audioUrls: Annotation<string[]>(),
  finalVideoUrl: Annotation<string>(),
  visualScriptDir: Annotation<string>(),
  status: Annotation<string>(),
  error: Annotation<string>(),
})

async function countingNode(state: typeof VideoState.State) {
  const { category, maxLimit } = state
  // Reload from DB so we see updated videoCount after previous video generation
  const fresh = await getCategory(category.id)
  const current = fresh?.videoCount ?? category.videoCount ?? 0
  console.log(`[Video:Counting] "${category.name}": videoCount=${current}, max=${maxLimit}`)
  emit(emitCb, 'log', 'counting', category, `Counting: ${current} / ${maxLimit} videos`)

  if (current >= maxLimit) {
    console.log(`[Video:Counting] "${category.name}": max limit reached`)
    emit(emitCb, 'log', 'counting', category, 'Max limit reached, stopping')
    return { status: 'completed' }
  }
  return { status: 'storyGen' }
}

async function storyNode(state: typeof VideoState.State) {
  const { category, videoLength, audioMode } = state
  console.log(`[Video:Story] "${category.name}": creating story for ${videoLength}s...`)
  emit(emitCb, 'log', 'reasoning', category, `Creating story for ${videoLength}s video...`)

  const sceneCount = Math.max(1, Math.ceil(videoLength / 10))
  const catLower = category.name.toLowerCase()
  const is2DCategory = catLower.includes('anime') || catLower.includes('2d')

  const isMusicMode = audioMode === 'music'
  const MAX_NARRATION_WORDS = 500
  const wordsPerScene = Math.floor(MAX_NARRATION_WORDS / sceneCount)

  let userContent: string
  if (isMusicMode) {
    userContent = `Category: "${category.name}"\nDescription: "${category.description}"\nVideo duration: ${videoLength} seconds.\n\nCreate EXACTLY ${sceneCount} scene description(s). Each scene is ~10s long.\nEach scene will be used for AI image+video generation — write it as a DETAILED VISUAL DESCRIPTION of the scene (art style, lighting, composition, colors, setting, action). Do NOT write spoken narration or dialogue. Each scene description under ${wordsPerScene} words. Total across ALL scenes must be under ${MAX_NARRATION_WORDS} words.\n\nIMPORTANT: Total word count of ALL scene descriptions combined MUST NOT exceed ${MAX_NARRATION_WORDS} words.`
  } else {
    userContent = `Category: "${category.name}"\nDescription: "${category.description}"\nVideo duration: ${videoLength} seconds.\n\nCreate EXACTLY ${sceneCount} scene narration(s). Each scene is ~10s long.\nEach scene narration will be used for AI voiceover — write it as spoken narration, NOT a visual description. Keep each scene narration under ${wordsPerScene} words. Total across ALL scenes must be under ${MAX_NARRATION_WORDS} words.\n\nIMPORTANT: Total word count of ALL scene narrations combined MUST NOT exceed ${MAX_NARRATION_WORDS} words.`
  }

  if (is2DCategory) {
    userContent += `\n\nIMPORTANT: This is a 2D animation category. ALL scene prompts MUST describe 2D animated style artwork — NOT 3D, NOT photorealistic, NOT realistic. Use terms like "2D animation", "cel shading", "anime art style", "flat shading", "hand-drawn style", "illustration style". Never generate prompts that would result in 3D renders or realistic imagery.`
  }

  userContent += `\n\nAlso decide for each scene (after the first scene) if it is a continuation of the previous scene where character consistency must be maintained. Return a boolean array "sceneRelationships" where each element corresponds to a scene. The first element (index 0) must be false. Subsequent elements should be true if the scene is a continuation/related to the previous scene (and thus characters/style should be consistent), and false if it is a completely different scene/setting.
  
For "sceneMusicPrompts", generate a music description prompt for each scene that specifies the vibe, intensity, and culture (e.g., "fast-paced traditional Irish folk music with high intensity, energetic fiddle and drums").

For "sceneCharacters", list the key character/person/asset names that appear in each scene as an array of arrays. Use short consistent names (e.g., "hero", "dragon", "princess"). If a character appears in multiple scenes, use the exact same name each time. Example: [["hero", "dragon"], ["princess"], ["hero", "castle"]] means the hero and dragon appear in scene 0, the princess in scene 1, and the hero and castle in scene 2.

Return JSON exactly in this format:
{
  "story": "overall ${isMusicMode ? 'visual story' : 'story'} description",
  "scenes": ["scene1 ${isMusicMode ? 'visual description' : 'narration'}", "scene2 ${isMusicMode ? 'visual description' : 'narration'}", ...],
  "sceneRelationships": [false, true/false, ...],
  "sceneMusicPrompts": ["music prompt 1", "music prompt 2", ...],
  "sceneCharacters": [["char1", ...], ["char2", ...], ...]
} exactly ${sceneCount} scenes, total words ≤ ${MAX_NARRATION_WORDS}.`

  const resp = await withRetry(() => llm.invoke([
    { role: 'system', content: `You are a creative ${isMusicMode ? 'visual scene designer' : 'story writer'} for short ${isMusicMode ? 'visual' : ''} videos. Return ONLY a valid JSON object. No markdown.` },
    { role: 'user', content: userContent },
  ]), { label: 'video.storyNode', baseDelay: 2000, maxDelay: 60000, maxRetries: 10 })

  const text = typeof resp.content === 'string' ? resp.content : JSON.stringify(resp.content)
  let parsed: { story: string; scenes: string[]; sceneRelationships?: boolean[]; sceneMusicPrompts?: string[]; sceneCharacters?: string[][] }
  try {
    parsed = extractJson(text)
  } catch {
    console.error(`[Video:Story] "${category.name}": failed to parse story, raw: ${text}`)
    emit(emitCb, 'error', 'reasoning', category, 'Failed to parse story', { raw: text })
    throw new Error('Failed to parse story')
  }

  // Enforce total word limit across all scene narrations
  let sceneNarrations = parsed.scenes
  const totalWords = sceneNarrations.reduce((sum, s) => sum + s.split(/\s+/).filter(Boolean).length, 0)
  if (totalWords > MAX_NARRATION_WORDS) {
    console.log(`[Video:Story] "${category.name}": total ${totalWords} words exceeds ${MAX_NARRATION_WORDS}, truncating...`)
    emit(emitCb, 'log', 'reasoning', category, `Total ${totalWords} words exceeds ${MAX_NARRATION_WORDS} limit, truncating...`)
    // Truncate proportionally across scenes
    const ratio = MAX_NARRATION_WORDS / totalWords
    sceneNarrations = sceneNarrations.map((s) => {
      const words = s.split(/\s+/).filter(Boolean)
      const keep = Math.max(1, Math.floor(words.length * ratio))
      return words.slice(0, keep).join(' ')
    })
    const newTotal = sceneNarrations.reduce((sum, s) => sum + s.split(/\s+/).filter(Boolean).length, 0)
    console.log(`[Video:Story] "${category.name}": truncated from ${totalWords} to ${newTotal} words`)
    emit(emitCb, 'log', 'reasoning', category, `Truncated to ${newTotal} words`)
  }

  const scenes: Scene[] = sceneNarrations.map((prompt, i) => ({ index: i, prompt, images: [], sourceImages: [] }))
  const sceneRelationships = parsed.sceneRelationships || new Array(sceneCount).fill(false)
  const sceneMusicPrompts = parsed.sceneMusicPrompts || new Array(sceneCount).fill('cinematic background music')
  const sceneCharacterMap = parsed.sceneCharacters || new Array(sceneCount).fill([]).map(() => [])

  const storySlug = sanitize(parsed.story).slice(0, 50) || sanitize(category.name)
  const safeName = sanitize(category.name)
  const folderName = `${storySlug}-${Date.now().toString(36)}`
  const visualDir = publicPath(`video-assets/${safeName}/${folderName}`)
  await ensureDir(visualDir)
  const visualUrlBase = urlPath(`video-assets/${safeName}/${folderName}`)

  console.log(`[Video:Story] "${category.name}": ${scenes.length} scenes, folder=${visualUrlBase}`)
  emit(emitCb, 'log', 'reasoning', category, `Story created: ${parsed.story.slice(0, 80)}...`)
  emit(emitCb, 'log', 'reasoning', category, `${scenes.length} scenes planned`)
  for (const s of scenes) {
    console.log(`   Scene ${s.index + 1}: ${s.prompt.slice(0, 120)}`)
    emit(emitCb, 'log', 'editor', category, `Scene ${s.index + 1}: ${s.prompt.slice(0, 100)}...`, { prompt: s.prompt })
  }
  emit(emitCb, 'log', 'reasoning', category, `Video assets folder: ${visualUrlBase}`, { folder: visualUrlBase })

  return { story: parsed.story, scenes, sceneRelationships, sceneMusicPrompts, sceneCharacterMap, currentSceneIdx: 0, currentImageIdx: 0, visualScriptDir: visualDir, status: 'images' }
}

async function imageGenNode(state: typeof VideoState.State) {
  const { category, scenes, currentSceneIdx, currentImageIdx, visualScriptDir } = state

  // Check for cancellation/pause
  const session = await getSession()
  if (session.status === 'paused') {
    console.log(`[Video:Image] "${category.name}" ⏸️ Paused`)
    emit(emitCb, 'log', 'image', category, 'Video generation paused')
    return { status: 'paused' }
  }
  if (session.status === 'idle') {
    console.log(`[Video:Image] "${category.name}" ⏹️ Cancelled`)
    emit(emitCb, 'log', 'image', category, 'Video generation cancelled')
    return { status: 'completed' }
  }

  const scene = scenes[currentSceneIdx]

  console.log(`[Video:Image] "${category.name}" scene ${currentSceneIdx + 1}: img ${currentImageIdx + 1}/4`)
  emit(emitCb, 'log', 'image', category, `Scene ${currentSceneIdx + 1}: generating image ${currentImageIdx + 1}/4`)

  const basePrompt = `${scene.prompt} -- style consistent with other images in this series`

  // Use previous image as reference for consistent characters across scenes
  let prevImageUrl: string | undefined
  if (currentImageIdx > 0 && scene.sourceImages?.length) {
    // Within same scene — use previous image
    prevImageUrl = scene.sourceImages[currentImageIdx - 1]
  } else if (currentImageIdx === 0 && currentSceneIdx > 0) {
    // First image of a new scene — check for character & scene continuity

    // Priority 1: sceneRelationships for adjacent scene continuity
    const isRelated = state.sceneRelationships?.[currentSceneIdx] ?? false
    if (isRelated) {
      const prevScene = scenes[currentSceneIdx - 1]
      const prevImages = prevScene?.sourceImages
      if (prevImages && prevImages.length > 0) {
        prevImageUrl = prevImages[prevImages.length - 1]
      }
    }

    // Priority 2: cross-scene character consistency
    // If a character from this scene appeared in ANY earlier scene,
    // use the first image from that original scene (character's initial appearance)
    const currentChars = state.sceneCharacterMap?.[currentSceneIdx] ?? []
    if (currentChars.length > 0) {
      for (let j = 0; j < currentSceneIdx; j++) {
        const prevChars = state.sceneCharacterMap?.[j] ?? []
        const matchingChar = currentChars.find(c => prevChars.includes(c))
        if (matchingChar) {
          const matchingScene = scenes[j]
          const matchingImages = matchingScene?.sourceImages
          if (matchingImages && matchingImages.length > 0) {
            prevImageUrl = matchingImages[0]
            break
          }
        }
      }
    }
  }

  // ── Retry: moderation (prompt sanitize) + network/server (exponential backoff) ──
  const MAX_MODERATION_RETRIES = 3
  const MAX_NETWORK_RETRIES = 30
  let currentPrompt = basePrompt
  let originalUrl = ''
  let moderationAttempts = 0

  for (let attempt = 1; attempt <= MAX_NETWORK_RETRIES; attempt++) {
    try {
      const result = await generateImage({ prompt: currentPrompt })
      originalUrl = result[0]?.url || ''
      if (!originalUrl) throw new Error('Image gen returned no URL')
      break
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err))

      if (isContentModerated(error)) {
        moderationAttempts++
        if (moderationAttempts >= MAX_MODERATION_RETRIES) {
          emit(emitCb, 'log', 'image', category,
            `⚠️ Still moderated after ${MAX_MODERATION_RETRIES} retries — using generic fallback prompt`, {})
          const catLower2 = category.name.toLowerCase()
          const is2DFallback = catLower2.includes('anime') || catLower2.includes('2d')
          currentPrompt = `Abstract artistic scene in the style of ${category.name}, cinematic lighting, high detail, no people${is2DFallback ? ', 2D animated style, cel shading, flat colors, hand-drawn illustration' : ''}`
          try {
            const fallback = await generateImage({ prompt: currentPrompt })
            originalUrl = fallback[0]?.url || ''
            if (originalUrl) break
          } catch { /* ignore fallback failure */ }
          emit(emitCb, 'error', 'image', category, `❌ Scene ${currentSceneIdx + 1} img ${currentImageIdx + 1} failed after all retries — skipping`)
          const nextImg = currentImageIdx + 1
          if (nextImg >= 4) return { scenes: [...scenes], currentImageIdx: 0, status: 'clipGen' }
          return { scenes: [...scenes], currentImageIdx: nextImg, status: 'images' }
        }
        const reasonMatch = error.message.match(/"Moderation Reasons":\s*\[(.*?)\]/)
        const reasons = reasonMatch ? reasonMatch[1].replace(/"/g, '') : 'content policy violation'

        emit(emitCb, 'log', 'image', category,
          `⚠️ Scene ${currentSceneIdx + 1} img ${currentImageIdx + 1} moderated (attempt ${moderationAttempts}) — Reason: ${reasons}. Rewriting...`,
          { prompt: currentPrompt, attempt, reasons })
        console.log(`[Video:Moderation] "${category.name}" scene ${currentSceneIdx + 1}: ${reasons} (attempt ${moderationAttempts})`)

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
        console.log(`[Video:Image] "${category.name}" scene ${currentSceneIdx + 1}: ${tag} error (attempt ${attempt}/${MAX_NETWORK_RETRIES}), retrying in ${delay}ms: ${error.message.slice(0, 100)}`)
        emit(emitCb, 'log', 'image', category,
          `${tag} error — retrying in ${Math.round(delay / 1000)}s (attempt ${attempt}/${MAX_NETWORK_RETRIES})...`)
        await new Promise(r => setTimeout(r, delay))
        continue
      }

      throw error
    }
  }
  // ─────────────────────────────────────────────────────────────────────────

  const sceneDir = path.join(visualScriptDir, `scene-${currentSceneIdx}`)
  const localName = `image_${currentImageIdx}`
  const savedPath = await downloadImage(originalUrl, path.join(sceneDir, localName))
  const localFileName = path.basename(savedPath)
  const safeName = sanitize(category.name)
  const localUrl = urlPath(`video-assets/${safeName}/${path.basename(visualScriptDir)}/scene-${currentSceneIdx}/${localFileName}`)

  if (!scene.sourceImages) scene.sourceImages = []
  scene.sourceImages.push(originalUrl)
  scenes[currentSceneIdx].images.push(localUrl)
  console.log(`   └─ Saved: ${localUrl}`)

  let imageBuffer: Buffer | undefined
  let mimeType: string | undefined
  try {
    imageBuffer = await fs.readFile(savedPath)
    const ext = path.extname(savedPath).toLowerCase()
    const mimeMap: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }
    mimeType = mimeMap[ext] || 'image/jpeg'
  } catch (fsErr) {
    console.error(`[Video:Image] Failed to read image for buffer: ${fsErr}`)
  }

  try {
    await saveImage({
      categoryId: category.id,
      categoryName: category.name,
      url: localUrl,
      prompt: currentPrompt,
      imageBuffer,
      mimeType,
    })
  } catch (dbErr) {
    console.error(`[Video:Image] Failed to save image to DB: ${dbErr}`)
  }
  emit(emitCb, 'progress', 'image', category, `Scene ${currentSceneIdx + 1} image ${currentImageIdx + 1}/4 done`, { imageUrl: localUrl, prompt: currentPrompt })

  const nextImg = currentImageIdx + 1
  if (nextImg >= 4) {
    console.log(`[Video:Image] "${category.name}" scene ${currentSceneIdx + 1}: images done, generating clip next`)
    return { scenes: [...scenes], currentImageIdx: 0, status: 'clipGen' }
  }
  return { scenes: [...scenes], currentImageIdx: nextImg, status: 'images' }
}

async function clipGenNode(state: typeof VideoState.State) {
  const { category, scenes, currentSceneIdx, visualScriptDir } = state

  // Check for cancellation/pause
  const session = await getSession()
  if (session.status === 'paused') {
    console.log(`[Video:Clip] "${category.name}" ⏸️ Paused`)
    emit(emitCb, 'log', 'video', category, 'Video generation paused')
    return { status: 'paused' }
  }
  if (session.status === 'idle') {
    console.log(`[Video:Clip] "${category.name}" ⏹️ Cancelled`)
    emit(emitCb, 'log', 'video', category, 'Video generation cancelled')
    return { status: 'completed' }
  }

  const scene = scenes[currentSceneIdx]
  if (!scene || (scene.sourceImages?.length ?? 0) < 4) {
    console.log(`[Video:Clip] "${category.name}": scene ${currentSceneIdx + 1} not ready, skipping`)
    return { status: 'images' }
  }

  console.log(`[Video:Clip] "${category.name}" scene ${currentSceneIdx + 1}: generating clip...`)
  emit(emitCb, 'log', 'video', category, `Generating video clip for scene ${currentSceneIdx + 1}...`)

  const CLIP_DURATION = 10
  const body: Record<string, unknown> = {
    model: VIDEO_MODEL,
    prompt: scene.prompt,
    duration: CLIP_DURATION,
    num_frames: CLIP_DURATION * 24,
    resolution: '720p',
    aspect_ratio: '16:9',
    generate_audio: false,
  }

  if (scene.sourceImages && scene.sourceImages.length > 0) {
    body.frame_images = scene.sourceImages
      .filter((url: string) => url.startsWith('http'))
      .map((url: string, idx: number, arr: string[]) => ({
        type: 'image_url',
        image_url: { url },
        frame_type: idx === 0 ? 'first_frame' : idx === arr.length - 1 ? 'last_frame' : `${(idx / (arr.length - 1)).toFixed(2)}`,
      }))
  }

  const { pollingUrl, videoUrl } = await withRetry(async () => {
    const res = await fetch(`${VIDEO_API_BASE_URL}/videos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${LLM_API_KEY}` },
      body: JSON.stringify(body),
    })

    if (!res.ok) {
      const errText = await res.text()
      throw new Error(`Clip gen error (${res.status}): ${errText}`)
    }

    const job = await res.json()
    const pUrl: string = job.polling_url || ''
    if (!pUrl) {
      throw new Error(`No polling_url in video job response: ${JSON.stringify(job).slice(0, 300)}`)
    }

    console.log(`[Video:Clip] "${category.name}": job submitted, polling ${pUrl.slice(0, 80)}...`)
    emit(emitCb, 'log', 'video', category, 'Video job submitted, waiting for completion...')

    const pollStart = Date.now()
    const pollTimeout = 300_000
    let lastError = ''

    while (Date.now() - pollStart < pollTimeout) {
      await new Promise(r => setTimeout(r, 5000))
      try {
        const pollRes = await fetch(pUrl, { headers: { Authorization: `Bearer ${LLM_API_KEY}` } })
        if (!pollRes.ok) {
          const errText = await pollRes.text()
          lastError = `Poll error (${pollRes.status}): ${errText}`
          console.error(`[Video:Clip] "${category.name}" poll error (${pollRes.status}): ${errText}`)
          if (pollRes.status >= 500 || pollRes.status === 429) continue
          throw new Error(lastError)
        }
        const statusData = await pollRes.json()

        if (statusData.status === 'completed') {
          const vUrl = (statusData.unsigned_urls?.[0] || statusData.output?.url || '')
          if (!vUrl) {
            lastError = 'Video completed but no URL in response'
            console.error(`[Video:Clip] "${category.name}": ${lastError}`, JSON.stringify(statusData).slice(0, 300))
            continue
          }
          return { pollingUrl: pUrl, videoUrl: vUrl }
        }

        if (statusData.status === 'failed') {
          const errMsg = statusData.error || 'Unknown failure'
          throw new Error(`Video job failed: ${errMsg}`)
        }

        console.log(`[Video:Clip] "${category.name}": status=${statusData.status}, elapsed=${((Date.now() - pollStart) / 1000).toFixed(0)}s`)
      } catch (pollErr) {
        if (!(pollErr instanceof Error) || pollErr.message.startsWith('Video job failed')) throw pollErr
        lastError = pollErr instanceof Error ? pollErr.message : String(pollErr)
        console.error(`[Video:Clip] "${category.name}" poll exception: ${lastError}`)
      }
    }

    throw new Error(lastError || 'Video polling timed out')
  }, { label: 'video.clipGen', baseDelay: 5000, maxDelay: 120000, maxRetries: 10 })

  scene.clipUrl = videoUrl
  console.log(`[Video:Clip] "${category.name}" scene ${currentSceneIdx + 1}: clip ready ${videoUrl.slice(0, 80)}...`)
  emit(emitCb, 'progress', 'video', category, `Scene ${currentSceneIdx + 1} clip done`, { videoUrl })

  const nextScene = currentSceneIdx + 1
  const allDone = nextScene >= scenes.length
  console.log(`[Video:Clip] "${category.name}": nextScene=${nextScene}, allDone=${allDone}`)

  const nextStatus = allDone
    ? (state.audioMode === 'music' ? 'music' : 'tts')
    : 'images'
  return { scenes: [...scenes], currentSceneIdx: nextScene, status: nextStatus }
}

async function ttsNode(state: typeof VideoState.State) {
  const { category, scenes, videoLength } = state

  // Check for cancellation/pause
  const session = await getSession()
  if (session.status === 'paused') {
    console.log(`[Video:TTS] "${category.name}" ⏸️ Paused`)
    emit(emitCb, 'log', 'tts', category, 'Video generation paused')
    return { status: 'paused' }
  }
  if (session.status === 'idle') {
    console.log(`[Video:TTS] "${category.name}" ⏹️ Cancelled`)
    emit(emitCb, 'log', 'tts', category, 'Video generation cancelled')
    return { status: 'completed' }
  }

  emit(emitCb, 'log', 'tts', category, `Generating audio narration for ${scenes.length} scene(s) via Sarvam TTS...`)

  const updatedScenes = [...scenes]
  const audioUrls: string[] = []

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i]
    const narrationText = scene.prompt

    console.log(`[Video:TTS] "${category.name}" scene ${i + 1}: generating audio (${narrationText.length} chars)`)
    emit(emitCb, 'log', 'tts', category, `Scene ${i + 1}/${scenes.length}: generating narration...`)

    const { audioUrl, duration } = await withRetry(() => textToSpeech(narrationText, { tempo: videoLength > 30 ? 1.2 : 1.0 }), { label: 'video.ttsNode', baseDelay: 3000, maxDelay: 60000, maxRetries: 10 })

    updatedScenes[i] = { ...scene, audioUrl }
    audioUrls.push(audioUrl)
    console.log(`[Video:TTS] "${category.name}" scene ${i + 1}: audio ready, duration=${duration}s, url=${audioUrl.slice(0, 80)}...`)
    emit(emitCb, 'progress', 'tts', category, `Scene ${i + 1} audio: ${duration}s`, { audioUrl, sceneIndex: i })
  }

  const cat = await getCategory(category.id)
  if (cat) {
    await updateCategory(category.id, { videoCount: cat.videoCount + 1 })
    console.log(`[Video:TTS] "${category.name}": videoCount updated to ${cat.videoCount + 1}`)
  }

  return { scenes: updatedScenes, audioUrls, finalVideoUrl: audioUrls[0] || '', status: 'stitch' }
}

async function musicNode(state: typeof VideoState.State) {
  const { category, scenes, sceneMusicPrompts } = state

  // Check for cancellation/pause
  const session = await getSession()
  if (session.status === 'paused') {
    console.log(`[Video:Music] "${category.name}" ⏸️ Paused`)
    emit(emitCb, 'log', 'tts', category, 'Video generation paused')
    return { status: 'paused' }
  }
  if (session.status === 'idle') {
    console.log(`[Video:Music] "${category.name}" ⏹️ Cancelled`)
    emit(emitCb, 'log', 'tts', category, 'Video generation cancelled')
    return { status: 'completed' }
  }

  emit(emitCb, 'log', 'tts', category, `Generating background music for ${scenes.length} scene(s) via Lyria 3...`)

  const updatedScenes = [...scenes]
  const audioUrls: string[] = []

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i]
    const musicPrompt = sceneMusicPrompts[i] || 'cinematic background music'

    console.log(`[Video:Music] "${category.name}" scene ${i + 1}: generating music (prompt: ${musicPrompt})`)
    emit(emitCb, 'log', 'tts', category, `Scene ${i + 1}/${scenes.length}: generating music...`)

    const { musicUrl } = await generateMusic(musicPrompt, 10) // 10s clip per scene

    updatedScenes[i] = { ...scene, musicUrl, audioUrl: musicUrl } // Set both musicUrl and audioUrl for compatibility
    audioUrls.push(musicUrl)
    console.log(`[Video:Music] "${category.name}" scene ${i + 1}: music ready, url=${musicUrl.slice(0, 80)}...`)
    emit(emitCb, 'progress', 'tts', category, `Scene ${i + 1} music: ready`, { audioUrl: musicUrl, sceneIndex: i })
  }

  const cat = await getCategory(category.id)
  if (cat) {
    await updateCategory(category.id, { videoCount: cat.videoCount + 1 })
    console.log(`[Video:Music] "${category.name}": videoCount updated to ${cat.videoCount + 1}`)
  }

  return { scenes: updatedScenes, audioUrls, finalVideoUrl: audioUrls[0] || '', status: 'stitch' }
}

async function editorNode(state: typeof VideoState.State) {
  const { category, scenes, audioUrls, finalVideoUrl } = state
  const story = state.story

  // Check for cancellation/pause
  const session = await getSession()
  if (session.status === 'paused') {
    console.log(`[Video:Editor] "${category.name}" ⏸️ Paused`)
    emit(emitCb, 'log', 'editor', category, 'Video generation paused')
    return { status: 'paused' }
  }
  if (session.status === 'idle') {
    console.log(`[Video:Editor] "${category.name}" ⏹️ Cancelled`)
    emit(emitCb, 'log', 'editor', category, 'Video generation cancelled')
    return { status: 'completed' }
  }

  console.log(`[Video:Editor] "${category.name}": stitching ${scenes.length} scene(s)`)
  emit(emitCb, 'log', 'editor', category, 'Editor: saving all scene clips to DB for browser stitching...')

  const clipUrls = scenes.map(s => s.clipUrl || '').filter(Boolean)
  // Use first clip as the 'primary' url for backward compat; browser will stitch all clips
  const outputUrl = clipUrls[0] || finalVideoUrl || ''

  emit(emitCb, 'log', 'editor', category, `Clips: ${clipUrls.length}, Audio: ${audioUrls.length > 0 ? 'yes' : 'no'}`)

  await saveVideo({
    categoryId: category.id, categoryName: category.name,
    url: outputUrl, story, scenes, duration: state.videoLength,
  })
  console.log(`[Video:Editor] "${category.name}": saved to DB. ${clipUrls.length} clip(s), url=${outputUrl.slice(0, 80)}...`)

  // Emit video URL for SSE so page refreshes
  emit(emitCb, 'progress', 'editor', category, `Video saved: ${clipUrls.length} clips ready for browser compose`, { videoUrl: outputUrl })
  emit(emitCb, 'complete', 'editor', category, `Video ready (${scenes.length} scene(s), ${clipUrls.length} clips)`)

  return { finalVideoUrl: outputUrl, status: 'completed' }
}

function videoRouter(state: typeof VideoState.State): string {
  if (state.status === 'completed' || state.status === 'error' || state.status === 'paused') return 'done'
  if (state.status === 'images') {
    if (state.currentSceneIdx < state.scenes.length && state.currentImageIdx < 4) return 'imageGen'
    return 'clipGen'
  }
  if (state.status === 'clipGen') return 'clipGen'
  if (state.status === 'tts') return 'tts'
  if (state.status === 'music') return 'music'
  if (state.status === 'stitch') return 'editor'
  return 'done'
}

let emitCb: EventCallback = () => {}

const videoApp = new StateGraph(VideoState)
  .addNode('counting', countingNode)
  .addNode('storyGen', storyNode)
  .addNode('imageGen', imageGenNode)
  .addNode('clipGen', clipGenNode)
  .addNode('tts', ttsNode)
  .addNode('music', musicNode)
  .addNode('editor', editorNode)
  .addEdge(START, 'counting')
  .addConditionalEdges('counting', (s) => s.status === 'completed' ? 'done' : 'storyGen', { storyGen: 'storyGen', done: END })
  .addEdge('storyGen', 'imageGen')
  .addConditionalEdges('imageGen', videoRouter, { imageGen: 'imageGen', clipGen: 'clipGen', tts: 'tts', music: 'music', stitch: 'editor', done: END })
  .addConditionalEdges('clipGen', videoRouter, { clipGen: 'clipGen', imageGen: 'imageGen', tts: 'tts', music: 'music', stitch: 'editor', done: END })
  .addEdge('tts', 'editor')
  .addEdge('music', 'editor')
  .addConditionalEdges('editor', () => 'counting', { counting: 'counting', done: END })
  .compile()

export async function processVideoCategory(
  category: Category,
  maxLimit: number,
  videoLength: number,
  audioMode: 'dialogue' | 'music',
  onEvent: EventCallback,
): Promise<void> {
  emitCb = onEvent
  console.log(`[Video] 🎬 Starting "${category.name}": limit=${maxLimit}, duration=${videoLength}s, audioMode=${audioMode}`)
  await updateCategory(category.id, { videoStatus: 'generating', error: undefined })

  try {
    const result = await videoApp.invoke({
      category, maxLimit, videoLength, audioMode,
      story: '', scenes: [], sceneRelationships: [], sceneMusicPrompts: [], sceneCharacterMap: [],
      currentSceneIdx: 0, currentImageIdx: 0,
      clipUrls: [], audioUrls: [], finalVideoUrl: '', visualScriptDir: '',
      status: 'counting', error: '',
    }, { recursionLimit: 10000 })

    if (result.status === 'paused') {
      console.log(`[Video] ⏸️ "${category.name}" paused.`)
      return
    }

    if (result.status === 'completed' && (await getSession()).status === 'idle') {
      console.log(`[Video] ⏹️ "${category.name}" cancelled.`)
      await updateCategory(category.id, { videoStatus: 'pending' })
      return
    }

    const final = await getCategory(category.id)
    console.log(`[Video] ✅ "${category.name}" done. Total: ${final?.videoCount ?? 0}`)
    await updateCategory(category.id, { videoStatus: 'completed' })
    emit(emitCb, 'complete', 'editor', category, 'Video generation complete')
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    console.error(`[Video] ❌ "${category.name}" error: ${msg}`)
    if (err instanceof Error && err.stack) console.error(err.stack)
    await updateCategory(category.id, { videoStatus: 'error', error: msg })
    emit(emitCb, 'error', 'editor', category, msg)
  }
}

