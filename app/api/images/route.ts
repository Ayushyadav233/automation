import { getImages } from '@/app/lib/store'
import { NextRequest } from 'next/server'

export async function GET(request: NextRequest) {
  const images = await getImages()

  const proto = request.headers.get('x-forwarded-proto') || 'http'
  const host = request.headers.get('host') || 'localhost:3000'
  const baseUrl = `${proto}://${host}`

  const imagesWithFullUrl = images.map((img) => ({
    ...img,
    fullUrl: img.url.startsWith('http') ? img.url : `${baseUrl}${img.url}`,
  }))

  return Response.json({ images: imagesWithFullUrl })
}
