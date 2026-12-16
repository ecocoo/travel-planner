import L from 'leaflet'
import bounds from '../maps/bounds.json'

const images = import.meta.glob<string>('../maps/*.webp', { eager: true, import: 'default' })
export function addFallback(map: L.Map) {
  // Local city-centre extracts are stored in fractional Web Mercator tile units at zoom 13.
  const zoom = 13
  for (const [name, b] of Object.entries(bounds)) {
    const corner = (x: number, y: number) => map.unproject([256 * x, 256 * y], zoom)
    const frame = L.latLngBounds(corner(b.x0, b.y0), corner(b.x0 + b.width, b.y0 + b.height))
    if (frame.intersects(map.getBounds()))
      L.imageOverlay(images['../maps/' + name + '.webp'], frame, { pane: 'tilePane' }).addTo(map)
  }
}
