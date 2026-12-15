import { engine } from './engine.mjs'
import { fileURLToPath } from 'node:url'
process.umask(0o077)
const app = engine(fileURLToPath(new URL('./data/',import.meta.url)))
try {
  const [action='list',key,value] = process.argv.slice(2)
  if (!['list','claim','check','hold','done','pending','retry'].includes(action)) throw Error('Unknown action')
  console.log(JSON.stringify(await app.uploads[action](key,value) ?? null))
} finally { app.close() }
