// Tests for R29: Router — pattern matching, param extraction, body parsing, CORS
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'events'

async function loadRouter() {
  return import('../server/router.js')
}

/** Create a minimal mock request */
function mockReq(method: string, url: string, body?: object): any {
  const req = new EventEmitter() as any
  req.method = method
  req.url = url
  req.headers = {}
  // Simulate body streaming
  if (body) {
    setTimeout(() => {
      req.emit('data', Buffer.from(JSON.stringify(body)))
      req.emit('end')
    }, 0)
  } else {
    setTimeout(() => req.emit('end'), 0)
  }
  return req
}

/** Create a minimal mock response that captures writes */
function mockRes(): any {
  const res: any = {
    statusCode: null,
    headers: {},
    body: '',
    headersSent: false,
    writeHead(status: number, headers?: Record<string, string>) {
      res.statusCode = status
      res.headers = { ...res.headers, ...headers }
      res.headersSent = true
    },
    end(data?: string) {
      if (data) res.body += data
      res.ended = true
    },
    write(data: string) {
      res.body += data
    },
    ended: false,
    json: null, // filled by router
  }
  return res
}

describe('R29: Router', () => {
  describe('pattern compilation', () => {
    it('compiles static paths', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      const { _compilePattern } = router
      const { regex, paramNames } = _compilePattern('/api/health')
      expect(paramNames).toEqual([])
      expect(regex.test('/api/health')).toBe(true)
      expect(regex.test('/api/healthz')).toBe(false)
    })

    it('extracts named parameters', async () => {
      const { createRouter } = await loadRouter()
      const { _compilePattern } = createRouter()
      const { regex, paramNames } = _compilePattern('/api/tasks/:id')
      expect(paramNames).toEqual(['id'])
      const match = regex.exec('/api/tasks/abc-123')
      expect(match).not.toBeNull()
      expect(match![1]).toBe('abc-123')
    })

    it('extracts multiple named parameters', async () => {
      const { createRouter } = await loadRouter()
      const { _compilePattern } = createRouter()
      const { regex, paramNames } = _compilePattern('/api/project-chat/:id/sessions/:sid')
      expect(paramNames).toEqual(['id', 'sid'])
      const match = regex.exec('/api/project-chat/proj1/sessions/sess2')
      expect(match).not.toBeNull()
      expect(match![1]).toBe('proj1')
      expect(match![2]).toBe('sess2')
    })

    it('handles wildcard patterns', async () => {
      const { createRouter } = await loadRouter()
      const { _compilePattern } = createRouter()
      const { regex, paramNames } = _compilePattern('/preview/:id/*')
      expect(paramNames).toEqual(['id', '*'])
      const match = regex.exec('/preview/proj1/path/to/file.html')
      expect(match).not.toBeNull()
      expect(match![1]).toBe('proj1')
      expect(match![2]).toBe('path/to/file.html')
    })

    it('wildcard matches empty path', async () => {
      const { createRouter } = await loadRouter()
      const { _compilePattern } = createRouter()
      const { regex } = _compilePattern('/preview/:id/*')
      const match = regex.exec('/preview/proj1')
      expect(match).not.toBeNull()
    })

    it('supports nested subpaths', async () => {
      const { createRouter } = await loadRouter()
      const { _compilePattern } = createRouter()
      const { regex, paramNames } = _compilePattern('/api/ideas/:id/canvas/:itemId')
      expect(paramNames).toEqual(['id', 'itemId'])
      const match = regex.exec('/api/ideas/idea1/canvas/item2')
      expect(match).not.toBeNull()
      expect(match![1]).toBe('idea1')
      expect(match![2]).toBe('item2')
    })
  })

  describe('route matching', () => {
    it('matches GET routes', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      const handler = vi.fn((req, res) => res.json(200, { ok: true }))
      router.get('/api/health', handler)

      const req = mockReq('GET', '/api/health')
      const res = mockRes()
      const matched = await router.handle(req, res)

      expect(matched).toBe(true)
      expect(handler).toHaveBeenCalled()
      expect(res.statusCode).toBe(200)
    })

    it('matches POST routes with body parsing', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      const handler = vi.fn((req, res) => {
        res.json(200, { received: req.body.name })
      })
      router.post('/api/items', handler)

      const req = mockReq('POST', '/api/items', { name: 'test' })
      const res = mockRes()
      const matched = await router.handle(req, res)

      expect(matched).toBe(true)
      expect(handler).toHaveBeenCalled()
      expect(req.body).toEqual({ name: 'test' })
    })

    it('returns false for unmatched routes', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      router.get('/api/health', (req, res) => res.json(200, { ok: true }))

      const req = mockReq('GET', '/api/unknown')
      const res = mockRes()
      const matched = await router.handle(req, res)

      expect(matched).toBe(false)
    })

    it('does not match wrong method', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      router.get('/api/health', (req, res) => res.json(200, { ok: true }))

      const req = mockReq('POST', '/api/health')
      // Emit end for body reading
      setTimeout(() => req.emit('end'), 0)
      const res = mockRes()
      const matched = await router.handle(req, res)

      expect(matched).toBe(false)
    })

    it('extracts params from URL', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      let captured: any = null
      router.get('/api/tasks/:id', (req, res) => {
        captured = req.params
        res.json(200, { ok: true })
      })

      const req = mockReq('GET', '/api/tasks/task-abc')
      const res = mockRes()
      await router.handle(req, res)

      expect(captured).toEqual({ id: 'task-abc' })
    })

    it('decodes URL-encoded params', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      let captured: any = null
      router.get('/api/prompts/:id', (req, res) => {
        captured = req.params
        res.json(200, { ok: true })
      })

      const req = mockReq('GET', '/api/prompts/hello%20world')
      const res = mockRes()
      await router.handle(req, res)

      expect(captured.id).toBe('hello world')
    })
  })

  describe('CORS preflight', () => {
    it('responds 204 for OPTIONS on /api/ paths', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()

      const req = mockReq('OPTIONS', '/api/tasks')
      const res = mockRes()
      const matched = await router.handle(req, res)

      expect(matched).toBe(true)
      expect(res.statusCode).toBe(204)
      expect(res.headers['Access-Control-Allow-Origin']).toBe('*')
      expect(res.headers['Access-Control-Allow-Methods']).toContain('GET')
    })

    it('does not handle OPTIONS for non-api paths', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()

      const req = mockReq('OPTIONS', '/preview/test')
      const res = mockRes()
      const matched = await router.handle(req, res)

      expect(matched).toBe(false)
    })
  })

  describe('query string parsing', () => {
    it('parses query params into req.query', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      let captured: any = null
      router.get('/api/search', (req, res) => {
        captured = req.query
        res.json(200, { ok: true })
      })

      const req = mockReq('GET', '/api/search?q=hello&limit=10')
      const res = mockRes()
      await router.handle(req, res)

      expect(captured).toEqual({ q: 'hello', limit: '10' })
    })

    it('provides empty query object when no params', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      let captured: any = null
      router.get('/api/health', (req, res) => {
        captured = req.query
        res.json(200, { ok: true })
      })

      const req = mockReq('GET', '/api/health')
      const res = mockRes()
      await router.handle(req, res)

      expect(captured).toEqual({})
    })
  })

  describe('body parsing', () => {
    it('parses JSON body for POST', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      let captured: any = null
      router.post('/api/items', (req, res) => {
        captured = req.body
        res.json(200, { ok: true })
      })

      const req = mockReq('POST', '/api/items', { name: 'test', count: 42 })
      const res = mockRes()
      await router.handle(req, res)

      expect(captured).toEqual({ name: 'test', count: 42 })
    })

    it('provides empty object for empty body', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      let captured: any = null
      router.post('/api/items', (req, res) => {
        captured = req.body
        res.json(200, { ok: true })
      })

      const req = mockReq('POST', '/api/items')
      const res = mockRes()
      await router.handle(req, res)

      expect(captured).toEqual({})
    })

    it('returns 400 for invalid JSON', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      router.post('/api/items', (req, res) => {
        res.json(200, { ok: true })
      })

      const req = new EventEmitter() as any
      req.method = 'POST'
      req.url = '/api/items'
      setTimeout(() => {
        req.emit('data', Buffer.from('{invalid json'))
        req.emit('end')
      }, 0)

      const res = mockRes()
      await router.handle(req, res)

      expect(res.statusCode).toBe(400)
      expect(res.body).toContain('Invalid JSON body')
    })

    it('does not parse body for GET requests', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      let captured: any = null
      router.get('/api/items', (req, res) => {
        captured = req.body
        res.json(200, { ok: true })
      })

      const req = mockReq('GET', '/api/items')
      const res = mockRes()
      await router.handle(req, res)

      expect(captured).toEqual({})
    })
  })

  describe('error handling', () => {
    it('catches handler errors and returns 500', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      router.get('/api/fail', () => {
        throw new Error('Boom!')
      })

      const req = mockReq('GET', '/api/fail')
      const res = mockRes()
      const matched = await router.handle(req, res)

      expect(matched).toBe(true)
      expect(res.statusCode).toBe(500)
      expect(res.body).toContain('Internal server error')
    })

    it('catches async handler errors', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      router.get('/api/async-fail', async () => {
        throw new Error('Async Boom!')
      })

      const req = mockReq('GET', '/api/async-fail')
      const res = mockRes()
      const matched = await router.handle(req, res)

      expect(matched).toBe(true)
      expect(res.statusCode).toBe(500)
      expect(res.body).toContain('Internal server error')
    })
  })

  describe('res.json helper', () => {
    it('attaches res.json and sends JSON with CORS headers', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      router.get('/api/test', (req, res) => {
        res.json(200, { message: 'hello' })
      })

      const req = mockReq('GET', '/api/test')
      const res = mockRes()
      await router.handle(req, res)

      expect(res.statusCode).toBe(200)
      expect(res.headers['Content-Type']).toBe('application/json')
      expect(res.headers['Access-Control-Allow-Origin']).toBe('*')
      expect(JSON.parse(res.body)).toEqual({ message: 'hello' })
    })
  })

  describe('all HTTP methods', () => {
    it('supports PUT, PATCH, DELETE', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()

      const results: string[] = []
      router.put('/api/item/:id', (req, res) => { results.push('PUT'); res.json(200, {}) })
      router.patch('/api/item/:id', (req, res) => { results.push('PATCH'); res.json(200, {}) })
      router.delete('/api/item/:id', (req, res) => { results.push('DELETE'); res.json(200, {}) })

      for (const method of ['PUT', 'PATCH', 'DELETE']) {
        const req = mockReq(method, '/api/item/123', method !== 'DELETE' ? { x: 1 } : undefined)
        // DELETE won't have body emission, emit end manually
        if (method === 'DELETE') setTimeout(() => req.emit('end'), 0)
        const res = mockRes()
        await router.handle(req, res)
      }

      expect(results).toEqual(['PUT', 'PATCH', 'DELETE'])
    })
  })

  describe('URL normalisation', () => {
    it('handles absolute URLs', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      let matched = false
      router.get('/api/health', (req, res) => {
        matched = true
        res.json(200, { ok: true })
      })

      const req = mockReq('GET', 'http://127.0.0.1:9091/api/health')
      const res = mockRes()
      await router.handle(req, res)

      expect(matched).toBe(true)
    })

    it('strips query string from path matching', async () => {
      const { createRouter } = await loadRouter()
      const router = createRouter()
      let matched = false
      router.get('/api/search', (req, res) => {
        matched = true
        res.json(200, { ok: true })
      })

      const req = mockReq('GET', '/api/search?q=test&limit=5')
      const res = mockRes()
      await router.handle(req, res)

      expect(matched).toBe(true)
    })
  })
})
