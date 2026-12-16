import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import L from 'leaflet'

let metadata: Promise<string> | undefined
function endpoint() {
  return (metadata ??= fetch('https://tiles.openfreemap.org/planet')
    .then(async (res) => {
      if (!res.ok) throw Error('Tile metadata unavailable')
      const template = (await res.json()).tiles[0] as string
      if (new URL(template).origin !== 'https://tiles.openfreemap.org') throw Error('Unknown tile host')
      return template
    })
    .catch((e) => {
      metadata = undefined
      throw e
    }))
}
// Use the same geographic projection for the map layer and the interactive markers.
async function draw(canvas: HTMLCanvasElement, c: L.Coords, signal: AbortSignal) {
  const url = (await endpoint())
    .replace('{z}', String(c.z))
    .replace('{x}', String(c.x))
    .replace('{y}', String(c.y))
  const response = await fetch(url, { signal })
  if (!response.ok) throw Error('Tile unavailable')
  const tile = new VectorTile(new PbfReader(new Uint8Array(await response.arrayBuffer())))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#eaf0e5'
  ctx.fillRect(0, 0, 512, 512)
  for (const name of ['landuse', 'landcover', 'park', 'water', 'waterway', 'transportation']) {
    const layer = tile.layers[name]
    if (!layer) continue
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i),
        type = String(f.properties.class),
        road = name === 'transportation'
      if (
        road &&
        (![
          'motorway',
          'primary',
          'secondary',
          'trunk',
          'tertiary',
          'minor',
          'service',
          'pedestrian',
        ].includes(type) ||
          f.properties.brunnel === 'tunnel')
      )
        continue
      if (name === 'landuse' && !['cemetery', 'pitch', 'recreation_ground', 'park'].includes(type))
        continue
      if (name === 'waterway' && type !== 'river') continue
      const scale = 512 / f.extent
      ctx.beginPath()
      for (const path of f.loadGeometry()) {
        path.forEach((p, j) =>
          j ? ctx.lineTo(scale * p.x, scale * p.y) : ctx.moveTo(scale * p.x, scale * p.y),
        )
        if (f.type === 3) ctx.closePath()
      }
      ctx.fillStyle = ctx.strokeStyle = road ? '#fff' : name.startsWith('water') ? '#b6d9e7' : '#d4e2ca'
      ctx.lineWidth = road ? (type === 'service' ? 1 : type === 'minor' ? 2.8 : 5) : 4
      ctx.lineCap = ctx.lineJoin = 'round'
      if (f.type === 3) ctx.fill('evenodd')
      else ctx.stroke()
    }
  }
}
export class CityTiles extends L.GridLayer {
  private downloads = new WeakMap<HTMLElement, AbortController>()
  constructor() {
    super({ tileSize: 256, maxNativeZoom: 14, maxZoom: 18, updateWhenIdle: true })
    this.on('tileunload', (event) => this.downloads.get(event.tile)?.abort())
  }
  createTile(c: L.Coords, done: L.DoneCallback) {
    const canvas = document.createElement('canvas'),
      controller = new AbortController()
    canvas.width = canvas.height = 512
    this.downloads.set(canvas, controller)
    draw(canvas, c, controller.signal)
      .then(() => done(undefined, canvas))
      .catch((e) => {
        if (!controller.signal.aborted) done(e, canvas)
      })
    return canvas
  }
}
