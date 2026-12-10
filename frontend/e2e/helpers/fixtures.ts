import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const FIXTURES_DIR = path.resolve(__dirname, '../fixtures')

function crc32(buf: Buffer): number {
  let c = ~0
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
  }
  return ~c >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])))
  return Buffer.concat([len, typeBuf, data, crc])
}

/** Valid solid 100×100 PNG (RGBA yellow-ish). */
function makePng100(): Buffer {
  const width = 100
  const height = 100
  const row = Buffer.alloc(1 + width * 4)
  row[0] = 0
  for (let x = 0; x < width; x++) {
    const i = 1 + x * 4
    row[i] = 250
    row[i + 1] = 204
    row[i + 2] = 21
    row[i + 3] = 255
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => Buffer.from(row)))
  const compressed = zlib.deflateSync(raw)
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

const FILES = [
  'test-logo.png',
  'test-dish.png',
  'test-receipt.png',
  'test-package.png',
] as const

export type FixtureName = (typeof FILES)[number]

/** Writes PNG fixtures under frontend/e2e/fixtures/ (idempotent). */
export function ensurePngFixtures(): Record<FixtureName, string> {
  fs.mkdirSync(FIXTURES_DIR, { recursive: true })
  const png = makePng100()
  const paths = {} as Record<FixtureName, string>
  for (const name of FILES) {
    const target = path.join(FIXTURES_DIR, name)
    if (!fs.existsSync(target) || fs.statSync(target).size < 64) {
      fs.writeFileSync(target, png)
    }
    paths[name] = target
  }
  return paths
}

export const DASHBOARD_ORIGIN =
  process.env.E2E_DASHBOARD_ORIGIN || 'https://dashboard.ibistro.test.treex.com.mx'

export const PUBLIC_ORIGIN =
  process.env.E2E_PUBLIC_ORIGIN || 'https://ibistro.test.treex.com.mx'

export const NUNA_ORIGIN = process.env.E2E_NUNA_ORIGIN || 'https://test.treex.com.mx'

export const DEFAULT_PASSWORD = process.env.E2E_PASSWORD || 'E2eTest!Pass123'
