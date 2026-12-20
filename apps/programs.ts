import type { BotType } from '@ra2remake/engine/apps/bridge.js'
import type { BotPlugin } from '@ra2remake/engine/apps/local-match.js'
import type { Fields } from '@ra2remake/engine/packages/contracts/data.js'
import { check, identifier, integer, record } from '@ra2remake/engine/packages/contracts/data.js'
import { Showcase } from '@ra2remake/mechanics/bots.js'

// User content selects from a finite set of orders. It never names a module or receives the host.
export function programs(owner: string, table?: Fields): BotType[] {
  return Object.entries(table ?? {}).map(([key, raw]) => {
    check(record(raw), 'INVALID_CONTROLLER')
    const id = identifier(raw.id ?? key)
    check(
      !['human', 'manual', 'bot'].includes(id) &&
        typeof raw.label === 'string' &&
        raw.label.trim() &&
        raw.label.length <= 80,
      'INVALID_CONTROLLER ' + id,
    )
    check(['hold', 'attack', 'defend', 'scout'].includes(String(raw.mode ?? 'attack')), 'INVALID_TACTIC')
    for (const key of ['preferred', 'enabled', 'produce'])
      check(raw[key] === undefined || typeof raw[key] === 'boolean', 'INVALID_BOT_FLAG ' + key)
    const rules = raw.rules ?? []
    check(Array.isArray(rules) && rules.length <= 64, 'INVALID_BOT_RULES')
    for (const rule of rules) {
      check(
        record(rule) && ['attack', 'scout', 'hold', 'defend', 'retreat'].includes(String(rule.mode)),
        'INVALID_TACTIC',
      )
      for (const key of ['unit', 'tag', 'target']) if (rule[key]) identifier(rule[key])
      integer(rule.after ?? 0, 'after')
      integer(rule.minArmy ?? 0, 'minArmy', 0, 1000)
      integer(rule.minCredits ?? 0, 'minCredits')
      integer(rule.maxHealth ?? 100, 'maxHealth', 1, 100)
      integer(rule.threatRadius ?? 0, 'threatRadius', 0, 512)
    }
    integer(raw.cadence ?? 30, 'cadence', 5, 1800)
    integer(raw.threshold ?? 4, 'threshold', 1, 500)
    integer(raw.radius ?? 24, 'radius', 1, 512)
    integer(raw.after ?? 0, 'after')
    check(record(raw.targets ?? {}) && record(raw.orders ?? {}), 'INVALID_BOT_TABLE')
    for (const [type, count] of Object.entries(raw.targets ?? {})) {
      identifier(type)
      integer(count, 'target', 0, 500)
    }
    for (const [type, order] of Object.entries(raw.orders ?? {})) {
      identifier(type)
      check(['attack', 'hold', 'scout', 'defend'].includes(String(order)), 'INVALID_TACTIC')
    }
    return {
      owner,
      id,
      label: raw.label,
      folder: '',
      program: raw as Fields,
      preferred: raw.preferred === true,
    }
  })
}

export const createProgram = (program: Fields, ...[, seat, map]: Parameters<BotPlugin['createBot']>) => {
  const cadence = Number(program.cadence ?? 30)
  const producer = new Showcase(seat, map, cadence, program.targets as Record<string, number> | undefined)
  const orders = (program.orders ?? {}) as Fields
  const rules = (program.rules ?? []) as Fields[]
  return {
    cadence,
    save: () => producer.save(),
    restore: producer.restore.bind(producer),
    step(tick: number) {
      if (tick % cadence) return
      if (program.produce !== false) producer.step(tick)
      if (tick < Number(program.after ?? 0)) return
      const { info, rows } = seat.output.query()
      const home = map.starts[info.player - 1],
        team = map.teams[info.player]
      if (!home || !info.economy || info.economy.eliminated || info.outcome) return
      const enemy = rows.filter(
        (r) => r.owner && r.owner !== info.player && !(team && map.teams[r.owner] === team),
      )
      const army = rows.filter(
        (r) =>
          r.own &&
          map.units[r.type]!.speed &&
          !map.units[r.type]!.tags.some((t) => ['miner', 'worker', 'mcv'].includes(t)) &&
          (map.units[r.type]!.weapons.length || orders[r.type]),
      )
      const distance = (a: typeof home, b: typeof home) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
      const closest = enemy.reduce((n, r) => Math.min(n, distance(r, home)), Infinity)
      const credits = info.economy.credits
      const applicable = rules.filter(
        (rule) =>
          tick >= Number(rule.after ?? 0) &&
          army.length >= Number(rule.minArmy ?? 0) &&
          credits >= Number(rule.minCredits ?? 0) &&
          (!rule.threatRadius || closest <= Number(rule.threatRadius) ** 2),
      )
      const other = map.starts.filter(
        (_, i) => i !== info.player - 1 && !(team && map.teams[i + 1] === team),
      )
      let sent = 0
      for (const r of army) {
        if (r.combat?.disabled) continue
        const rule = applicable.find(
          (v) =>
            (!v.unit || v.unit === r.type) &&
            (!v.tag || map.units[r.type]!.tags.includes(String(v.tag))) &&
            100 * r.hp <= r.maxHp * Number(v.maxHealth ?? 100),
        )
        const mode = rule?.mode ?? orders[r.type] ?? program.mode ?? 'attack'
        if (mode === 'retreat') {
          if (distance(home, r) > 9 && r.own!.order.kind !== 'move') {
            seat.input.submit({ type: 'order:move', payload: { entity: r.id, x: home.x, y: home.y } })
            if (++sent >= 24) break
          }
          continue
        }
        if (mode === 'hold' || r.own!.order.kind !== 'idle' || r.own!.status?.mission) continue
        if (!rule && mode === 'attack' && army.length < Number(program.threshold ?? 4)) continue
        const target =
          mode === 'scout'
            ? undefined
            : enemy.reduce<typeof r | undefined>((best, v) => {
                if (mode === 'defend' && distance(v, home) > Number(program.radius ?? 24) ** 2)
                  return best
                if (rule?.target && best && (best.type === rule.target) !== (v.type === rule.target))
                  return v.type === rule.target ? v : best
                return !best || distance(r, v) < distance(r, best) ? v : best
              }, undefined)
        const dest =
          target ?? (mode === 'defend' ? undefined : other[Math.floor(tick / 900) % other.length])
        if (!dest) continue
        if (target)
          seat.input.submit({ type: 'order:attack', payload: { entity: r.id, target: target.id } })
        else
          seat.input.submit({
            type: mode === 'scout' ? 'order:move' : 'order:advance',
            payload: { entity: r.id, x: dest.x, y: dest.y },
          })
        if (++sent >= 24) break
      }
    },
  }
}
