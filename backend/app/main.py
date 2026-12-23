import os
from contextlib import asynccontextmanager
from typing import List
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from app.schemas.analysis import (
    AnalyzeRequest,
    AnalyzeResponse,
    BiomassMetrics,
    CaseStudyPreset,
    SatelliteMetadata,
    SpectralIndices,
)
from app.services.calculator import (
    calculate_waste_to_value,
    validate_polygon_geometry_server,
)
from app.services.db import (
    get_case_study_presets,
    get_recent_analysis_logs,
    init_db,
    save_analysis_log,
)
from app.services.gee_extractor import (
    extract_sentinel2_metrics,
    init_gee,
    is_mock_gee_enabled,
)

load_dotenv()

limiter = Limiter(key_func=get_remote_address)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    if not is_mock_gee_enabled():
        try:
            init_gee()
        except Exception as exc:
            # Keep server bootable even if GEE credentials are verified lazily
            print(f"[WARN] Pre-init GEE skipped: {exc}")
    yield


app = FastAPI(
    title="GeoBiomass & Carbon Ledger API",
    version="0.1.0",
    description="Geospatial biomass & carbon offset analytics powered by Sentinel-2 (Google Earth Engine).",
    lifespan=lifespan,
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

cors_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "geobiomass-api",
        "mock_gee": is_mock_gee_enabled(),
    }


@app.get("/api/v1/presets", response_model=List[CaseStudyPreset])
def list_presets():
    return get_case_study_presets()


@app.get("/api/v1/logs")
def list_recent_logs(limit: int = 10):
    return {"items": get_recent_analysis_logs(limit=max(1, min(limit, 50)))}


@app.post("/api/v1/analyze", response_model=AnalyzeResponse)
@limiter.limit("15/minute")
def analyze_polygon(request: Request, payload: AnalyzeRequest):
    is_valid, msg, server_area_ha = validate_polygon_geometry_server(
        payload.geometry.coordinates[0],
        claimed_area_ha=payload.area_ha,
    )
    if not is_valid:
        raise HTTPException(status_code=422, detail=msg)

    try:
        gee_result = extract_sentinel2_metrics(
            coordinates=payload.geometry.coordinates,
            crop_type=payload.crop_type,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gagal mengambil citra Sentinel-2: {exc}") from exc

    indices = gee_result["spectral_indices"]
    metrics = calculate_waste_to_value(
        area_ha=server_area_ha,
        ndvi_mean=indices["ndvi_mean"],
        ndre_mean=indices["ndre_mean"],
        nbr_mean=indices["nbr_mean"],
        crop_type=payload.crop_type,
        conversion_target=payload.conversion_target,
    )

    sat = gee_result["satellite"]
    log_id = save_analysis_log(
        {
            "region_name": payload.region_name,
            "crop_type": payload.crop_type,
            "conversion_target": payload.conversion_target,
            "area_ha": server_area_ha,
            "geojson_geometry": payload.geometry.model_dump(),
            "ndvi_mean": indices["ndvi_mean"],
            "ndre_mean": indices["ndre_mean"],
            "nbr_mean": indices["nbr_mean"],
            "estimated_biomass_ton": metrics["estimated_biomass_ton"],
            "harvestable_residue_ton": metrics["harvestable_residue_ton"],
            "product_yield_ton": metrics["product_yield_ton"],
            "energy_potential_mwh": metrics["energy_potential_mwh"],
            "biomass_carbon_stock_ton": metrics["biomass_carbon_stock_ton"],
            "carbon_offset_tco2e": metrics["carbon_offset_tco2e"],
            "burn_risk_detected": metrics["burn_risk_detected"],
            "window_days_used": sat["window_days_used"],
            "cloud_free_ratio": sat["cloud_free_ratio"],
            "warnings": sat["warnings"],
            "data_source_mode": sat["data_source_mode"],
            "cropland_ratio": sat.get("cropland_ratio"),
            "estimated_product_revenue_idr": metrics["estimated_product_revenue_idr"],
            "estimated_carbon_value_idr": metrics["estimated_carbon_value_idr"],
            "total_circular_value_idr": metrics["total_circular_value_idr"],
        }
    )

    return AnalyzeResponse(
        log_id=log_id,
        area_ha=server_area_ha,
        crop_type=payload.crop_type,
        conversion_target=payload.conversion_target,
        region_name=payload.region_name,
        spectral_indices=SpectralIndices(**indices),
        metrics=BiomassMetrics(**metrics),
        satellite=SatelliteMetadata(**sat),
        raw_metadata={"raw_bands": gee_result["raw_bands"]},
    )
