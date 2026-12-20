import { builtinPacks, installed, packageFile, scope, workspace } from './packages.js'
import { bundledMaps, sources, mapEnabled } from './apps/maps.js'
import { catalog, defaultPlan, setEdition } from './apps/mods.js'
import { existsSync, readFileSync, lstatSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import type { MapEntry as Entry } from '@ra2remake/engine/apps/bridge.js'
import type { Recipe, Selection } from '@ra2remake/mechanics/apps/rules/world.js'
import { buildWorld } from '@ra2remake/mechanics/apps/rules/world.js'
import type { Settings } from '@ra2remake/mechanics/apps/rules/placement.js'
import { check, canonical, identifier, record } from '@ra2remake/engine/packages/contracts/data.js'
import type { Pack } from '@ra2remake/engine/packages/content/index.js'
import { readAddons } from '@ra2remake/engine/apps/mods.js'
import { mechanics, roster, extended, expansion } from './mods/editions.js'
export const root = workspace
export const modRoot = resolve(process.env.RTS_MODS ?? resolve(root, 'mods'))
export function packageDir(dir: string, id: string) {
  const folder = resolve(dir, id)
  if (dir !== modRoot || process.env.RTS_MODS) return folder
  return installed.get(scope + id)?.dir ?? folder
}
export const slug = (id: string) => id.slice(3)
export function manifest(root: string, key: string) {
  const path = resolve(root, key + '.json')
  if (!existsSync(path)) return
  const stat = lstatSync(path)
  check(stat.isFile() && stat.size < 8 * 1024 * 1024, 'INVALID_MANIFEST')
  const pack = readAddons([readFileSync(path, 'utf8')])
  check(pack.length === 1, 'INVALID_MANIFEST')
  return pack[0]!
}

// Executable providers are installed packages only. Imported JSON cannot register code.
export function botTypes(owner: string, folder: string, packages = installed) {
  const name = scope + folder
  const pkg = packages.get(name)
  const bots = pkg?.bots
  // A fork can reuse an installed controller provider. Never accept a file
  // path from content or dispatch an ID the referenced package did not list.
  const provider = typeof pkg?.botSource === 'string' ? pkg.botSource : folder
  const source = packages.get(scope + provider)
  if (
    !Array.isArray(bots) ||
    !Array.isArray(source?.bots) ||
    !packageFile(scope + provider + '/bots.js', packages)
  )
    return []
  const declared = new Set(source.bots.flatMap((b) => (record(b) ? [b.id] : [])))
  return bots.flatMap((bot) => {
    if (!record(bot) || typeof bot.label !== 'string' || !bot.label.trim()) return []
    const id = bot.id
    if (!declared.has(id)) return []
    if (
      typeof id !== 'string' ||
      !/^[a-z][a-z0-9_.:-]{0,95}$/.test(id) ||
      ['human', 'manual', 'bot', 'prototype'].includes(id) ||
      Object.hasOwn(Object.prototype, id)
    )
      return []
    const hint = typeof bot.hint === 'string' ? { hint: bot.hint } : {}
    return [{ owner, folder: provider, id, label: bot.label, preferred: bot.preferred === true, ...hint }]
  })
}

export function plugin(expected: Pack, dir = modRoot) {
  const layer = manifest(packageDir(dir, slug(expected.id)), 'simulation')
  check(
    layer &&
      layer.id === expected.id &&
      layer.version === expected.version &&
      !layer.viewOnly &&
      !layer.presentation,
    'INVALID_EDITION ' + expected.id,
  )
  check(
    canonical(layer.requires ?? {}) === canonical(expected.requires ?? {}),
    'INCOMPATIBLE_EDITION ' + layer.id,
  )
  const shared = layer.id === mechanics.id || layer.id === extended.id
  const tables = [
    ...Object.keys(layer.definitions ?? {}),
    ...(layer.patches ?? []).map((p) => p.path[0]!),
  ]
  check(
    tables.every((table) =>
      shared
        ? [
            'settings',
            'terrain',
            'attributes',
            'controllers',
            'behaviors',
            'eventtypes',
            'events',
          ].includes(table)
        : [
            'units',
            'attributes',
            'products',
            'sides',
            'weapons',
            'modes',
            'controllers',
            'behaviors',
            'eventtypes',
            'events',
          ].includes(table),
    ),
    'WRONG_EDITION_LAYER ' + layer.id,
  )

  return layer
}
export interface MapEntry extends Entry {
  sourcePack: string
  checksum: string
  imported?: true
  providerFolder?: string
}
export function modMapCache(owner: string) {
  return resolve(root, 'dist/mod-maps', 'mod-' + encodeURIComponent(identifier(owner)))
}
export const userLibrary = resolve(process.env.RTS_USER_DATA ?? resolve(root, '.local'), 'library')
export function maps(
  dir = modRoot,
  groups: readonly string[] = [
    ...new Set([
      ...sources.map((s) => s.folder),
      ...(dir === modRoot
        ? [...installed.values()].filter((pkg) => pkg.bundled).map((pkg) => pkg.name.slice(scope.length))
        : []),
    ]),
  ],
  includeUser = true,
): MapEntry[] {
  const seen = new Map<string, MapEntry>()
  const result = groups.flatMap((id) => {
    check(/^[a-z0-9_-]+$/.test(id), 'INVALID_FOLDER')
    const pkg = installed.get(scope + id)
    const bundled = dir === modRoot && pkg?.bundled && !sources.some((s) => s.folder === id)
    const index = resolve(bundled ? pkg.dir : packageDir(dir, id), 'maps/index.json')
    if (!existsSync(index)) return []
    const rows: MapEntry[] = JSON.parse(readFileSync(index, 'utf8'))
    const owner = bundled ? (pkg.mod as Pack)?.id : 'ww:' + id
    return rows.filter((m) => {
      check(/^[a-f0-9]{64}$/.test(m.hash) && !!owner && m.sourcePack === owner, 'INVALID_MAP_INDEX ' + id)
      delete m.providerFolder
      if (bundled) m.providerFolder = id
      const prior = seen.get(m.hash)
      if (prior) {
        check(prior.sourcePack !== owner, 'DUPLICATE_MAP ' + id)
        ;(prior.additionalProviders ??= []).push(owner)
        return false
      }
      seen.set(m.hash, m)
      return true
    })
  })
  const index = resolve(userLibrary, 'maps/index.json')
  if (includeUser && existsSync(index)) {
    const byHash = new Map(result.map((row) => [row.hash, row]))
    const users: MapEntry[] = JSON.parse(readFileSync(index, 'utf8'))
    for (const row of users) {
      check(row.sourcePack === 'user' && /^[a-f0-9]{64}$/.test(row.hash), 'INVALID_USER_MAP')
      const preset = byHash.get(row.hash)
      if (preset && existsSync(mapPath(dir, preset))) preset.userMap = true
      else if (preset) Object.assign(preset, row, { userMap: true })
      else result.push({ ...row, userMap: true })
    }
  }
  return result
}
export function mapPath(dir: string, m: MapEntry, scene = false) {
  check(/^[a-f0-9]{64}$/.test(m.hash), 'INVALID_MAP_ID')
  const file = m.hash + '.json.gz'
  if (m.imported) return resolve(modMapCache(m.sourcePack), scene ? 'scenes' : 'maps', file)
  if (m.sourcePack === 'user') {
    return resolve(userLibrary, scene ? 'display' : '.', 'maps', file)
  }
  if (m.providerFolder) {
    const pkg = installed.get(scope + m.providerFolder)
    check(pkg?.bundled && (pkg.mod as Pack)?.id === m.sourcePack, 'UNKNOWN_MAP_PROVIDER')
    return resolve(pkg.dir, scene ? 'scenes' : 'maps', file)
  }
  check(/^ww:[a-z0-9_-]+$/.test(m.sourcePack), 'INVALID_MAP_ID')
  const id = slug(m.sourcePack)
  if (scene) {
    const bundled = resolve(packageDir(modRoot, id), 'scenes', file)
    if (bundledMaps.includes(id) || existsSync(bundled)) return bundled
  }
  if (!scene && dir === modRoot && ['ra2', 'yr', 'official-maps'].includes(id)) {
    const stock = resolve(process.env.RTS_ASSETS ?? resolve(root, 'assets'), id, 'logic', file)
    if (existsSync(stock)) return stock
  }
  return resolve(packageDir(dir, id), 'maps', file)
}
export function terrain(m: MapEntry, dir = modRoot): Recipe['field'] {
  const buffer = readFileSync(mapPath(dir, m))
  check(createHash('sha256').update(buffer).digest('hex') === m.checksum, 'MAP_DIGEST_MISMATCH ' + m.name)
  return JSON.parse(gunzipSync(buffer, { maxOutputLength: 64 * 1024 * 1024 }).toString())
}
export function mapLayer(entry: Entry): Pack {
  return {
    id: 'ww:map',
    version: '1.0.0',
    sourceDigest: entry.hash,
    loadAfter: [extended.id, expansion.id],
    requires: { [roster.id]: roster.version },
  }
}
export function world(entry: MapEntry, options: Settings = {}, selection?: Selection, dir = modRoot) {
  const yr = options.expansion !== false
  if (!selection) {
    const list = catalog(builtinPacks())
    const plan = setEdition(list, defaultPlan(list), yr)
    if (!yr && options.expandedRules) plan.enabled.push(extended.id)
    selection = { list, plan }
  }
  check(mapEnabled(entry, selection.plan), 'MAP_PROVIDER_DISABLED')
  const layers = [
    mechanics,
    roster,
    ...(yr || options.expandedRules ? [extended] : []),
    ...(yr ? [expansion] : []),
  ].map((p) => plugin(p, dir))
  layers.push(mapLayer(entry))
  return buildWorld(
    {
      layers,
      field: terrain(entry, dir),
      warnings: entry.warnings.filter((w) => w.startsWith('EMBEDDED_RULES')),
    },
    entry,
    options,
    selection,
  )
}
