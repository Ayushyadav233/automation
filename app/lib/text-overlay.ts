import sharp from 'sharp'
import path from 'path'
import fs from 'fs/promises'
import { downloadImage, ensureDir } from './fs-utils'

const FONT_FAMILIES = "'Nirmala UI', 'Noto Sans Devanagari', 'Mangal', 'Arial Unicode MS', sans-serif"

interface OverlayResult {
  filePath: string
  publicUrl: string
}

export async function overlayTextOnImage(
  imageUrl: string,
  text: string,
  categorySlug: string,
  uniqueId: string,
): Promise<OverlayResult> {
  const outputDir = path.join(process.cwd(), 'public', 'generated', 'suvichar', categorySlug)
  await ensureDir(outputDir)

  const tempPath = path.join(outputDir, `temp_${uniqueId}`)
  const downloadedPath = await downloadImage(imageUrl, tempPath)

  const outputFilename = `${uniqueId}.jpg`
  const outputPath = path.join(outputDir, outputFilename)

  const metadata = await sharp(downloadedPath).metadata()
  const width = metadata.width || 1024
  const height = metadata.height || 1024

  const lines = wrapText(text, 28)
  const fontSize = Math.max(32, Math.min(56, Math.round(width / 22)))
  const lineHeight = Math.round(fontSize * 1.4)
  const padding = Math.round(fontSize * 0.8)
  const textBlockHeight = lines.length * lineHeight + padding * 2
  const textAreaHeight = Math.min(textBlockHeight, Math.round(height * 0.55))
  const startY = height - textAreaHeight - Math.round(height * 0.03)

  const svgLines = lines.map((line, i) => {
    const y = startY + padding + i * lineHeight + fontSize
    const escaped = escapeXml(line)
    return `<text x="50%" y="${y}" text-anchor="middle" font-family="${FONT_FAMILIES}" font-size="${fontSize}" fill="white" font-weight="bold">${escaped}</text>`
  }).join('\n')

  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="grad" x1="0%" y1="100%" x2="0%" y2="0%">
      <stop offset="0%" style="stop-color:rgba(0,0,0,0.85);stop-opacity:0.85" />
      <stop offset="60%" style="stop-color:rgba(0,0,0,0.4);stop-opacity:0.4" />
      <stop offset="100%" style="stop-color:rgba(0,0,0,0);stop-opacity:0" />
    </linearGradient>
    <filter id="shadow">
      <feDropShadow dx="2" dy="3" stdDeviation="4" flood-color="black" flood-opacity="0.9"/>
    </filter>
    <filter id="glow">
      <feGaussianBlur stdDeviation="1" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  </defs>
  <rect x="0" y="${startY}" width="${width}" height="${textAreaHeight}" fill="url(#grad)" rx="0"/>
  <g filter="url(#shadow)" font-family="${FONT_FAMILIES}">
    ${svgLines}
  </g>
</svg>`

  await sharp(downloadedPath)
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .jpeg({ quality: 92 })
    .toFile(outputPath)

  await fs.unlink(downloadedPath).catch(() => {})

  const publicUrl = `/generated/suvichar/${categorySlug}/${outputFilename}`
  return { filePath: outputPath, publicUrl }
}

function wrapText(text: string, maxCharsPerLine: number): string[] {
  const words = text.split(' ')
  const lines: string[] = []
  let currentLine = ''

  for (const word of words) {
    const candidate = currentLine ? currentLine + ' ' + word : word
    if (candidate.length <= maxCharsPerLine) {
      currentLine = candidate
    } else {
      if (currentLine) lines.push(currentLine)
      currentLine = word
    }
  }
  if (currentLine) lines.push(currentLine)
  if (lines.length === 0 && text) lines.push(text)

  return lines
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}
