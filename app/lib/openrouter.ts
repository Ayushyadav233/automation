import { withRetry } from './retry'

const BASE_URL = process.env.HUGGINGFACE_API_BASE || ''
const VIDEO_BASE_URL = process.env.HUGGINGFACE_VIDEO_API_BASE || process.env.HUGGINGFACE_API_BASE || ''
const API_KEY = process.env.HUGGINGFACE_API_KEY || ''

interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

interface ChatCompletionOptions {
  model: string
  messages: ChatMessage[]
  temperature?: number
  max_tokens?: number
}

export async function chatCompletion(opts: ChatCompletionOptions) {
  return withRetry(async () => {
    const res = await fetch(`${BASE_URL}/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: opts.model,
        messages: opts.messages,
        temperature: opts.temperature ?? 0.7,
        max_tokens: opts.max_tokens ?? 1000,
      }),
    })

    if (!res.ok) {
      const errBody = await res.text()
      throw new Error(`Chat API error (${res.status}): ${errBody}`)
    }

    const data = await res.json()
    return data.choices[0].message.content as string
  }, { label: 'chatCompletion', baseDelay: 2000, maxDelay: 60000, maxRetries: 10 })
}

interface ImageGenerationOptions {
  model?: string
  prompt: string
  width?: number
  height?: number
  steps?: number
}

export async function generateImage(opts: ImageGenerationOptions) {
  return withRetry(async () => {
    const res = await fetch(`${BASE_URL}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: opts.prompt,
        width: opts.width ?? 1024,
        height: opts.height ?? 1024,
        steps: opts.steps ?? 30,
      }),
    })

    if (!res.ok) {
      const errBody = await res.text()
      throw new Error(`Image generation API error (${res.status}): ${errBody}`)
    }

    const data = await res.json()

    if (!data.success) {
      throw new Error(`Image generation failed: ${JSON.stringify(data)}`)
    }

    const imageUrl = data.image_url
    if (!imageUrl) {
      throw new Error(`No image_url in response. Response: ${JSON.stringify(data).slice(0, 500)}`)
    }

    return [{ url: imageUrl }]
  }, { label: 'generateImage', baseDelay: 3000, maxDelay: 90000, maxRetries: 10 })
}

export async function generateVideo(prompt: string) {
  return withRetry(async () => {
    const model = process.env.VIDEO_MODEL || 'bytedance/seedance-1.5-pro'
    const res = await fetch(`${VIDEO_BASE_URL}/video/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model,
        prompt,
      }),
    })

    if (!res.ok) {
      const errBody = await res.text()
      throw new Error(`Video generation API error (${res.status}): ${errBody}`)
    }

    const data = await res.json()
    return data.data as Array<{ url: string }>
  }, { label: 'generateVideo', baseDelay: 3000, maxDelay: 90000, maxRetries: 10 })
}
