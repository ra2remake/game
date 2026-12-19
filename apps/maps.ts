import type { Plan } from '@ra2remake/engine/apps/mods.js'
import type { MapEntry } from '@ra2remake/engine/apps/bridge.js'
import { controllers } from '@ra2remake/bots/index.js'

export const botSource = { owner: controllers.id, folder: 'bots' }
export const sources = [
  ...['ra2', 'yr'].map((folder) => ({ folder, owner: 'ww:' + folder, optional: false })),
  ...['official-maps', 'community-maps'].map((folder) => ({
    folder,
    owner: 'ww:' + folder,
    optional: true,
  })),
]
export function mapEnabled(
  entry: Pick<MapEntry, 'sourcePack' | 'additionalProviders' | 'userMap'>,
  plan: Plan,
) {
  const owner = entry.sourcePack
  if (entry.userMap || !owner || owner === 'user') return true
  // Classic maps and the built-in controller package do not require an optional MOD.
  const enabled = (id: string) =>
    id === botSource.owner ||
    sources.some((s) => s.owner === id && !s.optional) ||
    plan.enabled.includes(id)
  return enabled(owner) || !!entry.additionalProviders?.some(enabled)
}
