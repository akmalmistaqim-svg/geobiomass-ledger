import math
from typing import Any, Dict, List, Optional, Tuple

EARTH_RADIUS_M = 6378137.0

CROP_PARAMETERS = {
    "paddy": {"name": "Padi (Jerami Pascapanen)", "agb_factor_ton_per_ha": 12.5, "rpr_harvestable": 0.40},
    "sugarcane": {"name": "Tebu (Daun Kering / Klaras)", "agb_factor_ton_per_ha": 18.0, "rpr_harvestable": 0.30},
    "mixed": {"name": "Biomassa Pertanian Campuran", "agb_factor_ton_per_ha": 10.0, "rpr_harvestable": 0.25},
}

CONVERSION_PARAMETERS = {
    "biopellet": {
        "name": "Biopelet Energi",
        "mass_yield_ratio": 0.80,
        "calorific_mwh_per_ton": 4.20,
        "market_price_idr_per_ton": 1_650_000,
        "carbon_price_idr_per_tco2e": 65_000,
    },
    "biochar": {
        "name": "Biochar Pembenah Tanah",
        "mass_yield_ratio": 0.30,
        "calorific_mwh_per_ton": 0.0,
        "market_price_idr_per_ton": 2_800_000,
        "carbon_price_idr_per_tco2e": 120_000,
    },
}

IPCC_CARBON_FRACTION = 0.47
NET_EMISSION_FACTOR_TCO2E_PER_TON = 1.15

# Biochar permanence parameters (IPCC 2019 Refinement Vol. 4 Ch. 2 / EBC)
BIOCHAR_ORGANIC_CARBON_FRACTION = 0.72
BIOCHAR_PERMANENCE_100Y = 0.80
CO2_TO_C_RATIO = 44.0 / 12.0
BIOCHAR_AVOIDED_BURN_TCO2E_PER_TON_RESIDUE = 0.18


def validate_polygon_area_and_ring(coordinates: List[List[float]], area_ha: float) -> Tuple[bool, str]:
    if not coordinates or len(coordinates) < 4:
        return False, "Poligon harus memiliki minimal 3 titik sudut dan tertutup (4 titik koordinat)."
    if coordinates[0] != coordinates[-1]:
        return False, "Koordinat titik awal dan titik akhir poligon harus sama."
    if area_ha < 1.0 or area_ha > 1000.0:
        return False, f"Luas poligon ({area_ha:.2f} ha) harus berada di rentang 1,0 – 1.000,0 hektare."
    return True, "Valid"


def compute_geodesic_area_ha(coordinates: List[List[float]]) -> float:
    """Compute polygon geodesic area in hectares using Chamberlain spherical excess (WGS84)."""
    if not coordinates or len(coordinates) < 4:
        return 0.0
    pts = coordinates[:-1] if coordinates[0] == coordinates[-1] else coordinates
    n = len(pts)
    if n < 3:
        return 0.0

    total = 0.0
    for i in range(n):
        p1 = pts[i]
        p2 = pts[(i + 1) % n]
        p3 = pts[(i + 2) % n]
        total += (math.radians(p3[0]) - math.radians(p1[0])) * math.sin(math.radians(p2[1]))

    area_m2 = abs(total * EARTH_RADIUS_M * EARTH_RADIUS_M / 2.0)
    return round(area_m2 / 10000.0, 2)


def _orientation(a: List[float], b: List[float], c: List[float]) -> int:
    val = (b[1] - a[1]) * (c[0] - b[0]) - (b[0] - a[0]) * (c[1] - b[1])
    if abs(val) < 1e-12:
        return 0
    return 1 if val > 0 else 2


def _on_segment(a: List[float], b: List[float], c: List[float]) -> bool:
    return (
        min(a[0], c[0]) - 1e-12 <= b[0] <= max(a[0], c[0]) + 1e-12
        and min(a[1], c[1]) - 1e-12 <= b[1] <= max(a[1], c[1]) + 1e-12
    )


def _segments_intersect(p1: List[float], q1: List[float], p2: List[float], q2: List[float]) -> bool:
    if max(p1[0], q1[0]) < min(p2[0], q2[0]) - 1e-12 or max(p2[0], q2[0]) < min(p1[0], q1[0]) - 1e-12:
        return False
    if max(p1[1], q1[1]) < min(p2[1], q2[1]) - 1e-12 or max(p2[1], q2[1]) < min(p1[1], q1[1]) - 1e-12:
        return False

    o1 = _orientation(p1, q1, p2)
    o2 = _orientation(p1, q1, q2)
    o3 = _orientation(p2, q2, p1)
    o4 = _orientation(p2, q2, q1)

    if o1 != o2 and o3 != o4:
        return True
    if o1 == 0 and _on_segment(p1, p2, q1):
        return True
    if o2 == 0 and _on_segment(p1, q2, q1):
        return True
    if o3 == 0 and _on_segment(p2, p1, q2):
        return True
    if o4 == 0 and _on_segment(p2, q1, q2):
        return True
    return False


def has_self_intersection(coordinates: List[List[float]]) -> bool:
    """Detect self-intersecting (figure-8) polygon rings."""
    if not coordinates or len(coordinates) < 4:
        return True
    pts = coordinates[:-1] if coordinates[0] == coordinates[-1] else coordinates
    n = len(pts)
    if n < 3:
        return True

    for i in range(n):
        a1 = pts[i]
        a2 = pts[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            b1 = pts[j]
            b2 = pts[(j + 1) % n]
            if _segments_intersect(a1, a2, b1, b2):
                return True
    return False


def validate_polygon_geometry_server(
    coordinates: List[List[float]],
    claimed_area_ha: Optional[float] = None,
) -> Tuple[bool, str, float]:
    """Authoritative server-side spatial validation (closure, self-intersection, geodesic area)."""
    if not coordinates or len(coordinates) < 4:
        return False, "Poligon harus memiliki minimal 3 titik sudut dan tertutup (4 titik koordinat).", 0.0
    if coordinates[0] != coordinates[-1]:
        return False, "Koordinat titik awal dan titik akhir poligon harus sama.", 0.0
    if has_self_intersection(coordinates):
        return (
            False,
            "Poligon bersilangan (self-intersecting) terdeteksi di server. Perbaiki batas lahan.",
            0.0,
        )

    server_area_ha = compute_geodesic_area_ha(coordinates)
    if server_area_ha < 1.0 or server_area_ha > 1000.0:
        return (
            False,
            f"Luas poligon terhitung di server ({server_area_ha:.2f} ha) harus berada di rentang 1,0 – 1.000,0 hektare.",
            server_area_ha,
        )

    if claimed_area_ha is not None:
        tolerance = max(2.0, server_area_ha * 0.15)
        if abs(claimed_area_ha - server_area_ha) > tolerance:
            return (
                False,
                f"Ketidaksesuaian luas poligon: klaim klien ({claimed_area_ha:.2f} ha) tidak sesuai dengan geometri aktual ({server_area_ha:.2f} ha).",
                server_area_ha,
            )

    return True, "Valid", server_area_ha


def compute_spectral_indices(b4_red: float, b5_red_edge: float, b8_nir: float, b12_swir: float) -> Dict[str, float]:
    ndvi = (b8_nir - b4_red) / (b8_nir + b4_red + 1e-9)
    ndre = (b8_nir - b5_red_edge) / (b8_nir + b5_red_edge + 1e-9)
    nbr = (b8_nir - b12_swir) / (b8_nir + b12_swir + 1e-9)
    return {
        "ndvi_mean": round(ndvi, 4),
        "ndre_mean": round(ndre, 4),
        "nbr_mean": round(nbr, 4),
    }


def evaluate_cloud_window(cloud_free_ratio_45d: float, cloud_free_ratio_90d: float) -> Dict[str, Any]:
    warnings = []
    if cloud_free_ratio_45d >= 0.50:
        return {"window_days_used": 45, "cloud_free_ratio": round(cloud_free_ratio_45d, 2), "warnings": warnings}
    warnings.append(
        f"Tutupan awan 45 hari terakhir tinggi (piksel bersih {cloud_free_ratio_45d*100:.0f}% < 50%). "
        "Sistem otomatis memperluas komposit citra ke 90 hari terakhir."
    )
    if cloud_free_ratio_90d < 0.30:
        raise ValueError("Area tertutup awan tebal selama 90 hari terakhir.")
    return {"window_days_used": 90, "cloud_free_ratio": round(cloud_free_ratio_90d, 2), "warnings": warnings}


def calculate_waste_to_value(
    area_ha: float, ndvi_mean: float, ndre_mean: float, nbr_mean: float, crop_type: str, conversion_target: str
) -> Dict[str, Any]:
    crop = CROP_PARAMETERS[crop_type]
    conv = CONVERSION_PARAMETERS[conversion_target]
    vigor_index = max(0.0, min(1.0, 0.6 * ndvi_mean + 0.4 * ndre_mean))

    estimated_biomass_ton = area_ha * crop["agb_factor_ton_per_ha"] * vigor_index
    harvestable_residue_ton = estimated_biomass_ton * crop["rpr_harvestable"]
    product_yield_ton = harvestable_residue_ton * conv["mass_yield_ratio"]
    energy_potential_mwh = product_yield_ton * conv["calorific_mwh_per_ton"]
    biomass_carbon_stock_ton = harvestable_residue_ton * IPCC_CARBON_FRACTION

    if conversion_target == "biochar":
        biochar_seq_factor = BIOCHAR_ORGANIC_CARBON_FRACTION * BIOCHAR_PERMANENCE_100Y * CO2_TO_C_RATIO
        carbon_offset_tco2e = (
            product_yield_ton * biochar_seq_factor
            + harvestable_residue_ton * BIOCHAR_AVOIDED_BURN_TCO2E_PER_TON_RESIDUE
        )
        carbon_methodology_note = (
            "Sekuestrasi karbon permanen >100 tahun (2,112 tCO2e/ton biochar, IPCC 2019 Refinement) "
            "+ mitigasi emisi bakar terbuka (0,18 tCO2e/ton residu)."
        )
    else:
        carbon_offset_tco2e = harvestable_residue_ton * NET_EMISSION_FACTOR_TCO2E_PER_TON
        carbon_methodology_note = (
            "Substitusi energi fosil (co-firing biopelet) & mitigasi bakar terbuka "
            "(1,15 tCO2e/ton residu; BPS & IPCC Vol. 4)."
        )

    estimated_product_revenue_idr = round(product_yield_ton * conv["market_price_idr_per_ton"])
    estimated_carbon_value_idr = round(carbon_offset_tco2e * conv["carbon_price_idr_per_tco2e"])
    total_circular_value_idr = estimated_product_revenue_idr + estimated_carbon_value_idr

    return {
        "estimated_biomass_ton": round(estimated_biomass_ton, 2),
        "harvestable_residue_ton": round(harvestable_residue_ton, 2),
        "product_yield_ton": round(product_yield_ton, 2),
        "energy_potential_mwh": round(energy_potential_mwh, 2),
        "biomass_carbon_stock_ton": round(biomass_carbon_stock_ton, 2),
        "carbon_offset_tco2e": round(carbon_offset_tco2e, 2),
        "burn_risk_detected": bool(nbr_mean < 0.10),
        "estimated_product_revenue_idr": estimated_product_revenue_idr,
        "estimated_carbon_value_idr": estimated_carbon_value_idr,
        "total_circular_value_idr": total_circular_value_idr,
        "carbon_methodology_note": carbon_methodology_note,
    }
