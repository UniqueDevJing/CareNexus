import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = 'src'
const ALLOWED_HEX = new Set([join(ROOT, 'tokens', 'primitives.css')])

/**
 * 新架构目录（ui / domain / features）零容忍硬编码色。
 * 旧 pages/ 与 components/ 属于迁移中的遗留区，只统计不失败；
 * 当遗留计数归零即可把 STRICT_ALL 打开，完成全面收敛。
 */
const STRICT_DIRS = ['ui', 'domain', 'features', 'tokens']
const HEX = /#[0-9a-fA-F]{3,8}\b/
// 只拦截字面量色值 bg-[#...]；bg-[var(--token)] 属于合法引用，放行。
const TW_ARBITRARY = /(?:bg|text|border|divide|ring|fill|stroke)-\[#/

function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(tsx?|css)$/.test(p)) out.push(p)
  }
  return out
}

const bad = []
let legacy = 0

for (const file of walk(ROOT)) {
  const rel = relative(ROOT, file).split(/[\\/]/)[0]
  const strict = STRICT_DIRS.includes(rel)
  const lines = readFileSync(file, 'utf8').split('\n')
  lines.forEach((line, i) => {
    if (ALLOWED_HEX.has(file)) return
    if (!HEX.test(line) && !TW_ARBITRARY.test(line)) return
    if (strict || ALLOWED_HEX.size === 0) {
      bad.push(`${file}:${i + 1}  ${line.trim()}`)
    } else {
      legacy++
    }
  })
}

if (bad.length) {
  console.error(`TOKEN_GUARD:1  新架构发现 ${bad.length} 处硬编码色值`)
  console.error(bad.slice(0, 40).join('\n'))
  process.exit(1)
}
console.log(`TOKEN_GUARD:0  新架构零硬编码；遗留区 ${legacy} 处待迁移`)
