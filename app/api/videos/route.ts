import { NextRequest } from 'next/server'
import { getVideos, updateVideoUrl } from '@/app/lib/store'
import { ensureDir, publicPath, urlPath } from '@/app/lib/fs-utils'
import fs from 'fs/promises'
import path from 'path'

export async function GET() {
  const videos = await getVideos()
  return Response.json({ videos })
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData()
    const file = formData.get('file') as File | null
    const videoId = formData.get('videoId') as string | null

    if (!file || !videoId) {
      return new Response('Missing file or videoId', { status: 400 })
    }

    // Convert file to Buffer
    const buffer = Buffer.from(await file.arrayBuffer())

    // Define saving directory structure: public/video-assets/composed
    const folder = publicPath('video-assets/composed')
    await ensureDir(folder)

    const filename = `composed_${videoId}_${Date.now()}.webm`
    const filePath = path.join(folder, filename)
    await fs.writeFile(filePath, buffer)

    const localUrl = urlPath(`video-assets/composed/${filename}`)

    // Update the database URL
    const success = await updateVideoUrl(videoId, localUrl)
    if (!success) {
      return new Response('Failed to update video record in database', { status: 404 })
    }

    return Response.json({ success: true, url: localUrl })
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return Response.json({ error: msg }, { status: 500 })
  }
}
