import { getImages } from '@/app/lib/store'

export async function GET() {
  const images = await getImages()
  return Response.json({ images })
}
