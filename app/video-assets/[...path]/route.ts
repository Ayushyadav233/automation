import { NextRequest } from 'next/server'
import fs from 'fs/promises'
import path from 'path'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path: pathSegments } = await params

  // Security: validate each segment to prevent path traversal
  for (const segment of pathSegments) {
    if (!/^[a-zA-Z0-9_-]+(\.[a-zA-Z0-9]+)?$/.test(segment)) {
      return new Response('Invalid path segment', { status: 400 })
    }
  }

  const filePath = path.join(process.cwd(), 'public', 'video-assets', ...pathSegments)

  try {
    const data = await fs.readFile(filePath)
    
    // Determine content type based on file extension
    let contentType = 'application/octet-stream'
    const ext = path.extname(filePath).toLowerCase()
    if (ext === '.mp4') {
      contentType = 'video/mp4'
    } else if (ext === '.webm') {
      contentType = 'video/webm'
    } else if (ext === '.jpg' || ext === '.jpeg') {
      contentType = 'image/jpeg'
    } else if (ext === '.png') {
      contentType = 'image/png'
    } else if (ext === '.webp') {
      contentType = 'image/webp'
    } else if (ext === '.mp3') {
      contentType = 'audio/mpeg'
    } else if (ext === '.wav') {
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
