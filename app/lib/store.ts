import { connectDB } from './db'
import { withRetry } from './retry'
import { CategoryModel, SessionModel, ImageModel, VideoModel, ICategory, ISession, IImage, IVideo } from './models'
import { Category, Scene } from './types'

interface SavedImage {
  id: string
  categoryId: string
  categoryName: string
  url: string
  prompt: string
  suvicharText?: string
  hasData: boolean
  createdAt: string
}

function toCategory(doc: ICategory): Category {
  return {
    id: doc._id.toString(),
    name: doc.name,
    description: doc.description,
    targetCount: doc.targetCount,
    currentCount: doc.currentCount,
    videoCount: doc.videoCount ?? 0,
    videoTargetCount: doc.videoTargetCount ?? doc.targetCount,
    status: doc.status,
    videoStatus: doc.videoStatus ?? 'pending',
    promptsGenerated: doc.promptsGenerated,
    imagesGenerated: doc.imagesGenerated,
    error: doc.error,
    createdAt: doc.createdAt.toISOString(),
  }
}

export async function getCategories(): Promise<Category[]> {
  return withRetry(async () => {
    await connectDB()
    const docs = await CategoryModel.find().sort({ createdAt: 1 }).lean<ICategory[]>()
    return docs.map(toCategory)
  }, { label: 'store.getCategories', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function getCategory(id: string): Promise<Category | undefined> {
  return withRetry(async () => {
    await connectDB()
    const doc = await CategoryModel.findById(id).lean<ICategory>()
    return doc ? toCategory(doc) : undefined
  }, { label: 'store.getCategory', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function createCategories(items: { name: string; description: string }[]): Promise<Category[]> {
  return withRetry(async () => {
    await connectDB()
    const docs = await CategoryModel.insertMany(
      items.map((item) => ({
        name: item.name,
        description: item.description,
        targetCount: 2000,
        currentCount: 0,
        videoCount: 0,
        videoTargetCount: 2000,
        status: 'pending',
        videoStatus: 'pending',
        promptsGenerated: 0,
        imagesGenerated: 0,
        createdAt: new Date(),
      })),
    )
    return docs.map((doc) => toCategory(doc.toObject()))
  }, { label: 'store.createCategories', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function updateCategory(id: string, updates: Partial<Category>): Promise<Category | undefined> {
  return withRetry(async () => {
    await connectDB()
    const doc = await CategoryModel.findByIdAndUpdate(id, updates, { new: true }).lean<ICategory>()
    return doc ? toCategory(doc) : undefined
  }, { label: 'store.updateCategory', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function deleteCategory(id: string): Promise<boolean> {
  return withRetry(async () => {
    await connectDB()
    const res = await CategoryModel.findByIdAndDelete(id)
    return !!res
  }, { label: 'store.deleteCategory', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function deleteAllCategories(): Promise<void> {
  return withRetry(async () => {
    await connectDB()
    await CategoryModel.deleteMany({})
  }, { label: 'store.deleteAllCategories', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function saveImage(data: {
  categoryId: string; categoryName: string; url: string; prompt: string;
  suvicharText?: string; imageBuffer?: Buffer; mimeType?: string;
}): Promise<SavedImage> {
  return withRetry(async () => {
    await connectDB()
    const doc = await ImageModel.create({
      categoryId: data.categoryId,
      categoryName: data.categoryName,
      url: data.url,
      prompt: data.prompt,
      suvicharText: data.suvicharText,
      data: data.imageBuffer,
      mimeType: data.mimeType,
      createdAt: new Date(),
    })
    return {
      id: doc._id.toString(),
      categoryId: doc.categoryId,
      categoryName: doc.categoryName,
      url: doc.url,
      prompt: doc.prompt,
      suvicharText: doc.suvicharText,
      hasData: !!doc.data,
      createdAt: doc.createdAt.toISOString(),
    }
  }, { label: 'store.saveImage', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function updateImageData(id: string, imageBuffer: Buffer, mimeType: string): Promise<boolean> {
  return withRetry(async () => {
    await connectDB()
    const res = await ImageModel.findByIdAndUpdate(id, { data: imageBuffer, mimeType }, { new: true })
    return !!res
  }, { label: 'store.updateImageData', baseDelay: 500, maxDelay: 10000, maxRetries: 3 })
}

export async function updateImageUrl(id: string, url: string): Promise<boolean> {
  return withRetry(async () => {
    await connectDB()
    const res = await ImageModel.findByIdAndUpdate(id, { url }, { new: true })
    return !!res
  }, { label: 'store.updateImageUrl', baseDelay: 500, maxDelay: 10000, maxRetries: 3 })
}

export async function getImageBinary(id: string): Promise<{ data: Buffer; mimeType: string } | null> {
  return withRetry(async () => {
    await connectDB()
    const doc = await ImageModel.findById(id).select('data mimeType').lean<IImage | null>()
    if (!doc || !doc.data) return null
    let buffer: Buffer
    if (Buffer.isBuffer(doc.data)) {
      buffer = doc.data
    } else if (doc.data && (doc.data as any).buffer) {
      buffer = (doc.data as any).buffer
    } else if (doc.data && typeof (doc.data as any).value === 'function') {
      buffer = (doc.data as any).value()
    } else {
      buffer = Buffer.from(doc.data as any)
    }
    return { data: buffer, mimeType: doc.mimeType || 'image/jpeg' }
  }, { label: 'store.getImageBinary', baseDelay: 500, maxDelay: 5000, maxRetries: 3 })
}

export async function getImages(limit = 100): Promise<SavedImage[]> {
  return withRetry(async () => {
    await connectDB()
    const docs = await ImageModel.find().sort({ createdAt: -1 }).limit(limit).select('-data').lean<IImage[]>()
    return docs.map((doc) => ({
      id: doc._id.toString(),
      categoryId: doc.categoryId,
      categoryName: doc.categoryName,
      url: doc.url,
      prompt: doc.prompt,
      suvicharText: doc.suvicharText,
      hasData: !!doc.data,
      createdAt: doc.createdAt.toISOString(),
    }))
  }, { label: 'store.getImages', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function saveVideo(data: {
  categoryId: string; categoryName: string; url: string; story: string; scenes: Scene[]; duration: number
}): Promise<{ id: string }> {
  return withRetry(async () => {
    await connectDB()
    const doc = await VideoModel.create({
      categoryId: data.categoryId,
      categoryName: data.categoryName,
      url: data.url,
      story: data.story,
      scenes: data.scenes,
      duration: data.duration,
      createdAt: new Date(),
    })
    return { id: doc._id.toString() }
  }, { label: 'store.saveVideo', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function updateVideoUrl(id: string, url: string): Promise<boolean> {
  return withRetry(async () => {
    await connectDB()
    const res = await VideoModel.findByIdAndUpdate(id, { url }, { new: true })
    return !!res
  }, { label: 'store.updateVideoUrl', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function getVideos(limit = 50): Promise<Array<{
  id: string; categoryId: string; categoryName: string; url: string; story: string; scenes: Scene[]; duration: number; createdAt: string
}>> {
  return withRetry(async () => {
    await connectDB()
    const docs = await VideoModel.find().sort({ createdAt: -1 }).limit(limit).lean<IVideo[]>()
    return docs.map((doc) => ({
      id: doc._id.toString(),
      categoryId: doc.categoryId,
      categoryName: doc.categoryName,
      url: doc.url,
      story: doc.story,
      scenes: doc.scenes as Scene[],
      duration: doc.duration,
      createdAt: doc.createdAt.toISOString(),
    }))
  }, { label: 'store.getVideos', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function clearGeneratingStatus(): Promise<void> {
  return withRetry(async () => {
    await connectDB()
    await CategoryModel.updateMany({ status: 'generating' }, { status: 'pending' })
  }, { label: 'store.clearGeneratingStatus', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function getSession() {
  return withRetry(async () => {
    await connectDB()
    const existing = await SessionModel.findOne().sort({ createdAt: -1 }).lean<ISession | null>()
    if (existing) {
      return {
        id: existing._id.toString(),
        status: existing.status,
        config: {
          targetPerCategory: existing.targetPerCategory,
          promptsPerBatch: existing.promptsPerBatch,
        },
        createdAt: existing.createdAt.toISOString(),
      }
    }

    const fresh = await SessionModel.create({
      status: 'idle',
      targetPerCategory: 2000,
      promptsPerBatch: 1,
      createdAt: new Date(),
    })
    return {
      id: fresh._id.toString(),
      status: fresh.status,
      config: {
        targetPerCategory: fresh.targetPerCategory,
        promptsPerBatch: fresh.promptsPerBatch,
      },
      createdAt: fresh.createdAt.toISOString(),
    }
  }, { label: 'store.getSession', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}

export async function updateSession(updates: { status?: string; targetPerCategory?: number }) {
  return withRetry(async () => {
    await connectDB()
    let doc = await SessionModel.findOne().sort({ createdAt: -1 })
    if (!doc) {
      doc = await SessionModel.create({
        status: 'idle',
        targetPerCategory: 2000,
        promptsPerBatch: 1,
        createdAt: new Date(),
      })
    }
    if (updates.status && doc) doc.status = updates.status as ISession['status']
    if (updates.targetPerCategory && doc) doc.targetPerCategory = updates.targetPerCategory
    if (doc) await doc.save()
    return {
      id: doc!._id.toString(),
      status: doc!.status,
      config: {
        targetPerCategory: doc!.targetPerCategory,
        promptsPerBatch: doc!.promptsPerBatch,
      },
      createdAt: doc!.createdAt.toISOString(),
    }
  }, { label: 'store.updateSession', baseDelay: 1000, maxDelay: 30000, maxRetries: 5 })
}
