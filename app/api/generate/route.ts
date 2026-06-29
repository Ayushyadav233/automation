import { NextRequest } from 'next/server'
import { getCategories, getSession, updateSession } from '@/app/lib/store'
import { processCategory } from '@/app/lib/agents'
import { processVideoCategory } from '@/app/lib/video-pipeline'
import { AgentEvent } from '@/app/lib/types'

export const dynamic = 'force-dynamic'
export const maxDuration = 600

function createSSEMessage(event: AgentEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`
}

export async function POST(request: NextRequest) {
  const body = await request.json()
  const mode: 'image' | 'video' = body.mode || 'image'
  const audioMode: 'dialogue' | 'music' = body.audioMode || 'dialogue'
  const targetCount = body.targetCount ?? (await getSession()).config.targetPerCategory
  const videoLength = body.videoLength ?? 60
  const singleCategoryId: string | undefined = body.categoryId

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: AgentEvent) => {
        // Log to IDE terminal (Next.js server-side console)
        const time = new Date(event.timestamp).toLocaleTimeString()
        const agent = event.agent.toUpperCase()
        const category = event.categoryName ? ` [${event.categoryName}]` : ''
        const typeSymbol = event.type === 'error' ? '❌' : event.type === 'complete' ? '✅' : 'ℹ️'
        
        console.log(`[SSE Log] ${time} | ${typeSymbol} ${agent}${category} - ${event.message}`)
        
        if (event.data?.prompt) {
          console.log(`   └─ Prompt: ${event.data.prompt}`)
        }
        if (event.data?.imageUrl) {
          console.log(`   └─ Image: ${event.data.imageUrl}`)
        }
        if (event.data?.videoUrl) {
          console.log(`   └─ Video: ${event.data.videoUrl}`)
        }

        try {
          controller.enqueue(new TextEncoder().encode(createSSEMessage(event)))
        } catch {
          // Client disconnected, controller is closed — ignore silently
        }
      }

      // Abort processing when client disconnects
      request.signal.addEventListener('abort', () => {
        try { controller.close() } catch {}
      })

      try {
        const session = await getSession()
        if (session.status === 'paused') {
          send({ type: 'log', agent: 'reasoning', categoryId: '', categoryName: '', message: 'Session was paused — auto-resuming', timestamp: new Date().toISOString() })
        }

        await updateSession({ status: 'running', targetPerCategory: targetCount })

        let allCategories = await getCategories()
        const statusField = mode === 'video' ? 'videoStatus' : 'status'
        let pending = singleCategoryId
          ? allCategories.filter((c) => c.id === singleCategoryId)
          : allCategories.filter((c) => (mode === 'video' ? c.videoStatus : c.status) === 'pending').slice(0, 1)

        if (singleCategoryId && pending.length === 1) {
          const { updateCategory } = await import('@/app/lib/store')
          const update = mode === 'video' ? { videoStatus: 'pending' as const, error: undefined } : { status: 'pending' as const, error: undefined }
          await updateCategory(pending[0].id, update)
          pending = [pending[0]]
        }

        if (pending.length === 0) {
          send({ type: 'error', agent: 'reasoning', categoryId: '', categoryName: '', message: 'No categories to process', timestamp: new Date().toISOString() })
          return
        }

        const total = pending.length
        let completed = 0

        for (const category of pending) {
          const currentSession = await getSession()
          if (currentSession.status === 'paused') {
            send({ type: 'log', agent: 'reasoning', categoryId: '', categoryName: '', message: 'Generation paused by user', timestamp: new Date().toISOString() })
            break
          }
          if (currentSession.status === 'idle') {
            send({ type: 'log', agent: 'reasoning', categoryId: '', categoryName: '', message: 'Generation cancelled by user', timestamp: new Date().toISOString() })
            break
          }

          send({ type: 'log', agent: 'reasoning', categoryId: category.id, categoryName: category.name, message: `Starting ${mode} generation ${completed + 1}/${total}`, timestamp: new Date().toISOString() })

          // Use category's own target from table — separate for image vs video
          const categoryTarget = mode === 'video' ? (category.videoTargetCount || category.targetCount) : category.targetCount

          if (mode === 'video') {
            await processVideoCategory(category, categoryTarget, videoLength, audioMode, send)
          } else {
            await processCategory(category, categoryTarget, send)
          }

          completed++
          const updated = await getCategories()
          send({
            type: 'progress', agent: 'reasoning', categoryId: '_session', categoryName: '',
            message: `${completed}/${total} categories done`,
            data: { total, completed, categories: updated } as unknown as Record<string, unknown>,
            timestamp: new Date().toISOString(),
          })
        }

        console.log(`[Generate] ✅ ${mode} mode: ${completed} categories processed`)
        await updateSession({ status: 'completed' })
        send({
          type: 'complete', agent: 'reasoning', categoryId: '_session', categoryName: '',
          message: `${mode === 'video' ? 'Video' : 'Image'} generation complete`,
          data: { session: await getSession() } as unknown as Record<string, unknown>,
          timestamp: new Date().toISOString(),
        })
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Unknown error'
        console.error('[Generate] ❌ Error:', errMsg)
        send({ type: 'error', agent: 'reasoning', categoryId: '', categoryName: '', message: errMsg, timestamp: new Date().toISOString() })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  })
}
