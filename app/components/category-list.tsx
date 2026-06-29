'use client'

import { useState } from 'react'
import { Category, GenerationMode } from '@/app/lib/types'

interface Props {
  categories: Category[]
  onDelete: (id: string) => void
  onClear: () => void
  onGenerateMore: (id: string, videoLength?: number, audioMode?: 'dialogue' | 'music') => void
  onUpdateTarget: (id: string, target: number, field?: 'targetCount' | 'videoTargetCount') => void
  onCancel?: () => void
  generating: boolean
  mode: GenerationMode
  videoLength?: number
  audioMode?: 'dialogue' | 'music'
}

const statusBadges: Record<string, { bg: string; text: string; dot: string }> = {
  pending: {
    bg: 'bg-yellow-500/5 border-yellow-500/20',
    text: 'text-yellow-500',
    dot: 'bg-yellow-500',
  },
  generating: {
    bg: 'bg-indigo-500/5 border-indigo-500/20',
    text: 'text-indigo-400',
    dot: 'bg-indigo-400 animate-pulse',
  },
  completed: {
    bg: 'bg-emerald-500/5 border-emerald-500/20',
    text: 'text-emerald-400',
    dot: 'bg-emerald-400',
  },
  error: {
    bg: 'bg-rose-500/5 border-rose-500/20',
    text: 'text-rose-400',
    dot: 'bg-rose-500',
  },
}

export function CategoryList({ categories, onDelete, onClear, onGenerateMore, onUpdateTarget, onCancel, generating, mode, videoLength = 30, audioMode }: Props) {
  const [editingTarget, setEditingTarget] = useState<string | null>(null)
  const [targetInput, setTargetInput] = useState('')
  const isVideo = mode === 'video'

  if (categories.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 backdrop-blur-md p-10 text-center shadow-2xl relative overflow-hidden">
        <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
          <div className="p-4 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-600 mb-4">
            <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
            </svg>
          </div>
          <h3 className="text-zinc-200 text-sm font-semibold mb-1">No Categories Uploaded</h3>
          <p className="text-zinc-500 text-xs mb-4">Upload a CSV or paste JSON categories to trigger the auto-image-generation agents.</p>
        </div>
      </div>
    )
  }

  const startEdit = (cat: Category) => {
    setEditingTarget(cat.id)
    setTargetInput(String(cat.targetCount))
  }

  const saveTarget = (id: string) => {
    const val = parseInt(targetInput)
    if (val > 0) {
      onUpdateTarget(id, val, isVideo ? 'videoTargetCount' : 'targetCount')
    }
    setEditingTarget(null)
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 backdrop-blur-md shadow-2xl overflow-hidden transition-all duration-300 hover:border-zinc-700">
      <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-900 bg-zinc-900/10">
        <div className="flex items-center gap-2.5">
          <h2 className="text-base font-semibold text-zinc-100 font-sans">
            {isVideo ? 'Video Categories Directory' : 'Image Categories Directory'}
          </h2>
          <span className="bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs px-2.5 py-0.5 rounded-full font-medium">
            {categories.length} Total
          </span>
        </div>
        <button
          onClick={onClear}
          className="flex items-center gap-1.5 text-zinc-500 hover:text-rose-400 text-xs font-semibold px-2 py-1.5 rounded-lg transition-colors duration-200 hover:bg-rose-500/5"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
          Clear Workspace
        </button>
      </div>

      <div className="overflow-x-auto custom-scrollbar">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="text-zinc-500 text-[10px] uppercase font-bold tracking-wider border-b border-zinc-900 bg-zinc-900/20">
              <th className="px-6 py-3.5">Category Title</th>
              <th className="px-6 py-3.5">Description Context</th>
              <th className="px-6 py-3.5">Status Check</th>
              <th className="px-6 py-3.5">Progress Metric</th>
              <th className="px-6 py-3.5">Max {isVideo ? 'Videos' : 'Images'}</th>
              <th className="px-6 py-3.5 text-right">Actions Panel</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-900 text-xs">
            {categories.map((cat) => {
              const displayStatus = isVideo ? cat.videoStatus : cat.status
              const badge = statusBadges[displayStatus] || statusBadges.pending

              return (
                <tr key={cat.id} className="hover:bg-zinc-900/20 transition-colors duration-150 group">
                  {/* Title */}
                  <td className="px-6 py-4 font-semibold text-zinc-200 font-sans max-w-[160px] truncate">
                    {cat.name}
                  </td>
                  
                  {/* Description */}
                  <td className="px-6 py-4 text-zinc-500 max-w-[240px] truncate" title={cat.description}>
                    {cat.description}
                  </td>

                  {/* Status Badge */}
                  <td className="px-6 py-4">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-semibold ${badge.bg} ${badge.text}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                      {displayStatus}
                    </span>
                  </td>

                  {/* Visual Progress Bar */}
                  <td className="px-6 py-4 min-w-[180px]">
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                        <span>{isVideo ? cat.videoCount : cat.currentCount} / {isVideo ? cat.videoTargetCount : cat.targetCount} {isVideo ? 'videos' : 'images'}</span>
                        <span>{Math.round(Math.min(100, Math.max(0, ((isVideo ? cat.videoCount : cat.currentCount) / (isVideo ? cat.videoTargetCount : cat.targetCount)) * 100)))}%</span>
                      </div>
                      <div className="w-full bg-zinc-900 rounded-full h-1.5 overflow-hidden border border-zinc-800">
                        <div
                          className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-500 rounded-full transition-all duration-300"
                          style={{ width: `${Math.min(100, Math.max(0, ((isVideo ? cat.videoCount : cat.currentCount) / (isVideo ? cat.videoTargetCount : cat.targetCount)) * 100))}%` }}
                        />
                      </div>
                    </div>
                  </td>

                  {/* Inline Target Edit */}
                  <td className="px-6 py-4">
                    {editingTarget === cat.id ? (
                      <input
                        type="number"
                        value={targetInput}
                        onChange={(e) => setTargetInput(e.target.value)}
                        onBlur={() => saveTarget(cat.id)}
                        onKeyDown={(e) => e.key === 'Enter' && saveTarget(cat.id)}
                        className="w-20 rounded-md bg-zinc-900 border border-zinc-800 px-2 py-1 text-zinc-200 text-xs font-mono focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/20"
                        min={1}
                        autoFocus
                      />
                    ) : (
                      <div className="flex items-center gap-1 group/edit">
                        <button
                          onClick={() => startEdit(cat)}
                          className="text-zinc-300 font-mono border border-transparent hover:border-zinc-800 hover:bg-zinc-900/60 px-2.5 py-1 rounded-md text-xs transition-all duration-150 flex items-center gap-1.5"
                          title="Click to edit target count"
                        >
                          {isVideo ? cat.videoTargetCount : cat.targetCount}
                          <svg className="w-3 h-3 text-zinc-600 group-hover/edit:text-indigo-400 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                          </svg>
                        </button>
                      </div>
                    )}
                  </td>

                  {/* Actions */}
                  <td className="px-6 py-4 text-right">
                    <div className="flex items-center justify-end gap-2.5">
                      {displayStatus === 'generating' && onCancel ? (
                        <button
                          onClick={onCancel}
                          className="inline-flex items-center gap-1 bg-rose-950/20 border border-rose-900/40 hover:border-rose-500 hover:bg-rose-500/10 text-rose-400 px-3 py-1.5 rounded-lg text-[10px] font-semibold transition-all duration-200 active:scale-98 cursor-pointer font-sans"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                          </svg>
                          Cancel
                        </button>
                      ) : (
                        <button
                          onClick={() => onGenerateMore(cat.id, isVideo ? videoLength : undefined, audioMode)}
                          disabled={generating}
                          className="inline-flex items-center gap-1 bg-zinc-900 border border-zinc-800 hover:border-indigo-500/40 text-indigo-400 hover:bg-indigo-500/5 disabled:bg-transparent disabled:text-zinc-600 disabled:border-zinc-900 px-3 py-1.5 rounded-lg text-[10px] font-semibold transition-all duration-200 active:scale-98 cursor-pointer font-sans"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                          </svg>
                          Generate More
                        </button>
                      )}
                      
                      <button
                        onClick={() => onDelete(cat.id)}
                        className="p-1.5 text-zinc-600 hover:text-rose-400 hover:bg-rose-500/5 rounded-lg transition-all duration-200"
                        title="Delete Category"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

