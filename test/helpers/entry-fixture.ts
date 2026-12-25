import { rmSync } from 'node:fs'

export const tempDirs: string[] = []
export function cleanupTmpDirs(): void {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}
