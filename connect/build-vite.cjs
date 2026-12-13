#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Only for trusted QA projects. Vite config and plugins execute arbitrary Node code.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')
const { pathToFileURL } = require('node:url')
const { spawnSync } = require('node:child_process')

const usage = 'node connect/build-vite.cjs <vite-project> <new-output-dir> [--public-assets]'
const errors = {
  1: 'สร้างเว็บทดสอบไม่สำเร็จ ตรวจ config และปลั๊กอินสำหรับโหมด oa-lab',
  2: usage,
  3: 'ระบุโฟลเดอร์โปรเจกต์ที่มี package.json และติดตั้ง Vite ไว้แล้ว',
  4: 'เลือกโฟลเดอร์ใหม่ภายนอกโปรเจกต์ และอยู่นอก node_modules',
  5: 'ต้องใช้เว็บที่มี index.html และ import liff จาก @line/liff โดยตรง',
  6: 'เขียนไฟล์ไม่สำเร็จ เลือกโฟลเดอร์ใหม่แล้วลองอีกครั้ง'
}

function paths() {
  const [project, destination, flag] = process.argv.slice(2)
  if (process.argv.length > 5 || !project || !destination || (flag !== undefined && flag !== '--public-assets')) throw 2
  let root
  try {
    root = fs.realpathSync(project)
    if (!fs.statSync(path.join(root, 'package.json')).isFile()) throw 3
  } catch { throw 3 }
  try {
    const target = path.resolve(destination)
    let ancestor = path.dirname(target)
    while (!fs.lstatSync(ancestor, { throwIfNoEntry: false })) ancestor = path.dirname(ancestor)
    const outDir = path.resolve(fs.realpathSync(ancestor), path.relative(ancestor, target))
    if (outDir === root || outDir.startsWith(root + path.sep) ||
        outDir.split(path.sep).includes('node_modules') ||
        fs.lstatSync(outDir, { throwIfNoEntry: false })) throw 4
    return { root, outDir, flag }
  } catch { throw 4 }
}

function copyAssets(source, output) {
  if (!fs.lstatSync(source, { throwIfNoEntry: false })?.isDirectory()) return
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const from = path.join(source, entry.name)
    const to = path.join(output, entry.name)
    if (entry.isDirectory()) copyAssets(from, to)
    if (entry.isFile() && /\.(png|jpe?g|svg|gif|ico|webp|avif|mp3|woff2?|ttf)$/i.test(entry.name)) {
      fs.mkdirSync(output, { recursive: true })
      fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL)
    }
  }
}

async function build(root, outDir, flag) {
  const local = createRequire(path.join(root, 'package.json'))
  let vite
  try {
    const pkg = local.resolve('vite/package.json')
    const main = local(pkg).exports['.']
    const entry = main.import || main
    vite = await import(pathToFileURL(path.resolve(path.dirname(pkg),
      typeof entry === 'string' ? entry : entry.default)))
  } catch { throw 3 }

  const mock = vite.normalizePath(fs.realpathSync(path.join(__dirname, '../starter/web/oa-liff.js')))
  // Vite prepends inline aliases to those loaded from the project's config.
  // Generate in memory so even a configured Rollup output.dir cannot overwrite dist.
  const result = await vite.build({
    root, mode: 'oa-lab', envFile: false, logLevel: 'silent', base: '/',
    resolve: { alias: [{ find: /^@line\/liff$/, replacement: mock }] },
    build: {
      outDir, write: false, emptyOutDir: false, copyPublicDir: false, watch: false,
      sourcemap: false, manifest: false, ssrManifest: false
    },
    plugins: [{
      name: 'oa-lab-static-only', enforce: 'post',
      configResolved(config) {
        const b = config.build
        if (config.mode !== 'oa-lab' || b.write || b.watch || b.ssr || b.lib ||
            path.resolve(config.root, b.outDir) !== outDir) throw new Error('QA build required')
      }
    }]
  })
  const files = [result].flat().flatMap(bundle => bundle.output)
  if (!files.some(file => file.fileName === 'index.html') ||
      !files.some(file => file.type === 'chunk' && Object.hasOwn(file.modules, mock))) throw 5

  try {
    fs.mkdirSync(path.dirname(outDir), { recursive: true, mode: 0o700 })
    fs.mkdirSync(outDir, { mode: 0o700 })
    for (const file of files) {
      const parts = file.fileName.split('/')
      if (parts.some(part => !part || part.startsWith('.') || /[\\:]/.test(part))) throw 6
      const target = path.join(outDir, ...parts)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, file.type === 'chunk' ? file.code : file.source, { flag: 'wx' })
    }
    if (flag) copyAssets(path.join(root, 'public'), outDir)
  } catch { throw 6 }
}

async function main() {
  const { root, outDir, flag } = paths()
  if (process.env.OA_LAB_VITE_WORKER === '1') return build(root, outDir, flag)
  // Keep project diagnostics and inherited VITE_* values out of the QA workflow.
  const env = { OA_LAB_VITE_WORKER: '1', NODE_ENV: 'production' }
  for (const key of ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const child = spawnSync(process.execPath, [__filename, root, outDir, ...process.argv.slice(4)], {
    cwd: root, stdio: 'ignore', env
  })
  if (child.status !== 0 || !fs.existsSync(path.join(outDir, 'index.html'))) throw child.status || 1
  console.log('สร้างเว็บจำลองแล้ว ใช้กับ OA Lab runner เท่านั้น ห้ามนำขึ้นระบบจริง')
}

main().catch(error => {
  const code = Number.isInteger(error) && errors[error] ? error : 1
  console.error(errors[code])
  process.exitCode = code
})
