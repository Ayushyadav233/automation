'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { Category, AgentEvent, GenerationMode } from '@/app/lib/types'
import { UploadForm } from '@/app/components/upload-form'
import { CategoryList } from '@/app/components/category-list'
import { GenerationPanel } from '@/app/components/generation-panel'
import { ProgressDisplay } from '@/app/components/progress-display'
import { ImageGallery } from '@/app/components/image-gallery'
import { VideoGallery } from '@/app/components/video-gallery'
import { VideoStitcher } from '@/app/components/video-stitcher'
import { Sidebar, ViewType } from '@/app/components/sidebar'

const EVENTS_STORAGE_KEY = 'myimagegen_events'
const SESSION_STORAGE_KEY = 'myimagegen_session'

interface SessionData {
  id: string
  status: string
  config: { targetPerCategory: number; promptsPerBatch: number; videoLength: number; mode: GenerationMode }
  createdAt: string
}

interface GalleryImage {
  url: string
  prompt: string
  categoryName: string
  suvicharText?: string
  timestamp: string
}

interface VideoItem {
  id: string
  categoryId: string
  categoryName: string
  url: string
  story: string
  duration: number
  createdAt: string
  scenes?: any[]
}

export default function Home() {
  const [categories, setCategories] = useState<Category[]>([])
  const [session, setSession] = useState<SessionData | null>(null)
  const [events, setEvents] = useState<AgentEvent[]>([])
  const [eventsLoaded, setEventsLoaded] = useState(false)
  const [images, setImages] = useState<GalleryImage[]>([])
  const [videos, setVideos] = useState<VideoItem[]>([])
  const [running, setRunning] = useState(false)
  const [paused, setPaused] = useState(false)
  const [mode, setMode] = useState<GenerationMode>('image')
  const [audioMode, setAudioMode] = useState<'dialogue' | 'music'>('dialogue')
  const [activeView, setActiveView] = useState<ViewType>('images')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [stitchingVideo, setStitchingVideo] = useState<VideoItem | null>(null)
  const [stitchMinimized, setStitchMinimized] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const lastCompletedCategoryRef = useRef<string | null>(null)
  const autoStitchRef = useRef(false)

  useEffect(() => {
    if (activeView === 'images') {
      setMode('image')
    } else if (activeView === 'videos') {
      setMode('video')
    }
  }, [activeView])

  // Load events from localStorage on mount (after SSR hydration)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(EVENTS_STORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed)) setEvents(parsed)
      }
    } catch { /* ignore corrupt data */ }
    setEventsLoaded(true)
  }, [])

  // Persist events to localStorage whenever they change
  useEffect(() => {
    if (!eventsLoaded) return
    try {
      const trimmed = events.length > 300 ? events.slice(-300) : events
      localStorage.setItem(EVENTS_STORAGE_KEY, JSON.stringify(trimmed))
    } catch {
      // localStorage full — silently ignore
    }
  }, [events, eventsLoaded])

  const loadData = useCallback(async (skipCategories = false) => {
    const [catRes, imgRes, vidRes] = await Promise.all([
      fetch('/api/categories').catch(() => null),
      fetch('/api/images').catch(() => null),
      fetch('/api/videos').catch(() => null),
    ])
    const catData = catRes ? await catRes.json().catch(() => ({ categories: [], session: null })) : { categories: [], session: null }
    const imgData = imgRes ? await imgRes.json().catch(() => ({ images: [] })) : { images: [] }
    const vidData = vidRes ? await vidRes.json().catch(() => ({ videos: [] })) : { videos: [] }
    if (!skipCategories) setCategories(catData.categories || [])
    setSession(catData.session || null)
    setImages((imgData.images || []).map((img: any) => ({ id: img.id, url: img.url, prompt: img.prompt, categoryName: img.categoryName, suvicharText: img.suvicharText, timestamp: img.createdAt })))
    setVideos(vidData.videos || [])
  }, [])

  // Auto-poll data while generation is running
  useEffect(() => {
    if (running && !paused) {
      pollRef.current = setInterval(() => { loadData(true) }, 5000)
    } else {
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null }
    }
    return () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null } }
  }, [running, paused, loadData])

  useEffect(() => {
    loadData().then(() => {
      fetch('/api/categories').then(async (r) => {
        try {
          const data = await r.json()
          const cats: Category[] = data.categories || []
          const sessionData = data.session as SessionData | null
          const isGen = cats.some((c) => c.status === 'generating' || c.videoStatus === 'generating')
          if (isGen || sessionData?.status === 'running') setRunning(true)
          if (sessionData?.status === 'paused') { setRunning(true); setPaused(true) }
        } catch {}
      }).catch(() => {})
    })
  }, [loadData])

  const readSSE = useCallback(async (res: Response) => {
    if (!res.body) return
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n\n')
        buffer = lines.pop() || ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const event = JSON.parse(line.slice(6)) as AgentEvent
          setEvents((prev) => [...prev, event])

          if (event.data?.imageUrl) {
            setImages((prev) => [...prev, { id: event.data!.id as string, url: event.data!.imageUrl as string, prompt: (event.data!.prompt as string) || '', categoryName: event.categoryName, suvicharText: event.data!.suvicharText as string | undefined, timestamp: event.timestamp }])
            setCategories((prev) => prev.map((c) =>
              c.id === event.categoryId
                ? { ...c, currentCount: c.currentCount + 1, imagesGenerated: c.imagesGenerated + 1 }
                : c
            ))
          }
          if (event.type === 'log' && event.categoryId && !event.data?.imageUrl) {
            setCategories((prev) => prev.map((c) =>
              c.id === event.categoryId && c.status === 'pending'
                ? { ...c, status: 'generating' }
                : c
            ))
          }
          if (event.type === 'complete' && event.categoryId) {
            setCategories((prev) => prev.map((c) =>
              c.id === event.categoryId
                ? { ...c, status: 'completed' }
                : c
            ))
          }
          if (event.type === 'error' && event.categoryId && event.categoryId !== '_session') {
            setCategories((prev) => prev.map((c) =>
              c.id === event.categoryId
                ? { ...c, status: 'error', error: event.message }
                : c
            ))
          }
          if (event.data?.videoUrl) {
            loadData()
          }
          if (event.type === 'complete' && event.agent === 'editor') {
            lastCompletedCategoryRef.current = event.categoryId
            if (!autoStitchRef.current) {
              autoStitchRef.current = true
              fetch('/api/videos').then(async (r) => {
                try {
                  const d = await r.json()
                  const list: any[] = d.videos || []
                  const v = list.find((x: any) => x.categoryId === event.categoryId && (x.scenes?.length ?? 0) > 0)
                  if (v) {
                    setStitchMinimized(true)
                    setStitchingVideo(v as VideoItem)
                  }
                } catch {}
              })
            }
          }
          if (event.type === 'progress' && event.data) {
            const payload = event.data as { categories?: Category[]; category?: Category }
            if (payload.categories) setCategories(payload.categories)
            if (payload.category) {
              setCategories((prev) => prev.map((c) =>
                c.id === payload.category!.id ? payload.category! : c
              ))
            }
          }
          if (event.type === 'complete' && event.categoryId === '_session') setRunning(false)
        } catch { /* skip */ }
      }
    }
  } catch { /* ignore abort errors on cancel */ }
  }, [loadData])

  const startGeneration = useCallback(async (payload: Record<string, unknown>) => {
    if (running) return
    setRunning(true)
    setPaused(false)
    autoStitchRef.current = false
    const controller = new AbortController()
    abortRef.current = controller
    lastCompletedCategoryRef.current = null
    const res = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: controller.signal })
    try {
      await readSSE(res)
    } catch { /* ignore abort on cancel */ }
    setRunning(false)
    try {
      await loadData()
    } catch (e) {
      console.error('Failed to reload data after generation:', e)
    }
  }, [readSSE, loadData, running])

  const handleStart = useCallback(async (targetCount: number, videoLength: number, audioMode?: 'dialogue' | 'music') => {
    await startGeneration({ targetCount, mode, videoLength, audioMode })
  }, [startGeneration, mode])

  const handleGenerateMore = useCallback(async (categoryId: string, videoLength?: number, audioModeParam?: 'dialogue' | 'music') => {
    const cat = categories.find((c) => c.id === categoryId)
    const targetCount = cat ? cat.targetCount : 1
    await startGeneration({ categoryId, mode, targetCount, videoLength: videoLength ?? 30, audioMode: audioModeParam ?? audioMode })
  }, [startGeneration, mode, categories, audioMode])

  const handleStitchComplete = useCallback(async () => {
    autoStitchRef.current = false
    await loadData()
    if (running) return
    const catRes = await fetch('/api/categories').catch(() => null)
    if (!catRes) return
    const catData = await catRes.json().catch(() => null)
    if (!catData) return
    const cats: Category[] = catData.categories || []
    const pending = cats.filter((c) => c.videoStatus === 'pending')
    if (pending.length > 0) {
      await handleGenerateMore(pending[0].id, 30, audioMode)
    }
  }, [loadData, running, handleGenerateMore, audioMode])

  const handleStitchClose = useCallback(async () => {
    setStitchingVideo(null)
    if (running) return
    const catRes = await fetch('/api/categories')
    const catData = await catRes.json()
    const cats: Category[] = catData.categories || []
    const pending = cats.filter((c) => c.videoStatus === 'pending')
    if (pending.length > 0) {
      await handleGenerateMore(pending[0].id, 30, audioMode)
    }
  }, [handleGenerateMore, audioMode, running])

  const handleUpdateTarget = useCallback(async (id: string, target: number, field?: string) => {
    setCategories((prev) => prev.map((c) => c.id === id ? { ...c, [field || 'targetCount']: target } : c))
    await fetch(`/api/categories/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [field || 'targetCount']: target }) })
    loadData()
  }, [loadData])

  const handlePause = useCallback(async () => {
    setPaused(true)
    abortRef.current?.abort()
    await fetch('/api/categories', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: { status: 'paused' } }) })
    loadData()
  }, [loadData])

  const handleCancel = useCallback(async () => {
    setRunning(false)
    setPaused(false)
    setStitchingVideo(null)
    abortRef.current?.abort()
    await fetch('/api/categories', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: { status: 'idle' } }) })
    await Promise.all(categories.map(async (c) => {
      const patches: Record<string, string>[] = []
      if (c.status === 'generating') patches.push({ status: 'pending' })
      if (c.videoStatus === 'generating') patches.push({ videoStatus: 'pending' })
      await Promise.all(patches.map((patch) =>
        fetch(`/api/categories/${c.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      ))
    }))
    loadData()
  }, [categories, loadData])

  const handleResume = useCallback(async () => {
    setPaused(false)
    await fetch('/api/categories', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: { status: 'idle' } }) })
    for (const c of categories) {
      if (c.status === 'generating') await fetch(`/api/categories/${c.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'pending' }) })
      if (c.videoStatus === 'generating') await fetch(`/api/categories/${c.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ videoStatus: 'pending' }) })
    }
    loadData()
  }, [categories, loadData])

  const handleDelete = useCallback(async (id: string) => {
    setCategories((prev) => prev.filter((c) => c.id !== id))
    fetch(`/api/categories/${id}`, { method: 'DELETE' }).then(() => loadData()).catch(() => loadData())
  }, [loadData])
  const handleClear = useCallback(async () => { await fetch('/api/categories', { method: 'DELETE' }); loadData() }, [loadData])
  const handleUploadComplete = useCallback(() => { loadData() }, [loadData])
  const handleModeChange = useCallback((newMode: GenerationMode) => { setMode(newMode); setEvents([]) }, [])

  const defaultTarget = session?.config.targetPerCategory ?? 2000

  return (
    <div className="min-h-screen bg-black text-white relative flex">
      {/* Navigation Sidebar Panel */}
      <Sidebar
        activeView={activeView}
        onViewChange={setActiveView}
        counts={{
          images: images.length,
          videos: videos.length,
          logs: events.length,
          categories: categories.length
        }}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      {/* Main Workspace Frame container */}
      <div className="flex-1 flex flex-col min-w-0 md:pl-60 h-screen transition-all duration-300">
        
        {/* Top Navbar Header */}
        <header className="shrink-0 border-b border-zinc-900 bg-zinc-950/80 backdrop-blur-md px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {/* Hamburger button for mobile */}
            <button
              onClick={() => setSidebarOpen(true)}
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 md:hidden shrink-0"
              title="Open Navigation"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <div>
              <h1 className="text-base font-bold capitalize tracking-wide font-sans text-zinc-150">
                {activeView === 'images' ? 'Image Workspace Hub' : activeView === 'videos' ? 'Video Workspace Hub' : 'System Logs Console'}
              </h1>
              <p className="text-[10px] text-zinc-500 font-medium">
                {mode === 'video' ? 'Story → Scenes → Images → Clips → TTS → Stitch' : 'Reasoning (DeepSeek) → Image Gen (FLUX.2 Klein) → Auto-track'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3.5 text-[10px] font-semibold tracking-wider font-mono">
            <span className={`px-2 py-0.5 rounded ${mode === 'video' ? 'bg-purple-950/40 text-purple-400 border border-purple-900/40' : 'bg-blue-950/40 text-blue-400 border border-blue-900/40'}`}>
              {mode === 'video' ? '🎬 VIDEO_MODE' : '🖼 IMAGE_MODE'}
            </span>
            <span className={`px-2 py-0.5 rounded ${running ? 'bg-emerald-950/40 text-emerald-400 border border-emerald-900/40' : paused ? 'bg-yellow-950/40 text-yellow-500 border border-yellow-900/40' : 'bg-zinc-900 text-zinc-500'}`}>
              {running ? '● ACTIVE' : paused ? '⏸ PAUSED' : '○ STANDBY'}
            </span>
          </div>
        </header>

        {/* Image Workspace Tab (Combined view) */}
        {activeView === 'images' && (
          <main className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Categories Uploader */}
              <UploadForm onUploadComplete={handleUploadComplete} />
              
              {/* Generation Controls */}
              <GenerationPanel
                onStart={handleStart}
                onPause={handlePause}
                onResume={handleResume}
                onCancel={handleCancel}
                running={running}
                paused={paused}
                hasCategories={categories.some((c) => c.status === 'pending' || c.status === 'completed')}
                defaultTarget={defaultTarget}
                mode="image"
              />
            </div>

            {/* Status Intel Summary */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 shadow-xl space-y-4">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                  </svg>
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-zinc-200">Image Operational Intel</h2>
                  <p className="text-[10px] text-zinc-500">Live operational stats check</p>
                </div>
              </div>
              
              <div className="space-y-2 text-xs">
                <div className="flex justify-between items-center py-1.5 border-b border-zinc-900">
                  <span className="text-zinc-400">Total Workspace Categories</span>
                  <span className="text-zinc-200 font-bold font-mono">{categories.length}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-zinc-900">
                  <span className="text-zinc-400">Completed Sets</span>
                  <span className="text-emerald-400 font-bold font-mono">
                    {categories.filter((c) => c.status === 'completed').length}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-zinc-900">
                  <span className="text-zinc-400">Process Failures</span>
                  <span className="text-rose-400 font-bold font-mono">
                    {categories.filter((c) => c.status === 'error').length}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1.5">
                  <span className="text-zinc-400">Generated Images Count</span>
                  <span className="text-indigo-400 font-bold font-mono">{images.length}</span>
                </div>
              </div>
            </div>

          {/* Image Categories Directory */}
          <div className="space-y-2">
            <CategoryList
              categories={categories}
              onDelete={handleDelete}
              onClear={handleClear}
              onGenerateMore={handleGenerateMore}
              onUpdateTarget={handleUpdateTarget}
              onCancel={handleCancel}
              generating={running && !paused}
              mode="image"
            />
          </div>

          {/* Image Gallery */}
          <div className="space-y-2">
            <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider block">Image Asset Library</span>
            <ImageGallery images={images} generating={running && !paused} onCancel={handleCancel} onRefresh={() => loadData()} />
          </div>
        </main>
      )}

      {/* Video Workspace Tab (Combined view) */}
      {activeView === 'videos' && (
          <main className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Categories Uploader */}
              <UploadForm onUploadComplete={handleUploadComplete} />
              
              {/* Generation Controls */}
              <GenerationPanel
                onStart={handleStart}
                onPause={handlePause}
                onResume={handleResume}
                onCancel={handleCancel}
                running={running}
                paused={paused}
                hasCategories={categories.some((c) => c.status === 'pending' || c.status === 'completed')}
                defaultTarget={defaultTarget}
                mode="video"
                audioMode={audioMode}
                onAudioModeChange={setAudioMode}
              />

              {/* Status Intel Summary */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 shadow-xl space-y-4">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-200">Video Operational Intel</h2>
                    <p className="text-[10px] text-zinc-500">Live operational stats check</p>
                  </div>
                </div>
                
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between items-center py-1.5 border-b border-zinc-900">
                    <span className="text-zinc-400">Total Workspace Categories</span>
                    <span className="text-zinc-200 font-bold font-mono">{categories.length}</span>
                  </div>
                  <div className="flex justify-between items-center py-1.5 border-b border-zinc-900">
                    <span className="text-zinc-400">Completed Sets</span>
                    <span className="text-emerald-400 font-bold font-mono">
                      {categories.filter((c) => c.status === 'completed').length}
                    </span>
                  </div>
                  <div className="flex justify-between items-center py-1.5 border-b border-zinc-900">
                    <span className="text-zinc-400">Process Failures</span>
                    <span className="text-rose-400 font-bold font-mono">
                      {categories.filter((c) => c.status === 'error').length}
                    </span>
                  </div>
                  <div className="flex justify-between items-center py-1.5">
                    <span className="text-zinc-400">Generated Videos Count</span>
                    <span className="text-purple-400 font-bold font-mono">{videos.length}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Video Categories Directory */}
            <div className="space-y-2">
              <CategoryList
                categories={categories}
                onDelete={handleDelete}
                onClear={handleClear}
                onGenerateMore={handleGenerateMore}
                onUpdateTarget={handleUpdateTarget}
                onCancel={handleCancel}
                generating={running && !paused}
                mode="video"
                videoLength={30}
                audioMode={audioMode}
              />
            </div>

            {/* Video Gallery */}
            <div className="space-y-2">
              <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider block">Video Asset Library</span>
              <VideoGallery
                videos={videos}
                generating={running && !paused}
                onCancel={handleCancel}
                onStitch={(v) => {
                  setStitchMinimized(false)
                  setStitchingVideo(v)
                }}
              />
            </div>

            {/* Live Agent Console */}
            <ProgressDisplay events={events} />
          </main>
        )}

        {/* Auto-stitch Modal */}
        {stitchingVideo && (
          <VideoStitcher
            video={stitchingVideo}
            onClose={handleStitchClose}
            onComplete={handleStitchComplete}
            startMinimized={stitchMinimized}
          />
        )}

        {/* Dedicated Agent Console Logs View */}
        {activeView === 'logs' && (
          <main className="flex-1 overflow-y-auto px-6 py-6">
            <ProgressDisplay events={events} />
          </main>
        )}
      </div>
    </div>
  )
}


