'use client'

import { useEffect, useRef, useState, useMemo } from 'react'
import { AgentEvent } from '@/app/lib/types'

interface Props {
  events: AgentEvent[]
}

const agentStyles: Record<string, { badge: string; text: string; bg: string }> = {
  reasoning: {
    badge: 'bg-purple-500/10 border-purple-500/20 text-purple-400',
    text: 'text-purple-300',
    bg: 'bg-purple-500/5',
  },
  counting: {
    badge: 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400',
    text: 'text-cyan-300',
    bg: 'bg-cyan-500/5',
  },
  image: {
    badge: 'bg-amber-500/10 border-amber-500/20 text-amber-400',
    text: 'text-amber-300',
    bg: 'bg-amber-500/5',
  },
  video: {
    badge: 'bg-rose-500/10 border-rose-500/20 text-rose-400',
    text: 'text-rose-300',
    bg: 'bg-rose-500/5',
  },
  tts: {
    badge: 'bg-sky-500/10 border-sky-500/20 text-sky-400',
    text: 'text-sky-300',
    bg: 'bg-sky-500/5',
  },
  editor: {
    badge: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
    text: 'text-emerald-300',
    bg: 'bg-emerald-500/5',
  },
}

const typeIcons: Record<string, string> = {
  log: '⚙',
  progress: '⚡',
  complete: '✓',
  error: '✗',
}

export function ProgressDisplay({ events }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [filterAgent, setFilterAgent] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [events.length])

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      const matchAgent = filterAgent === 'all' || ev.agent === filterAgent
      const matchSearch =
        searchQuery === '' ||
        ev.message.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (ev.categoryName && ev.categoryName.toLowerCase().includes(searchQuery.toLowerCase()))
      return matchAgent && matchSearch
    })
  }, [events, filterAgent, searchQuery])

  if (events.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 backdrop-blur-md p-10 text-center shadow-2xl relative overflow-hidden">
        <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
          <div className="p-4 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-600 mb-4">
            <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
          <h3 className="text-zinc-200 text-sm font-semibold mb-1">Log Console Inactive</h3>
          <p className="text-zinc-500 text-xs">Awaiting agent orchestration start sequence...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 backdrop-blur-md shadow-2xl overflow-hidden transition-all duration-300 hover:border-zinc-700">
      {/* Console Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-6 py-4 border-b border-zinc-900 bg-zinc-900/10">
        <div className="flex items-center gap-3">
          <div className="flex gap-1.5 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-yellow-550/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80 animate-pulse" />
          </div>
          <span className="text-xs font-bold text-zinc-400 font-mono tracking-wider">
            AGENT_ORCHESTRATION_STREAM.log
          </span>
        </div>

        {/* Filters and Search */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Agent Filter pills */}
          <div className="flex p-0.5 rounded-lg bg-zinc-900 border border-zinc-850 text-[10px] font-semibold">
            {['all', 'reasoning', 'counting', 'image', 'video', 'tts', 'editor'].map((agent) => (
              <button
                key={agent}
                onClick={() => setFilterAgent(agent)}
                className={`px-2.5 py-1 rounded-md capitalize transition-all duration-150 ${
                  filterAgent === agent
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {agent}
              </button>
            ))}
          </div>

          {/* Search box */}
          <div className="relative rounded-lg bg-zinc-900 border border-zinc-850 px-2 py-1 flex items-center max-w-[180px]">
            <svg className="w-3 h-3 text-zinc-650 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              placeholder="Filter logs..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-transparent text-[10px] text-zinc-300 focus:outline-none w-full placeholder-zinc-700"
            />
          </div>
        </div>
      </div>

      {/* Console Display */}
      <div className="h-96 overflow-y-auto p-5 space-y-1.5 font-mono text-[11px] bg-black/40 custom-scrollbar leading-relaxed">
        {filteredEvents.length === 0 ? (
          <p className="text-zinc-600 text-center py-10">No matching logs found.</p>
        ) : (
          filteredEvents.map((event, i) => {
            const prompt = event.data?.prompt as string | undefined
            const imageUrl = event.data?.imageUrl as string | undefined
            const videoUrl = event.data?.videoUrl as string | undefined
            const hasDetail = prompt || imageUrl || videoUrl
            const isExpanded = expanded === i
            const style = agentStyles[event.agent] || {
              badge: 'bg-zinc-800 border-zinc-700 text-zinc-400',
              text: 'text-zinc-400',
              bg: 'bg-zinc-900/5',
            }

            return (
              <div key={i} className="group">
                <div
                  className={`flex gap-3 items-start py-1 px-2.5 rounded-lg border border-transparent transition-all duration-150 ${
                    event.type === 'error'
                      ? 'bg-rose-950/10 border-rose-950/20'
                      : event.type === 'complete'
                      ? 'bg-emerald-950/5 border-emerald-950/10'
                      : 'hover:bg-zinc-900/40 hover:border-zinc-850'
                  } ${hasDetail ? 'cursor-pointer' : ''}`}
                  onClick={() => hasDetail && setExpanded(isExpanded ? null : i)}
                >
                  {/* Timestamp */}
                  <span className="text-zinc-600 shrink-0 select-none">
                    [{new Date(event.timestamp).toLocaleTimeString()}]
                  </span>

                  {/* Agent Tag */}
                  <span className={`shrink-0 text-[9px] font-bold border px-1.5 py-0.2 rounded-md ${style.badge}`}>
                    {event.agent.toUpperCase()}
                  </span>

                  {/* Icon Indicator */}
                  <span className={`shrink-0 ${event.type === 'error' ? 'text-rose-500 font-bold' : event.type === 'complete' ? 'text-emerald-500' : 'text-zinc-500'}`}>
                    {typeIcons[event.type] || 'ℹ'}
                  </span>

                  {/* Log Message */}
                  <span className="text-zinc-350 min-w-0 break-words flex-1">
                    {event.categoryName && (
                      <span className="text-zinc-500 font-semibold">{event.categoryName}: </span>
                    )}
                    {event.message}
                    {hasDetail && (
                      <span className="text-[10px] text-indigo-400 ml-2 select-none group-hover:underline">
                        {isExpanded ? 'Collapse ▲' : 'Details ▼'}
                      </span>
                    )}
                  </span>
                </div>

                {/* Details Section */}
                {isExpanded && (
                  <div className="ml-12 mt-1 mb-2.5 p-3.5 rounded-xl border border-zinc-900 bg-zinc-950/80 space-y-3.5 animate-fadeIn max-w-[90%]">
                    {prompt && (
                      <div>
                        <span className="text-indigo-400 text-[9px] font-bold tracking-wider uppercase block mb-1">Generated Prompt Context</span>
                        <p className="text-zinc-400 text-[11px] leading-relaxed whitespace-pre-wrap break-words bg-zinc-900/60 p-3 rounded-lg border border-zinc-850">
                          {prompt}
                        </p>
                      </div>
                    )}
                    {imageUrl && (
                      <div className="flex flex-col sm:flex-row sm:items-center gap-4 bg-zinc-900/60 p-3 rounded-lg border border-zinc-850">
                        <div className="shrink-0 w-16 h-16 rounded-lg overflow-hidden border border-zinc-800 bg-zinc-950">
                          <img src={imageUrl} alt="Result preview" className="w-full h-full object-cover" />
                        </div>
                        <div className="space-y-1 min-w-0">
                          <span className="text-amber-500 text-[9px] font-bold tracking-wider uppercase block">Image URL Result</span>
                          <a
                            href={imageUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-zinc-500 hover:text-indigo-400 text-[10px] break-all block truncate underline"
                          >
                            {imageUrl}
                          </a>
                        </div>
                      </div>
                    )}
                    {videoUrl && (
                      <div className="flex flex-col sm:flex-row sm:items-center gap-4 bg-zinc-900/60 p-3 rounded-lg border border-zinc-850">
                        <div className="shrink-0 w-16 h-16 rounded-lg overflow-hidden border border-zinc-800 bg-zinc-950 flex items-center justify-center text-2xl">
                          🎬
                        </div>
                        <div className="space-y-1 min-w-0">
                          <span className="text-rose-500 text-[9px] font-bold tracking-wider uppercase block">Video URL Result</span>
                          <a
                            href={videoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-zinc-500 hover:text-indigo-400 text-[10px] break-all block truncate underline"
                          >
                            {videoUrl}
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}

