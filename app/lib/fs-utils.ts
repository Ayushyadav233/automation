import fs from 'fs/promises'
import path from 'path'
import { createWriteStream } from 'fs'
import { Readable } from 'stream'
import { finished } from 'stream/promises'
import { withRetry } from './retry'

export function sanitize(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').toLowerCase().slice(0, 60)
}

export async function ensureDir(dirPath: string): Promise<void> {
  await fs.mkdir(dirPath, { recursive: true })
}

export async function downloadImage(url: string, destPath: string): Promise<string> {
  await ensureDir(path.dirname(destPath))

  if (url.startsWith('data:')) {
    const matches = url.match(/^data:image\/(\w+);base64,(.+)$/)
    if (!matches) throw new Error(`Unsupported data URL format: ${url.slice(0, 50)}...`)
    const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1]
    const filePath = destPath.endsWith(`.${ext}`) ? destPath : `${destPath}.${ext}`
    const buffer = Buffer.from(matches[2], 'base64')
    await fs.writeFile(filePath, buffer)
    return filePath
  }

  const resp = await withRetry(async () => {
    const r = await fetch(url)
    if (!r.ok || !r.body) throw new Error(`Failed to fetch image: ${r.status}`)
    return r
  }, { label: 'downloadImage', baseDelay: 3000, maxDelay: 60000, maxRetries: 10 })
  const ext = path.extname(new URL(url).pathname) || '.jpg'
  const filePath = destPath.endsWith(ext) ? destPath : `${destPath}${ext}`
  const fileStream = createWriteStream(filePath)
  await finished(Readable.fromWeb(resp.body as never).pipe(fileStream))
  return filePath
}

export function publicPath(relativePath: string): string {
  return path.join(process.cwd(), 'public', relativePath)
}

export function urlPath(relativePath: string): string {
  return '/' + relativePath.replace(/\\/g, '/')
}
