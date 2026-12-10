import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const SSH_HOST = process.env.E2E_SSH_HOST || 'root@108.181.187.202'

/**
 * Fetch the latest unused OTP for an email from Nuna UAT DB via WSL SSH.
 */
export async function fetchOtpForEmail(email: string, timeoutMs = 90_000): Promise<string> {
  const override = process.env.E2E_OTP?.trim()
  if (override) return override

  const deadline = Date.now() + timeoutMs
  const safeEmail = email.replace(/'/g, "''")

  while (Date.now() < deadline) {
    try {
      const code = await queryOtp(safeEmail)
      if (code && /^\d{4,8}$/.test(code)) return code
    } catch (error) {
      console.warn('OTP lookup failed:', error instanceof Error ? error.message : error)
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000))
  }

  throw new Error(`OTP not found for ${email} within ${timeoutMs}ms`)
}

async function queryOtp(safeEmail: string): Promise<string> {
  const remoteScript = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'CID=$(docker ps -qf name=nuna-db | head -1)',
    `docker exec "$CID" psql -U treexusr -d nuna_db -Atqc "SELECT o.code FROM user_otps o JOIN \\"user\\" u ON u.id = o.user_id WHERE lower(u.email) = lower('${safeEmail}') AND o.is_used = false AND o.expires_at > NOW() ORDER BY o.created_at DESC NULLS LAST LIMIT 1;"`,
  ].join('\n')

  const tmp = path.join(os.tmpdir(), `ibistro-otp-${Date.now()}.sh`)
  fs.writeFileSync(tmp, remoteScript.replace(/\r\n/g, '\n'))
  const wslTmp = tmp.replace(/^([A-Za-z]):\\/, (_, d) => `/mnt/${d.toLowerCase()}/`).replace(/\\/g, '/')

  try {
    const { stdout, stderr } = await execFileAsync(
      'wsl',
      [
        'bash',
        '-lc',
        [
          `sed -i 's/\\r$//' '${wslTmp}'`,
          `scp -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 '${wslTmp}' ${SSH_HOST}:/tmp/ibistro-otp.sh`,
          `ssh -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 ${SSH_HOST} 'bash /tmp/ibistro-otp.sh'`,
        ].join(' && '),
      ],
      { timeout: 40_000, maxBuffer: 1024 * 1024 },
    )
    if (stderr?.trim()) console.warn('OTP stderr:', stderr.trim().slice(0, 300))
    return stdout.trim().split(/\r?\n/).filter(Boolean).pop()?.trim() || ''
  } finally {
    fs.unlinkSync(tmp)
  }
}
