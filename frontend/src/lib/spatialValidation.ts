import { area, centroid, kinks, polygon } from "@turf/turf";
import type { CaseStudyPreset, GeoJSONPolygon, SpatialValidationResult } from "@/types/geobiomass";

export const MIN_AREA_HA = 1.0;
export const MAX_AREA_HA = 1000.0;

/**
 * Built-in fallback East Java presets (matches backend/app/services/presets.py)
 * so preset buttons remain available even before backend connection is established.
 */
export const FALLBACK_EAST_JAVA_PRESETS: CaseStudyPreset[] = [
  {
    slug: "ngawi-paddy",
    title: "Sentra Padi Irigasi Ngawi",
    regency: "Kabupaten Ngawi",
    province: "Jawa Timur",
    description:
      "Hamparan sawah irigasi teknis penghasil jerami padi pascapanen untuk bahan baku biopelet dan biochar.",
    crop_type: "paddy",
    default_conversion_target: "biopellet",
    area_ha: 171.65,
    geojson_geometry: {
      type: "Polygon",
      coordinates: [
        [
          [111.42, -7.415],
          [111.434, -7.415],
          [111.434, -7.425],
          [111.42, -7.425],
          [111.42, -7.415],
        ],
      ],
    },
  },
  {
    slug: "madiun-sugarcane",
    title: "Klaster Perkebunan Tebu Madiun",
    regency: "Kabupaten Madiun",
    province: "Jawa Timur",
    description:
      "Lahan perkebunan tebu intensif dengan potensi limbah daun kering (klaras) berkalori tinggi untuk ko-firing biopelet.",
    crop_type: "sugarcane",
    default_conversion_target: "biopellet",
    area_ha: 196.03,
    geojson_geometry: {
      type: "Polygon",
      coordinates: [
        [
          [111.532, -7.726],
          [111.548, -7.726],
          [111.548, -7.736],
          [111.532, -7.736],
          [111.532, -7.726],
        ],
      ],
    },
  },
  {
    slug: "malang-mixed",
    title: "Lahan Pertanian Campuran Malang",
    regency: "Kabupaten Malang",
    province: "Jawa Timur",
    description:
      "Area budidaya rotasi padi-tebu-palawija dengan potensi pemanfaatan residu campuran menjadi biochar pembenah tanah.",
    crop_type: "mixed",
    default_conversion_target: "biochar",
    area_ha: 121.16,
    geojson_geometry: {
      type: "Polygon",
      coordinates: [
        [
          [112.61, -8.17],
          [112.621, -8.17],
          [112.621, -8.179],
          [112.61, -8.179],
          [112.61, -8.17],
        ],
      ],
    },
  },
];

/**
 * Normalize a GeoJSON ring so first and last coordinates match cleanly.
 */
export function ensureClosedPolygon(geometry: GeoJSONPolygon): GeoJSONPolygon {
  const outer = geometry.coordinates[0] ?? [];
  if (outer.length === 0) return geometry;
  const first = outer[0];
  const last = outer[outer.length - 1];
  const isClosed = first[0] === last[0] && first[1] === last[1];
  return {
    type: "Polygon",
    coordinates: [isClosed ? outer : [...outer, first]],
  };
}

/**
 * Client-side spatial validation (BR-001 & TC-002):
 * - At least 3 distinct vertices (4 closed points)
 * - No self-intersections (turf.kinks)
 * - Geodesic area between 1.0 ha and 1,000.0 ha (turf.area)
 */
export function validatePolygonGeometry(geometry: GeoJSONPolygon): SpatialValidationResult {
  const closed = ensureClosedPolygon(geometry);
  const ring = closed.coordinates[0] ?? [];

  if (ring.length < 4) {
    return {
      valid: false,
      areaHa: 0,
      vertexCount: Math.max(0, ring.length - 1),
      centroid: null,
      errorMessage: "Poligon harus memiliki minimal 3 titik sudut tertutup.",
    };
  }

  try {
    const feature = polygon(closed.coordinates);
    const areaSqMeters = area(feature);
    const areaHa = Number((areaSqMeters / 10000).toFixed(2));
    const center = centroid(feature).geometry.coordinates;
    const centroidLatLon: [number, number] = [center[1], center[0]];

    // Check self-intersection (figure-8 polygon) via turf.kinks
    const selfIntersections = kinks(feature);
    if (selfIntersections.features.length > 0) {
      return {
        valid: false,
        areaHa,
        vertexCount: ring.length - 1,
        centroid: centroidLatLon,
        errorMessage:
          "Poligon bersilangan (self-intersecting) terdeteksi. Gambar ulang batas lahan tanpa garis yang berpotongan.",
      };
    }

    if (areaHa < MIN_AREA_HA || areaHa > MAX_AREA_HA) {
      return {
        valid: false,
        areaHa,
        vertexCount: ring.length - 1,
        centroid: centroidLatLon,
        errorMessage: `Luas poligon (${areaHa.toLocaleString("id-ID", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })} ha) harus berada di rentang 1,0 – 1.000,0 hektare.`,
      };
    }

    return {
      valid: true,
      areaHa,
      vertexCount: ring.length - 1,
      centroid: centroidLatLon,
      errorMessage: null,
    };
  } catch {
    return {
      valid: false,
      areaHa: 0,
      vertexCount: 0,
      centroid: null,
      errorMessage: "Geometri poligon tidak valid. Pastikan koordinat membentuk poligon tertutup.",
    };
  }
}
