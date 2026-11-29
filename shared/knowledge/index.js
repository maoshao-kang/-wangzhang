// 内置知识点总入口：一颗前端知识球的 16 个内部分类 / 57 个知识点
import m01 from './m01.js'
import m02 from './m02.js'
import m03 from './m03.js'
import m04 from './m04.js'
import m05 from './m05.js'
import m06 from './m06.js'
import m07 from './m07.js'
import m08 from './m08.js'
import m09 from './m09.js'
import m10 from './m10.js'
import m11 from './m11.js'
import m12 from './m12.js'
import m13 from './m13.js'
import m14 from './m14.js'
import m15 from './m15.js'
import m16 from './m16.js'

export const KNOWLEDGE = [m01, m02, m03, m04, m05, m06, m07, m08, m09, m10, m11, m12, m13, m14, m15, m16]
  .sort((a, b) => a.order - b.order)

export const POINTS = KNOWLEDGE.flatMap((m) =>
  m.points.map((p) => ({
    ...p,
    moduleId: m.moduleId,
    moduleName: m.moduleName,
    moduleOrder: m.order
  }))
)

export function getPoint(pointId) {
  return POINTS.find((p) => p.id === pointId) || null
}

export function getModule(moduleId) {
  return KNOWLEDGE.find((m) => m.moduleId === String(moduleId)) || null
}

export function pointsOfModule(moduleId) {
  return POINTS.filter((p) => p.moduleId === String(moduleId))
}

export function moduleOptions() {
  return KNOWLEDGE.map((m) => ({ value: m.moduleId, label: `${m.moduleId} ${m.moduleName}`, count: m.points.length }))
}

export function pointOptions(moduleId) {
  return pointsOfModule(moduleId).map((p) => ({ value: p.id, label: `${p.id} ${p.name}` }))
}