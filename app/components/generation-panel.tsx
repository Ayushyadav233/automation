'use client'

import { useState } from 'react'
import { GenerationMode } from '@/app/lib/types'

const VIDEO_OPTIONS = [
  { value: 10, label: '10s', desc: 'Single scene' },
  { value: 30, label: '30s', desc: '3 scenes · 4 images each' },
  { value: 60, label: '60s', desc: '6 scenes · 4 images each' },
] as const

interface Props {
  onStart: (targetCount: number, videoLength: number, audioMode?: 'dialogue' | 'music') => void
  onPause: () => void
  onResume: () => void
  onCancel: () => void
  running: boolean
  paused: boolean
  hasCategories: boolean
  defaultTarget: number
  mode: GenerationMode
  audioMode?: 'dialogue' | 'music'
  onAudioModeChange?: (mode: 'dialogue' | 'music') => void
}

export function GenerationPanel({ onStart, onPause, onResume, onCancel, running, paused, hasCategories, defaultTarget, mode, audioMode = 'dialogue', onAudioModeChange }: Props) {
  const [videoLength, setVideoLength] = useState(30)

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 backdrop-blur-md p-6 shadow-2xl relative overflow-hidden transition-all duration-300 hover:border-zinc-700">
      {/* Decorative radial background glow */}
      <div className={`absolute top-0 right-0 w-24 h-24 rounded-full blur-2xl -mr-6 -mt-6 pointer-events-none ${
        mode === 'video' ? 'bg-purple-500/5' : 'bg-blue-500/5'
      }`} />

      <div className="flex items-center gap-2 mb-4">
        <div className={`p-2 rounded-lg ${mode === 'video' ? 'bg-purple-500/10 text-purple-400' : 'bg-blue-500/10 text-blue-400'}`}>
          {mode === 'video' ? (
            <svg className="w-5 h-5 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 00-2 2z" />
            </svg>
          ) : (
            <svg className="w-5 h-5 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          )}
        </div>
        <div>
          <h2 className="text-base font-semibold text-zinc-100 font-sans">
            {mode === 'video' ? 'Video Engine Panel' : 'Image Engine Panel'}
          </h2>
          <p className="text-xs text-zinc-500">
            {mode === 'video' ? 'Choose video duration from options below' : 'Start image generation for all pending categories'}
          </p>
        </div>
      </div>

      <div className="space-y-4">
        {mode === 'video' && (
          <>
            <div>
              <label className="block text-xs font-semibold text-zinc-400 mb-2 uppercase tracking-wider">
                Video Duration
              </label>
              <div className="grid grid-cols-3 gap-2">
                {VIDEO_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setVideoLength(opt.value)}
                    disabled={running}
                    className={`rounded-lg border px-3 py-2.5 text-xs font-semibold transition-all duration-200 text-left ${
                      videoLength === opt.value
                        ? 'bg-purple-600/20 border-purple-500/60 text-purple-300 shadow-sm shadow-purple-950/30'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-300'
                    } ${running ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    <span className="block text-sm">{opt.label}</span>
                    <span className="block text-[9px] text-zinc-500 mt-0.5 font-normal">{opt.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-400 mb-2 uppercase tracking-wider">
                Audio Generation Mode <span className="text-rose-500 font-bold">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => onAudioModeChange?.('dialogue')}
                  className={`flex flex-col items-center justify-center p-3 rounded-lg border text-xs font-semibold transition-all duration-200 cursor-pointer ${
                    audioMode === 'dialogue'
                      ? 'bg-purple-650/20 border-purple-500 text-purple-300 shadow-sm shadow-purple-950/35'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-300'
                  } ${running ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <span className="text-base mb-1">🎙️</span>
                  <span className="font-bold">Dialogue</span>
                  <span className="text-[9px] text-zinc-500 font-normal mt-0.5">Sarvam TTS Voiceover</span>
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => onAudioModeChange?.('music')}
                  className={`flex flex-col items-center justify-center p-3 rounded-lg border text-xs font-semibold transition-all duration-200 cursor-pointer ${
                    audioMode === 'music'
                      ? 'bg-purple-650/20 border-purple-500 text-purple-300 shadow-sm shadow-purple-950/35'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-300'
                  } ${running ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <span className="text-base mb-1">🎵</span>
                  <span className="font-bold">Music</span>
                  <span className="text-[9px] text-zinc-500 font-normal mt-0.5">Lyria 3 Scene Music</span>
                </button>
              </div>
            </div>
          </>
        )}

        <div className="pt-2">
          {!running ? (
            <button
              onClick={() => onStart(mode === 'image' ? defaultTarget : 1, videoLength, audioMode)}
              disabled={!hasCategories || (mode === 'video' && !audioMode)}
              className={`w-full flex items-center justify-center gap-2 text-zinc-100 font-semibold px-4 py-3 rounded-lg text-xs transition-all duration-200 shadow-lg active:scale-98 cursor-pointer ${
                mode === 'video'
                  ? 'bg-purple-650 hover:bg-purple-550 disabled:bg-zinc-850 disabled:text-zinc-600 disabled:cursor-not-allowed shadow-purple-950/20'
                  : 'bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-850 disabled:text-zinc-600 disabled:cursor-not-allowed shadow-blue-950/20'
              }`}
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
              Start {mode === 'video' ? 'Video' : 'Image'} generation
            </button>
          ) : (
            <div className="flex gap-2">
              {!paused ? (
                <button
                  onClick={onPause}
                  className="flex-1 flex items-center justify-center gap-2 bg-yellow-600 hover:bg-yellow-500 text-zinc-100 font-semibold px-4 py-3 rounded-lg text-xs transition-all duration-200 active:scale-98 shadow-lg shadow-yellow-950/20 cursor-pointer"
                >
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                  </svg>
                  Pause Engine
                </button>
              ) : (
                <button
                  onClick={onResume}
                  className={`flex-1 flex items-center justify-center gap-2 text-zinc-100 font-semibold px-4 py-3 rounded-lg text-xs transition-all duration-200 active:scale-98 shadow-lg cursor-pointer ${
                    mode === 'video' ? 'bg-purple-600 hover:bg-purple-500 shadow-purple-950/20' : 'bg-blue-600 hover:bg-blue-500 shadow-blue-950/20'
                  }`}
                >
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                  Resume Engine
                </button>
              )}
              <button
                onClick={onCancel}
                className="flex-1 flex items-center justify-center gap-2 bg-zinc-900 border border-zinc-800 hover:border-rose-900/40 hover:bg-rose-950/10 text-rose-400 font-semibold px-4 py-3 rounded-lg text-xs transition-all duration-200 active:scale-98 shadow-lg cursor-pointer"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
                Cancel Generation
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-zinc-900 flex items-center gap-2">
        <span className="relative flex h-2 w-2">
          {running && !paused ? (
            <>
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                mode === 'video' ? 'bg-purple-400' : 'bg-blue-400'
              }`}></span>
              <span className={`relative inline-flex rounded-full h-2 w-2 ${
                mode === 'video' ? 'bg-purple-500' : 'bg-blue-500'
              }`}></span>
            </>
          ) : paused ? (
            <span className="relative inline-flex rounded-full h-2 w-2 bg-yellow-500"></span>
          ) : (
            <span className="relative inline-flex rounded-full h-2 w-2 bg-zinc-600"></span>
          )}
        </span>
        <span className="text-[10px] text-zinc-500 font-mono uppercase tracking-wider">
          {running && !paused ? 'Engine Status: Orchestrating' : paused ? 'Engine Status: Paused' : 'Engine Status: Standby'}
        </span>
      </div>
    </div>
  )
}

