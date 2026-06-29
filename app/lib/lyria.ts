import { ensureDir, publicPath, urlPath } from './fs-utils'
import { withRetry } from './retry'
import fs from 'fs/promises'
import path from 'path'

const BASE_URL = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1'
const API_KEY = process.env.OPENROUTER_API_KEY || ''

export async function generateMusic(prompt: string, durationSeconds: number): Promise<{ musicUrl: string }> {
  console.log(`[Lyria] Generating music with prompt: "${prompt}" for ${durationSeconds} seconds`)
  
  const { musicUrl } = await withRetry(async () => {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: 'google/lyria-3-clip-preview',
        modalities: ['audio'],
        stream: true,
        messages: [
          {
            role: 'user',
            content: `Generate a music clip matching this style/mood: ${prompt}. Duration is ${durationSeconds} seconds.`,
          },
        ],
      }),
    })

    if (!res.ok) {
      const errBody = await res.text()
      throw new Error(`Lyria API error (${res.status}): ${errBody}`)
    }

    if (!res.body) {
      throw new Error('Lyria response has no body stream')
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let bufferStr = ''
    const audioChunks: string[] = []

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bufferStr += decoder.decode(value, { stream: true })
      const lines = bufferStr.split('\n')
      bufferStr = lines.pop() || ''
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        const payload = line.slice(6).trim()
        if (payload === '[DONE]') break
        try {
          const parsed = JSON.parse(payload)
          const delta = parsed.choices?.[0]?.delta
          if (delta?.audio?.data) {
            audioChunks.push(delta.audio.data)
          }
          if (delta?.audio?.url) {
            const downloadRes = await fetch(delta.audio.url)
            if (downloadRes.ok) {
              audioChunks.push(Buffer.from(await downloadRes.arrayBuffer()).toString('base64'))
            }
          }
        } catch { /* skip parse errors */ }
      }
    }

    if (audioChunks.length === 0) {
      console.error('[Lyria] No audio chunks received from stream')
      throw new Error('No audio/music returned in Lyria response')
    }

    const combinedBase64 = audioChunks.join('')
    const buffer = Buffer.from(combinedBase64, 'base64')

    if (buffer.length === 0) {
      throw new Error('Decoded audio buffer is empty')
    }

    const audioDir = publicPath('audio')
    await ensureDir(audioDir)
    const filename = `music_lyria_${Date.now()}_${Math.random().toString(36).slice(2)}.mp3`
    const filePath = path.join(audioDir, filename)
    await fs.writeFile(filePath, buffer)

    const musicUrl = urlPath(`audio/${filename}`)
    console.log(`[Lyria] ✓ Saved music to: ${musicUrl} (${(buffer.byteLength / 1024).toFixed(0)} KB)`)
    
    return { musicUrl }
  }, { label: 'LyriaMusic', baseDelay: 3000, maxDelay: 60000, maxRetries: 10 })

  return { musicUrl }
}
