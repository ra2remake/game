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
  const bots = packages.get(name)?.bots
  if (!Array.isArray(bots) || !packageFile(name + '/bots.js', packages)) return []
  return bots.flatMap((bot) => {
    if (!record(bot) || typeof bot.label !== 'string' || !bot.label.trim()) return []
    const id = bot.id
    if (
      typeof id !== 'string' ||
      !/^[a-z][a-z0-9_.:-]{0,95}$/.test(id) ||
      ['human', 'manual', 'bot', 'prototype'].includes(id) ||
      Object.hasOwn(Object.prototype, id)
    )
      return []
    const hint = typeof bot.hint === 'string' ? { hint: bot.hint } : {}
    return [{ owner, folder, id, label: bot.label, preferred: bot.preferred === true, ...hint }]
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
        ? ['settings', 'terrain'].includes(table)
        : ['units', 'products', 'sides', 'weapons', 'modes'].includes(table),
    ),
    'WRONG_EDITION_LAYER ' + layer.id,
  )

  return layer
}
export interface MapEntry extends Entry {
  sourcePack: string
  checksum: string
  imported?: true
}
export function modMapCache(owner: string) {
  return resolve(root, 'dist/mod-maps', 'mod-' + encodeURIComponent(identifier(owner)))
}
export const userLibrary = resolve(process.env.RTS_USER_DATA ?? resolve(root, '.local'), 'library')
export function maps(
  dir = modRoot,
  groups: readonly string[] = sources.map((s) => s.folder),
  includeUser = true,
): MapEntry[] {
  const seen = new Set<string>()
  const result = groups.flatMap((id) => {
    check(/^[a-z0-9_-]+$/.test(id), 'INVALID_FOLDER')
    const index = resolve(packageDir(dir, id), 'maps/index.json')
    if (!existsSync(index)) return []
    const rows: MapEntry[] = JSON.parse(readFileSync(index, 'utf8'))
    for (const m of rows) {
      check(
        /^[a-f0-9]{64}$/.test(m.hash) && m.sourcePack === 'ww:' + id && !seen.has(m.hash),
        'INVALID_MAP_INDEX ' + id,
      )
      seen.add(m.hash)
    }
    return rows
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
  check(/^ww:[a-z0-9_-]+$/.test(m.sourcePack), 'INVALID_MAP_ID')
  const id = slug(m.sourcePack)
  if (scene && bundledMaps.includes(id)) return resolve(packageDir(modRoot, id), 'scenes', file)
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
