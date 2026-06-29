import { NextRequest } from 'next/server'
import fs from 'fs/promises'
import path from 'path'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  const { filename } = await params

  // Security: only allow alphanumeric, underscores, hyphens, and a single dot.
  // Example filenames: music_lyria_1782371773787_s8wa6ewx6q.mp3, tts_anushka_1782291520319_i0apdboao1h.wav
  if (!/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(filename)) {
    return new Response('Invalid filename', { status: 400 })
  }

  const filePath = path.join(process.cwd(), 'public', 'audio', filename)

  try {
    const data = await fs.readFile(filePath)
    
    // Determine content type
    let contentType = 'application/octet-stream'
    if (filename.endsWith('.mp3')) {
      contentType = 'audio/mpeg'
    } else if (filename.endsWith('.wav')) {
      contentType = 'audio/wav'
    }

    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': data.length.toString(),
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
  } catch (error) {
    return new Response('File not found', { status: 404 })
  }
}
