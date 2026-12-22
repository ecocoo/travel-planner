const { chromium } = require('playwright')
const assert = require('node:assert/strict')

// Regression for #20. Intercept every API call; no backend or database is modified.
;(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const width = +(process.env.WIDTH || 1280)
  const p = await b.newPage({ viewport: { width, height: 832 }, locale: 'ru-RU' })
  const base = 'http://localhost:' + (process.env.TEST_PORT || 4173) + '/'
  const preferred = 'yekaterinburg-osm-node-101',
    excluded = 'yekaterinburg-osm-node-202',
    missing = 'yekaterinburg-osm-node-303'
  const day = { day_number: 1, date: '2027-05-01', stops: [] }
  const trip = {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Тестовая поездка',
    city_id: 'yekaterinburg',
    start_date: day.date,
    end_date: day.date,
    revision: 1,
    preferences: { preferred_places: [preferred], excluded_places: [excluded, missing] },
    days: [day],
  }
  const path = '/trips/' + trip.id
  const requests = []
  const failures = []
  p.on('pageerror', (e) => failures.push(e.message))
  p.setDefaultTimeout(5000)
  const button = (name) => p.getByRole('button', { name, exact: true })
  await p.addInitScript(() =>
    localStorage.setItem('travel-planner:session:v2', JSON.stringify({ kind: 'guest', token: 'test' })),
  )
  // No external tiles or network calls are needed for this UI check.
  await p.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()))
  await p.route('**/api/v1/**', async (r) => {
    const url = new URL(r.request().url()).pathname.replace('/api/v1', '')
    const ok = (json) => r.fulfill({ json })
    if (url === '/cities') return ok([{ id: trip.city_id, name: 'Екатеринбург' }])
    if (url === '/categories') return ok([])
    if (url === path) return ok(trip)
    if (url === '/places/map') return ok({ items: [], total: 0 })
    if (url === '/places/' + preferred) return ok({ id: preferred, name: 'Дом Севастьянова' })
    if (url === '/places/' + excluded) return ok({ id: excluded, name: 'Музей' })
    if (url === '/places/' + missing) return r.fulfill({ status: 404, json: { detail: 'Not found' } })
    if (url === path + '/itinerary/rebuild' && r.request().method() === 'POST') {
      const body = r.request().postDataJSON()
      requests.push(body)
      return ok({
        city_id: trip.city_id,
        trip_id: trip.id,
        expected_revision: trip.revision,
        routing_source: 'estimate',
        preferences: body.preferences,
        days: [day],
        warnings: {
          empty_days: [],
          unmatched_preferred_places: [],
          omitted_template_places: [],
          unmatched_preferred_categories: [],
          pinned_excluded_places: [],
        },
        metrics: { uncertain_hours: 0 },
      })
    }
    if (url === path + '/plan' && r.request().method() === 'PUT') {
      trip.preferences = r.request().postDataJSON().plan.preferences
      trip.revision++
      return ok(trip)
    }
    failures.push('Unexpected request: ' + url)
    return r.fulfill({ status: 500, json: {} })
  })
  const rebuild = async () => {
    await button('Перестроить программу').click()
    await button('Дом Севастьянова ×').waitFor()
    await button('Музей ×').waitFor()
    for (const id of [preferred, excluded, missing])
      assert.equal(await p.getByText(id + ' ×', { exact: true }).count(), 0)
  }
  try {
    await p.goto(base + '#' + path)
    await rebuild()
    await button('Место недоступно ×').click()
    assert.equal(await button('Место недоступно ×').count(), 0)
    await button('Составить программу').click()
    await button('Применить изменения').click()
    assert.deepEqual(requests, [
      {
        preferences: { preferred_places: [preferred], excluded_places: [excluded] },
        expected_revision: 1,
      },
    ])
    await button('Перестроить программу').waitFor()
    await p.reload()
    await rebuild()
    assert.equal(await button('Место недоступно ×').count(), 0)
    assert.deepEqual(failures, [])
    console.log('Rebuild names passed at', width)
  } finally {
    await b.close()
  }
})()
