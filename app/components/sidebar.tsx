'use client'

export type ViewType = 'images' | 'videos' | 'logs'

interface SidebarProps {
  activeView: ViewType
  onViewChange: (view: ViewType) => void
  counts: { images: number; videos: number; logs: number; categories: number }
  isOpen: boolean
  onClose: () => void
}

interface NavItem {
  id: ViewType
  label: string
  icon: React.ReactNode
}

export function Sidebar({ activeView, onViewChange, counts, isOpen, onClose }: SidebarProps) {
  const navItems: NavItem[] = [
    {
      id: 'images',
      label: 'Image Workspace',
      icon: (
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      ),
    },
    {
      id: 'videos',
      label: 'Video Workspace',
      icon: (
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z" />
        </svg>
      ),
    },
    {
      id: 'logs',
      label: 'Live Stream Logs',
      icon: (
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      ),
    },
  ]


  return (
    <>
      {/* Mobile background overlay */}
      {isOpen && <div className="fixed inset-0 bg-black/60 z-30 md:hidden" onClick={onClose} />}
      
      <aside
        className={`fixed left-0 top-0 w-60 h-screen border-r border-zinc-900 bg-zinc-950/80 backdrop-blur-md flex flex-col justify-between shrink-0 z-40 transition-transform duration-300 md:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-6">
          {/* Brand Logo Header */}
          <div className="flex items-center justify-between mb-8">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
                <svg className="w-5 h-5 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
                </svg>
              </div>
              <div>
                <span className="font-bold tracking-tight text-xs text-zinc-200">NEXUS IMAGEGEN</span>
                <p className="text-[8px] text-zinc-500 font-mono tracking-widest uppercase">Agent Automation</p>
              </div>
            </div>
            {/* Close button for mobile views */}
            <button onClick={onClose} className="text-zinc-400 hover:text-white p-1 md:hidden">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Navigation Group */}
          <nav className="space-y-1">
            {navItems.map((item) => {
              const badge =
                item.id === 'images' ? counts.images
                : item.id === 'videos' ? counts.videos
                : item.id === 'logs' ? counts.logs
                : item.id === 'categories' ? counts.categories
                : null

              const isActive = activeView === item.id

              return (
                <button
                  key={item.id}
                  onClick={() => {
                    onViewChange(item.id)
                    onClose()
                  }}
                  className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-xs font-semibold transition-all duration-200 ${
                    isActive
                      ? 'bg-indigo-650 text-white shadow-lg shadow-indigo-650/15'
                      : 'text-zinc-450 hover:text-zinc-200 hover:bg-zinc-900/60'
                  }`}
                >
                  <span className={`shrink-0 ${isActive ? 'text-white' : 'text-zinc-500 group-hover:text-zinc-350'}`}>
                    {item.icon}
                  </span>
                  <span className="flex-1 text-left">{item.label}</span>
                  {badge !== null && badge > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-medium ${
                      isActive ? 'bg-indigo-700/50 text-zinc-250' : 'bg-zinc-900 border border-zinc-800 text-zinc-500'
                    }`}>
                      {badge}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Sidebar Footer */}
        <div className="p-6 border-t border-zinc-900/80 bg-zinc-900/10">
          <div className="flex items-center gap-3">
            <div className="relative shrink-0 flex items-center justify-center w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 text-[10px] font-bold text-zinc-400">
              AD
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-350 truncate">Administrator</p>
              <p className="text-[9px] text-zinc-650 truncate font-mono">active_session_root</p>
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}

