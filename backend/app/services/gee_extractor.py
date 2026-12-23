import base64
import hashlib
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List

from app.services.calculator import compute_spectral_indices, evaluate_cloud_window

CLOUD_SCORE_THRESHOLD = 0.60
BACKEND_DIR = Path(__file__).resolve().parents[2]
_GEE_INITIALIZED = False

_MOCK_CROP_BANDS = {
    "paddy": {"B4": 0.075, "B5": 0.145, "B8": 0.395, "B12": 0.135},
    "sugarcane": {"B4": 0.060, "B5": 0.140, "B8": 0.420, "B12": 0.120},
    "mixed": {"B4": 0.085, "B5": 0.155, "B8": 0.350, "B12": 0.150},
}


def is_mock_gee_enabled() -> bool:
    return os.getenv("USE_MOCK_GEE", "false").strip().lower() in ("true", "1", "yes")


def _extract_mock_sentinel2(
    coordinates: List[List[List[float]]],
    crop_type: str = "paddy",
) -> Dict[str, Any]:
    """Deterministic local simulation of Sentinel-2 + Cloud Score+ metrics."""
    base = _MOCK_CROP_BANDS.get(crop_type, _MOCK_CROP_BANDS["paddy"])

    ring = coordinates[0]
    digest = hashlib.sha256(json.dumps(ring, sort_keys=True).encode("utf-8")).hexdigest()
    seed_val = int(digest[:8], 16) % 100
    delta = (seed_val - 50) * 0.0004

    b4 = max(0.02, round(base["B4"] + delta * 0.4, 4))
    b5 = max(0.05, round(base["B5"] + delta * 0.5, 4))
    b8 = max(0.15, round(base["B8"] + delta, 4))
    b12 = max(0.05, round(base["B12"] - delta * 0.3, 4))

    indices = compute_spectral_indices(b4_red=b4, b5_red_edge=b5, b8_nir=b8, b12_swir=b12)

    ratio_45 = 0.38 if (seed_val % 7 == 0) else round(0.68 + (seed_val % 25) * 0.01, 2)
    ratio_90 = 0.82
    cloud_meta = evaluate_cloud_window(cloud_free_ratio_45d=ratio_45, cloud_free_ratio_90d=ratio_90)

    return {
        "spectral_indices": indices,
        "satellite": {
            "window_days_used": cloud_meta["window_days_used"],
            "cloud_free_ratio": cloud_meta["cloud_free_ratio"],
            "cropland_ratio": 0.62,
            "urban_water_ratio": 0.08,
            "tile_url": None,
            "data_source_mode": "mock",
            "is_mock": True,
            "warnings": cloud_meta["warnings"]
            + ["Mode Simulasi Lokal (USE_MOCK_GEE=true): menggunakan profil spektral sintetis Sentinel-2."],
        },
        "raw_bands": {"B4": b4, "B5": b5, "B8": b8, "B12": b12},
    }


def _resolve_key_path(raw_path: str) -> Path:
    candidate = Path(raw_path)
    if candidate.exists():
        return candidate
    return BACKEND_DIR / raw_path


def init_gee() -> None:
    """Initialize Google Earth Engine using Service Account credentials from env."""
    global _GEE_INITIALIZED
    if _GEE_INITIALIZED:
        return

    import ee

    project_id = os.getenv("GEE_PROJECT_ID", "").strip()
    sa_email = os.getenv("GEE_SERVICE_ACCOUNT_EMAIL", "").strip()
    key_path_raw = os.getenv("GEE_PRIVATE_KEY_JSON_PATH", "").strip()
    key_b64 = os.getenv("GEE_SERVICE_ACCOUNT_JSON_BASE64") or os.getenv("GEE_SERVICE_ACCOUNT_JSON_B64")

    if key_b64:
        decoded_raw = base64.b64decode(key_b64.strip()).decode("utf-8")
        key_data = json.loads(decoded_raw)
        credentials = ee.ServiceAccountCredentials(
            email=sa_email or key_data.get("client_email"),
            key_data=decoded_raw,
        )
        ee.Initialize(credentials=credentials, project=project_id or key_data.get("project_id"))
        _GEE_INITIALIZED = True
        return

    if key_path_raw:
        key_file = _resolve_key_path(key_path_raw)
        if key_file.exists():
            key_data = json.loads(key_file.read_text(encoding="utf-8"))
            resolved_email = sa_email or key_data.get("client_email")
            resolved_project = project_id or key_data.get("project_id")
            if not resolved_email:
                raise RuntimeError("File kunci GEE tidak memiliki client_email yang valid.")
            credentials = ee.ServiceAccountCredentials(email=resolved_email, key_file=str(key_file))
            ee.Initialize(credentials=credentials, project=resolved_project)
            _GEE_INITIALIZED = True
            return

    raise RuntimeError(
        "Kredensial Google Earth Engine belum dikonfigurasi. "
        "Isi GEE_SERVICE_ACCOUNT_JSON_BASE64 atau GEE_PRIVATE_KEY_JSON_PATH "
        "(atau aktifkan USE_MOCK_GEE=true) di .env."
    )


def _build_s2_composite(aoi: Any, days: int, include_worldcover: bool = False) -> Dict[str, Any]:
    """Query Sentinel-2 SR + Cloud Score+ (and optional WorldCover) in a single RPC .getInfo()."""
    import ee

    end_date = datetime.now(timezone.utc)
    start_date = end_date - timedelta(days=days)

    s2 = (
        ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
        .filterBounds(aoi)
        .filterDate(start_date.strftime("%Y-%m-%d"), end_date.strftime("%Y-%m-%d"))
    )
    cs_plus = (
        ee.ImageCollection("GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED")
        .filterBounds(aoi)
        .filterDate(start_date.strftime("%Y-%m-%d"), end_date.strftime("%Y-%m-%d"))
    )

    joined = s2.linkCollection(cs_plus, ["cs_cdf"])

    def mask_and_scale(img: ee.Image) -> ee.Image:
        clear_mask = img.select("cs_cdf").gte(CLOUD_SCORE_THRESHOLD)
        scaled = img.select(["B4", "B5", "B8", "B12"]).multiply(0.0001)
        return scaled.updateMask(clear_mask).addBands(clear_mask.rename("clear_mask"))

    processed = joined.map(mask_and_scale)
    composite = processed.select(["B4", "B5", "B8", "B12"]).median().clip(aoi)
    clear_ratio_img = processed.select("clear_mask").max().unmask(0)
    combined = composite.addBands(clear_ratio_img)

    if include_worldcover:
        wc = ee.ImageCollection("ESA/WorldCover/v200").first().select("Map")
        cropland = wc.eq(40).rename("cropland")
        urban_water = wc.eq(50).Or(wc.eq(80)).rename("urban_water")
        combined = combined.addBands(cropland).addBands(urban_water)

    stats_ee = ee.Algorithms.If(
        joined.size().gt(0),
        combined.reduceRegion(
            reducer=ee.Reducer.mean(),
            geometry=aoi,
            scale=20,
            maxPixels=1e8,
        ),
        ee.Dictionary({}),
    )

    result_info = ee.Dictionary({"scenes": joined.size(), "stats": stats_ee}).getInfo() or {}
    scene_count = int(result_info.get("scenes") or 0)
    stats = result_info.get("stats") if isinstance(result_info.get("stats"), dict) else {}

    if scene_count == 0 or not stats:
        return {
            "composite": None,
            "cloud_free_ratio": 0.0,
            "band_means": None,
            "cropland_ratio": None,
            "urban_water_ratio": None,
        }

    return {
        "composite": composite,
        "cloud_free_ratio": float(stats.get("clear_mask") or 0.0),
        "band_means": {
            "B4": stats.get("B4"),
            "B5": stats.get("B5"),
            "B8": stats.get("B8"),
            "B12": stats.get("B12"),
        },
        "cropland_ratio": float(stats["cropland"]) if stats.get("cropland") is not None else None,
        "urban_water_ratio": float(stats["urban_water"]) if stats.get("urban_water") is not None else None,
    }


def extract_sentinel2_metrics(
    coordinates: List[List[List[float]]],
    crop_type: str = "paddy",
) -> Dict[str, Any]:
    """Extract mean spectral indices (NDVI, NDRE, NBR), WorldCover mask, and NDVI tile URL."""
    if is_mock_gee_enabled():
        return _extract_mock_sentinel2(coordinates=coordinates, crop_type=crop_type)

    import ee

    init_gee()

    aoi = ee.Geometry.Polygon(coordinates)
    res_45 = _build_s2_composite(aoi, days=45, include_worldcover=True)
    ratio_45 = res_45["cloud_free_ratio"]

    if ratio_45 >= 0.50:
        cloud_meta = evaluate_cloud_window(cloud_free_ratio_45d=ratio_45, cloud_free_ratio_90d=ratio_45)
        selected = res_45
    else:
        res_90 = _build_s2_composite(aoi, days=90, include_worldcover=True)
        cloud_meta = evaluate_cloud_window(
            cloud_free_ratio_45d=ratio_45,
            cloud_free_ratio_90d=res_90["cloud_free_ratio"],
        )
        selected = res_90

    composite = selected["composite"]
    band_means = selected.get("band_means")

    # Backward-compatible support if tests mock _build_s2_composite returning only {"composite", "cloud_free_ratio"}
    if composite is not None and band_means is None:
        band_means = composite.reduceRegion(
            reducer=ee.Reducer.mean(),
            geometry=aoi,
            scale=20,
            maxPixels=1e8,
        ).getInfo()

    if composite is None or not isinstance(band_means, dict) or any(
        band_means.get(band) is None for band in ("B4", "B5", "B8", "B12")
    ):
        raise ValueError(
            "Tidak ada piksel citra Sentinel-2 bebas awan yang tersedia pada area poligon (reduceRegion mengembalikan nilai kosong)."
        )

    cropland_ratio = selected.get("cropland_ratio")
    urban_water_ratio = selected.get("urban_water_ratio")
    warnings = list(cloud_meta["warnings"])

    # ESA WorldCover non-agricultural land guard
    if urban_water_ratio is not None and cropland_ratio is not None:
        if urban_water_ratio >= 0.60 and cropland_ratio < 0.15:
            raise ValueError(
                f"Area poligon didominasi kawasan terbangun/perairan ({urban_water_ratio*100:.0f}% menurut ESA WorldCover, "
                f"lahan pertanian {cropland_ratio*100:.0f}%). Pilih area sawah, kebun, atau lahan pertanian."
            )
        if cropland_ratio < 0.30:
            warnings.append(
                f"Tutupan lahan pertanian murni (ESA WorldCover kelas Cropland) terdeteksi {cropland_ratio*100:.0f}%. "
                "Sebagian area poligon merupakan vegetasi campuran/pohon atau pemukiman tepi lahan."
            )

    b4 = float(band_means["B4"])
    b5 = float(band_means["B5"])
    b8 = float(band_means["B8"])
    b12 = float(band_means["B12"])

    indices = compute_spectral_indices(b4_red=b4, b5_red_edge=b5, b8_nir=b8, b12_swir=b12)

    ndvi_img = composite.normalizedDifference(["B8", "B4"]).rename("NDVI")
    tile_url = None
    try:
        map_id = ndvi_img.getMapId(
            {
                "min": 0.0,
                "max": 0.85,
                "palette": ["#d73027", "#fee08b", "#a6d96a", "#1a9850"],
            }
        )
        tile_url = map_id["tile_fetcher"].url_format
    except Exception as map_exc:
        warnings.append(
            f"Layer visual tile NDVI tidak dimuat ({map_exc}). "
            "Tambahkan role 'Earth Engine Resource Writer' pada Service Account untuk izin earthengine.maps.create; "
            "seluruh nilai spektral & karbon tetap dihitung dari citra Sentinel-2 asli."
        )

    return {
        "spectral_indices": indices,
        "satellite": {
            "window_days_used": cloud_meta["window_days_used"],
            "cloud_free_ratio": cloud_meta["cloud_free_ratio"],
            "cropland_ratio": round(cropland_ratio, 2) if cropland_ratio is not None else None,
            "urban_water_ratio": round(urban_water_ratio, 2) if urban_water_ratio is not None else None,
            "tile_url": tile_url,
            "data_source_mode": "gee_live",
            "is_mock": False,
            "warnings": warnings,
        },
        "raw_bands": {"B4": b4, "B5": b5, "B8": b8, "B12": b12},
    }
