// Globe views share these, imported as `theadoc/globe`: great-circle
// distances, the camera that turns and zooms an orthographic globe, and the
// physical base map (land, lakes, rivers) drawn in a canvas.

export { angle, distanceKm, EARTH_KM } from './sphere.mjs';
export { createBaseMap } from './base-map.mjs';
export { createGlobeCamera } from './camera.mjs';
/** @typedef {import('./camera.mjs').GlobeView} GlobeView */
export { pointInRing, pointInRings, regionScore, regionScoreText, ringsOverlap } from './region-score.mjs';
export { captureStroke } from './stroke.mjs';
