import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { addFallback } from './offline'
import type { Point } from '../itinerary'
export type Bounds = { min_lat: number; min_lon: number; max_lat: number; max_lon: number }
type Props = {
  points: Point[]
  select?: (i: number) => void
  active?: number
  area?: (b: Bounds) => void
  pick?: (lat: number, lon: number) => void
  center?: Point
  reset?: string
}
export function MapView(props: Props) {
  const { pick, points } = props
  if (!pick && !points.some((p) => p.lat != null && p.lon != null))
    return <div className="empty panel">Нет координат для отображения</div>
  return <Canvas {...props} />
}
function Canvas(props: Props) {
  const node = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    current = useRef(props)
  const [failed, fail] = useState(false),
    [version, retry] = useState(0)
  current.current = props
  const { points, active, area, pick, center, reset } = props
  const coordinates = JSON.stringify(points.map((p) => [p.name, p.lat, p.lon]))
  const markers = useRef<(L.Marker | undefined)[]>([])
  useEffect(() => {
    const m = L.map(node.current!, {
      scrollWheelZoom: false,
      attributionControl: false,
      maxZoom: 18,
      minZoom: 2,
      zoomAnimation: false,
    }).setView([56.84, 60.6], 12)
    map.current = m
    L.control
      .attribution({ prefix: false })
      .addTo(m)
      .addAttribution(
        '<a href="https://openfreemap.org">OpenFreeMap</a> · <a href="https://openmaptiles.org">OpenMapTiles</a> · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      )
    let mounted = true
    import('./tiles')
      .then(({ CityTiles }) => {
        if (!mounted) return
        const layer = new CityTiles()
        layer.once('tileerror', () => {
          if (mounted) {
            fail(true)
            layer.remove()
            addFallback(m)
          }
        })
        layer.addTo(m)
      })
      .catch(() => {
        if (mounted) {
          fail(true)
          addFallback(m)
        }
      })
    m.on('click', (e) => current.current.pick?.(+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)))
    const observer = new ResizeObserver(() => {
      m.invalidateSize()
      if (!pick && m.getSize().x > 0) {
        const points = markers.current.flatMap((marker) => (marker ? [marker.getLatLng()] : []))
        if (points.length)
          m.fitBounds(L.latLngBounds(points), {
            paddingTopLeft: [32, 64],
            paddingBottomRight: [32, 68],
            maxZoom: 15,
          })
      }
    })
    observer.observe(node.current!)
    return () => {
      mounted = false
      observer.disconnect()
      m.remove()
      map.current = null
    }
  }, [version])
  useEffect(() => {
    const m = map.current!,
      layers = L.layerGroup().addTo(m)
    const coords: L.LatLngTuple[] = []
    markers.current = points.map((p, i) => {
      if (p.lat == null || p.lon == null) return
      const xy: L.LatLngTuple = [p.lat, p.lon]
      coords.push(xy)
      const marker = L.marker(xy, {
        title: p.name,
        alt: p.name,
        icon: L.divIcon({ className: 'marker', html: String(i + 1), iconSize: [32, 32] }),
      }).addTo(layers)
      marker.on('click', () => current.current.select?.(i))
      return marker
    })
    if (!area && !pick && coords.length > 1)
      L.polyline(coords, { color: '#7b3ff2', dashArray: '5 6', weight: 3 }).addTo(layers)
    if (coords.length)
      m.fitBounds(L.latLngBounds(coords), {
        paddingTopLeft: [32, 64],
        paddingBottomRight: [32, 68],
        maxZoom: 15,
      })
    else if (center?.lat != null && center.lon != null) m.setView([center.lat, center.lon], 13)
    return () => {
      layers.remove()
    }
  }, [coordinates, version, center?.lat, center?.lon, reset])
  useEffect(() => {
    markers.current.forEach((m, i) => {
      m?.getElement()?.classList.toggle('selected', active === i)
      m?.setZIndexOffset(active === i ? 1000 : 0)
    })
  }, [active, coordinates, version])
  function search() {
    const b = map.current!.getBounds()
    area?.({
      min_lat: Math.max(-90, b.getSouth()),
      max_lat: Math.min(90, b.getNorth()),
      min_lon: Math.max(-180, b.getWest()),
      max_lon: Math.min(180, b.getEast()),
    })
  }

  return (
    <div className={'map' + (pick ? ' pick' : '')}>
      <div ref={node} className="tiles" aria-label="Карта мест" />
      {area && (
        <button type="button" className="area" onClick={search}>
          Искать в этой области карты
        </button>
      )}
      {failed ? (
        <button
          type="button"
          className="caption"
          onClick={() => {
            fail(false)
            retry((v) => v + 1)
          }}
        >
          Нет связи с картой · Повторить
        </button>
      ) : (
        !pick && <small className="caption">Схема последовательности · не пеший путь</small>
      )}
    </div>
  )
}
