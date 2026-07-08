import { NextRequest } from 'next/server'
import { getImageBinary } from '@/app/lib/store'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    if (!id) {
      return new Response('Missing image ID', { status: 400 })
    }

    const image = await getImageBinary(id)
    if (!image) {
      return new Response('Image not found or no data stored', { status: 404 })
    }

    return new Response(new Uint8Array(image.data), {
      headers: {
        'Content-Type': image.mimeType,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return new Response(msg, { status: 500 })
  }
}
