import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UPLOADED_GEOJSON_OUTLINE_COLOR,
  UPLOADED_GEOJSON_OUTLINE_WIDTH,
  getUploadedGeoJsonStyle,
  getUploadedGeoJsonCircleMarkerOptions,
  validateUploadedGeoJson,
} from './uploadedGeoJsonStyle';

test('getUploadedGeoJsonStyle returns Hollow style with #66ffff outline and width 2', () => {
  const style = getUploadedGeoJsonStyle();
  assert.equal(style.stroke, true);
  assert.equal(style.color, '#66ffff');
  assert.equal(style.color, UPLOADED_GEOJSON_OUTLINE_COLOR);
  assert.equal(style.weight, 2);
  assert.equal(style.weight, UPLOADED_GEOJSON_OUTLINE_WIDTH);
  assert.equal(style.opacity, 1);
  assert.equal(style.fill, false);
  assert.equal(style.fillOpacity, 0);
  assert.equal(style.fillColor, 'transparent');
});

test('getUploadedGeoJsonStyle returns a fresh copy per call', () => {
  const a = getUploadedGeoJsonStyle();
  const b = getUploadedGeoJsonStyle();
  assert.notEqual(a, b);
  a.weight = 99;
  assert.equal(b.weight, 2);
});

test('getUploadedGeoJsonCircleMarkerOptions inherits hollow #66ffff style', () => {
  const opts = getUploadedGeoJsonCircleMarkerOptions('uploadedGeoJsonPane');
  assert.equal(opts.color, '#66ffff');
  assert.equal(opts.weight, 2);
  assert.equal(opts.fill, false);
  assert.equal(opts.fillOpacity, 0);
  assert.equal(opts.pane, 'uploadedGeoJsonPane');
  assert.equal(opts.interactive, false);
});

test('validateUploadedGeoJson accepts valid FeatureCollection, Feature, and Polygon geometries', () => {
  assert.equal(
    validateUploadedGeoJson({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Persil A' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [110.0, -7.7],
                [110.01, -7.7],
                [110.01, -7.71],
                [110.0, -7.71],
                [110.0, -7.7],
              ],
            ],
          },
        },
      ],
    }),
    true
  );

  assert.equal(
    validateUploadedGeoJson({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [110.0, -7.7],
              [110.01, -7.7],
              [110.01, -7.71],
              [110.0, -7.7],
            ],
          ],
        ],
      },
    }),
    true
  );

  assert.equal(
    validateUploadedGeoJson({
      type: 'Polygon',
      coordinates: [
        [
          [110.0, -7.7],
          [110.01, -7.7],
          [110.01, -7.71],
          [110.0, -7.7],
        ],
      ],
    }),
    true
  );
});

test('validateUploadedGeoJson rejects invalid or empty GeoJSON payloads', () => {
  assert.equal(validateUploadedGeoJson(null), false);
  assert.equal(validateUploadedGeoJson({}), false);
  assert.equal(validateUploadedGeoJson({ type: 'FeatureCollection', features: [] }), false);
  assert.equal(
    validateUploadedGeoJson({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: null }],
    }),
    false
  );
  assert.equal(validateUploadedGeoJson({ type: 'UnknownType', coordinates: [] }), false);
});
