// Files every dataset of a kind gets on top of its own when it is packed.
import mapshaper from 'mapshaper';

/** @type {Record<string, (files: Map<string, Uint8Array>) => Promise<Map<string, Uint8Array>>>} */
export const addedFiles = {
  // Coarser borders, for drawing a map while it moves.
  async 'country-map'(files) {
    const geometry = files.get('map.geo.json');
    if (!geometry) return new Map();
    const simplified = await mapshaper.applyCommands(
      '-i input.geojson -simplify 20% keep-shapes -o reverse-winding coarse.geojson',
      { 'input.geojson': new TextDecoder().decode(geometry) },
    );
    return new Map([['map.coarse.geo.json', new TextEncoder().encode(simplified['coarse.geojson'])]]);
  },
};
