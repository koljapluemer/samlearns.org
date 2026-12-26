import { geoArea, geoCentroid, geoDistance, geoOrthographic, geoRotation, geoStream } from 'd3'
import type { GeoProjection } from 'd3'
import type { Feature, Polygon } from 'geojson'

type Point = [number, number]
import type { GlobeView } from 'theadoc/globe'
export type Marker = { code: string, point: Point, active: boolean }

/** How far from its marker a small country can still be picked, in pixels. */
export const MARKER_RADIUS = 15

/** The small country picked at a point: the circled one anywhere in its circle, else the nearest. */
export function pickMarker(markers: Marker[], [x, y]: Point): string | undefined {
  let best: string | undefined
  let nearest = MARKER_RADIUS
  for (const { code, point, active } of markers) {
    const distance = Math.hypot(point[0] - x, point[1] - y)
    if (distance > MARKER_RADIUS) continue
    if (active) return code
    if (distance <= nearest) {
      nearest = distance
      best = code
    }
  }
  return best
}

/** Keep islands separate so ocean between them never counts toward marker size. */
export function countryParts(feature: Feature): Polygon[] {
  const shape = feature.geometry
  if (shape.type === 'Polygon') return [shape]
  if (shape.type !== 'MultiPolygon') return []
  return shape.coordinates.map(coordinates => ({ type: 'Polygon', coordinates }))
}

export function countryAnchor(parts: Polygon[]): Point {
  const largest = parts.reduce<Polygon | undefined>(
    (best, part) => !best || geoArea(part) > geoArea(best) ? part : best, undefined)
  return largest ? geoCentroid(largest) : [0, 0]
}

/**
 * The view that fits the polygons, zoomed in by `progress` of the way; `pan` (0 to 8, 4 the middle)
 * puts them off-centre. `baseScale` is the camera's: pixels per radian at zoom 1.
 */
export function fitCamera(parts: Polygon[], width: number, height: number, baseScale: number, progress = 1, pan = 4): GlobeView {
  const center = geoCentroid({ type: 'MultiPolygon', coordinates: parts.map(part => part.coordinates) })
  if (!Number.isFinite(center[0])) return { lon: 0, lat: 0, k: 1 }
  let radius = 0
  for (const part of parts) {
    for (const point of part.coordinates[0]) {
      radius = Math.max(radius, geoDistance(center, point as Point))
    }
  }
  const fitted = Math.max(1, Math.min(256, 0.8 / Math.sin(Math.min(radius, Math.PI / 2))))
  const k = 1 + (fitted - 1) * Math.max(0, Math.min(1, progress))
  if (pan === 4 || k === 1) return { lon: center[0], lat: center[1], k }
  const scale = baseScale * k
  const projection = geoOrthographic().scale(scale).translate([0, 0])
  const offset: Point = [-(pan % 3 - 1) * width / 3, -(Math.floor(pan / 3) - 1) * height / 3]
  const factor = Math.min(1, scale * 0.7 / Math.hypot(...offset))
  const local = projection.invert!([offset[0] * factor, offset[1] * factor])
  const [lon, lat] = local ? geoRotation([-center[0], -center[1]]).invert(local) : center
  return { lon, lat, k }
}

function signedArea(ring: Point[]) {
  return ring.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = ring[(i + 1) % ring.length]
    return sum + x * nextY - y * nextX
  }, 0) / 2
}

/** Find an interior point by pairing intersections across the shell and holes. */
function interiorPoint(rings: Point[][]): Point | undefined {
  const levels = [...new Set(rings.flatMap(ring => ring.map(point => point[1])))].sort((a, b) => a - b)
  let best: Point | undefined
  let widest = 0
  const middle = (levels[0] + levels[levels.length - 1]) / 2
  for (let i = 1; i < levels.length; i++) {
    const y = (levels[i - 1] + levels[i]) / 2
    const crossings: number[] = []
    for (const ring of rings) {
      for (let j = 0; j < ring.length; j++) {
        const [ax, ay] = ring[j]
        const [bx, by] = ring[(j + 1) % ring.length]
        if ((ay > y) !== (by > y)) crossings.push(ax + (bx - ax) * (y - ay) / (by - ay))
      }
    }
    crossings.sort((a, b) => a - b)
    for (let j = 1; j < crossings.length; j += 2) {
      const span = crossings[j] - crossings[j - 1]
      if (span > widest || (span === widest && best && Math.abs(y - middle) < Math.abs(best[1] - middle))) {
        widest = span
        best = [(crossings[j] + crossings[j - 1]) / 2, y]
      }
    }
  }
  return best
}

export function countryVisibility(projection: GeoProjection, parts: Polygon[]) {
  let strongest: Point[][] = []
  let area = 0
  let rings: Point[][] = []
  let ring: Point[] = []
  const stream = projection.stream({
    polygonStart() { rings = [] },
    polygonEnd() {
      const size = Math.abs(rings.reduce((sum, points) => sum + signedArea(points), 0))
      if (size > area) {
        area = size
        strongest = rings
      }
    },
    lineStart() { ring = [] },
    lineEnd() { rings.push(ring) },
    point(x, y) { ring.push([x, y]) },
    sphere() {},
  })
  for (const part of parts) {
    geoStream(part, stream)
    if (area >= Math.PI * 100) return { visible: true, marker: undefined }
  }
  return { visible: area > 0, marker: interiorPoint(strongest) }
}
