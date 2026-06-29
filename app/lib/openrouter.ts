import { withRetry } from './retry'

const BASE_URL = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1'
const API_KEY = process.env.OPENROUTER_API_KEY || ''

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
    const res = await fetch(`${BASE_URL}/chat/completions`, {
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
      throw new Error(`OpenRouter API error (${res.status}): ${errBody}`)
    }

    const data = await res.json()
    return data.choices[0].message.content as string
  }, { label: 'chatCompletion', baseDelay: 2000, maxDelay: 60000, maxRetries: 10 })
}

interface ImageGenerationOptions {
  model: string
  prompt: string
  imageUrl?: string
}

export async function generateImage(opts: ImageGenerationOptions) {
  return withRetry(async () => {
    let messages

    if (opts.imageUrl) {
      messages = [{
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: opts.imageUrl } },
          { type: 'text', text: opts.prompt },
        ],
      }]
    } else {
      messages = [{ role: 'user', content: opts.prompt }]
    }

    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: opts.model,
        modalities: ['image'],
        messages,
      }),
    })

    if (!res.ok) {
      const errBody = await res.text()
      throw new Error(`Image generation API error (${res.status}): ${errBody}`)
    }

    const data = await res.json()

    // OpenRouter may return error on 200 when provider fails
    if (data.error) {
      throw new Error(`Image generation provider error (${data.error.code || 500}): ${data.error.message || 'Unknown'}`)
    }

    const message = data.choices?.[0]?.message

    // OpenRouter returns images in message.images array
    const images = message?.images
    if (images?.length) {
      return images.map((img: { url?: string; image_url?: { url: string } }) => ({ url: img.url || img.image_url?.url }))
    }

    // fallback: content blocks
    const content = message?.content
    if (Array.isArray(content)) {
      const block = content.find((c: { type: string }) => c.type === 'image_url')
      if (block?.image_url?.url) return [{ url: block.image_url.url }]
    }

    if (typeof content === 'string' && content) {
      if (content.startsWith('data:')) return [{ url: content }]
      return [{ url: content }]
    }

    if (data.data?.[0]?.url) return [{ url: data.data[0].url }]

    console.error('[generateImage] unexpected response:', JSON.stringify(data).slice(0, 1000))
    throw new Error(`No image URL in response. Response keys: ${Object.keys(data).join(', ')}`)
  }, { label: 'generateImage', baseDelay: 3000, maxDelay: 90000, maxRetries: 10 })
}

export async function generateVideo(prompt: string) {
  return withRetry(async () => {
    const model = process.env.VIDEO_MODEL || 'bytedance/seedance-1.5-pro'
    const res = await fetch(`${BASE_URL}/video/generations`, {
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
