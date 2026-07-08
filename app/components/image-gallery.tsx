'use client'

import { useState, useMemo } from 'react'

interface GalleryImage {
  id?: string
  url: string
  prompt: string
  categoryName: string
  suvicharText?: string
  timestamp: string
}

interface Props {
  images: GalleryImage[]
  generating?: boolean
  onCancel?: () => void
  onRefresh?: () => void
}

function ImageThumb({ img, onClick }: { img: GalleryImage; onClick: () => void }) {
  const [error, setError] = useState(false)

  if (error) {
    return (
      <button
        onClick={onClick}
        className="aspect-square rounded-xl border border-zinc-800 bg-zinc-900/60 flex flex-col items-center justify-center p-3 hover:border-zinc-700 hover:bg-zinc-800/40 transition-all duration-300 relative group overflow-hidden"
      >
        <svg className="w-6 h-6 text-zinc-700 mb-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
        <span className="text-zinc-500 text-[10px] text-center font-medium font-sans truncate w-full">{img.categoryName}</span>
      </button>
    )
  }

  return (
    <button
      onClick={onClick}
      className="group relative aspect-square rounded-xl overflow-hidden border border-zinc-850 bg-zinc-900/40 hover:border-indigo-500/40 hover:shadow-lg hover:shadow-indigo-500/5 transition-all duration-300 active:scale-98"
    >
      <img
        src={img.id ? `/api/images/${img.id}/image` : img.url}
        alt={img.prompt}
        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
        loading="lazy"
        onError={() => setError(true)}
      />
      <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/20 to-transparent p-3 flex flex-col justify-end opacity-0 group-hover:opacity-100 transition-opacity duration-300">
        <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider mb-0.5">{img.categoryName}</p>
        {img.suvicharText ? (
          <p className="text-xs text-zinc-300 truncate font-sans" dir="rtl">{img.suvicharText}</p>
        ) : (
          <p className="text-xs text-zinc-300 truncate font-sans">{img.prompt}</p>
        )}
        <p className="text-[9px] text-zinc-500 mt-1">{new Date(img.timestamp).toLocaleString()}</p>
      </div>
    </button>
  )
}

const ITEMS_PER_PAGE = 30

export function ImageGallery({ images, generating, onCancel, onRefresh }: Props) {
  const [selected, setSelected] = useState<GalleryImage | null>(null)
  const [copied, setCopied] = useState(false)
  const [activeFilter, setActiveFilter] = useState<string>('all')
  const [page, setPage] = useState(1)
  const [refreshing, setRefreshing] = useState(false)

  const categories = useMemo(() => {
    const list = new Set(images.map((img) => img.categoryName))
    return ['all', ...Array.from(list)]
  }, [images])

  const filteredImages = useMemo(() => {
    if (activeFilter === 'all') return images
    return images.filter((img) => img.categoryName === activeFilter)
  }, [images, activeFilter])

  const totalPages = Math.max(1, Math.ceil(filteredImages.length / ITEMS_PER_PAGE))
  const safePage = Math.min(page, totalPages)
  const paginatedImages = filteredImages.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE)

  const copyPrompt = (prompt: string) => {
    navigator.clipboard.writeText(prompt)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (images.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 backdrop-blur-md p-10 text-center shadow-2xl relative overflow-hidden">
        <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
          <div className="p-4 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-600 mb-4">
            <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
          <h3 className="text-zinc-200 text-sm font-semibold mb-1">No Generated Images</h3>
          <p className="text-zinc-500 text-xs mb-4">Run the automation sequence to see generated visual outputs here.</p>
          {onRefresh && (
            <button
              onClick={async () => { setRefreshing(true); try { await onRefresh() } catch {}; setRefreshing(false) }}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer text-xs"
            >
              <svg className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              Refresh
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 backdrop-blur-md p-6 shadow-2xl relative overflow-hidden transition-all duration-300 hover:border-zinc-700">
      {generating && onCancel && (
        <div className="mb-4 flex items-center justify-between rounded-lg bg-indigo-950/20 border border-indigo-900/40 px-4 py-2.5 animate-fadeIn">
          <div className="flex items-center gap-2 text-indigo-400 text-xs">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-500"></span>
            </span>
            <span>Image Engine is currently generating outputs...</span>
          </div>
          <button
            onClick={onCancel}
            className="flex items-center gap-1 bg-rose-950/40 border border-rose-900/40 hover:border-rose-500 hover:bg-rose-500/10 text-rose-400 px-2.5 py-1 rounded-md text-[10px] font-semibold transition-all duration-200 cursor-pointer font-sans"
          >
            Cancel Generation
          </button>
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-2.5">
          <h2 className="text-base font-semibold text-zinc-100 font-sans">Output Gallery</h2>
          <span className="bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs px-2.5 py-0.5 rounded-full font-medium">
            {images.length} Outputs
          </span>
          {onRefresh && (
            <button
              onClick={async () => { setRefreshing(true); try { await onRefresh() } catch {}; setRefreshing(false) }}
              disabled={refreshing}
              className="ml-2 p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
              title="Refresh library"
            >
              <svg className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </button>
          )}
        </div>

        {/* Category Filters */}
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 custom-scrollbar shrink-0">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => { setActiveFilter(cat); setPage(1) }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all duration-200 ${
                activeFilter === cat
                  ? 'bg-indigo-600/15 border border-indigo-500/30 text-indigo-400'
                  : 'bg-zinc-900 border border-zinc-850 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850'
              }`}
            >
              {cat === 'all' ? 'All categories' : cat}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
        {paginatedImages.map((img, i) => (
          <ImageThumb key={i} img={img} onClick={() => setSelected(img)} />
        ))}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-4 border-t border-zinc-900 mt-4">
          <span className="text-[10px] text-zinc-500 font-mono">
            Page {safePage} of {totalPages} · {filteredImages.length} total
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

      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 backdrop-blur-md p-4 animate-fadeIn"
          onClick={() => setSelected(null)}
        >
          <div
            className="relative max-w-4xl w-full bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl grid grid-cols-1 md:grid-cols-5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Image display */}
            <div className="md:col-span-3 bg-zinc-900/40 flex items-center justify-center min-h-[300px] max-h-[500px]">
              <img
                src={selected.id ? `/api/images/${selected.id}/image` : selected.url}
                alt={selected.prompt}
                className="max-h-[500px] w-full object-contain"
              />
            </div>

            {/* Sidebar Details Panel */}
            <div className="md:col-span-2 p-6 flex flex-col justify-between border-t md:border-t-0 md:border-l border-zinc-900 bg-zinc-950/50">
              <div className="space-y-4">
                <div>
                  <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-widest block mb-1">Category Target</span>
                  <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-zinc-900 border border-zinc-800 text-zinc-200">
                    {selected.categoryName}
                  </span>
                </div>

                {selected.suvicharText && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold text-amber-400 uppercase tracking-widest block">Hindi Suvichar</span>
                    <div className="rounded-xl bg-amber-950/20 border border-amber-900/30 p-3.5 text-sm text-amber-200 font-sans leading-relaxed text-center" dir="rtl">
                      <p>{selected.suvicharText}</p>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest block">Agent Generation Prompt</span>
                  <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-3.5 text-xs text-zinc-300 font-sans leading-relaxed relative group/prompt max-h-48 overflow-y-auto custom-scrollbar">
                    <p>{selected.prompt}</p>
                    <button
                      onClick={() => copyPrompt(selected.prompt)}
                      className="absolute right-2.5 top-2.5 p-1.5 rounded-lg bg-zinc-950/85 border border-zinc-850 hover:border-zinc-700 text-zinc-400 hover:text-indigo-400 opacity-0 group-hover/prompt:opacity-100 transition-all duration-200"
                      title="Copy full prompt"
                    >
                      {copied ? (
                        <svg className="w-3.5 h-3.5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                        </svg>
                      ) : (
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-6 mt-6 border-t border-zinc-900 flex items-center justify-between text-[10px] text-zinc-600 font-mono">
                <span>GENERATED OUTPUT</span>
                <span>{new Date(selected.timestamp).toLocaleString()}</span>
              </div>
            </div>

            <button
              onClick={() => setSelected(null)}
              className="absolute top-4 right-4 bg-zinc-950/70 backdrop-blur-sm text-zinc-400 w-8 h-8 rounded-full border border-zinc-800 flex items-center justify-center hover:bg-zinc-900 hover:text-zinc-200 transition-colors cursor-pointer"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

