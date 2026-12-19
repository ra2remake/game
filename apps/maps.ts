import type { Plan } from '@ra2remake/engine/apps/mods.js'
export const sources = [
  ...['ra2', 'yr'].map((folder) => ({ folder, owner: 'ww:' + folder, optional: false })),
  ...['official-maps', 'community-maps'].map((folder) => ({
    folder,
    owner: 'ww:' + folder,
    optional: true,
  })),
]
export function mapEnabled(entry: { sourcePack?: string; userMap?: boolean }, plan: Plan) {
  const source = sources.find((s) => s.owner === entry.sourcePack)
  // Classic maps keep working when an optional unit roster is disabled.
  return !!entry.userMap || !source?.optional || plan.enabled.includes(source.owner)
}
