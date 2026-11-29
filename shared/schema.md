# 题库数据格式（schemaVersion 1）

三个游戏与题库工坊共用同一套题目、题单与判分规则。内置数据位于 `shared/knowledge/` 与 `shared/questions/`，自建数据保存在浏览器 localStorage；工坊「导入导出」使用本文的题库 JSON 格式。

## 题目 Question

通用字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 唯一 id；导入时若冲突会自动重新分配 |
| `schemaVersion` | number | 固定为 `1` |
| `source` | string | `builtin`（内置）或 `user`（自建） |
| `type` | string | `choice` / `fill` / `short` / `code` |
| `module` | string | 知识球 id：内置前端球为 `front`，自建球为 `uN`；旧数据里的 `1`–`16` 会自动归到 `front` |
| `points` | string[] | 关联知识点 id，例如 `["14.2"]` |
| `difficulty` | number | `1` 基础、`2` 进阶、`3` 挑战 |
| `stem` | string | 题干；填空用 `{{1}}`、`{{2}}` 标记空位 |
| `codeBlock` | string | 题干附带的只读代码 |
| `explain` | string | 解析 |
| `tags` | string[] | 标签 |
| `author` | string | 出题人昵称 |
| `createdAt` / `updatedAt` | number | 毫秒时间戳 |

分题型字段：

- **选择 choice**：`options` 恰好 4 项（`{ id, text, code }`，id 为 `a`–`d`），`answer` 为正确项 id。
- **填空 fill**：`blanks` 与题干空位一一对应：`{ id, accept: string[], placeholder }`，每个空至少一个可接受答案。
- **问答 short**：`reference` 参考答案、`keywords` 1–5 个关键词、`minKeywords` 达到判对所需数量。
- **代码 code**：`language` 为 `js` 或 `vue`，`starter` 起始代码，`expected` 期望输出或 `tests` 用例；代码题不进入联机房间。

## 题单 QuizSpec

```json
{
  "id": "spec-xxx",
  "schemaVersion": 1,
  "title": "第 14 章 · 路由与状态",
  "target": "practice",
  "scope": { "modules": ["front"], "points": [] },
  "types": ["choice", "fill"],
  "source": "all",
  "count": 5,
  "questionIds": [],
  "difficulty": "mixed",
  "order": "random",
  "createdAt": 0,
  "updatedAt": 0
}
```

- `target`：`plane` / `runner` / `practice`。
- `scope.modules` / `scope.points`：按知识球或知识点圈定范围；都为空表示全部。一颗球就是一个整体，选 `front` 即整颗前端知识球；旧 `1`–`16` 会规范化为 `front`（内置关卡模板仍用 `points` 保留主题范围）。
- `types`：允许的题型；`source`：`all` / `builtin` / `user`。
- `questionIds` 非空时优先按指定题抽题；否则按范围、题型、来源、难度过滤后取 `count` 道。
- `order`：`random` 洗牌，`fixed` 固定顺序。

## 题库导入文件 Bank

工坊「导入导出」接受如下结构，`samples/示例题库.json` 是可直接导入的完整示例：

```json
{
  "schemaVersion": 1,
  "type": "ai-learning-bank",
  "exportedAt": "2026-11-28T00:00:00.000Z",
  "knowledge": [],
  "userPoints": [],
  "questions": [],
  "specs": []
}
```

- `knowledge`：自建知识球数组，含 `moduleId`、`moduleName`、`summary`、`points[]`；`builtin: true` 的条目本身会跳过，但携带的自建知识点会并入「前端知识」球（`userPoints` 同样兼容旧模块 ID）。
- 导入不会修改内置题库；冲突时按「保留 / 覆盖」策略处理，并重新映射知识球、知识点、题目和题单引用。
- 超过 2MB 会提示先导出备份，确认后才能继续写入。

## 服务端房间规则（摘要）

| 字段 | 范围 / 默认 | 说明 |
| --- | --- | --- |
| `levelTimeLimit` | `0` 或 `30–180`，默认 `90` | 0 表示不限时；缩短后剩余时间不低于 10 秒 |
| `lives` | `1–5`，默认 `3` | 下一关生效，提高时全员补差 |
| `infiniteLives` | 默认 `false` | 无限生命 |
| `levelsPerMatch` | `1–10`，默认 `5` | 超过 5 关循环五套主题并继续加速 |
| `skillDensity` | `0–3`，默认 `1` | 只影响之后生成的技能 |
| `skillTypes` | `shield` / `slow` / `magnet` / `star` | 可多选 |
| `questionTimeChoice` / `questionTimeFill` | `10–30` 秒，默认 `20` | 选择题 / 填空题时限 |
| `questionTimeShort` | `15–45` 秒，默认 `30` | 问答题时限 |
| `knowledgeGate` | 默认 `false` | 每关终点答 1 题，答对 +50 分；答错不扣命，5 秒后换题重试 |

服务端对非法字段整包拒绝；房间修改写入 `server/data/room-audit.jsonl` 审计日志。