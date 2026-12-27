// Let the service worker update with every Vite asset manifest. All fonts,
// styles and scripts required by an offline reload are installed together.
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const assets = (await readdir('dist/assets')).sort().map((name) => '/assets/' + name)
const page = await readFile('dist/index.html', 'utf8')
const worker = await readFile('public/sw.js', 'utf8')
const revision = createHash('sha256')
  .update(worker + page + JSON.stringify(assets))
  .digest('hex')
  .slice(0, 16)
await writeFile(
  'dist/sw.js',
  worker.replace('__REVISION__', revision).replace("'__ASSETS__'", JSON.stringify(assets)),
)
