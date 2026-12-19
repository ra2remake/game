import { builtinPacks } from './packages.js'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { integer, check } from '@ra2remake/engine/packages/contracts/data.js'
import { battleSettings } from '@ra2remake/mechanics/apps/rules/settings.js'
import { catalog, defaultPlan, setEdition } from './apps/mods.js'
import { describe, localMatch, readRecord } from './apps/local-match.js'
import { maps, world, root } from './node.js'
const [edition = 'yr', name = edition === 'yr' ? 'bldfeud' : 'xmp08t2', n = '600', dest] =
  process.argv.slice(2)
check(edition === 'yr' || edition === 'ra2', 'UNKNOWN_EDITION')
const count = integer(Number(n), 'ticks', 2, 10000000)
const list = catalog(builtinPacks())
const plan = setEdition(list, defaultPlan(list), edition === 'yr')
const entry = maps().find((m) => m.name === name || m.hash === name)
check(entry, 'MAP_MISSING ' + name)
const params = new URLSearchParams({ yr: edition === 'yr' ? '1' : '0', sides: 'americans,russians' })
const launch = describe(entry, plan.enabled, params)
const w = world(entry, battleSettings(params), { list, plan })
const start = (text?: string) =>
  localMatch(w.packs, w.id, 42, true, text ? { file: readRecord(text) } : {})
const live = start()
live.advance(Math.floor(count / 2))
const save = live.saveGame(launch)
const resumed = start(save)
const steps = count - live.nextTick
live.advance(steps)
resumed.advance(steps)
const film = live.recording(launch)
const replay = start(film)
replay.advance(count)
const hash = live.stateHash()
check(resumed.stateHash() === hash && replay.stateHash() === hash, 'DESYNC')
if (dest) {
  const dir = dest === '--write' ? join(root, '.local') : dest
  mkdirSync(dir, { recursive: true })
  const folder = mkdtempSync(join(dir, 'match-'))
  writeFileSync(join(folder, 'match.rtssave'), save)
  writeFileSync(join(folder, 'match.rtsreplay'), film)
  console.log(folder)
}
console.log(
  JSON.stringify({ edition, map: entry.name, tick: live.nextTick, hash, save: true, replay: true }),
)
for (const game of [live, resumed, replay]) game.close()
