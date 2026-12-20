import { sources } from './apps/maps.js'
import type { Pack } from '@ra2remake/engine/packages/content/index.js'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import {
  scope,
  scanPackages,
  packageFile as locate,
  registerPackages as register,
} from '@ra2remake/engine/apps/headless/packages.js'
export { scope, scanPackages }
export type { Candidate } from '@ra2remake/engine/apps/headless/packages.js'
const parent = fileURLToPath(new URL('../../', import.meta.url))
export const workspace = resolve(
  process.env.RA2REMAKE_ROOT ??
    (parent.replaceAll('\\', '/').includes('/node_modules/') ? process.cwd() : parent),
)
export let installed = scanPackages(workspace)
export function refreshPackages() {
  installed = scanPackages(workspace)
}
export function packageFile(specifier: string, packages = installed) {
  return locate(specifier, packages)
}
export function registerPackages(packages = installed) {
  return register(packages)
}
export function mapPacks() {
  return sources.flatMap(({ folder, optional }) => {
    const value = optional && installed.get(scope + folder)?.mod
    return value ? [value as Pack] : []
  })
}

export function builtinPacks() {
  const bots = installed.get(scope + 'bots')?.mod
  return bots ? [...mapPacks(), bots as Pack] : mapPacks()
}
