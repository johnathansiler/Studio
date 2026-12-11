import { createServer } from 'node:http'
import { createApp } from './app.ts'

const port = Number(process.env.PORT || 8790)
const host = process.env.HOST || '0.0.0.0'
const app = createApp()
const server = createServer((req, res) => {
  void app(req, res)
})

server.listen(port, host, () => {
  console.log(`poe2-advisor listening on http://${host}:${port}`)
})
