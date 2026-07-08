import mongoose from 'mongoose'
import path from 'path'
import fs from 'fs/promises'
import { publicPath } from '../app/lib/fs-utils'

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://admin:Rudra%40123456@localhost:27018/rudranex?authSource=admin'

// Define schema directly to avoid Next.js module import/path issues in standalone script
const ImageSchema = new mongoose.Schema({
  categoryId: String,
  categoryName: String,
  url: String,
  prompt: String,
  suvicharText: String,
  data: Buffer,
  mimeType: String,
  createdAt: Date,
})
const ImageModel = mongoose.models.Image || mongoose.model('Image', ImageSchema)

async function migrate() {
  console.log('Connecting to database...')
  await mongoose.connect(MONGODB_URI)
  console.log('Connected.')

  // Find all images that do not have the `data` field populated
  const images = await ImageModel.find({
    $or: [
      { data: { $exists: false } },
      { data: null }
    ]
  }).lean()

  console.log(`Found ${images.length} images without buffer data.`)

  let successCount = 0
  let failedCount = 0
  let skippedCount = 0

  for (let i = 0; i < images.length; i++) {
    const img = images[i]
    const id = (img._id as any).toString()
    const url = img.url

    console.log(`[${i + 1}/${images.length}] Processing ID: ${id}, URL: ${url}`)

    // Check if the URL starts with http (remote image) or / (local image)
    if (!url) {
      console.warn(`  ⚠️ Empty URL, skipping.`)
      skippedCount++
      continue
    }

    try {
      let buffer: Buffer
      let mimeType = 'image/jpeg' // default

      if (url.startsWith('http://') || url.startsWith('https://')) {
        console.log(`  🌐 Remote URL. Fetching...`)
        const res = await fetch(url)
        if (!res.ok) {
          throw new Error(`Failed to fetch remote image, status code: ${res.status}`)
        }
        const arrayBuf = await res.arrayBuffer()
        buffer = Buffer.from(arrayBuf)
        const contentType = res.headers.get('content-type')
        if (contentType) mimeType = contentType
      } else {
        // Local path
        // url starts with '/generated/images/...' or similar
        // We clean it up and append to the public folder path
        const cleanedUrl = url.startsWith('/') ? url.slice(1) : url
        const localPath = path.join(process.cwd(), 'public', cleanedUrl)
        console.log(`  📂 Local path: ${localPath}`)
        
        try {
          buffer = await fs.readFile(localPath)
          const ext = path.extname(localPath).toLowerCase()
          const mimeMap: Record<string, string> = {
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.webp': 'image/webp',
            '.gif': 'image/gif'
          }
          mimeType = mimeMap[ext] || 'image/jpeg'
        } catch (readErr) {
          throw new Error(`Local file not found at ${localPath}: ${(readErr as Error).message}`)
        }
      }

      // Update document in database
      await ImageModel.findByIdAndUpdate(id, {
        data: buffer,
        mimeType: mimeType
      })

      console.log(`  ✅ Successfully stored buffer in DB. MimeType: ${mimeType}, Size: ${buffer.length} bytes`)
      successCount++
    } catch (err) {
      console.error(`  ❌ Error processing image ${id}:`, (err as Error).message)
      failedCount++
    }
  }

  console.log(`\nMigration completed:`)
  console.log(`- Successfully migrated: ${successCount}`)
  console.log(`- Failed: ${failedCount}`)
  console.log(`- Skipped: ${skippedCount}`)

  await mongoose.disconnect()
  console.log('Disconnected from database.')
}

migrate().catch((err) => {
  console.error('Fatal migration error:', err)
  process.exit(1)
})
