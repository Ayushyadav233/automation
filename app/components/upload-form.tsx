'use client'

import { useState, useRef } from 'react'

interface Props {
  onUploadComplete: () => void
}

export function UploadForm({ onUploadComplete }: Props) {
  const [uploading, setUploading] = useState(false)
  const [pasteMode, setPasteMode] = useState(false)
  const [jsonText, setJsonText] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function handleFileUpload(e: React.FormEvent) {
    e.preventDefault()
    const file = selectedFile || fileRef.current?.files?.[0]
    if (!file) return

    setUploading(true)
    const formData = new FormData()
    formData.append('file', file)

    try {
      const res = await fetch('/api/categories', { method: 'POST', body: formData })
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.error || `Upload failed (${res.status})`)
      }
      setSelectedFile(null)
      if (fileRef.current) fileRef.current.value = ''
      onUploadComplete()
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  async function handlePasteUpload(e: React.FormEvent) {
    e.preventDefault()
    if (!jsonText.trim()) return

    setUploading(true)
    let data
    try {
      data = JSON.parse(jsonText)
      if (!Array.isArray(data)) data = [data]
    } catch {
      alert('Invalid JSON. Must be a valid JSON array: [{"name": "CategoryName", "description": "CategoryDescription"}]')
      setUploading(false)
      return
    }

    for (const item of data) {
      if (!item.name || !item.description) {
        alert('Each item must have both "name" and "description" fields.')
        setUploading(false)
        return
      }
    }

    try {
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!res.ok) throw new Error('Upload failed')
      setJsonText('')
      onUploadComplete()
    } catch {
      alert('Failed to upload categories. Please try again.')
    } finally {
      setUploading(false)
    }
  }

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true)
    } else if (e.type === 'dragleave') {
      setDragActive(false)
    }
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0]
      if (file.name.endsWith('.csv') || file.name.endsWith('.json') || file.name.endsWith('.xlsx')) {
        setSelectedFile(file)
      } else {
        alert('Only CSV or JSON files are allowed.')
      }
    }
  }

  const selectFileManually = () => {
    fileRef.current?.click()
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 backdrop-blur-md p-6 shadow-2xl relative overflow-hidden transition-all duration-300 hover:border-zinc-700">
      {/* Glow decorative effect */}
      <div className="absolute top-0 right-0 w-24 h-24 bg-indigo-500/5 rounded-full blur-2xl -mr-6 -mt-6 pointer-events-none" />
      
      <div className="flex items-center gap-2 mb-4">
        <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-400">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 13h6m-3-3v6m-9 1V4a2 2 0 012-2h6l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
          </svg>
        </div>
        <div>
          <h2 className="text-base font-semibold text-zinc-100">Upload Categories</h2>
          <p className="text-xs text-zinc-500">Add categories to generate items</p>
        </div>
      </div>

      <div className="mb-5 flex p-0.5 rounded-lg bg-zinc-900 border border-zinc-800">
        <button
          onClick={() => {
            setPasteMode(false)
            setSelectedFile(null)
          }}
          className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-medium rounded-md transition-all duration-200 ${
            !pasteMode
              ? 'bg-zinc-800 text-white shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
          </svg>
          File Import
        </button>
        <button
          onClick={() => setPasteMode(true)}
          className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-medium rounded-md transition-all duration-200 ${
            pasteMode
              ? 'bg-zinc-800 text-white shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          Paste JSON
        </button>
      </div>

      {!pasteMode ? (
        <form onSubmit={handleFileUpload} className="space-y-4">
          <div
            onDragEnter={handleDrag}
            onDragOver={handleDrag}
            onDragLeave={handleDrag}
            onDrop={handleDrop}
            onClick={selectFileManually}
            className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all duration-200 relative ${
              dragActive
                ? 'border-indigo-500 bg-indigo-500/5'
                : selectedFile
                ? 'border-emerald-500/60 bg-emerald-500/5'
                : 'border-zinc-800 hover:border-zinc-700 bg-zinc-900/30'
            }`}
          >
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.json,.xlsx"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  setSelectedFile(e.target.files[0])
                }
              }}
              className="hidden"
            />
            
            <div className="flex flex-col items-center justify-center gap-2">
              {selectedFile ? (
                <>
                  <div className="p-3 rounded-full bg-emerald-500/10 text-emerald-400">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <p className="text-sm font-medium text-zinc-200 max-w-full truncate px-4">
                    {selectedFile.name}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {(selectedFile.size / 1024).toFixed(1)} KB • Click to change
                  </p>
                </>
              ) : (
                <>
                  <div className="p-3 rounded-full bg-zinc-800/60 text-zinc-400">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                    </svg>
                  </div>
                  <p className="text-xs text-zinc-300 font-medium">
                    Drag and drop CSV or JSON, or <span className="text-indigo-400 hover:text-indigo-300">browse</span>
                  </p>
                  <p className="text-[10px] text-zinc-600">CSV formatted as name,description</p>
                </>
              )}
            </div>
          </div>

          <div className="flex gap-2">
            {selectedFile && (
              <button
                type="button"
                onClick={() => setSelectedFile(null)}
                className="px-3 py-2 text-xs font-semibold bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-400 rounded-lg hover:text-zinc-200 transition-colors"
              >
                Clear
              </button>
            )}
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="flex-1 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-zinc-800 text-zinc-100 disabled:text-zinc-500 font-semibold px-4 py-2.5 rounded-lg text-xs transition-all duration-200 shadow-lg shadow-indigo-600/10 active:scale-98"
            >
              {uploading ? (
                <>
                  <svg className="animate-spin h-3.5 w-3.5 text-zinc-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Uploading...
                </>
              ) : (
                'Import Categories'
              )}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handlePasteUpload} className="space-y-4">
          <div className="relative">
            <textarea
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder={`[\n  {\n    "name": "Steampunk Landscapes",\n    "description": "Retro-futuristic industrial machinery landscapes"\n  }\n]`}
              className="w-full h-32 rounded-xl bg-zinc-900/50 border border-zinc-800 px-3.5 py-3 text-zinc-200 text-xs font-mono placeholder-zinc-700 focus:outline-none focus:border-indigo-500/60 focus:ring-1 focus:ring-indigo-500/30 custom-scrollbar resize-none"
            />
          </div>
          
          <button
            type="submit"
            disabled={uploading || !jsonText.trim()}
            className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-zinc-800 text-zinc-100 disabled:text-zinc-500 font-semibold px-4 py-2.5 rounded-lg text-xs transition-all duration-200 shadow-lg shadow-indigo-600/10 active:scale-98"
          >
            {uploading ? (
              <>
                <svg className="animate-spin h-3.5 w-3.5 text-zinc-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                Uploading...
              </>
            ) : (
              'Upload JSON Object'
            )}
          </button>
        </form>
      )}

      <div className="mt-4 pt-3 border-t border-zinc-900 flex items-center gap-1.5 text-[10px] text-zinc-500">
        <svg className="w-3.5 h-3.5 text-indigo-500/60 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <span>Supports <code>.csv</code>, <code>.xlsx</code> (column header <code>name,description</code>) and <code>.json</code> array.</span>
      </div>
    </div>
  )
}

