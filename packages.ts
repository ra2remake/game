import { sources } from './apps/maps.js'
import type { Pack } from '@ra2remake/engine/packages/content/index.js'
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
export const scope = '@ra2remake/'
export type Candidate = {
  dir: string
  local: boolean
  name: string
  mod?: unknown
  bots?: unknown
  botSource?: unknown
  bundled?: boolean
  main?: string
  exports?: Record<string, string> | string
  dependencies: string[]
}
function dirs(path: string) {
  try {
    return readdirSync(path, { withFileTypes: true })
      .filter((e) => e.isDirectory() || e.isSymbolicLink())
      .map((e) => e.name)
      .sort()
  } catch {
    return []
  }
}
export function scanPackages(root: string) {
  const found = new Map<string, Candidate>()
  function add(dir: string, local: boolean, expected?: string) {
    try {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, ''))
      const name = pkg.name
      if (
        typeof name !== 'string' ||
        !/^@ra2remake\/[a-z0-9][a-z0-9._-]*$/.test(name) ||
        found.has(name) ||
        (expected && name !== expected)
      )
        return
      found.set(name, {
        name,
        dir: realpathSync(dir),
        local,
        mod: pkg.ra2remake?.mod,
        bots: pkg.ra2remake?.bots,
        botSource: pkg.ra2remake?.botSource,
        bundled: pkg.ra2remake?.maps === true,
        main: pkg.main,
        exports: pkg.exports,
        dependencies: [
          ...new Set([
            ...Object.keys(pkg.dependencies ?? {}).filter((key) => !pkg.optionalDependencies?.[key]),
            ...Object.keys(pkg.peerDependencies ?? {}).filter(
              (key) => !pkg.peerDependenciesMeta?.[key]?.optional,
            ),
          ]),
        ],
      })
    } catch {
      /* Ignore unrelated directories and broken links. */
    }
  }
  for (const dir of [root, join(root, 'mods')]) {
    for (const id of dirs(dir)) if (!id.startsWith('.') && id !== 'node_modules') add(join(dir, id), true)
  }
  const nodes = new Set<string>()
  for (const base of [
    ...['web', 'game', 'engine', 'view'].map((n) => found.get(scope + n)?.dir ?? join(root, n)),
    root,
  ]) {
    for (const path of createRequire(join(base, 'package.json')).resolve.paths(scope + 'engine') ?? [])
      if (path.endsWith(sep + 'node_modules')) nodes.add(path)
  }
  for (const node of nodes) {
    const dir = join(node, '@ra2remake')
    for (const id of dirs(dir)) add(join(dir, id), false, scope + id)
  }
  return found
}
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
  if (!specifier.startsWith(scope)) return
  const [id, ...rest] = specifier.slice(scope.length).split('/')
  const pkg = packages.get(scope + id)
  if (!pkg || rest.some((s) => !s || s === '.' || s === '..' || s.includes('\\'))) return
  const key = rest.join('/')
  const exp = pkg.exports
  const entry =
    typeof exp === 'string'
      ? !key
        ? exp
        : undefined
      : (exp?.[key ? './' + key : '.'] ??
        (key && typeof exp?.['./*'] === 'string' ? exp['./*'].replace('*', key) : undefined))
  const target = typeof entry === 'string' ? entry : key || pkg.main || 'index.js'
  const file = resolve(pkg.dir, target)
  if (file.startsWith(pkg.dir + sep) && existsSync(file)) return file
  return undefined
}
export function registerPackages(packages = installed) {
  return registerHooks({
    resolve(specifier, ctx, next) {
      const file = packageFile(specifier, packages)
      return file ? { url: pathToFileURL(file).href, shortCircuit: true } : next(specifier, ctx)
    },
  })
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
