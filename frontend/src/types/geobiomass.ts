export type CropType = "paddy" | "sugarcane" | "mixed";
export type ConversionTarget = "biopellet" | "biochar";

export interface GeoJSONPolygon {
  type: "Polygon";
  coordinates: number[][][];
}

export interface CaseStudyPreset {
  slug: string;
  title: string;
  regency: string;
  province: string;
  description: string;
  crop_type: CropType;
  default_conversion_target: ConversionTarget;
  area_ha: number;
  geojson_geometry: GeoJSONPolygon;
}

export interface SpectralIndices {
  ndvi_mean: number;
  ndre_mean: number;
  nbr_mean: number;
}

export interface BiomassMetrics {
  estimated_biomass_ton: number;
  harvestable_residue_ton: number;
  product_yield_ton: number;
  energy_potential_mwh: number;
  biomass_carbon_stock_ton: number;
  carbon_offset_tco2e: number;
  burn_risk_detected: boolean;
  estimated_product_revenue_idr?: number;
  estimated_carbon_value_idr?: number;
  total_circular_value_idr?: number;
  carbon_methodology_note?: string;
}

export interface SatelliteMetadata {
  window_days_used: number;
  cloud_free_ratio: number;
  cropland_ratio?: number | null;
  urban_water_ratio?: number | null;
  tile_url: string | null;
  data_source_mode: "gee_live" | "mock";
  is_mock?: boolean;
  warnings: string[];
}

export interface AnalyzeRequest {
  geometry: GeoJSONPolygon;
  area_ha: number;
  crop_type: CropType;
  conversion_target: ConversionTarget;
  region_name?: string;
  preset_slug?: string;
}

export interface AnalyzeResponse {
  status: "success";
  log_id?: string | null;
  area_ha: number;
  crop_type: CropType;
  conversion_target: ConversionTarget;
  region_name?: string | null;
  spectral_indices: SpectralIndices;
  metrics: BiomassMetrics;
  satellite: SatelliteMetadata;
  raw_metadata?: Record<string, unknown>;
}

export interface AnalysisLogItem {
  id: string;
  created_at: string;
  region_name?: string | null;
  crop_type: CropType;
  conversion_target: ConversionTarget;
  area_ha: number;
  geojson_geometry?: GeoJSONPolygon | null;
  ndvi_mean: number;
  carbon_offset_tco2e: number;
  energy_potential_mwh: number;
  burn_risk_detected: boolean;
  data_source_mode?: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  mock_gee: boolean;
}

export interface SpatialValidationResult {
  valid: boolean;
  areaHa: number;
  vertexCount: number;
  centroid: [number, number] | null; // [lat, lon]
  errorMessage: string | null;
}

export const CROP_LABELS: Record<CropType, string> = {
  paddy: "Padi (Jerami Pascapanen)",
  sugarcane: "Tebu (Daun Kering / Klaras)",
  mixed: "Biomassa Pertanian Campuran",
};

export const CONVERSION_LABELS: Record<ConversionTarget, string> = {
  biopellet: "Biopelet Energi (4,20 MWh/ton)",
  biochar: "Biochar Pembenah Tanah",
};
