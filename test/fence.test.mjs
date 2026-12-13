// 来源栅栏：DSH 0.3.x 移除了 connection.requestRejection，改用 admit()。
// 这里钉住两点：admit() 拿到 peer 时不再被 403 拦住；拿不到时退回同源校验。
import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { installRpc } from '../lib/rpc.js'

const silent = { warn() {}, info() {}, error() {} }

function makeReq({ headers = {}, method = 'POST', body = '{"endpoint":"status"}' } = {}) {
  const req = new EventEmitter()
  req.headers = headers
  req.method = method
  process.nextTick(() => {
    req.emit('data', Buffer.from(body))
    req.emit('end')
  })
  return req
}

function makeRes() {
  return {
    statusCode: undefined,
    body: '',
    writeHead(code) { this.statusCode = code },
    end(chunk) { this.body = chunk ?? '' },
  }
}

function mount(connection) {
  let route
  const ctx = {
    get(key) {
      if (key === 'webServer') return { register(r) { route = r; return () => {} } }
      if (key === 'connection') return connection
      return undefined
    },
  }
  const manager = { status: async () => ({ status: 'locked', itemCount: 0 }) }
  installRpc(ctx, manager, silent)
  return route
}

async function call(connection, opts) {
  const route = mount(connection)
  const res = makeRes()
  await route.handler(makeReq(opts), res)
  return res
}

test('新版 DSH：admit() 拿到 peer 时放行，不再一律 403', async () => {
  const connection = { admit: () => ({ peer: { id: 'peer-1' } }) }
  const res = await call(connection, { headers: { host: '127.0.0.1:55154' } })
  assert.equal(res.statusCode, 200)
  assert.equal(JSON.parse(res.body).ok, true)
})

test('admit() 抛错时退回同源校验，同源请求仍放行', async () => {
  const connection = { admit: () => { throw new Error('boom') } }
  const res = await call(connection, {
    headers: { host: '127.0.0.1:55154', origin: 'http://127.0.0.1:55154' },
  })
  assert.equal(res.statusCode, 200)
})

test('admit() 没给出 peer 且跨源时 403', async () => {
  const connection = { admit: () => ({ rejection: 401 }) }
  const res = await call(connection, {
    headers: { host: '127.0.0.1:55154', origin: 'https://evil.example' },
  })
  assert.equal(res.statusCode, 403)
})

test('旧版 requestRejection 仍然兼容', async () => {
  const connection = { requestRejection: () => 401 }
  const res = await call(connection, { headers: { host: '127.0.0.1:55154' } })
  assert.equal(res.statusCode, 401)
})

test('完全没有 connection 时不会因为缺接口就 403', async () => {
  const res = await call(undefined, { headers: { host: '127.0.0.1:55154' } })
  assert.equal(res.statusCode, 200)
})
