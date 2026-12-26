// Sketches drawn on a map and how well they match the real outline, imported
// as `theadoc/sketch`: capturing a stroke, tests on rings of [lon, lat]
// points, and the score of a drawn region against the true one.

export { pointInRing, pointInRings, regionScore, regionScoreText, ringsOverlap } from './region-score.mjs';
export { captureStroke } from './stroke.mjs';
