import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'

export async function writeServiceWorker(publicDir: string, publicConfig: object) {
  const template = await readFile('build/sw.js', 'utf8')
  const assets: Record<string, string> = {}
  const files = await readdir(publicDir, { recursive: true })
  for (const file of files.sort()) {
    const path = '/' + file.split(sep).join('/')
    if (!/^\/_nuxt\/.*\.(js|css|wasm|woff2)$|^\/icons\/.*\.png$|^\/manifest\.webmanifest$/.test(path)) continue
    const bytes = await readFile(join(publicDir, file))
    assets[path] = 'sha256-' + createHash('sha256').update(bytes).digest('base64')
  }
  if (!Object.keys(assets).some(path => path.endsWith('.js'))) throw new Error('Missing Nuxt bundle')

  const manifest = JSON.stringify(assets)
  // The saved page embeds the public runtime config, so a config change needs a new release.
  const version = createHash('sha256').update(template).update(manifest).update(JSON.stringify(publicConfig))
    .digest('hex').slice(0, 16)
  await writeFile(join(publicDir, 'sw.js'), `const VERSION = '${version}'\nconst ASSETS = ${manifest}\n${template}`)
}
