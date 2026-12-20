import type { BotType } from '@ra2remake/engine/apps/bridge.js'
import { createProgram, programs } from './programs.js'
import type { Fields } from '@ra2remake/engine/packages/contracts/data.js'
import type { BotPlugin } from '@ra2remake/engine/apps/local-match.js'
import { check } from '@ra2remake/engine/packages/contracts/data.js'

export function activeBots(types: readonly BotType[], enabled: readonly string[], map?: Fields) {
  const result = new Map<string, BotType>()
  for (const owner of enabled)
    for (const type of types)
      if (type.owner === owner && (!result.has(type.id) || type.program)) result.set(type.id, type)
  for (const type of programs('editor:map', map)) result.set(type.id, type)
  for (const type of result.values()) if (type.program?.enabled === false) result.delete(type.id)
  return [...result.values()].sort((a, b) => Number(b.preferred) - Number(a.preferred))
}

// Older saves recorded strategy IDs before the stock controller MOD
// appeared in launch.enabled. Restore only those specific recorded strategies.
export function matchBots(
  types: readonly BotType[],
  enabled: readonly string[],
  saved?: readonly string[],
  map?: Fields,
) {
  const active = activeBots(types, enabled, map)
  if (saved)
    for (const type of types)
      if (type.owner === 'lab:bots' && saved.includes(type.id) && !active.some((t) => t.id === type.id))
        active.push(type)
  return active
}

export type BotModule = Pick<BotPlugin, 'createBot'>
export function controllers(
  types: readonly BotType[],
  load: (folder: string) => BotModule | undefined,
): BotPlugin {
  const first = types[0]
  check(first, 'CONTROLLER_REQUIRED')
  return {
    botRevision: 1,
    defaultStrategy: first.id,
    createBot(id, seat, map) {
      const type = types.find((t) => t.id === id)
      check(type, 'UNKNOWN_BOT ' + id)
      if (type.program) return createProgram(type.program, id, seat, map)
      const mod = load(type.folder)
      check(typeof mod?.createBot === 'function', 'INVALID_BOT_MODULE ' + type.owner)
      return mod.createBot(id, seat, map)
    },
  }
}
