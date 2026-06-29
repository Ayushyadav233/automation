import { ensureDir, publicPath, urlPath } from './fs-utils'
import { withRetry } from './retry'
import fs from 'fs/promises'
import path from 'path'

const SARVAM_API_KEY = process.env.SARVAM_API_KEY || ''
const SARVAM_BASE = 'https://api.sarvam.ai'

// ── Permanent default voices ─────────────────────────────────────────────────
// Female: anushka  |  Male: rahul
// Full valid speaker list (bulbul:v2):
//   Female → anushka, manisha, vidya, arya, priya, neha, pooja, simran,
//             kavya, ishita, shreya, tanya, shruti, suhani, kavitha, rupali, roopa
//   Male   → abhilash, karun, hitesh, aditya, rahul, rohan, amit, dev,
//             ratan, varun, manan, sumit, kabir, aayan, shubh, ashutosh,
//             advait, anand, tarun, sunny, mani, gokul, vijay, mohit, rehan, soham
// ─────────────────────────────────────────────────────────────────────────────
export const DEFAULT_FEMALE_VOICE = 'anushka'
export const DEFAULT_MALE_VOICE   = 'rahul'

export async function textToSpeech(text: string, options?: {
  speaker?: string
  gender?: 'male' | 'female'
  pitch?: number
  tempo?: number
}): Promise<{ audioUrl: string; duration: number }> {
  const speaker = options?.speaker
    || (options?.gender === 'male' ? DEFAULT_MALE_VOICE : DEFAULT_FEMALE_VOICE)

  console.log(`[TTS] Speaker: ${speaker} | Chars: ${text.length}`)

  const { audioUrl, duration } = await withRetry(async () => {
    const res = await fetch(`${SARVAM_BASE}/text-to-speech`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': SARVAM_API_KEY,
      },
      body: JSON.stringify({
        inputs: [text],
        target_language_code: 'en-IN',
        speaker,
        pitch: options?.pitch ?? 0,
        pace: options?.tempo ?? 1.0,
        loudness: 1.0,
        speech_sample_rate: 44100,
        enable_preprocessing: true,
        model: 'bulbul:v2',
      }),
    })

    if (!res.ok) {
      const errBody = await res.text()
      throw new Error(`Sarvam TTS error (${res.status}): ${errBody}`)
    }

    const data = await res.json()

    const base64Audio: string | undefined = data.audios?.[0]

    if (!base64Audio) {
      const legacyUrl = data.audio_url || data.audioUrl || ''
      if (!legacyUrl) throw new Error(`Sarvam TTS returned no audio data: ${JSON.stringify(data).slice(0, 200)}`)
      return { audioUrl: legacyUrl, duration: data.duration || 0 }
    }

    const audioDir = publicPath('audio')
    await ensureDir(audioDir)
    const filename = `tts_${speaker}_${Date.now()}_${Math.random().toString(36).slice(2)}.wav`
    const filePath = path.join(audioDir, filename)
    const buffer = Buffer.from(base64Audio, 'base64')
    await fs.writeFile(filePath, buffer)

    const audioUrl = urlPath(`audio/${filename}`)
    console.log(`[TTS] ✓ Saved: ${audioUrl} (${(buffer.byteLength / 1024).toFixed(0)} KB)`)

    const duration = Math.round(buffer.byteLength / 88200)

    return { audioUrl, duration }
  }, { label: 'TTS', baseDelay: 3000, maxDelay: 60000, maxRetries: 10 })

  return { audioUrl, duration }
}
