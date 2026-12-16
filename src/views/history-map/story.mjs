// A story as the view reads it from lesson.json (lesson.mjs validates the
// authored form), and the small lookups every part of the view shares.

/**
 * @typedef {[number, number]} LonLat
 * @typedef {{ shape: 'point' | 'line' | 'polygon', label: string, color: string, layer: string, span: [number, number],
 *   tier: string, sources: string[], labelAnchor?: [number, number], keyframes?: [number, Record<string, { outer: number[][], holes?: Record<string, number[][]> }>][],
 *   splitFrom?: string, at?: [number, number], radius?: number, path?: (string | [number, number])[], directed?: boolean }} Entity
 * @typedef {{ id: string, time: number, precision: 'year' | 'decade' | 'century', title: string, core: string, text: string,
 *   more?: string, debate?: { question: string, positions: { view: string, sources: string[] }[] }, icon?: string, focus: string[], sources: string[], camera: { fit?: string[], center?: [number, number], zoom?: number },
 *   ask: { what?: { distractors: string[] }, place?: { target: string } } }} Stop
 * @typedef {{ name: string, short: string, primaryUrl: string, urls?: Record<string, string>, scholarly?: boolean }} Source
 * @typedef {{ title: string, topic: string, domain: [number, number], reviewed: boolean, layers: Record<string, string>,
 *   sources: Record<string, Source>, icons: Record<string, { paths: string[] }>, entities: Record<string, Entity>, stops: Stop[] }} Lesson
 * @typedef {{ id: string, lesson: Lesson, prepared: ReturnType<typeof import('./geometry.mjs').prepare> }} Story
 *   The story on the map, with its shapes prepared for drawing.
 */

/** @param {number} at */
export const formatYear = at => at < 0 ? `${-Math.round(at)} BC` : `${Math.round(at)}`;

/** @param {Lesson} lesson @param {string} id */
export const stopById = (lesson, id) => /** @type {Stop} */ (lesson.stops.find(stop => stop.id === id));

/** The colour of a stop's first focus. @param {Lesson} lesson @param {Stop} stop */
export const colorOf = (lesson, stop) => lesson.entities[stop.focus[0]]?.color ?? '#9a4a1f';
