'use strict'
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { available, runJob } = require('./job-server.cjs')

const types = {
  html:'text/html', js:'text/javascript', css:'text/css', csv:'text/csv',
  srt:'text/plain', vtt:'text/vtt', json:'application/json',
  mp4:'video/mp4', webm:'video/webm', pdf:'application/pdf', jpg:'image/jpeg'
}
const headers = {
  'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff',
  'Cross-Origin-Resource-Policy':'same-origin', 'X-Frame-Options':'DENY'
}
function json(res, status, data) {
  res.writeHead(status, { ...headers, 'Content-Type':'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}

function byteRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match || !(match[1] || match[2])) return
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size-1, Number(match[2])) : size-1
  if (start <= end) return { start, end }
}

async function serveStatic(req, res) {
  const file = req.url.split('?')[0].slice(1) || 'index.html'
  const ext = /^[a-zA-Z0-9_-]+\.([a-z0-9]+)$/.exec(file)?.[1]
  if (!req.url.startsWith('/') || !Object.hasOwn(types, ext)) return res.writeHead(404).end()
  const name = path.join(__dirname,'docs',file)
  const stat = await fs.promises.lstat(name).catch(() => null)
  if (!stat?.isFile()) return res.writeHead(404).end()
  const type = types[ext]
  const contentType = type + (type.startsWith('text/') || ext === 'json' ? '; charset=utf-8' : '')
  const meta = { ...headers, 'Content-Type':contentType, 'Content-Length':stat.size }
  let range
  if (type.startsWith('video/')) {
    meta['Accept-Ranges'] = 'bytes'
    if (req.method === 'GET' && req.headers.range != null) {
      range = byteRange(req.headers.range, stat.size)
      if (!range) return res.writeHead(416, { ...headers, 'Content-Range':'bytes */'+stat.size }).end()
      meta['Content-Range'] = 'bytes '+range.start+'-'+range.end+'/'+stat.size
      meta['Content-Length'] = range.end-range.start+1
    }
  }
  res.writeHead(range ? 206 : 200, meta)
  if (req.method === 'HEAD') return res.end()
  const stream = fs.createReadStream(name, range)
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

// The parser limits CSV to 400,000 characters. Bound the JSON envelope in bytes too.
const maxBody = 1250000
async function readBatch(req) {
  if (Number(req.headers['content-length']) > maxBody) return
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn:false })) {
    size += chunk.length
    if (size > maxBody) return
    chunks.push(chunk)
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(Buffer.concat(chunks)))
}

function createHandler({ dir = path.join(__dirname,'.clearhold','web'), run = runJob } = {}) {
  // Serialize access to the local checkpoint store, including retries from another tab.
  let pending = Promise.resolve()
  return async function handle(req, res) {
    const host = '127.0.0.1'+(req.socket.localPort === 80 ? '' : ':'+req.socket.localPort)
    const fail = (status, error) => json(res, status, { error })
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== host ||
        req.headersDistinct.host.length !== 1 ||
        (req.headers.origin != null && req.headers.origin !== 'http://'+host)) {
      return fail(403, 'Local requests only.')
    }
    if (req.url === '/batch') {
      if (req.method !== 'POST') return fail(405, 'Use POST.')
      if (!req.headers.origin) return fail(403, 'Same-origin requests only.')
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '') ||
          req.headersDistinct['content-type'].length !== 1 || req.headers['content-encoding']) {
        return fail(415, 'Use JSON with UTF-8 encoding.')
      }
      const body = await readBatch(req).catch(() => null)
      if (body === undefined) {
        req.resume()
        return fail(413, 'Batch request too large.')
      }
      if (!body || typeof body.csv !== 'string' || !body.csv.length || body.csv.length > 400000 ||
          typeof body.jobId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(body.jobId) ||
          !Number.isSafeInteger(body.stopAfter) || body.stopAfter < 0 || body.stopAfter > 250 ||
          Object.keys(body).some(key => !['csv','jobId','stopAfter'].includes(key))) {
        return fail(400, 'Invalid CSV, job ID or stop count.')
      }
      if (!available()) return fail(503, 'Omega is unavailable.')
      const task = pending.then(() => run(body, dir))
      pending = task.then(() => {}, () => {})
      try {
        const result = await task
        return json(res, result.statusCode || 200, result.statusCode ? { error:result.error } : result)
      } catch {
        return fail(500, 'Batch worker failed.')
      }
    }
    if (!['GET','HEAD'].includes(req.method)) return fail(405, 'Use GET or HEAD.')
    if (req.url === '/omega-status') return json(res, 200, { enabled:available() })
    return serveStatic(req, res)
  }
}

module.exports = { createHandler }
if (require.main === module) {
  const port = Number(process.env.PORT || 54621)
  const server = http.createServer(createHandler())
  server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:'+server.address().port+'/'))
}
