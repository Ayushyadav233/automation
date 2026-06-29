'use client'

import { useState, useRef, useCallback, useEffect } from 'react'

interface Scene {
  index: number
  prompt: string
  images: string[]
  clipUrl?: string
  audioUrl?: string
  musicUrl?: string
}

interface VideoItem {
  id: string
  categoryId: string
  categoryName: string
  url: string
  story: string
  duration: number
  createdAt: string
  scenes?: Scene[]
}

type StitchPhase =
  | 'idle'
  | 'loading'
  | 'stitching'
  | 'done'
  | 'error'

interface StitchState {
  phase: StitchPhase
  progress: number   // 0-100
  log: string[]
  blobUrl: string | null
  error: string | null
}

interface Props {
  video: VideoItem
  onClose: () => void
  onComplete?: () => void
  startMinimized?: boolean
}

export function VideoStitcher({ video, onClose, onComplete, startMinimized = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [isMinimized, setIsMinimized] = useState(startMinimized)
  const [state, setState] = useState<StitchState>({
    phase: 'idle',
    progress: 0,
    log: [],
    blobUrl: null,
    error: null,
  })
  const stitchAbort = useRef(false)
  const onCompleteRef = useRef(onComplete)
  useEffect(() => { onCompleteRef.current = onComplete }, [onComplete])

  // Rewrite authenticated OpenRouter URLs through our server-side proxy
  function proxyUrl(url: string): string {
    if (url.startsWith('https://openrouter.ai/')) {
      return `/api/proxy/video?url=${encodeURIComponent(url)}`
    }
    return url
  }

  function addLog(msg: string) {
    setState((prev) => ({ ...prev, log: [...prev.log, `[${new Date().toLocaleTimeString()}] ${msg}`] }))
  }

  function setProgress(p: number) {
    setState((prev) => ({ ...prev, progress: Math.round(p) }))
  }

  // Load a video element from a URL (proxied if needed), returns ready HTMLVideoElement
  function loadVideo(url: string): Promise<HTMLVideoElement> {
    const src = proxyUrl(url)
    return new Promise((resolve, reject) => {
      const vid = document.createElement('video')
      vid.muted = true
      vid.preload = 'auto'
      vid.src = src
      vid.oncanplay = () => resolve(vid)
      vid.onerror = () => reject(new Error(`Failed to load clip: ${url.slice(0, 80)}`))
      vid.load()
    })
  }

  // Fetch audio blob and decode with AudioContext (proxied if needed)
  async function loadAudioBuffer(url: string, ctx: AudioContext): Promise<AudioBuffer> {
    const res = await fetch(proxyUrl(url))
    if (!res.ok) throw new Error(`Failed to load audio (${res.status}): ${url.slice(0, 80)}`)
    const arrayBuf = await res.arrayBuffer()
    return ctx.decodeAudioData(arrayBuf)
  }

  const stitch = useCallback(async () => {
    const canvas = canvasRef.current
    if (!canvas) return

    stitchAbort.current = false
    setState({ phase: 'loading', progress: 0, log: [], blobUrl: null, error: null })

    let audioCtx: AudioContext | null = null
    const activeAudioSources: AudioBufferSourceNode[] = []

    try {
      // Collect clip URLs from scenes
      const clips: string[] = []

      if (video.scenes && video.scenes.length > 0) {
        for (const scene of video.scenes) {
          if (scene.clipUrl) clips.push(scene.clipUrl)
        }
      }
      // Fallback to the video's own URL if no scene clips
      if (clips.length === 0 && video.url) clips.push(video.url)

      const hasAnyAudio = video.scenes?.some((s) => s.audioUrl || s.musicUrl)
      addLog(`Found ${clips.length} clip(s) to stitch${hasAnyAudio ? ' + scene audio tracks' : ' (no audio found)'}`)

      // ── PHASE 1: Load all videos in parallel ──────────────────────
      addLog(`Loading ${clips.length} video clip(s) in parallel…`)
      const videoEls = await Promise.all(
        clips.map((url, i) =>
          loadVideo(url).then((el) => {
            setProgress((i + 1) / clips.length * 20)
            return el
          })
        )
      )
      addLog('All clips loaded ✓')

      // ── PHASE 2: Set up canvas dimensions ─────────────────────────
      const W = 1280
      const H = 720
      canvas.width = W
      canvas.height = H
      const ctx2d = canvas.getContext('2d')!

      // ── PHASE 3: Set up audio ──────────────────────────────────────
      let audioDest: MediaStreamAudioDestinationNode | null = null
      const audioBuffers: (AudioBuffer | null)[] = []

      if (hasAnyAudio) {
        addLog(`Setting up AudioContext for stitching…`)
        audioCtx = new AudioContext({ sampleRate: 44100 })
        await audioCtx.resume()
        audioDest = audioCtx.createMediaStreamDestination()

        addLog(`Loading audio tracks for all scenes in parallel…`)
        await Promise.all(
          (video.scenes || []).map(async (scene, idx) => {
            const url = scene.audioUrl || scene.musicUrl
            if (url) {
              try {
                const buf = await loadAudioBuffer(url, audioCtx!)
                audioBuffers[idx] = buf
              } catch (audioErr) {
                const msg = audioErr instanceof Error ? audioErr.message : String(audioErr)
                addLog(`⚠️ Failed to load audio for scene ${idx + 1}: ${msg}`)
                audioBuffers[idx] = null
              }
            } else {
              audioBuffers[idx] = null
            }
          })
        )
        addLog('All audio tracks loaded ✓')
      }

      // ── PHASE 4: Set up MediaRecorder ─────────────────────────────
      setState((prev) => ({ ...prev, phase: 'stitching' }))
      addLog('Starting MediaRecorder…')

      const canvasStream = canvas.captureStream(30)
      const tracks = [...canvasStream.getTracks()]
      if (audioDest) {
        audioDest.stream.getAudioTracks().forEach((t) => tracks.push(t))
        addLog(`Audio track added to stream ✓`)
      }
      const combinedStream = new MediaStream(tracks)

      // Pick best supported codec — prefer VP9+Opus for best quality
      const mimeType = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=h264,opus',
        'video/webm',
      ].find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm'
      addLog(`Recording as: ${mimeType}`)

      const recorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: 4_000_000,
        audioBitsPerSecond: 192_000,
      })
      const chunks: Blob[] = []
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data) }

      // Start recorder FIRST so recorder captures from t=0
      recorder.start(100) // 100ms chunks for smoother audio sync

      // ── PHASE 5: Draw clips sequentially ──────────────────────────
      const totalClips = videoEls.length
      for (let i = 0; i < totalClips; i++) {
        if (stitchAbort.current) throw new Error('Cancelled')
        const vid = videoEls[i]
        addLog(`  Playing clip ${i + 1}/${totalClips} on canvas…`)
        vid.currentTime = 0
        vid.muted = true
        vid.playbackRate = 1

        // Start scene audio if available
        let sceneAudioSource: AudioBufferSourceNode | null = null
        const audioBuf = audioBuffers[i]
        if (audioBuf && audioCtx && audioDest) {
          try {
            sceneAudioSource = audioCtx.createBufferSource()
            sceneAudioSource.buffer = audioBuf
            sceneAudioSource.connect(audioDest)
            sceneAudioSource.playbackRate.value = vid.playbackRate
            sceneAudioSource.start(0)
            activeAudioSources.push(sceneAudioSource)
            addLog(`  Started audio track for scene ${i + 1} ✓`)
          } catch (err) {
            console.error(err)
          }
        }

        await new Promise<void>((resolve, reject) => {
          vid.play().catch(reject)
          const tick = () => {
            if (stitchAbort.current) { resolve(); return }
            ctx2d.drawImage(vid, 0, 0, W, H)
            const clipProgress = (i + vid.currentTime / (vid.duration || 10)) / totalClips
            setProgress(20 + clipProgress * 70)
            if (vid.ended) {
              resolve()
            } else {
              requestAnimationFrame(tick)
            }
          }
          vid.addEventListener('ended', () => {
            if (sceneAudioSource) {
              try { sceneAudioSource.stop() } catch {}
            }
            resolve()
          }, { once: true })
          vid.addEventListener('error', reject, { once: true })
          requestAnimationFrame(tick)
        })
        vid.pause()
      }

      // Draw a black frame at the end
      ctx2d.fillStyle = '#000'
      ctx2d.fillRect(0, 0, W, H)

      // Wait a tiny bit for encoder to flush the last audio frames
      await new Promise((r) => setTimeout(r, 500))

      addLog('All clips rendered, stopping recorder…')
      setProgress(92)

      // Stop recorder and wait for it to fully flush
      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve()
        recorder.stop()
      })

      // Clean up all audio sources
      for (const src of activeAudioSources) {
        try { src.stop() } catch {}
      }
      if (audioCtx) {
        audioCtx.close()
        audioCtx = null
      }

      addLog('Assembling final video blob…')
      const finalBlob = new Blob(chunks, { type: mimeType })
      const blobUrl = URL.createObjectURL(finalBlob)
      setProgress(100)
      addLog(`✅ Done! Final video: ${(finalBlob.size / 1024 / 1024).toFixed(2)} MB`)

      // Upload the composed video to the server so it's persisted in the library
      try {
        addLog('Uploading composed video to library...')
        const formData = new FormData()
        formData.append('file', finalBlob, 'composed.webm')
        formData.append('videoId', video.id)
        
        const uploadRes = await fetch('/api/videos', {
          method: 'POST',
          body: formData,
        })
        if (!uploadRes.ok) {
          throw new Error(`Upload failed (${uploadRes.status})`)
        }
        const uploadData = await uploadRes.json()
        addLog(`✓ Saved to library: ${uploadData.url}`)
      } catch (uploadErr) {
        const msg = uploadErr instanceof Error ? uploadErr.message : String(uploadErr)
        addLog(`⚠️ Failed to save composed video to library: ${msg}`)
      }

      setState((prev) => ({ ...prev, phase: 'done', blobUrl, progress: 100 }))
      onCompleteRef.current?.()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error'
      addLog(`❌ Error: ${msg}`)
      for (const src of activeAudioSources) {
        try { src.stop() } catch {}
      }
      if (audioCtx) { audioCtx.close(); audioCtx = null }
      setState((prev) => ({ ...prev, phase: 'error', error: msg }))
    }
  }, [video])


  // Kick off stitching on mount
  useEffect(() => {
    stitch()
    return () => { stitchAbort.current = true }
  }, [stitch])

  const downloadVideo = () => {
    if (!state.blobUrl) return
    const a = document.createElement('a')
    a.href = state.blobUrl
    a.download = `${video.categoryName.replace(/\s+/g, '_')}_final.webm`
    a.click()
  }

  return (
    <div
      className={
        isMinimized
          ? "fixed bottom-4 right-4 z-50 w-80 bg-zinc-950/95 border border-purple-900/60 rounded-xl p-4 shadow-[0_0_20px_rgba(168,85,247,0.15)] backdrop-blur-md animate-fadeIn flex flex-col gap-3 font-sans"
          : "fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 font-sans"
      }
      onClick={isMinimized ? undefined : onClose}
    >
      {/* Hidden canvas used for rendering — stays mounted in DOM in both states */}
      <canvas ref={canvasRef} className="hidden" />

      {isMinimized ? (
        <div className="space-y-3" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-purple-500" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-zinc-200 truncate">Stitching Video</p>
                <p className="text-[10px] text-zinc-500 truncate">{video.categoryName}</p>
              </div>
            </div>
            
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => setIsMinimized(false)}
                className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                title="Expand to Full View"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
                </svg>
              </button>
              <button
                onClick={onClose}
                className="p-1 rounded bg-zinc-900 hover:bg-rose-950/50 text-zinc-400 hover:text-rose-400 transition-colors cursor-pointer"
                title="Cancel stitching"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[10px] text-zinc-500">
              <span className="capitalize">{state.phase}...</span>
              <span className="font-mono text-purple-400">{state.progress}%</span>
            </div>
            <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-purple-600 to-indigo-500 rounded-full transition-all duration-300"
                style={{ width: `${state.progress}%` }}
              />
            </div>
          </div>

          {state.phase === 'done' && (
            <div className="flex gap-2 pt-1">
              <button
                onClick={downloadVideo}
                className="flex-1 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold transition-colors cursor-pointer"
              >
                Download
              </button>
              <button
                onClick={onClose}
                className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] font-bold transition-colors cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {state.phase === 'error' && (
            <div className="text-[10px] text-rose-400 bg-rose-950/20 border border-rose-900/30 p-2 rounded">
              Error: {state.error?.slice(0, 60)}...
            </div>
          )}
        </div>
      ) : (
        <div
          className="relative w-full max-w-4xl bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
          style={{ maxHeight: '90vh' }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 10l4.553-2.069A1 1 0 0121 8.882v6.235a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h10a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
                </svg>
              </div>
              <div>
                <h2 className="text-sm font-bold text-zinc-100">Video Composer</h2>
                <p className="text-[10px] text-zinc-500">{video.categoryName} · Canvas + MediaRecorder (browser-native)</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsMinimized(true)}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Minimize to Background"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                </svg>
              </button>
              <button
                onClick={onClose}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Cancel stitching"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          <div className="overflow-y-auto flex-1 p-5 space-y-5" style={{ scrollbarWidth: 'none' }}>
            {/* Final video player */}
            {state.phase === 'done' && state.blobUrl && (
              <div className="space-y-3">
                <div className="rounded-xl overflow-hidden border border-purple-900/40 shadow-lg shadow-purple-950/30">
                  <video
                    src={state.blobUrl}
                    controls
                    autoPlay
                    className="w-full aspect-video bg-black"
                  />
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={downloadVideo}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                    </svg>
                    Download WebM
                  </button>
                  <button
                    onClick={stitch}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    Re-stitch
                  </button>
                </div>
              </div>
            )}

            {/* Progress while stitching */}
            {(state.phase === 'loading' || state.phase === 'stitching') && (
              <div className="space-y-4">
                {/* Animated status */}
                <div className="flex items-center gap-3 rounded-xl bg-zinc-900 border border-zinc-800 px-4 py-3">
                  <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-purple-500" />
                  </span>
                  <span className="text-xs text-purple-300 font-semibold">
                    {state.phase === 'loading' ? 'Loading clips…' : 'Compositing & recording…'}
                  </span>
                </div>

                {/* Progress bar */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[10px] text-zinc-500">
                    <span>Progress</span>
                    <span className="font-mono text-purple-400">{state.progress}%</span>
                  </div>
                  <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-purple-600 to-indigo-500 rounded-full transition-all duration-300"
                      style={{ width: `${state.progress}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Error state */}
            {state.phase === 'error' && (
              <div className="rounded-xl bg-rose-950/30 border border-rose-900/40 p-4 space-y-3">
                <div className="flex items-center gap-2 text-rose-400">
                  <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span className="text-xs font-semibold">Stitch Failed</span>
                </div>
                <p className="text-xs text-rose-300">{state.error}</p>
                <button
                  onClick={stitch}
                  className="px-3 py-1.5 rounded-lg bg-rose-900/40 hover:bg-rose-900/60 text-rose-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Log console */}
            {state.log.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider">Compose Log</span>
                <div className="rounded-lg bg-black border border-zinc-900 p-3 space-y-0.5 font-mono text-[10px] text-zinc-400 max-h-40 overflow-y-auto" style={{ scrollbarWidth: 'thin', scrollbarColor: '#3f3f46 transparent' }}>
                  {state.log.map((line, i) => (
                    <div key={i} className={line.includes('✅') ? 'text-emerald-400' : line.includes('❌') ? 'text-rose-400' : ''}>
                      {line}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Scenes overview */}
            {video.scenes && video.scenes.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider">Scenes ({video.scenes.length})</span>
                <div className="grid grid-cols-2 gap-2">
                  {video.scenes.map((s, i) => (
                    <div key={i} className="rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-zinc-500">Scene {i + 1}</span>
                        <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${s.clipUrl ? 'bg-emerald-950/50 text-emerald-400' : 'bg-zinc-800 text-zinc-600'}`}>
                          {s.clipUrl ? '✓ clip' : 'no clip'}
                        </span>
                      </div>
                      <p className="text-[10px] text-zinc-400 leading-tight line-clamp-2">{s.prompt}</p>
                      {s.audioUrl && (
                        <span className="text-[9px] text-purple-400">🎵 narration</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
