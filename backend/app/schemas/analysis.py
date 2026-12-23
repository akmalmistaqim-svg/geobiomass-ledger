from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator


CropType = Literal["paddy", "sugarcane", "mixed"]
ConversionTarget = Literal["biopellet", "biochar"]


class GeoJSONPolygon(BaseModel):
    """GeoJSON Polygon geometry submitted by the frontend."""

    type: Literal["Polygon"] = "Polygon"
    coordinates: List[List[List[float]]] = Field(
        ...,
        description="Array of linear rings; outer ring is coordinates[0] as [[lon, lat], ...].",
    )

    @field_validator("coordinates")
    @classmethod
    def validate_rings(cls, v: List[List[List[float]]]) -> List[List[List[float]]]:
        if not v or not v[0] or len(v[0]) < 4:
            raise ValueError(
                "Poligon harus memiliki minimal 3 titik sudut dan tertutup (4 titik koordinat)."
            )
        if v[0][0] != v[0][-1]:
            raise ValueError("Koordinat titik awal dan titik akhir poligon harus sama.")
        return v


class AnalyzeRequest(BaseModel):
    """Request payload for POST /api/v1/analyze."""

    geometry: GeoJSONPolygon
    area_ha: float = Field(..., ge=1.0, le=1000.0, description="Polygon area in hectares (1.0 - 1000.0 ha).")
    crop_type: CropType = "paddy"
    conversion_target: ConversionTarget = "biopellet"
    region_name: Optional[str] = Field(default=None, max_length=120)
    preset_slug: Optional[str] = Field(default=None, max_length=80)


class SpectralIndices(BaseModel):
    ndvi_mean: float
    ndre_mean: float
    nbr_mean: float


class BiomassMetrics(BaseModel):
    estimated_biomass_ton: float
    harvestable_residue_ton: float
    product_yield_ton: float
    energy_potential_mwh: float
    biomass_carbon_stock_ton: float
    carbon_offset_tco2e: float
    burn_risk_detected: bool
    estimated_product_revenue_idr: int = 0
    estimated_carbon_value_idr: int = 0
    total_circular_value_idr: int = 0
    carbon_methodology_note: str = ""


class SatelliteMetadata(BaseModel):
    window_days_used: int
    cloud_free_ratio: float
    cropland_ratio: Optional[float] = None
    urban_water_ratio: Optional[float] = None
    tile_url: Optional[str] = None
    data_source_mode: Literal["gee_live", "mock"] = "gee_live"
    is_mock: bool = False
    warnings: List[str] = Field(default_factory=list)


class AnalyzeResponse(BaseModel):
    """Response payload for POST /api/v1/analyze."""

    status: Literal["success"] = "success"
    log_id: Optional[str] = None
    area_ha: float
    crop_type: CropType
    conversion_target: ConversionTarget
    region_name: Optional[str] = None
    spectral_indices: SpectralIndices
    metrics: BiomassMetrics
    satellite: SatelliteMetadata
    raw_metadata: Dict[str, Any] = Field(default_factory=dict)


class CaseStudyPreset(BaseModel):
    """East Java agricultural case study preset."""

    slug: str
    title: str
    regency: str
    province: str
    description: str
    crop_type: CropType
    default_conversion_target: ConversionTarget
    area_ha: float
    geojson_geometry: GeoJSONPolygon
