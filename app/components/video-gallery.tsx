'use client'

import { useState } from 'react'

interface Scene {
  index: number
  prompt: string
  images: string[]
  clipUrl?: string
  audioUrl?: string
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

interface Props {
  videos: VideoItem[]
  generating?: boolean
  onCancel?: () => void
  onStitch?: (video: VideoItem) => void
}

const VIDEOS_PER_PAGE = 12

export function VideoGallery({ videos, generating, onCancel, onStitch }: Props) {
  const [selected, setSelected] = useState<VideoItem | null>(null)
  const [page, setPage] = useState(1)

  const composedVideos = videos.filter(v => v.url && v.url.startsWith('/'))

  const totalPages = Math.max(1, Math.ceil(composedVideos.length / VIDEOS_PER_PAGE))
  const safePage = Math.min(page, totalPages)
  const paginatedVideos = composedVideos.slice((safePage - 1) * VIDEOS_PER_PAGE, safePage * VIDEOS_PER_PAGE)

  function proxyUrl(url: string): string {
    if (url.startsWith('https://openrouter.ai/')) {
      return `/api/proxy/video?url=${encodeURIComponent(url)}`
    }
    return url
  }

  if (composedVideos.length === 0) {
    return (
      <div className="space-y-4">
        {generating && onCancel && (
          <div className="flex items-center justify-between rounded-lg bg-purple-950/20 border border-purple-900/40 px-4 py-2.5 animate-fadeIn">
            <div className="flex items-center gap-2 text-purple-400 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-purple-500"></span>
              </span>
              <span>Video Engine is currently generating clips...</span>
            </div>
            <button
              onClick={onCancel}
              className="flex items-center gap-1 bg-rose-950/40 border border-rose-900/40 hover:border-rose-500 hover:bg-rose-500/10 text-rose-400 px-2.5 py-1 rounded-md text-[10px] font-semibold transition-all duration-200 cursor-pointer font-sans"
            >
              Cancel Generation
            </button>
          </div>
        )}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-10 flex flex-col items-center justify-center gap-3">
          <div className="p-4 rounded-full bg-purple-500/10">
            <svg className="w-8 h-8 text-purple-500/50" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M15 10l4.553-2.069A1 1 0 0121 8.882v6.235a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h10a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
            </svg>
          </div>
          <p className="text-sm text-zinc-500 font-medium">No composed videos in library yet</p>
          <p className="text-[11px] text-zinc-600">Start video generation from the controls above. Composition runs automatically.</p>
        </div>
      </div>
    )
  }

  return (
    <>
      {generating && onCancel && (
        <div className="mb-4 flex items-center justify-between rounded-lg bg-purple-950/20 border border-purple-900/40 px-4 py-2.5 animate-fadeIn">
          <div className="flex items-center gap-2 text-purple-400 text-xs">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-purple-500"></span>
            </span>
            <span>Video Engine is currently generating clips...</span>
          </div>
          <button
            onClick={onCancel}
            className="flex items-center gap-1 bg-rose-950/40 border border-rose-900/40 hover:border-rose-500 hover:bg-rose-500/10 text-rose-400 px-2.5 py-1 rounded-md text-[10px] font-semibold transition-all duration-200 cursor-pointer font-sans"
          >
            Cancel Generation
          </button>
        </div>
      )}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-900 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-purple-500/10 text-purple-400">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 10l4.553-2.069A1 1 0 0121 8.882v6.235a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h10a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
              </svg>
            </div>
            <span className="text-sm font-semibold text-zinc-200">Generated Videos</span>
          </div>
          <span className="text-[10px] font-mono font-bold text-purple-400 bg-purple-950/30 px-2 py-0.5 rounded border border-purple-900/30">
            {composedVideos.length} total
          </span>
        </div>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {paginatedVideos.map((v) => {
            const sceneCount = v.scenes?.length ?? 0
            const clipCount = v.scenes?.filter((s) => s.clipUrl).length ?? 0
            const hasAudio = v.scenes?.some((s) => s.audioUrl) ?? false
            const isComposed = v.url?.startsWith('/')

            return (
              <div
                key={v.id}
                className="group relative rounded-xl overflow-hidden border border-zinc-800 hover:border-purple-900/60 transition-all bg-zinc-900"
              >
                {/* Thumbnail / placeholder */}
                <div
                  className="aspect-video bg-gradient-to-br from-zinc-800 to-zinc-900 flex items-center justify-center relative cursor-pointer"
                  onClick={() => setSelected(v)}
                >
                  <svg className="w-10 h-10 text-zinc-600 group-hover:text-purple-500 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>

                  {/* Scene badge */}
                  <div className="absolute top-2 left-2 flex gap-1">
                    {sceneCount > 0 && (
                      <span className="text-[9px] font-bold bg-black/70 text-zinc-300 px-1.5 py-0.5 rounded">
                        {sceneCount} scene{sceneCount !== 1 ? 's' : ''}
                      </span>
                    )}
                    {hasAudio && (
                      <span className="text-[9px] font-bold bg-purple-950/70 text-purple-300 px-1.5 py-0.5 rounded">
                        🎵
                      </span>
                    )}
                  </div>

                  {/* Composed badge */}
                  {isComposed && (
                    <div className="absolute top-2 right-2 text-[9px] font-bold bg-emerald-600/90 text-white px-1.5 py-0.5 rounded flex items-center gap-1">
                      <span>✓ Composed</span>
                    </div>
                  )}

                  {/* Clip ready indicator */}
                  {!isComposed && clipCount > 0 && (
                    <div className="absolute bottom-2 right-2 text-[9px] font-bold bg-emerald-950/80 text-emerald-400 px-1.5 py-0.5 rounded">
                      {clipCount}/{sceneCount} clips
                    </div>
                  )}
                </div>

                {/* Info */}
                <div className="p-3 space-y-2">
                  <p className="text-xs text-zinc-200 font-semibold truncate">{v.categoryName}</p>
                  <p className="text-[10px] text-zinc-500">{v.duration}s · {new Date(v.createdAt).toLocaleString()}</p>

                  {/* Actions */}
                  <div className="flex gap-2">
                    <button
                      onClick={() => setSelected(v)}
                      className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] font-semibold transition-colors"
                    >
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                      Details
                    </button>
                    {onStitch && (
                      <button
                        onClick={() => onStitch(v)}
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-purple-950/40 hover:bg-purple-900/60 border border-purple-900/50 text-purple-300 text-[10px] font-semibold transition-colors"
                      >
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 10l4.553-2.069A1 1 0 0121 8.882v6.235a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h10a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
                        </svg>
                        {isComposed ? 'Re-compose' : 'Compose'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-5 pb-5 border-t border-zinc-900 pt-4">
            <span className="text-[10px] text-zinc-500 font-mono">
              Page {safePage} of {totalPages} · {composedVideos.length} total
            </span>
            <div className="flex gap-1.5">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
              >
                ← Prev
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
              >
                Next →
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Detail modal — show raw clip info */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="relative w-full max-w-xl bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-zinc-100">{selected.categoryName}</h2>
                <p className="text-[10px] text-zinc-500">{selected.duration}s · {new Date(selected.createdAt).toLocaleString()}</p>
              </div>
              <button onClick={() => setSelected(null)} className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="p-5 space-y-4" style={{ maxHeight: '70vh', overflowY: 'auto', scrollbarWidth: 'none' }}>
              {/* Composed Video Player (if available) */}
              {selected.url && (selected.url.startsWith('/') || (selected.url.startsWith('http') && !selected.url.startsWith('https://openrouter.ai/'))) ? (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold text-purple-400 uppercase tracking-wider block">Composed Video (With Audio)</span>
                  <div className="rounded-xl overflow-hidden border border-purple-900/40 shadow-lg shadow-purple-950/30">
                    <video
                      src={proxyUrl(selected.url)}
                      controls
                      className="w-full aspect-video bg-black"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider block">Composed Video</span>
                  <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 p-6 flex flex-col items-center justify-center gap-3 text-center">
                    <p className="text-xs text-zinc-400">This video has not been composed with audio yet.</p>
                    {onStitch && (
                      <button
                        onClick={() => {
                          onStitch(selected)
                          setSelected(null)
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition-colors"
                      >
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 10l4.553-2.069A1 1 0 0121 8.882v6.235a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h10a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
                        </svg>
                        Compose Video (Add Audio)
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Story */}
              {selected.story && (
                <div className="space-y-1">
                  <span className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider">Story</span>
                  <p className="text-xs text-zinc-400 leading-relaxed">{selected.story}</p>
                </div>
              )}

              {/* Scenes */}
              {selected.scenes && selected.scenes.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider">Scenes ({selected.scenes.length})</span>
                  {selected.scenes.map((s, i) => (
                    <div key={i} className="rounded-lg bg-zinc-900 border border-zinc-800 p-3 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-zinc-500">Scene {i + 1}</span>
                        <div className="flex gap-1">
                          {s.clipUrl && <span className="text-[9px] bg-emerald-950/50 text-emerald-400 px-1.5 py-0.5 rounded">✓ clip</span>}
                          {s.audioUrl && <span className="text-[9px] bg-purple-950/50 text-purple-400 px-1.5 py-0.5 rounded">🎵 audio</span>}
                        </div>
                      </div>
                      <p className="text-[10px] text-zinc-400 leading-tight">{s.prompt}</p>
                      {s.clipUrl && !selected.url?.startsWith('/') && (
                        <div className="pt-1">
                          <video src={proxyUrl(s.clipUrl)} controls className="w-full rounded-lg max-h-32 bg-black" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}


            </div>
          </div>
        </div>
      )}

    </>
  )
}
