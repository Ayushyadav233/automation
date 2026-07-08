import mongoose, { Schema, Document } from 'mongoose'

export interface ICategory extends Document {
  name: string
  description: string
  targetCount: number
  currentCount: number
  videoCount: number
  videoTargetCount: number
  status: 'pending' | 'generating' | 'completed' | 'error'
  videoStatus: 'pending' | 'generating' | 'completed' | 'error'
  promptsGenerated: number
  imagesGenerated: number
  error?: string
  createdAt: Date
}

const CategorySchema = new Schema<ICategory>({
  name: { type: String, required: true },
  description: { type: String, required: true },
  targetCount: { type: Number, default: 2000 },
  currentCount: { type: Number, default: 0 },
  videoCount: { type: Number, default: 0 },
  videoTargetCount: { type: Number, default: 2000 },
  status: { type: String, enum: ['pending', 'generating', 'completed', 'error'], default: 'pending' },
  videoStatus: { type: String, enum: ['pending', 'generating', 'completed', 'error'], default: 'pending' },
  promptsGenerated: { type: Number, default: 0 },
  imagesGenerated: { type: Number, default: 0 },
  error: { type: String },
  createdAt: { type: Date, default: Date.now },
})

export interface ISession extends Document {
  status: 'idle' | 'running' | 'paused' | 'completed'
  targetPerCategory: number
  promptsPerBatch: number
  createdAt: Date
}

const SessionSchema = new Schema<ISession>({
  status: { type: String, enum: ['idle', 'running', 'paused', 'completed'], default: 'idle' },
  targetPerCategory: { type: Number, default: 2000 },
  promptsPerBatch: { type: Number, default: 1 },
  createdAt: { type: Date, default: Date.now },
})

export interface IImage extends Document {
  categoryId: string
  categoryName: string
  url: string
  prompt: string
  suvicharText?: string
  data?: Buffer
  mimeType?: string
  createdAt: Date
}

const ImageSchema = new Schema<IImage>({
  categoryId: { type: String, required: true, index: true },
  categoryName: { type: String, required: true },
  url: { type: String, required: true },
  prompt: { type: String, required: true },
  suvicharText: { type: String },
  data: { type: Buffer },
  mimeType: { type: String },
  createdAt: { type: Date, default: Date.now },
})

export interface IVideo extends Document {
  categoryId: string
  categoryName: string
  url: string
  story: string
  scenes: Array<{ index: number; prompt: string; images: string[]; clipUrl?: string; audioUrl?: string; musicUrl?: string }>
  duration: number
  createdAt: Date
}

const VideoSchema = new Schema<IVideo>({
  categoryId: { type: String, required: true, index: true },
  categoryName: { type: String, required: true },
  url: { type: String, required: true },
  story: { type: String, required: true },
  scenes: [{ index: Number, prompt: String, images: [String], clipUrl: String, audioUrl: String, musicUrl: String }],
  duration: { type: Number, required: true },
  createdAt: { type: Date, default: Date.now },
})

export const CategoryModel = mongoose.models.Category || mongoose.model<ICategory>('Category', CategorySchema)
export const SessionModel = mongoose.models.Session || mongoose.model<ISession>('Session', SessionSchema)
export const ImageModel = mongoose.models.Image || mongoose.model<IImage>('Image', ImageSchema)
export const VideoModel = mongoose.models.Video || mongoose.model<IVideo>('Video', VideoSchema)
