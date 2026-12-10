import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const RUN_STATE_PATH = path.resolve(__dirname, '../.run-state.json')

export type GiroRunState = {
  giro: string
  slug: string
  email: string
  phone: string
  businessName: string
}

export type RunState = {
  ts: string
  giros: Record<string, GiroRunState>
}

export function loadRunState(): RunState {
  if (!fs.existsSync(RUN_STATE_PATH)) {
    return { ts: String(Date.now()), giros: {} }
  }
  return JSON.parse(fs.readFileSync(RUN_STATE_PATH, 'utf8')) as RunState
}

export function saveGiroState(entry: GiroRunState): void {
  const current = loadRunState()
  current.giros[entry.giro] = entry
  fs.mkdirSync(path.dirname(RUN_STATE_PATH), { recursive: true })
  fs.writeFileSync(RUN_STATE_PATH, JSON.stringify(current, null, 2))
}
