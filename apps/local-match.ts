import { createRequire } from 'node:module'
import { localMatch as host, type Options } from '@ra2remake/engine/apps/local-match.js'
import type { Pack } from '@ra2remake/engine/packages/content/index.js'
import { matchBots, controllers } from './controllers.js'
import { programs } from './programs.js'
import { builtinPacks, installed, packageFile, scope } from '../packages.js'
import { botTypes, manifest } from '../node.js'
import { mechanics } from '../mods/editions.js'
export * from '@ra2remake/engine/apps/local-match.js'

const load = createRequire(import.meta.url)
export function localMatch(
  packs: readonly Pack[],
  mapId: string,
  seed: number,
  automatic: boolean,
  options: Options = {},
) {
  if (options.controllers || options.file?.kind === 'replay')
    return host(packs, mapId, seed, automatic, options)
  const enabled = packs.map((p) => p.id)
  // Standalone scenarios predate MOD plans and use the stock controllers.
  if (!enabled.includes(mechanics.id)) enabled.push(...builtinPacks().map((p) => p.id))
  const scenario = packs.find((p) => p.definitions?.maps?.[mapId])?.definitions?.maps?.[mapId] as
    | { match?: { disableBots?: boolean } }
    | undefined
  const types = matchBots(
    [
      ...[...installed.values()].flatMap((pkg) => {
        if (!pkg.bots) return []
        try {
          const pack =
            manifest(pkg.dir, 'simulation') ?? manifest(pkg.dir, 'mod') ?? (pkg.mod as Pack | undefined)
          return pack ? botTypes(pack.id, pkg.name.slice(scope.length)) : []
        } catch {
          // Broken optional packages must not prevent other controllers from running.
          return []
        }
      }),
      ...packs.flatMap((p) => programs(p.id, p.definitions?.controllers)),
    ],
    enabled,
    options.file?.bots,
    packs.find((p) => p.id === 'editor:map')?.definitions?.controllers,
    scenario?.match?.disableBots,
  )
  if (!types.length) return host(packs, mapId, seed, automatic, options)
  const plugin = controllers(types, (folder) => load(packageFile(scope + folder + '/bots.js')!))
  return host(packs, mapId, seed, automatic, { ...options, controllers: plugin })
}
