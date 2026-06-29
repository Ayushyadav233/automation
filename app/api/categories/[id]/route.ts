import { NextRequest } from 'next/server'
import { getCategory, updateCategory, deleteCategory } from '@/app/lib/store'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const category = await getCategory(id)
  if (!category) return Response.json({ error: 'Not found' }, { status: 404 })
  return Response.json({ category })
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const body = await request.json()
  const updated = await updateCategory(id, body)
  if (!updated) return Response.json({ error: 'Not found' }, { status: 404 })
  return Response.json({ category: updated })
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const deleted = await deleteCategory(id)
  if (!deleted) return Response.json({ error: 'Not found' }, { status: 404 })
  return Response.json({ success: true })
}
