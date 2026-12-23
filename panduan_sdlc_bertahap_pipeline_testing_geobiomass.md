# Panduan SDLC Bertahap, Alur Sistem & Verifikasi Testing
**Nama Proyek:** GeoBiomass & Carbon Ledger  
**Kompetisi:** Sustainable Industry Hack 2026 (STP UPN "Veteran" Jawa Timur & LPDP)  
**Metodologi SDLC:** Iterative & Incremental Development + Kanban Board  
**Pembagian Peran Inti:**
* **Zam Zam:** Project Lead & Frontend / Interactive Map Engineer
* **Akmal:** Backend & Google Earth Engine (GEE) Satellite Engineer
* **Abel:** Database, PDF Audit & Quality Assurance (QA) Engineer
* **Ucik:** Domain Expert (Agronomi Biomassa, Jejak Karbon & HKI)
* **Chealse:** Business Strategist, Validation & Pitch Lead

---

## Bagian 1: Alur SDLC 11 Tahap Secara Bertahap (*Step-by-Step Execution*)

Pengembangan dibagi ke dalam **4 Fase Iterasi** untuk mengejar target purwarupa **TKT 3–4** dalam 4 minggu pertama sebelum pendaftaran Bulan 1 ditutup, dilanjutkan peningkatan ke **TKT 5–6** pada Bulan 3–4.

### Fase 1: Fondasi & Perancangan Sistem (Hari 1–5)
*Tujuan: Memastikan akses satelit aktif, konstanta ilmiah terkunci, dan kontrak data API disepakati sebelum menulis kode antarmuka maupun server.*

* **Tahap 1 — Planning (Hari 1–2)**
  * **PIC:** Zam Zam (Lead) & Akmal
  * **Aktivitas:** Membuat organisasi/repositori GitHub, menyiapkan papan Kanban (*To Do*, *In Progress* maks. 2 tugas/orang, *Done*), mendaftarkan proyek di Google Cloud Console, mengaktifkan Earth Engine API (*Noncommercial*), dan mengunduh kunci *Service Account JSON*.
  * **Kriteria Selesai (*Done*):** Kredensial *Service Account* terverifikasi dan siap dipanggil lewat skrip Python lokal.
* **Tahap 2 — Requirement Gathering (Hari 2–3)**
  * **PIC:** Ucik & Chealse
  * **Aktivitas:** Mengumpulkan koefisien rasio limbah panen (*Residue-to-Product Ratio* / RPR) padi dan tebu dari BPS, nilai kalor *biopelet/biochar* dari database Phyllis2, serta faktor emisi karbon IPCC ($0,47$). Chealse merumuskan *Problem Statement Canvas* (Siapa–Masalah–Dampak–Alasan).
  * **Kriteria Selesai (*Done*):** Tabel konstanta ilmiah diserahkan ke Akmal dan *Problem Statement* disetujui tim.
* **Tahap 3 — Requirement Analysis (Hari 3–4)**
  * **PIC:** Zam Zam, Ucik & Abel
  * **Aktivitas:** Mengunci daftar kebutuhan fungsional (`FR-001` s.d. `FR-010`), non-fungsional (`NFR-001` s.d. `NFR-006`), dan *Business Rules* (`BR-001` s.d. `BR-006`), termasuk batas luas poligon **1,0 – 1.000,0 ha** dan aturan *cloud fallback* 45–90 hari.
  * **Kriteria Selesai (*Done*):** Tidak ada penambahan fitur di luar ruang lingkup MVP (*scope freeze*).
* **Tahap 4 — System Design / API-First Contract (Hari 4–5)**
  * **PIC:** Akmal & Zam Zam
  * **Aktivitas:** Menyepakati struktur JSON *Request* dan *Response* untuk endpoint `POST /api/v1/analyze` agar Zam Zam bisa langsung membangun *Frontend* menggunakan *mock JSON* tanpa menunggu pipeline GEE selesai.
  * **Kriteria Selesai (*Done*):** File kontrak `mock_response.json` tersedia di repositori.
* **Tahap 5 — Database Design (Hari 4–5)**
  * **PIC:** Abel & Akmal
  * **Aktivitas:** Membuat proyek PostgreSQL di Supabase, menjalankan DDL untuk tabel `users`, `case_study_presets`, dan `analysis_logs` (kolom `JSONB` untuk koordinat GeoJSON), serta menyiapkan 3 file `.geojson` lahan padi/tebu nyata di Jawa Timur.
  * **Kriteria Selesai (*Done*):** Migrasi tabel berjalan tanpa galat dan 3 poligon studi kasus tervalidasi.
* **Tahap 6 — UI/UX Design (Hari 4–5)**
  * **PIC:** Zam Zam & Chealse
  * **Aktivitas:** Merancang *wireframe* tata letak *split-screen* (65% peta interaktif, 35% panel metrik & form), 4 status antarmuka (*Empty, Loading, Success, Error*), serta menyusun draf *Business Model Canvas* (BMC v1).
  * **Kriteria Selesai (*Done*):** Alur gambar poligon hingga unduh PDF siap diimplementasikan.

---

### Fase 2: Implementasi Inti Paralel (Hari 6–12)
*Tujuan: Membangun mesin pemroses satelit di Backend dan antarmuka peta interaktif di Frontend secara bersamaan.*

* **Tahap 7 — Implementation (Hari 6–12)**
  * **Alur Kerja Akmal (Backend & GEE):**
    1. Membuat struktur proyek FastAPI (`router`, `service`, `schema`).
    2. Mengimplementasikan modul `gee_extractor.py` untuk menarik koleksi `COPERNICUS/S2_SR_HARMONIZED` + `GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED` (`cs_cdf >= 0.60`).
    3. Mengimplementasikan modul `calculator.py` berisi rumus indeks spektral (NDVI, NDRE, NBR) dan konversi *Waste-to-Value* dari Ucik.
    4. Memasang *rate limiter* (`SlowAPI` maks. 15 req/menit/IP).
  * **Alur Kerja Zam Zam (Frontend & Map):**
    1. Setup proyek Next.js (TypeScript) + Tailwind CSS + Shadcn/UI.
    2. Merender peta dasar Leaflet (`ssr: false`) dengan alat gambar poligon (`Leaflet-Draw`).
    3. Memasang validasi geometri sisi klien (`Turf.js`) untuk menolak poligon bersilangan atau luas $<1$ ha / $>1.000$ ha.
  * **Alur Kerja Abel (PDF & Data Preset):**
    1. Membangun modul `pdfExporter.ts` berbasis `jsPDF` untuk mencetak laporan audit karbon.
    2. Mengisi tabel `case_study_presets` di Supabase dengan 3 koordinat wilayah pertanian Jawa Timur.
  * **Kriteria Selesai (*Done*):** Setiap modul berjalan mandiri di lingkungan lokal masing-masing.

---

### Fase 3: Integrasi & Pengujian Kualitas (Hari 13–17)
*Tujuan: Menghubungkan seluruh komponen end-to-end dan memverifikasi kebenaran perhitungan serta ketahanan terhadap error.*

* **Tahap 8 — Integration (Hari 13–15)**
  * **PIC:** Akmal, Zam Zam & Abel
  * **Aktivitas:** Menghubungkan form Next.js ke endpoint `POST /api/v1/analyze` milik Akmal, menampilkan *tile layer* warna vegetasi Sentinel-2 di atas peta Leaflet, dan menyimpan hasil analisis ke tabel `analysis_logs` di Supabase.
  * **Kriteria Selesai (*Done*):** Menggambar poligon di browser menghasilkan data satelit asli GEE dan tersimpan di database.
* **Tahap 9 — Testing & Quality Assurance (Hari 15–17)**
  * **PIC:** Abel (Lead QA), Akmal & Chealse
  * **Aktivitas:**
    1. Menjalankan *automated unit test* (`pytest`) pada fungsi kalkulasi matematika.
    2. Melakukan pengujian skenario batas (*edge cases*): poligon $>1.000$ ha, poligon angka 8 (*self-intersecting*), area tertutup awan tebal, dan uji beban 20 *request* berturut-turut.
    3. Melakukan uji coba demo (*User Acceptance Testing*) ke 3–5 calon pengguna/dosen pakar untuk bahan validasi proposal.
  * **Kriteria Selesai (*Done*):** 100% *test case* kritis lulus dan waktu respons analisis P90 $<12$ detik.

---

### Fase 4: Peluncuran, Pemeliharaan & Pengajuan Proposal (Hari 18–21)
*Tujuan: Merilis aplikasi ke server publik dan mengumpulkan berkas seleksi Bulan 1.*

* **Tahap 10 — Deployment (Hari 18–19)**
  * **PIC:** Zam Zam & Akmal
  * **Aktivitas:** Melakukan *deploy* frontend ke **Vercel**, mengemas backend FastAPI ke dalam **Dockerfile** ringan (`python:3.11-slim`) dan men-deploy ke **Hugging Face Spaces / Render** (kredensial JSON GEE disimpan dalam format Base64 di *environment variables*), serta mengaktifkan pemantau *uptime* (UptimeRobot).
  * **Kriteria Selesai (*Done*):** URL publik berjalan stabil dengan sertifikat HTTPS aktif.
* **Tahap 11 — Maintenance & Submission (Hari 20–21)**
  * **PIC:** Chealse, Ucik & Semua Anggota
  * **Aktivitas:** Mengambil tangkapan layar aplikasi *live* sebagai bukti **TKT 3–4**, melengkapi dokumen Proposal Seleksi Bulan 1, memantau log server selama penjurian, dan menyiapkan konsultasi Sentra HKI STP untuk fase lanjutan (Bulan 2–5).
  * **Kriteria Selesai (*Done*):** Seluruh berkas pendaftaran terunggah sebelum tenggat waktu.

---

## Bagian 2: Alur Data Sistem (*Data Pipeline*) & Kode Inti Teruji

### A. Diagram Alur Eksekusi Sistem
```text
[Browser: Zam Zam]                     [Server FastAPI: Akmal]                  [Cloud & DB: Abel]
1. Gambar Poligon di Peta
2. Validasi Turf.js (1-1000 ha)
   └── POST /api/v1/analyze ─────────> 3. Cek Rate Limit (15 req/mnt)
                                       4. Query Sentinel-2 + Cloud Score+ ────> [Google Earth Engine]
                                          (45 hari, auto-fallback 90 hari) <─── Return NDVI, NDRE, NBR & Tile URL
                                       5. Hitung Biomassa, MWh & tCO2e
                                          (Konstanta Ucik: IPCC & BPS)
                                       6. Simpan Log Analisis ────────────────> [PostgreSQL Supabase]
7. Render Layer Vegetasi & Grafik <─── 7. Return JSON Metrics + Tile URL
8. Cetak Laporan Audit PDF (jsPDF)
```

### B. Kode Mesin Kalkulasi (`backend/app/services/calculator.py`)
Kode berikut memisahkan logika perhitungan ilmiah dari koneksi jaringan GEE agar mudah diaudit dan diuji secara otomatis:

```python
from typing import List, Dict, Any, Tuple

CROP_PARAMETERS = {
    "paddy": {"name": "Padi (Jerami Pascapanen)", "agb_factor_ton_per_ha": 12.5, "rpr_harvestable": 0.40},
    "sugarcane": {"name": "Tebu (Daun Kering / Klaras)", "agb_factor_ton_per_ha": 18.0, "rpr_harvestable": 0.30},
    "mixed": {"name": "Biomassa Pertanian Campuran", "agb_factor_ton_per_ha": 10.0, "rpr_harvestable": 0.25},
}

CONVERSION_PARAMETERS = {
    "biopellet": {"name": "Biopelet Energi", "mass_yield_ratio": 0.80, "calorific_mwh_per_ton": 4.20},
    "biochar": {"name": "Biochar Pembenah Tanah", "mass_yield_ratio": 0.30, "calorific_mwh_per_ton": 0.0},
}

IPCC_CARBON_FRACTION = 0.47
NET_EMISSION_FACTOR_TCO2E_PER_TON = 1.15


def validate_polygon_area_and_ring(coordinates: List[List[float]], area_ha: float) -> Tuple[bool, str]:
    if not coordinates or len(coordinates) < 4:
        return False, "Poligon harus memiliki minimal 3 titik sudut dan tertutup (4 titik koordinat)."
    if coordinates[0] != coordinates[-1]:
        return False, "Koordinat titik awal dan titik akhir poligon harus sama."
    if area_ha < 1.0 or area_ha > 1000.0:
        return False, f"Luas poligon ({area_ha:.2f} ha) harus berada di rentang 1,0 – 1.000,0 hektare."
    return True, "Valid"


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
    carbon_offset_tco2e = harvestable_residue_ton * NET_EMISSION_FACTOR_TCO2E_PER_TON

    return {
        "estimated_biomass_ton": round(estimated_biomass_ton, 2),
        "harvestable_residue_ton": round(harvestable_residue_ton, 2),
        "product_yield_ton": round(product_yield_ton, 2),
        "energy_potential_mwh": round(energy_potential_mwh, 2),
        "biomass_carbon_stock_ton": round(biomass_carbon_stock_ton, 2),
        "carbon_offset_tco2e": round(carbon_offset_tco2e, 2),
        "burn_risk_detected": bool(nbr_mean < 0.10),
    }
```

---

## Bagian 3: Skrip Pengujian Otomatis (`backend/tests/test_pipeline.py`) & Hasil Verifikasi

### A. Skrip Automated Test (`pytest` / `unittest`)
```python
import unittest
from app.services.calculator import (
    validate_polygon_area_and_ring,
    compute_spectral_indices,
    evaluate_cloud_window,
    calculate_waste_to_value,
)

class TestGeoBiomassPipeline(unittest.TestCase):
    def test_tc001_polygon_area_boundaries(self):
        valid_ring = [[111.5, -7.5], [111.6, -7.5], [111.6, -7.6], [111.5, -7.5]]
        ok, _ = validate_polygon_area_and_ring(valid_ring, area_ha=250.0)
        self.assertTrue(ok)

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

if __name__ == "__main__":
    unittest.main(verbosity=2)
```

### B. Ringkasan Status Pengujian
| Kode Uji | Skenario & Parameter Uji | Hasil Aktual Sistem | Status |
| :--- | :--- | :--- | :---: |
| **TC-001** | Validasi luas poligon (`250 ha` valid vs `1.500 ha` melebihi batas). | `250 ha` diterima; `1.500 ha` ditolak dengan pesan batas maksimal. | **LULUS** |
| **TC-003** | Ekstraksi spektral vegetasi tebu (`B4=0.06, B5=0.14, B8=0.42, B12=0.12`). | `NDVI = 0.75`, `NDRE = 0.50`, `NBR = 0.5556`. | **LULUS** |
| **TC-004** | Konversi `200 ha` lahan tebu menjadi **Biopelet**. | Limbah = `702,0 ton`, Biopelet = `561,6 ton`, Energi = `2.358,72 MWh`, Emisi dicegah = `807,3 tCO2e`. | **LULUS** |
| **TC-005** | Tutupan awan tinggi 45 hari (`piksel bersih = 32% < 50%`). | Otomatis meluas ke komposit `90 hari` dan menghasilkan pesan peringatan. | **LULUS** |
| **TC-006** | Deteksi bekas pembakaran terbuka pada lahan padi (`NBR = 0.04 < 0.10`). | Status `burn_risk_detected` bernilai `True`. | **LULUS** |

*Checklist QA Tambahan (Dijalankan Abel saat Tahap 8–9):*
* [ ] **TC-002:** Menggambar poligon bersilangan (*self-intersecting*) di UI peta untuk memastikan `Turf.js` memblokirnya sebelum dikirim ke API.
* [ ] **TC-007:** Mengirim 20 *request* beruntun dalam 30 detik ke `/api/v1/analyze` untuk memastikan *rate limiter* mengembalikan `HTTP 429 Too Many Requests` pada *request* ke-16.

---

## Bagian 4: Pemetaan Engineering Skills & Standar Referensi per Anggota

| Anggota | Peran | Engineering Skills Wajib | Repositori & Standar Referensi Resmi |
| :--- | :--- | :--- | :--- |
| **Zam Zam** | Project Lead & Frontend/Map | *Client-Side Spatial Validation*, *SSR-Safe Map Rendering* (`next/dynamic`), & *OpenAPI Contract Management*. | **Turf.js** (`github.com/Turfjs/turf` — `turf-area` & `turf-kinks`) dan **Leaflet.js** (`leafletjs.com/reference.html`). |
| **Akmal** | Backend & GEE Engineer | *Remote Sensing Cloud Processing* (`Cloud Score+` & `reduceRegion`), *Async REST API*, & *API Resource Protection*. | **Google Earth Engine API** (`github.com/google/earthengine-api`), **FastAPI Best Practices** (`github.com/zhanymkanov/fastapi-best-practices`), & **OWASP API Security** (`API4:2023`). |
| **Abel** | Database, PDF & QA Engineer | *Hybrid Relational-JSONB Schema*, *Mocked API Integration Testing* (`pytest`), & *Client-Side PDF Generation*. | **FastAPI Testing Docs** (`github.com/tiangolo/fastapi/blob/master/docs/en/docs/tutorial/testing.md`) & **jsPDF**. |
| **Ucik** | Domain Expert (Agronomi & Karbon) | *Greenhouse Gas (GHG) Accounting*, *Biomass Residue Modeling*, & *Intellectual Property (IP) Drafting*. | **IPCC Guidelines Vol. 4** (fraksi karbon $0,47$), **ECN/TNO Phyllis2 Database** (`phyllis.nl`), & **Statistik Pertanian BPS**. |
| **Chealse** | Business & Pitch Lead | *Demand-Driven Problem Validation*, *Circular Economy Business Modeling*, & *Investment-Ready Pitching*. | **Problem Statement Canvas & BMC** (Lampiran A & B Buku Panduan Peserta) serta rubrik penilaian lomba (35% adopsi, 35% dampak sirkular, 30% TKT). |