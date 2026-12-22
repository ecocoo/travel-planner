const { chromium } = require('playwright')
const assert = require('node:assert/strict')

// Regression for #19: the public guide photo must also appear on the route detail page.
;(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const width = +(process.env.WIDTH || 1280)
  const p = await b.newPage({ viewport: { width, height: 832 }, locale: 'ru-RU' })
  const base = 'http://localhost:' + (process.env.TEST_PORT || 4173) + '/'
  const photo = 'https://example.test/guide.svg'
  const broken = 'https://example.test/missing.svg'
  const date = '2027-05-01T12:00:00Z'
  const author = '00000000-0000-4000-8000-000000000001'
  const routeId = '00000000-0000-4000-8000-000000000002'
  const guide = {
    user_id: author,
    name: 'Тестовый Гид',
    description: 'Профиль гида',
    photo_url: photo,
    telegram_username: null,
    phone: null,
    city_ids: ['yekaterinburg'],
    category_ids: [],
    revision: 1,
    created_at: date,
    updated_at: date,
  }
  const route = {
    id: routeId,
    version: 1,
    author_id: author,
    author_name: guide.name,
    title: 'Тестовый маршрут',
    city_id: 'yekaterinburg',
    description: 'Описание маршрута',
    cover_url: null,
    category_ids: [],
    days_count: 1,
    published_at: date,
    days: [{ day_number: 1, stops: [] }],
  }
  let profileStatus = 200
  let guideRequests = 0
  const failures = []
  p.on('pageerror', (e) => failures.push(e.message))
  p.setDefaultTimeout(5000)
  await p.route('**/*', (r) => {
    const url = r.request().url()
    if (url === photo)
      return r.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="green"/></svg>',
      })
    if (url === broken) return r.fulfill({ status: 404 })
    return url.startsWith(base) ? r.continue() : r.abort()
  })
  await p.route('**/api/v1/**', async (r) => {
    const url = new URL(r.request().url()).pathname.replace('/api/v1', '')
    const ok = (json) => r.fulfill({ json })
    if (url === '/cities') return ok([{ id: route.city_id, name: 'Екатеринбург' }])
    if (url === '/categories') return ok([])
    if (url === '/published-routes/' + routeId) return ok(route)
    if (url === '/published-routes') return ok({ items: [route], total: 1 })
    if (url === '/guides/' + author) {
      guideRequests++
      assert.equal(r.request().method(), 'GET')
      assert.equal(r.request().headers().authorization, undefined)
      return profileStatus === 200
        ? ok(guide)
        : r.fulfill({ status: profileStatus, json: { detail: 'Not found' } })
    }
    if (url === '/route-templates/example')
      return ok({
        id: 'example',
        name: 'Шаблон маршрута',
        city_id: route.city_id,
        description: route.description,
        route_ready: true,
        days_count: 1,
        days: [{ day_number: 1, stops: [] }],
      })
    failures.push('Unexpected request: ' + url)
    return r.fulfill({ status: 500, json: {} })
  })
  const detail = base + '#/routes/' + routeId
  const link = p.locator('.route-head a[href="#/author/' + author + '"]')
  const fallback = link.locator('span.avatar')
  const loaded = async (avatar) => {
    await avatar.waitFor()
    await p.waitForFunction(
      (selector) => document.querySelector(selector)?.naturalWidth > 0,
      await avatar.evaluate((el) => 'img.' + [...el.classList].join('.')),
    )
    assert.equal(await avatar.getAttribute('src'), photo)
  }
  try {
    await p.goto(detail)
    await loaded(link.locator('img.avatar'))
    assert.equal(await link.locator('img.avatar.big').count(), 0)
    await link.click()
    await loaded(p.locator('.public img.avatar.big'))
    await p.goBack()
    await loaded(link.locator('img.avatar'))

    for (const [url, status] of [
      [null, 200],
      [broken, 200],
      [photo, 404],
    ]) {
      guide.photo_url = url
      profileStatus = status
      const response = p.waitForResponse((res) => res.url().endsWith('/guides/' + author))
      await p.reload()
      await response
      if (url === broken && status === 200) {
        // Wait for the image request to fail before checking the initials.
        await p.waitForFunction(
          (url) => performance.getEntriesByName(url).some((entry) => entry.responseEnd > 0),
          broken,
        )
      }
      await fallback.waitFor()
      assert.equal(await fallback.innerText(), 'ТГ')
      assert.equal(await link.locator('img.avatar').count(), 0)
      await p.getByRole('button', { name: 'Добавить в мою поездку' }).waitFor()
    }

    const requests = guideRequests
    await p.goto(base + '#/templates/example')
    await p.getByText('Шаблон сервиса', { exact: true }).waitFor()
    assert.equal(await p.locator('.route-head .avatar').count(), 0)
    assert.equal(guideRequests, requests)
    assert.deepEqual(failures, [])
    console.log('Guide avatar passed at', width)
  } finally {
    await b.close()
  }
})()
