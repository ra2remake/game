# 无表现对局装配器

把版本、规则、地图和可选输入控制器组合为可运行的对局。框架可独立于本库复用。

- `mods/editions.ts` 汇总四个版本描述符。`apps/mods.ts` 将版本顺序、保留层和默认开关传入核心的管理器。`apps/maps.ts` 注册地图来源。
- `node.ts` 仅在 Node 侧读取规范化规则和地图，验证规则分层、地图摘要。`RTS_MODS` 可指向另一个包含各插件子目录的路径。官方地图逻辑也可来自 `assets/<包名后缀>/logic/`。
- `apps/local-match.ts` 按已加载的 MOD 解析 Node 控制器。`apps/controllers.ts`、`apps/programs.ts`、`apps/maps.ts`、`apps/mods.ts` 和 `mods/editions.ts` 转发基础玩法包的共享组合逻辑，网页和独立对局服务器均可使用。`cli.ts` 比较连续推进、存档恢复和按输入回放的最终哈希。

从工作区根运行 `npm run simulate -- yr bldfeud 1200 --write` 或 `npm run simulate -- ra2 xmp08t2 1200`。可选的第四个参数指定一个输出目录，`--write` 使用工作区 `.local`。每次新建独立对局子目录。

```js
import { maps, world } from '@ra2remake/game/node.js'
import { localMatch } from '@ra2remake/game/apps/local-match.js'
const entry = maps().find(m => m.name === 'xmp08t2')
const w = world(entry, { expansion: false })
const g = localMatch(w.packs, w.id, 42, true)
g.advance(300)
console.log(g.stateHash())
g.close()
```

接入无 BOT 服务器时可改用 `@ra2remake/engine/apps/local-match.js`。若要发布独立版本，需要替换或移除不再使用的版本注册项，并按需更新依赖清单。

`maps()` 合并内置地图、社区地图和本机个人地图。用 `maps(dir, groups, false)` 可排除个人目录。`RTS_USER_DATA` 设置用户数据根，地图存放于其 `library` 子目录。可把原始文件的 SHA-256 作为 CLI 地图参数，以区分同名地图。

## 构建与迁移

包名 `@ra2remake/game`。声明的运行和类型依赖包括 `@ra2remake/engine`、`@ra2remake/mechanics`、`@ra2remake/ra2`、`@ra2remake/yr-mechanics`、`@ra2remake/yr`。可选包 `@ra2remake/bots` 提供四种控制器。使用 Node.js 22.15 以上版本和 npm。多库工作区先在根目录执行 `npm ci` 和 `npm run build`。单独迁移时保留源码层级，将内部依赖按包名放入目标 npm workspace，先构建依赖，再在本库运行 `npm run build`。`dist` 提供 ESM，导入路径使用 `.js`。

本库有独立的 Git 历史，默认禁止 npm 发布。迁移时核对依赖版本和本地资源，发布前检查授权及 `npm pack --dry-run` 清单。

`packages.ts` 提供纯 Node 文件发现与解析钩子，`register.ts` 用于自定义 Node 宿主预加载。命令 `npm run simulate` 已配置这一入口。目录可通过 `RA2REMAKE_ROOT` 指定。规则内容按 `simulation.json` 验证。可选地图库和经济示例由清单提供，无需在加载组合层时导入它们的程序。
