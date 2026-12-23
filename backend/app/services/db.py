import json
import os
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List

from app.services.presets import DEFAULT_EAST_JAVA_PRESETS

BACKEND_DIR = Path(__file__).resolve().parents[2]
DEFAULT_SQLITE_PATH = BACKEND_DIR / "geobiomass.db"

_IN_MEMORY_LOGS: List[Dict[str, Any]] = []
_SUPABASE_CLIENT = None


def _is_mock_db() -> bool:
    return os.getenv("USE_MOCK_DB", "false").strip().lower() in ("true", "1", "yes")


def _has_supabase_config() -> bool:
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_KEY", "").strip()
    return bool(url and key)


def _use_sqlite() -> bool:
    return (not _is_mock_db()) and (not _has_supabase_config())


def _get_sqlite_path() -> Path:
    custom = os.getenv("SQLITE_DB_PATH", "").strip()
    return Path(custom) if custom else DEFAULT_SQLITE_PATH


@contextmanager
def _connect_sqlite() -> Iterator[sqlite3.Connection]:
    db_path = _get_sqlite_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _get_supabase_client():
    global _SUPABASE_CLIENT
    if _SUPABASE_CLIENT is not None:
        return _SUPABASE_CLIENT
    from supabase import create_client

    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_KEY", "").strip()
    _SUPABASE_CLIENT = create_client(url, key)
    return _SUPABASE_CLIENT


def init_db() -> None:
    """Create SQLite tables (case_study_presets, analysis_logs) and seed presets if empty."""
    if not _use_sqlite():
        return

    with _connect_sqlite() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS case_study_presets (
                slug TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                regency TEXT NOT NULL,
                province TEXT NOT NULL DEFAULT 'Jawa Timur',
                description TEXT NOT NULL,
                crop_type TEXT NOT NULL,
                default_conversion_target TEXT NOT NULL,
                area_ha REAL NOT NULL,
                geojson_geometry TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS analysis_logs (
                id TEXT PRIMARY KEY,
                region_name TEXT,
                crop_type TEXT NOT NULL,
                conversion_target TEXT NOT NULL,
                area_ha REAL NOT NULL,
                geojson_geometry TEXT NOT NULL,
                ndvi_mean REAL NOT NULL,
                ndre_mean REAL NOT NULL,
                nbr_mean REAL NOT NULL,
                estimated_biomass_ton REAL NOT NULL,
                harvestable_residue_ton REAL NOT NULL,
                product_yield_ton REAL NOT NULL,
                energy_potential_mwh REAL NOT NULL,
                biomass_carbon_stock_ton REAL NOT NULL,
                carbon_offset_tco2e REAL NOT NULL,
                burn_risk_detected INTEGER NOT NULL DEFAULT 0,
                window_days_used INTEGER NOT NULL,
                cloud_free_ratio REAL NOT NULL,
                warnings TEXT NOT NULL DEFAULT '[]',
                data_source_mode TEXT NOT NULL DEFAULT 'gee_live',
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_analysis_logs_created_at ON analysis_logs (created_at DESC)"
        )

        # Safe column migrations for existing geobiomass.db
        existing_cols = {
            r["name"] for r in conn.execute("PRAGMA table_info(analysis_logs)").fetchall()
        }
        migrations = {
            "cropland_ratio": "REAL",
            "estimated_product_revenue_idr": "INTEGER NOT NULL DEFAULT 0",
            "estimated_carbon_value_idr": "INTEGER NOT NULL DEFAULT 0",
            "total_circular_value_idr": "INTEGER NOT NULL DEFAULT 0",
        }
        for col_name, col_type in migrations.items():
            if col_name not in existing_cols:
                conn.execute(f"ALTER TABLE analysis_logs ADD COLUMN {col_name} {col_type}")

        row = conn.execute("SELECT COUNT(*) AS cnt FROM case_study_presets").fetchone()
        count = int(row["cnt"]) if row else 0
        if count == 0:
            now_iso = datetime.now(timezone.utc).isoformat()
            for preset in DEFAULT_EAST_JAVA_PRESETS:
                conn.execute(
                    """
                    INSERT INTO case_study_presets (
                        slug, title, regency, province, description,
                        crop_type, default_conversion_target, area_ha,
                        geojson_geometry, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        preset["slug"],
                        preset["title"],
                        preset["regency"],
                        preset["province"],
                        preset["description"],
                        preset["crop_type"],
                        preset["default_conversion_target"],
                        float(preset["area_ha"]),
                        json.dumps(preset["geojson_geometry"]),
                        now_iso,
                    ),
                )
        conn.commit()


def get_case_study_presets() -> List[Dict[str, Any]]:
    """Load East Java presets from SQLite, Supabase, or built-in defaults."""
    if _is_mock_db():
        return DEFAULT_EAST_JAVA_PRESETS

    if _use_sqlite():
        init_db()
        with _connect_sqlite() as conn:
            rows = conn.execute(
                """
                SELECT slug, title, regency, province, description,
                       crop_type, default_conversion_target, area_ha, geojson_geometry
                FROM case_study_presets
                ORDER BY rowid ASC
                """
            ).fetchall()
            results: List[Dict[str, Any]] = []
            for r in rows:
                item = dict(r)
                item["geojson_geometry"] = json.loads(item["geojson_geometry"])
                results.append(item)
            return results if results else DEFAULT_EAST_JAVA_PRESETS

    try:
        client = _get_supabase_client()
        response = client.table("case_study_presets").select("*").order("slug").execute()
        if response.data:
            return response.data
    except Exception:
        pass
    return DEFAULT_EAST_JAVA_PRESETS


def save_analysis_log(entry: Dict[str, Any]) -> str:
    """Persist analysis record to SQLite, Supabase, or in-memory store."""
    log_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc).isoformat()
    record = {
        "id": log_id,
        "created_at": created_at,
        **entry,
    }

    if _is_mock_db():
        _IN_MEMORY_LOGS.insert(0, record)
        del _IN_MEMORY_LOGS[50:]
        return log_id

    if _use_sqlite():
        init_db()
        with _connect_sqlite() as conn:
            conn.execute(
                """
                INSERT INTO analysis_logs (
                    id, region_name, crop_type, conversion_target, area_ha,
                    geojson_geometry, ndvi_mean, ndre_mean, nbr_mean,
                    estimated_biomass_ton, harvestable_residue_ton, product_yield_ton,
                    energy_potential_mwh, biomass_carbon_stock_ton, carbon_offset_tco2e,
                    burn_risk_detected, window_days_used, cloud_free_ratio,
                    warnings, data_source_mode, cropland_ratio,
                    estimated_product_revenue_idr, estimated_carbon_value_idr,
                    total_circular_value_idr, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    log_id,
                    entry.get("region_name"),
                    entry["crop_type"],
                    entry["conversion_target"],
                    float(entry["area_ha"]),
                    json.dumps(entry["geojson_geometry"]),
                    float(entry["ndvi_mean"]),
                    float(entry["ndre_mean"]),
                    float(entry["nbr_mean"]),
                    float(entry["estimated_biomass_ton"]),
                    float(entry["harvestable_residue_ton"]),
                    float(entry["product_yield_ton"]),
                    float(entry["energy_potential_mwh"]),
                    float(entry["biomass_carbon_stock_ton"]),
                    float(entry["carbon_offset_tco2e"]),
                    1 if entry.get("burn_risk_detected") else 0,
                    int(entry["window_days_used"]),
                    float(entry["cloud_free_ratio"]),
                    json.dumps(entry.get("warnings", [])),
                    entry.get("data_source_mode", "gee_live"),
                    entry.get("cropland_ratio"),
                    int(entry.get("estimated_product_revenue_idr", 0)),
                    int(entry.get("estimated_carbon_value_idr", 0)),
                    int(entry.get("total_circular_value_idr", 0)),
                    created_at,
                ),
            )
            conn.commit()
        return log_id

    try:
        client = _get_supabase_client()
        res = client.table("analysis_logs").insert(entry).execute()
        if res.data and isinstance(res.data, list) and res.data[0].get("id"):
            return str(res.data[0]["id"])
    except Exception:
        _IN_MEMORY_LOGS.insert(0, record)
        del _IN_MEMORY_LOGS[50:]
    return log_id


def get_recent_analysis_logs(limit: int = 10) -> List[Dict[str, Any]]:
    """Retrieve recent analysis logs from SQLite, Supabase, or in-memory store."""
    if _is_mock_db():
        return _IN_MEMORY_LOGS[:limit]

    if _use_sqlite():
        init_db()
        with _connect_sqlite() as conn:
            rows = conn.execute(
                """
                SELECT id, region_name, crop_type, conversion_target, area_ha,
                       geojson_geometry, ndvi_mean, ndre_mean, nbr_mean,
                       estimated_biomass_ton, harvestable_residue_ton, product_yield_ton,
                       energy_potential_mwh, biomass_carbon_stock_ton, carbon_offset_tco2e,
                       burn_risk_detected, window_days_used, cloud_free_ratio,
                       warnings, data_source_mode, cropland_ratio,
                       estimated_product_revenue_idr, estimated_carbon_value_idr,
                       total_circular_value_idr, created_at
                FROM analysis_logs
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
            items: List[Dict[str, Any]] = []
            for r in rows:
                item = dict(r)
                item["geojson_geometry"] = json.loads(item["geojson_geometry"])
                item["warnings"] = json.loads(item["warnings"] or "[]")
                item["burn_risk_detected"] = bool(item["burn_risk_detected"])
                items.append(item)
            return items

    try:
        client = _get_supabase_client()
        res = (
            client.table("analysis_logs")
            .select("*")
            .order("created_at", desc=True)
            .limit(limit)
            .execute()
        )
        return res.data or []
    except Exception:
        return _IN_MEMORY_LOGS[:limit]
