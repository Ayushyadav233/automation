import mongoose from 'mongoose'
import path from 'path'
import { downloadImage, ensureDir, publicPath, urlPath, sanitize } from '../app/lib/fs-utils'

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://admin:Rudra%40123456@localhost:27018/rudranex?authSource=admin'

const ImageSchema = new mongoose.Schema({
  categoryId: String, categoryName: String, url: String, prompt: String,
  suvicharText: String, createdAt: Date,
})
const ImageModel = mongoose.models.Image || mongoose.model('Image', ImageSchema)

function fixDownloadUrl(url: string): string {
  return url.replace('192.168.100.16', '127.0.0.1')
}

async function migrate() {
  await mongoose.connect(MONGODB_URI)

  const remote = await ImageModel.find({ url: /^http/ }).sort({ createdAt: -1 }).lean()
  console.log(`Found ${remote.length} images with remote URLs`)

  let success = 0
  let failed = 0

  for (const img of remote) {
    const id = (img._id as mongoose.Types.ObjectId).toString()
    const slug = sanitize(img.categoryName || 'unknown')
    const uniqueId = `${id}_${Date.now().toString(36)}`
    const outputDir = publicPath(`generated/images/${slug}`)
    await ensureDir(outputDir)
    const tempPath = path.join(outputDir, uniqueId)
    const originalUrl = img.url

    try {
      const downloadUrl = fixDownloadUrl(originalUrl)
      console.log(`[${success + failed + 1}/${remote.length}] Downloading: ${id} (${img.categoryName})`)
      const savedPath = await downloadImage(downloadUrl, tempPath)
      const localFilename = path.basename(savedPath)
      const localUrl = urlPath(`generated/images/${slug}/${localFilename}`)

      await ImageModel.findByIdAndUpdate(id, { url: localUrl })
      console.log(`   ✅ Saved: ${localUrl}`)
      success++
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`   ❌ Failed: ${msg}`)
      failed++
    }

    await new Promise(r => setTimeout(r, 100))
  }

  console.log(`\nDone! ${success} migrated, ${failed} failed`)
  await mongoose.disconnect()
}

migrate().catch((e) => { console.error(e); process.exit(1) })
