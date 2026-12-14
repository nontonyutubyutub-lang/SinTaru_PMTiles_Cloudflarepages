import type L from 'leaflet';

export const UPLOADED_GEOJSON_OUTLINE_COLOR = '#66ffff';
export const UPLOADED_GEOJSON_OUTLINE_WIDTH = 2;

export const UPLOADED_GEOJSON_POLYGON_STYLE: Readonly<L.PathOptions> = {
  stroke: true,
  color: UPLOADED_GEOJSON_OUTLINE_COLOR,
  weight: UPLOADED_GEOJSON_OUTLINE_WIDTH,
  opacity: 1,
  fill: false,
  fillOpacity: 0,
  fillColor: 'transparent',
};

export function getUploadedGeoJsonStyle(): L.PathOptions {
  return { ...UPLOADED_GEOJSON_POLYGON_STYLE };
}

export function getUploadedGeoJsonCircleMarkerOptions(pane?: string): L.CircleMarkerOptions {
  return {
    ...UPLOADED_GEOJSON_POLYGON_STYLE,
    radius: 6,
    interactive: false,
    ...(pane ? { pane } : {}),
  };
}

const VALID_GEOJSON_GEOMETRY_TYPES = new Set([
  'Point',
  'MultiPoint',
  'LineString',
  'MultiLineString',
  'Polygon',
  'MultiPolygon',
  'GeometryCollection',
]);

function hasValidGeometry(geometry: unknown): boolean {
  if (!geometry || typeof geometry !== 'object') return false;
  const geom = geometry as { type?: unknown; coordinates?: unknown; geometries?: unknown };
  if (typeof geom.type !== 'string' || !VALID_GEOJSON_GEOMETRY_TYPES.has(geom.type)) {
    return false;
  }
  if (geom.type === 'GeometryCollection') {
    return Array.isArray(geom.geometries) && geom.geometries.some(hasValidGeometry);
  }
  return Array.isArray(geom.coordinates) && geom.coordinates.length > 0;
}

export function validateUploadedGeoJson(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const obj = data as {
    type?: unknown;
    features?: unknown;
    geometry?: unknown;
  };

  if (obj.type === 'FeatureCollection') {
    if (!Array.isArray(obj.features) || obj.features.length === 0) return false;
    return obj.features.some(
      (f) => f && typeof f === 'object' && hasValidGeometry((f as { geometry?: unknown }).geometry)
    );
  }

  if (obj.type === 'Feature') {
    return hasValidGeometry(obj.geometry);
  }

  return hasValidGeometry(obj);
}
