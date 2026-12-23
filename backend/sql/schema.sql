-- GeoBiomass & Carbon Ledger Database Schema (PostgreSQL / Supabase)
-- Phase 1 / Tahap 5: Hybrid Relational-JSONB Schema

-- Enable UUID extension if not already enabled
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users table
CREATE TABLE IF NOT EXISTS public.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    organization TEXT,
    role TEXT NOT NULL DEFAULT 'analyst' CHECK (role IN ('analyst', 'admin', 'reviewer')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Case Study Presets table (3 East Java agricultural study areas)
CREATE TABLE IF NOT EXISTS public.case_study_presets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    regency TEXT NOT NULL,
    province TEXT NOT NULL DEFAULT 'Jawa Timur',
    description TEXT NOT NULL,
    crop_type TEXT NOT NULL CHECK (crop_type IN ('paddy', 'sugarcane', 'mixed')),
    default_conversion_target TEXT NOT NULL CHECK (default_conversion_target IN ('biopellet', 'biochar')),
    area_ha DOUBLE PRECISION NOT NULL CHECK (area_ha >= 1.0 AND area_ha <= 1000.0),
    geojson_geometry JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Analysis Logs table (JSONB coordinates + scientific & carbon outputs)
CREATE TABLE IF NOT EXISTS public.analysis_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    preset_id UUID REFERENCES public.case_study_presets(id) ON DELETE SET NULL,
    region_name TEXT,
    crop_type TEXT NOT NULL CHECK (crop_type IN ('paddy', 'sugarcane', 'mixed')),
    conversion_target TEXT NOT NULL CHECK (conversion_target IN ('biopellet', 'biochar')),
    area_ha DOUBLE PRECISION NOT NULL CHECK (area_ha >= 1.0 AND area_ha <= 1000.0),
    geojson_geometry JSONB NOT NULL,
    ndvi_mean DOUBLE PRECISION NOT NULL,
    ndre_mean DOUBLE PRECISION NOT NULL,
    nbr_mean DOUBLE PRECISION NOT NULL,
    estimated_biomass_ton DOUBLE PRECISION NOT NULL,
    harvestable_residue_ton DOUBLE PRECISION NOT NULL,
    product_yield_ton DOUBLE PRECISION NOT NULL,
    energy_potential_mwh DOUBLE PRECISION NOT NULL,
    biomass_carbon_stock_ton DOUBLE PRECISION NOT NULL,
    carbon_offset_tco2e DOUBLE PRECISION NOT NULL,
    burn_risk_detected BOOLEAN NOT NULL DEFAULT FALSE,
    window_days_used INTEGER NOT NULL,
    cloud_free_ratio DOUBLE PRECISION NOT NULL,
    warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
    data_source_mode TEXT NOT NULL DEFAULT 'gee_live',
    cropland_ratio DOUBLE PRECISION,
    estimated_product_revenue_idr BIGINT NOT NULL DEFAULT 0,
    estimated_carbon_value_idr BIGINT NOT NULL DEFAULT 0,
    total_circular_value_idr BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe migrations if table was created earlier without newer columns
ALTER TABLE public.analysis_logs ADD COLUMN IF NOT EXISTS cropland_ratio DOUBLE PRECISION;
ALTER TABLE public.analysis_logs ADD COLUMN IF NOT EXISTS estimated_product_revenue_idr BIGINT NOT NULL DEFAULT 0;
ALTER TABLE public.analysis_logs ADD COLUMN IF NOT EXISTS estimated_carbon_value_idr BIGINT NOT NULL DEFAULT 0;
ALTER TABLE public.analysis_logs ADD COLUMN IF NOT EXISTS total_circular_value_idr BIGINT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_analysis_logs_created_at ON public.analysis_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analysis_logs_crop_type ON public.analysis_logs (crop_type);

-- Seed 3 East Java (Jawa Timur) Case Study Presets
INSERT INTO public.case_study_presets (
    slug, title, regency, province, description, crop_type, default_conversion_target, area_ha, geojson_geometry
) VALUES
(
    'ngawi-paddy',
    'Sentra Padi Irigasi Ngawi',
    'Kabupaten Ngawi',
    'Jawa Timur',
    'Hamparan sawah irigasi teknis penghasil jerami padi pascapanen untuk bahan baku biopelet dan biochar.',
    'paddy',
    'biopellet',
    171.65,
    '{
      "type": "Polygon",
      "coordinates": [[[111.420, -7.415], [111.434, -7.415], [111.434, -7.425], [111.420, -7.425], [111.420, -7.415]]]
    }'::jsonb
),
(
    'madiun-sugarcane',
    'Klaster Perkebunan Tebu Madiun',
    'Kabupaten Madiun',
    'Jawa Timur',
    'Lahan perkebunan tebu intensif dengan potensi limbah daun kering (klaras) berkalori tinggi untuk ko-firing biopelet.',
    'sugarcane',
    'biopellet',
    196.03,
    '{
      "type": "Polygon",
      "coordinates": [[[111.532, -7.726], [111.548, -7.726], [111.548, -7.736], [111.532, -7.736], [111.532, -7.726]]]
    }'::jsonb
),
(
    'malang-mixed',
    'Lahan Pertanian Campuran Malang',
    'Kabupaten Malang',
    'Jawa Timur',
    'Area budidaya rotasi padi-tebu-palawija dengan potensi pemanfaatan residu campuran menjadi biochar pembenah tanah.',
    'mixed',
    'biochar',
    121.16,
    '{
      "type": "Polygon",
      "coordinates": [[[112.610, -8.170], [112.621, -8.170], [112.621, -8.179], [112.610, -8.179], [112.610, -8.170]]]
    }'::jsonb
)
ON CONFLICT (slug) DO NOTHING;
