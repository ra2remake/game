import { localMatch as host, type Options } from '@ra2remake/engine/apps/local-match.js'
import { controllers } from '@ra2remake/bots/index.js'
import type { Pack } from '@ra2remake/engine/packages/content/index.js'
export * from '@ra2remake/engine/apps/local-match.js'
export { defaultStrategy, isStrategy } from '@ra2remake/bots/index.js'
export function localMatch(
  packs: readonly Pack[],
  mapId: string,
  seed: number,
  automatic: boolean,
  options: Options = {},
) {
  return host(packs, mapId, seed, automatic, { controllers, ...options })
}
