export interface Category {
  id: string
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
  createdAt: string
}

export interface GenerationConfig {
  targetPerCategory: number
  promptsPerBatch: number
  videoLength: number
  mode: GenerationMode
  audioMode?: 'dialogue' | 'music'
}

export type GenerationMode = 'image' | 'video'

export interface CategoryUpload {
  name: string
  description: string
}

export type AgentType = 'reasoning' | 'counting' | 'image' | 'editor' | 'video' | 'tts' | 'suvichar'

export interface AgentEvent {
  type: 'log' | 'progress' | 'complete' | 'error'
  agent: AgentType
  categoryId: string
  categoryName: string
  message: string
  data?: Record<string, unknown>
  timestamp: string
}

export interface GenerationSession {
  id: string
  status: 'idle' | 'running' | 'paused' | 'completed'
  config: GenerationConfig
  createdAt: string
}

export interface Scene {
  index: number
  prompt: string
  images: string[]
  sourceImages?: string[]
  clipUrl?: string
  audioUrl?: string
  musicUrl?: string
}

export interface VideoOutput {
  categoryId: string
  categoryName: string
  videoUrl: string
  scenes: Scene[]
  totalDuration: number
}

