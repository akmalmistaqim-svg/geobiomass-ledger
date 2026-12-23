import base64
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

# Force local mock mode during automated unit/integration tests
os.environ["USE_MOCK_GEE"] = "true"
os.environ["USE_MOCK_DB"] = "true"

import app.services.db as db_service  # noqa: E402
import app.services.gee_extractor as gee_extractor  # noqa: E402
from app.main import app, limiter  # noqa: E402
from app.services.calculator import (  # noqa: E402
    validate_polygon_area_and_ring,
    compute_spectral_indices,
    evaluate_cloud_window,
    calculate_waste_to_value,
)


class TestGeoBiomassPipeline(unittest.TestCase):
    def setUp(self):
        limiter._storage.reset()
        self.client = TestClient(app)

    def test_tc001_polygon_area_boundaries(self):
        valid_ring = [[111.5, -7.5], [111.6, -7.5], [111.6, -7.6], [111.5, -7.5]]
        ok, _ = validate_polygon_area_and_ring(valid_ring, area_ha=250.0)
        self.assertTrue(ok)

        too_small, msg_small = validate_polygon_area_and_ring(valid_ring, area_ha=0.5)
        self.assertFalse(too_small)
        self.assertIn("1,0 – 1.000,0 hektare", msg_small)

        too_large, msg = validate_polygon_area_and_ring(valid_ring, area_ha=1500.0)
        self.assertFalse(too_large)
        self.assertIn("1.000,0 hektare", msg)

    def test_tc003_spectral_indices_calculation(self):
        indices = compute_spectral_indices(b4_red=0.06, b5_red_edge=0.14, b8_nir=0.42, b12_swir=0.12)
        self.assertAlmostEqual(indices["ndvi_mean"], 0.75, places=4)
        self.assertAlmostEqual(indices["ndre_mean"], 0.50, places=4)
        self.assertAlmostEqual(indices["nbr_mean"], 0.5556, places=4)

    def test_tc004_waste_to_value_and_carbon_br005(self):
        result = calculate_waste_to_value(
            area_ha=200.0, ndvi_mean=0.75, ndre_mean=0.50, nbr_mean=0.55,
            crop_type="sugarcane", conversion_target="biopellet"
        )
        self.assertEqual(result["harvestable_residue_ton"], 702.0)
        self.assertEqual(result["product_yield_ton"], 561.6)
        self.assertEqual(result["energy_potential_mwh"], 2358.72)
        self.assertEqual(result["carbon_offset_tco2e"], 807.3)
        self.assertFalse(result["burn_risk_detected"])

    def test_tc005_cloud_fallback_br002(self):
        cloud_meta = evaluate_cloud_window(cloud_free_ratio_45d=0.32, cloud_free_ratio_90d=0.78)
        self.assertEqual(cloud_meta["window_days_used"], 90)
        self.assertEqual(len(cloud_meta["warnings"]), 1)

    def test_tc006_burn_risk_detection_br006(self):
        result = calculate_waste_to_value(
            area_ha=50.0, ndvi_mean=0.18, ndre_mean=0.15, nbr_mean=0.04,
            crop_type="paddy", conversion_target="biochar"
        )
        self.assertTrue(result["burn_risk_detected"])

    def test_presets_and_mock_analyze_endpoint(self):
        health_res = self.client.get("/health")
        self.assertEqual(health_res.status_code, 200)
        self.assertTrue(health_res.json()["mock_gee"])

        presets_res = self.client.get("/api/v1/presets")
        self.assertEqual(presets_res.status_code, 200)
        presets = presets_res.json()
        self.assertEqual(len(presets), 3)

        first = presets[0]
        analyze_res = self.client.post(
            "/api/v1/analyze",
            json={
                "geometry": first["geojson_geometry"],
                "area_ha": first["area_ha"],
                "crop_type": first["crop_type"],
                "conversion_target": first["default_conversion_target"],
                "region_name": first["title"],
            },
        )
        self.assertEqual(analyze_res.status_code, 200)
        body = analyze_res.json()
        self.assertEqual(body["status"], "success")
        self.assertEqual(body["satellite"]["data_source_mode"], "mock")
        self.assertGreater(body["metrics"]["carbon_offset_tco2e"], 0.0)

    def test_tc007_rate_limiter_429_on_16th_request(self):
        payload = {
            "geometry": {
                "type": "Polygon",
                "coordinates": [
                    [[111.420, -7.415], [111.434, -7.415], [111.434, -7.425], [111.420, -7.425], [111.420, -7.415]]
                ],
            },
            "area_ha": 170.5,
            "crop_type": "paddy",
            "conversion_target": "biopellet",
            "region_name": "Rate Limit Test",
        }
        statuses = []
        for _ in range(20):
            resp = self.client.post("/api/v1/analyze", json=payload)
            statuses.append(resp.status_code)

        self.assertEqual(statuses[:15], [200] * 15)
        self.assertEqual(statuses[15:], [429] * 5)

    def test_tc008_gee_base64_credentials_loading(self):
        fake_sa = {
            "type": "service_account",
            "project_id": "geobiomass-test-proj",
            "client_email": "gee-bot@geobiomass-test-proj.iam.gserviceaccount.com",
            "private_key": "-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----\n",
        }
        encoded = base64.b64encode(json.dumps(fake_sa).encode("utf-8")).decode("utf-8")

        mock_ee = MagicMock()
        mock_ee.ServiceAccountCredentials.return_value = "mock-creds"

        old_flag = gee_extractor._GEE_INITIALIZED
        gee_extractor._GEE_INITIALIZED = False
        try:
            with patch.dict(
                os.environ,
                {
                    "GEE_SERVICE_ACCOUNT_JSON_BASE64": encoded,
                    "GEE_PROJECT_ID": "",
                    "GEE_SERVICE_ACCOUNT_EMAIL": "",
                },
                clear=False,
            ), patch.dict("sys.modules", {"ee": mock_ee}):
                gee_extractor.init_gee()

            mock_ee.ServiceAccountCredentials.assert_called_once_with(
                email=fake_sa["client_email"],
                key_data=json.dumps(fake_sa),
            )
            mock_ee.Initialize.assert_called_once_with(
                credentials="mock-creds",
                project=fake_sa["project_id"],
            )
        finally:
            gee_extractor._GEE_INITIALIZED = old_flag

    def test_tc009_reduce_region_none_returns_422(self):
        fake_ee = MagicMock()
        fake_ee.Geometry.Polygon.return_value = "mock-aoi"

        # Simulate composite.reduceRegion(...).getInfo() returning None or all-None band values
        mock_composite = MagicMock()
        for empty_result in (None, {"B4": None, "B5": None, "B8": None, "B12": None}):
            mock_composite.reduceRegion.return_value.getInfo.return_value = empty_result

            with patch.dict(os.environ, {"USE_MOCK_GEE": "false"}, clear=False), patch.dict(
                "sys.modules", {"ee": fake_ee}
            ), patch.object(gee_extractor, "init_gee"), patch.object(
                gee_extractor,
                "_build_s2_composite",
                return_value={"composite": mock_composite, "cloud_free_ratio": 0.65},
            ):
                resp = self.client.post(
                    "/api/v1/analyze",
                    json={
                        "geometry": {
                            "type": "Polygon",
                            "coordinates": [
                                [
                                    [111.42, -7.415],
                                    [111.434, -7.415],
                                    [111.434, -7.425],
                                    [111.42, -7.425],
                                    [111.42, -7.415],
                                ]
                            ],
                        },
                        "area_ha": 171.65,
                        "crop_type": "paddy",
                        "conversion_target": "biopellet",
                    },
                )

            self.assertEqual(resp.status_code, 422)
            self.assertIn("bebas awan", resp.json()["detail"])

    def test_tc010_sqlite_persistence_and_presets(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_file = str(Path(tmp_dir) / "test_geobiomass.db")
            with patch.dict(
                os.environ,
                {
                    "USE_MOCK_DB": "false",
                    "USE_MOCK_GEE": "true",
                    "SUPABASE_URL": "",
                    "SUPABASE_KEY": "",
                    "SQLITE_DB_PATH": db_file,
                },
                clear=False,
            ):
                db_service.init_db()
                presets = db_service.get_case_study_presets()
                self.assertEqual(len(presets), 3)
                slugs = [p["slug"] for p in presets]
                self.assertEqual(slugs, ["ngawi-paddy", "madiun-sugarcane", "malang-mixed"])

                first = presets[0]
                resp = self.client.post(
                    "/api/v1/analyze",
                    json={
                        "geometry": first["geojson_geometry"],
                        "area_ha": first["area_ha"],
                        "crop_type": first["crop_type"],
                        "conversion_target": first["default_conversion_target"],
                        "region_name": first["title"],
                    },
                )
                self.assertEqual(resp.status_code, 200)
                self.assertTrue(resp.json()["satellite"]["is_mock"])

                logs = db_service.get_recent_analysis_logs(limit=5)
                self.assertEqual(len(logs), 1)
                self.assertEqual(logs[0]["region_name"], first["title"])
                self.assertEqual(logs[0]["geojson_geometry"]["type"], "Polygon")

    def test_tc011_gee_getmapid_permission_graceful_fallback(self):
        fake_ee = MagicMock()
        fake_ee.Geometry.Polygon.return_value = "mock-aoi"

        mock_composite = MagicMock()
        mock_composite.reduceRegion.return_value.getInfo.return_value = {
            "B4": 0.06,
            "B5": 0.14,
            "B8": 0.42,
            "B12": 0.12,
        }
        mock_composite.normalizedDifference.return_value.rename.return_value.getMapId.side_effect = (
            Exception("Permission 'earthengine.maps.create' denied")
        )

        with patch.dict(
            os.environ,
            {"USE_MOCK_GEE": "false", "USE_MOCK_DB": "true"},
            clear=False,
        ), patch.dict("sys.modules", {"ee": fake_ee}), patch.object(
            gee_extractor, "init_gee"
        ), patch.object(
            gee_extractor,
            "_build_s2_composite",
            return_value={"composite": mock_composite, "cloud_free_ratio": 0.90},
        ):
            resp = self.client.post(
                "/api/v1/analyze",
                json={
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [
                            [
                                [111.42, -7.415],
                                [111.434, -7.415],
                                [111.434, -7.425],
                                [111.42, -7.425],
                                [111.42, -7.415],
                            ]
                        ],
                    },
                    "area_ha": 171.65,
                    "crop_type": "paddy",
                    "conversion_target": "biopellet",
                },
            )

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertFalse(body["satellite"]["is_mock"])
        self.assertIsNone(body["satellite"]["tile_url"])
        self.assertAlmostEqual(body["spectral_indices"]["ndvi_mean"], 0.75, places=4)
        self.assertTrue(any("Earth Engine Resource Writer" in w for w in body["satellite"]["warnings"]))

    def test_tc012_server_rejects_self_intersecting_and_area_spoof(self):
        # 1) Figure-8 self-intersecting ring with valid-looking area_ha
        fig8 = {
            "geometry": {
                "type": "Polygon",
                "coordinates": [
                    [[111.42, -7.415], [111.434, -7.425], [111.434, -7.415], [111.42, -7.425], [111.42, -7.415]]
                ],
            },
            "area_ha": 85.0,
            "crop_type": "paddy",
            "conversion_target": "biopellet",
        }
        r_fig8 = self.client.post("/api/v1/analyze", json=fig8)
        self.assertEqual(r_fig8.status_code, 422)
        self.assertIn("bersilangan", r_fig8.json()["detail"].lower())

        # 2) Oversized ~120,000 ha polygon spoofing area_ha=50.0
        huge_spoof = {
            "geometry": {
                "type": "Polygon",
                "coordinates": [
                    [[111.0, -7.0], [111.3, -7.0], [111.3, -7.3], [111.0, -7.3], [111.0, -7.0]]
                ],
            },
            "area_ha": 50.0,
            "crop_type": "paddy",
            "conversion_target": "biopellet",
        }
        r_huge = self.client.post("/api/v1/analyze", json=huge_spoof)
        self.assertEqual(r_huge.status_code, 422)
        self.assertIn("1.000,0 hektare", r_huge.json()["detail"])

    def test_tc013_biochar_vs_biopellet_carbon_and_idr_valuation(self):
        from app.services.calculator import calculate_waste_to_value

        biochar_res = calculate_waste_to_value(
            area_ha=100.0,
            ndvi_mean=0.60,
            ndre_mean=0.40,
            nbr_mean=0.35,
            crop_type="mixed",
            conversion_target="biochar",
        )
        # vigor = 0.6*0.6 + 0.4*0.4 = 0.52 -> AGB = 520 t -> residue = 130 t -> biochar = 39 t
        self.assertEqual(biochar_res["harvestable_residue_ton"], 130.0)
        self.assertEqual(biochar_res["product_yield_ton"], 39.0)
        self.assertEqual(biochar_res["energy_potential_mwh"], 0.0)
        # 39 * (0.72*0.80*44/12) + 130 * 0.18 = 82.368 + 23.4 = 105.77 tCO2e
        self.assertEqual(biochar_res["carbon_offset_tco2e"], 105.77)
        self.assertGreater(biochar_res["estimated_product_revenue_idr"], 0)
        self.assertEqual(
            biochar_res["total_circular_value_idr"],
            biochar_res["estimated_product_revenue_idr"] + biochar_res["estimated_carbon_value_idr"],
        )
        self.assertIn("IPCC 2019", biochar_res["carbon_methodology_note"])

    def test_tc014_worldcover_urban_rejection(self):
        fake_ee = MagicMock()
        fake_ee.Geometry.Polygon.return_value = "mock-aoi"
        mock_composite = MagicMock()
        mock_composite.normalizedDifference.return_value.rename.return_value.getMapId.return_value = {
            "tile_fetcher": MagicMock(url_format="https://example.com/{z}/{x}/{y}")
        }

        with patch.dict(os.environ, {"USE_MOCK_GEE": "false", "USE_MOCK_DB": "true"}, clear=False), patch.dict(
            "sys.modules", {"ee": fake_ee}
        ), patch.object(gee_extractor, "init_gee"), patch.object(
            gee_extractor,
            "_build_s2_composite",
            return_value={
                "composite": mock_composite,
                "cloud_free_ratio": 0.95,
                "band_means": {"B4": 0.16, "B5": 0.19, "B8": 0.22, "B12": 0.23},
                "cropland_ratio": 0.01,
                "urban_water_ratio": 0.92,
            },
        ):
            resp = self.client.post(
                "/api/v1/analyze",
                json={
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [
                            [[111.42, -7.415], [111.434, -7.415], [111.434, -7.425], [111.42, -7.425], [111.42, -7.415]]
                        ],
                    },
                    "area_ha": 171.65,
                    "crop_type": "paddy",
                    "conversion_target": "biopellet",
                },
            )

        self.assertEqual(resp.status_code, 422)
        self.assertIn("ESA WorldCover", resp.json()["detail"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
