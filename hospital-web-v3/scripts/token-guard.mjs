import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = 'src'
/** 整个前端只允许这一个文件出现字面色值。 */
const ALLOWED_HEX = new Set([join(ROOT, 'console', 'tokens.css')])

/**
 * Console 重制后不存在「遗留区」：src 下每个目录都必须零硬编码。
 * 一旦有人在 console/ 里写 #fff 或 bg-[#123]，构建直接失败。
 */
const HEX = /#[0-9a-fA-F]{3,8}\b/
// 只拦字面量色值；bg-[var(--token)] 是合法引用，放行。
const LITERAL_UTIL = /(?:bg|text|border|divide|ring|fill|stroke|shadow)-\[#/
// rgb()/hsl() 同样不允许出现在 tokens.css 之外
const FUNC_COLOR = /\b(?:rgba?|hsla?)\(/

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

for (const file of walk(ROOT)) {
  if (ALLOWED_HEX.has(file)) continue
  const lines = readFileSync(file, 'utf8').split('\n')
  lines.forEach((line, i) => {
    // 注释里提到 token 名不算违规，但提到字面色仍然算
    if (!HEX.test(line) && !LITERAL_UTIL.test(line) && !FUNC_COLOR.test(line)) return
    // 允许 HSL/灰度函数作为渐变中间态？不做例外，统一走 token
    bad.push(`${file}:${i + 1}  ${line.trim().slice(0, 120)}`)
  })
}

if (bad.length) {
  console.error(`TOKEN_GUARD:1  发现 ${bad.length} 处硬编码色值（唯一允许位置：src/console/tokens.css）`)
  console.error(bad.slice(0, 40).join('\n'))
  process.exit(1)
}
console.log(`TOKEN_GUARD:0  ${walk(ROOT).length} 个文件零硬编码色值，色彩单一来源成立`)
