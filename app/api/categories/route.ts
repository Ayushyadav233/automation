import { NextRequest } from 'next/server'
import { getCategories, createCategories, deleteAllCategories, getSession } from '@/app/lib/store'
import { CategoryUpload } from '@/app/lib/types'
import * as XLSX from 'xlsx'

export async function GET() {
  const [categories, session] = await Promise.all([getCategories(), getSession()])
  return Response.json({ categories, session })
}

export async function POST(request: NextRequest) {
  const contentType = request.headers.get('content-type') || ''

  let uploaded: CategoryUpload[] = []

  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData()
    const file = formData.get('file') as File | null

    if (!file) {
      return Response.json({ error: 'No file provided' }, { status: 400 })
    }

    const fileName = file.name.toLowerCase()

    if (fileName.endsWith('.json')) {
      const text = await file.text()
      const raw = JSON.parse(text)
      uploaded = Array.isArray(raw) ? raw : [raw]
    } else if (fileName.endsWith('.csv')) {
      const text = await file.text()
      const lines = text.split('\n').filter(Boolean)
      const headers = lines[0].split(',').map(h => h.trim().toLowerCase())
      const nameIdx = headers.indexOf('name')
      const descIdx = headers.indexOf('description')

      if (nameIdx === -1 || descIdx === -1) {
        return Response.json({ error: 'CSV must have "name" and "description" columns' }, { status: 400 })
      }

      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map(c => c.trim())
        uploaded.push({ name: cols[nameIdx], description: cols[descIdx] })
      }
    } else if (fileName.endsWith('.xlsx')) {
      const buffer = await file.arrayBuffer()
      const workbook = XLSX.read(buffer, { type: 'array' })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json<Record<string, string>>(sheet)
      const nameKey = Object.keys(rows[0] || {}).find(k => k.toLowerCase() === 'name')
      const descKey = Object.keys(rows[0] || {}).find(k => k.toLowerCase() === 'description')

      if (!nameKey || !descKey) {
        return Response.json({ error: 'Excel must have "name" and "description" columns' }, { status: 400 })
      }

      for (const row of rows) {
        if (row[nameKey] && row[descKey]) {
          uploaded.push({ name: row[nameKey], description: row[descKey] })
        }
      }
    } else {
      return Response.json({ error: 'Unsupported file format. Use .csv, .xlsx or .json' }, { status: 400 })
    }
  } else {
    const body = await request.json()
    if (Array.isArray(body)) {
      uploaded = body
    } else if (body.name) {
      uploaded = [body]
    } else {
      return Response.json({ error: 'Invalid format. Send array or object with name/description' }, { status: 400 })
    }
  }

  for (const item of uploaded) {
    if (!item.name || !item.description) {
      return Response.json({ error: 'Each item must have "name" and "description"' }, { status: 400 })
    }
  }

  await createCategories(uploaded)

  const [categories, session] = await Promise.all([getCategories(), getSession()])
  return Response.json({ categories, session }, { status: 201 })
}

export async function PUT(request: NextRequest) {
  const body = await request.json()
  const { session: sessionUpdates } = body

  if (sessionUpdates) {
    const updated = await (await import('@/app/lib/store')).updateSession(sessionUpdates)
    return Response.json({ session: updated })
  }

  const session = await getSession()
  return Response.json({ session })
}

export async function DELETE() {
  await deleteAllCategories()
  const [categories, session] = await Promise.all([getCategories(), getSession()])
  return Response.json({ categories, session })
}
