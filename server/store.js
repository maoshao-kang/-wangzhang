// 学习点：服务端只依赖本地 JSON 文件，不装数据库；
// 上传题目、题单、审计日志分开存，重启后仍能读取。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(here, 'data')

const FILES = {
  questions: path.join(DATA_DIR, 'user-questions.json'),
  knowledge: path.join(DATA_DIR, 'user-knowledge.json'),
  specs: path.join(DATA_DIR, 'user-specs.json'),
  audit: path.join(DATA_DIR, 'room-audit.jsonl')
}

fs.mkdirSync(DATA_DIR, { recursive: true })

function readJson(file, fallback) {
  try {
    const text = fs.readFileSync(file, 'utf8')
    const data = JSON.parse(text)
    return data ?? fallback
  } catch {
    return fallback
  }
}

function writeJson(file, data) {
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  fs.renameSync(tmp, file)
}

export const store = {
  loadQuestions() {
    const data = readJson(FILES.questions, { schemaVersion: 1, questions: [] })
    return Array.isArray(data.questions) ? data.questions : []
  },
  saveQuestions(questions) {
    writeJson(FILES.questions, { schemaVersion: 1, updatedAt: Date.now(), questions })
  },
  loadKnowledge() {
    const data = readJson(FILES.knowledge, { schemaVersion: 1, modules: [] })
    return Array.isArray(data.modules) ? data.modules : []
  },
  saveKnowledge(modules) {
    writeJson(FILES.knowledge, { schemaVersion: 1, updatedAt: Date.now(), modules })
  },
  loadSpecs() {
    const data = readJson(FILES.specs, { schemaVersion: 1, specs: [] })
    return Array.isArray(data.specs) ? data.specs : []
  },
  saveSpecs(specs) {
    writeJson(FILES.specs, { schemaVersion: 1, updatedAt: Date.now(), specs })
  },
  appendAudit(entry) {
    try {
      fs.appendFileSync(FILES.audit, `${JSON.stringify(entry)}\n`, 'utf8')
    } catch {
      /* 审计写失败不影响比赛 */
    }
  }
}