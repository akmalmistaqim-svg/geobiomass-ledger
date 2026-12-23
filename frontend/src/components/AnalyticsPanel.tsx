"use client";

import { Download, Loader2, Play } from "lucide-react";
import {
  CONVERSION_LABELS,
  CROP_LABELS,
  type AnalysisLogItem,
  type AnalyzeResponse,
  type CaseStudyPreset,
  type ConversionTarget,
  type CropType,
  type GeoJSONPolygon,
  type SpatialValidationResult,
} from "@/types/geobiomass";

export type AnalysisUiState = "empty" | "loading" | "success" | "error";

interface AnalyticsPanelProps {
  presets: CaseStudyPreset[];
  activePresetSlug: string | null;
  onSelectPreset: (preset: CaseStudyPreset) => void;
  geometry: GeoJSONPolygon | null;
  validation: SpatialValidationResult | null;
  regionName: string;
  onRegionNameChange: (val: string) => void;
  cropType: CropType;
  onCropTypeChange: (val: CropType) => void;
  conversionTarget: ConversionTarget;
  onConversionTargetChange: (val: ConversionTarget) => void;
  onRunAnalysis: () => void;
  uiState: AnalysisUiState;
  errorMessage: string | null;
  result: AnalyzeResponse | null;
  onExportPdf: () => void;
  recentLogs: AnalysisLogItem[];
}

function formatNum(num: number, decimals = 2): string {
  return num.toLocaleString("id-ID", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatIdr(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function SpectralBar({
  label,
  value,
  hint,
  dangerThreshold,
}: {
  label: string;
  value: number;
  hint: string;
  dangerThreshold?: number;
}) {
  const clampedPct = Math.max(0, Math.min(100, value * 100));
  const isDanger = dangerThreshold !== undefined && value < dangerThreshold;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-800">
          {label} <span className="font-normal text-slate-600">({hint})</span>
        </span>
        <span
          className={`font-mono font-semibold tabular-nums ${
            isDanger ? "text-rose-700" : "text-[#14532D]"
          }`}
        >
          {value.toFixed(4)}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-sm bg-slate-200">
        <div
          className={`h-full transition-all duration-300 ${
            isDanger ? "bg-rose-600" : "bg-[#166534]"
          }`}
          style={{ width: `${clampedPct}%` }}
        />
      </div>
    </div>
  );
}

export default function AnalyticsPanel({
  presets,
  activePresetSlug,
  onSelectPreset,
  geometry,
  validation,
  regionName,
  onRegionNameChange,
  cropType,
  onCropTypeChange,
  conversionTarget,
  onConversionTargetChange,
  onRunAnalysis,
  uiState,
  errorMessage,
  result,
  onExportPdf,
  recentLogs,
}: AnalyticsPanelProps) {
  const canAnalyze = Boolean(geometry && validation?.valid && uiState !== "loading");

  return (
    <aside className="flex h-full flex-col gap-5 overflow-y-auto border-l border-slate-200 bg-[#F8FAFC] p-5">
      {/* 1. East Java Preset Case Studies */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wide text-slate-800">
            Studi Kasus Preset (Jawa Timur)
          </h2>
          <span className="font-mono text-[11px] font-medium tabular-nums text-slate-600">
            3 Wilayah Uji
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2">
          {presets.map((preset) => {
            const isActive = activePresetSlug === preset.slug;
            return (
              <button
                key={preset.slug}
                type="button"
                onClick={() => onSelectPreset(preset)}
                className={`flex items-start justify-between rounded-md border bg-white px-3 py-2.5 text-left transition-colors ${
                  isActive
                    ? "border-[#166534] border-l-4 border-l-[#14532D]"
                    : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <div className="pr-2">
                  <div className="text-xs font-bold text-slate-900">{preset.title}</div>
                  <div className="mt-0.5 text-[11px] text-slate-600">
                    {preset.regency} &middot;{" "}
                    {preset.crop_type === "paddy"
                      ? "Padi"
                      : preset.crop_type === "sugarcane"
                        ? "Tebu"
                        : "Campuran"}
                  </div>
                </div>
                <span className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-slate-800">
                  {formatNum(preset.area_ha, 2)} ha
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Form Parameter Analisis */}
      <section className="space-y-3 rounded-md border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wide text-slate-800">
            Parameter Analisis Poligon
          </h2>
          {validation?.centroid && (
            <span className="font-mono text-[11px] tabular-nums text-slate-600">
              {validation.centroid[0].toFixed(4)}, {validation.centroid[1].toFixed(4)}
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="region-name" className="block text-xs font-semibold text-slate-700">
            Nama Lahan / Wilayah
          </label>
          <input
            id="region-name"
            type="text"
            value={regionName}
            onChange={(e) => onRegionNameChange(e.target.value)}
            placeholder="Contoh: Area Analisis Kustom"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:border-[#166534] focus:outline-none focus:ring-1 focus:ring-[#166534]"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="crop-type" className="block text-xs font-semibold text-slate-700">
              Komoditas Biomassa
            </label>
            <select
              id="crop-type"
              value={cropType}
              onChange={(e) => onCropTypeChange(e.target.value as CropType)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#166534] focus:outline-none focus:ring-1 focus:ring-[#166534]"
            >
              {(Object.keys(CROP_LABELS) as CropType[]).map((key) => (
                <option key={key} value={key}>
                  {CROP_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="conversion-target" className="block text-xs font-semibold text-slate-700">
              Target Waste-to-Value
            </label>
            <select
              id="conversion-target"
              value={conversionTarget}
              onChange={(e) => onConversionTargetChange(e.target.value as ConversionTarget)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#166534] focus:outline-none focus:ring-1 focus:ring-[#166534]"
            >
              {(Object.keys(CONVERSION_LABELS) as ConversionTarget[]).map((key) => (
                <option key={key} value={key}>
                  {CONVERSION_LABELS[key]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={onRunAnalysis}
          disabled={!canAnalyze}
          aria-disabled={!canAnalyze}
          aria-busy={uiState === "loading"}
          className={`flex w-full items-center justify-center gap-2 rounded-md px-4 py-2.5 text-xs font-bold transition-colors ${
            canAnalyze
              ? "bg-[#14532D] text-white hover:bg-[#166534]"
              : "cursor-not-allowed border border-slate-200 bg-slate-100 text-slate-500"
          }`}
        >
          {uiState === "loading" ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Memproses Citra Sentinel-2...
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" />
              Analisis Biomassa &amp; Karbon
            </>
          )}
        </button>
      </section>

      {/* 3. Status Antarmuka (Empty / Loading / Error / Success) */}
      <section className="space-y-3">
        {uiState === "empty" && (
          <div className="rounded-md border border-dashed border-slate-300 bg-white p-4 text-xs text-slate-700">
            <div className="mb-1 font-bold text-slate-900">Belum Ada Hasil Analisis</div>
            <p className="leading-relaxed text-slate-600">
              Pilih salah satu preset Jawa Timur di atas atau gambar poligon lahan seluas{" "}
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                1,0 – 1.000,0 ha
              </span>{" "}
              di peta, lalu jalankan analisis.
            </p>
          </div>
        )}

        {uiState === "loading" && (
          <div className="space-y-3" aria-busy="true">
            <div className="flex items-center gap-2 rounded-md border border-slate-200 border-l-2 border-l-[#166534] bg-white px-3 py-2.5 text-xs font-medium text-slate-800">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#166534]" />
              <span>Menarik komposit Sentinel-2 + Cloud Score+ (45–90 hari)...</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="h-20 animate-pulse rounded-md border border-slate-200 bg-white"
                />
              ))}
            </div>
          </div>
        )}

        {uiState === "error" && (
          <div className="rounded-md border border-slate-300 border-l-2 border-l-rose-600 bg-white p-3.5 text-xs text-slate-800">
            <div className="mb-1 font-bold text-rose-700">Analisis Tidak Dapat Diproses</div>
            <p className="leading-relaxed text-slate-700">
              {errorMessage || "Terjadi kesalahan saat memproses data."}
            </p>
          </div>
        )}

        {uiState === "success" && result && (
          <div className="space-y-3">
            {/* Warnings (Cloud Fallback & Mock Mode) */}
            {result.satellite.warnings.length > 0 && (
              <div className="space-y-1 rounded-md border border-slate-200 border-l-2 border-l-amber-500 bg-white p-3 text-[11px] text-slate-700">
                <div className="font-bold text-slate-900">
                  Catatan Akuisisi Satelit ({result.satellite.window_days_used} Hari)
                </div>
                {result.satellite.warnings.map((w, i) => (
                  <p key={i} className="leading-snug text-slate-600">
                    {w}
                  </p>
                ))}
              </div>
            )}

            {/* Burn Risk Alert (BR-006) */}
            {result.metrics.burn_risk_detected && (
              <div className="rounded-md border border-slate-300 border-l-2 border-l-rose-600 bg-white p-3 text-xs">
                <div className="font-bold text-rose-700">
                  Deteksi Risiko Pembakaran Terbuka (BR-006)
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-slate-700">
                  Nilai NBR (
                  <span className="font-mono font-semibold tabular-nums">
                    {result.spectral_indices.nbr_mean.toFixed(4)}
                  </span>
                  ) di bawah ambang 0,10. Area berpotensi mengalami pembakaran limbah pascapanen.
                </p>
              </div>
            )}

            {/* Crisp 1px Metrics Grid */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-md border border-slate-200 border-l-2 border-l-[#166534] bg-white p-3">
                <div className="text-[11px] font-semibold text-slate-700">
                  Offset Emisi Karbon
                </div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#14532D]">
                  {formatNum(result.metrics.carbon_offset_tco2e)}
                </div>
                <div className="text-[11px] text-slate-600">tCO2e dicegah</div>
              </div>

              <div className="rounded-md border border-slate-200 bg-white p-3">
                <div className="text-[11px] font-semibold text-slate-700">
                  Potensi Energi
                </div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
                  {formatNum(result.metrics.energy_potential_mwh)}
                </div>
                <div className="text-[11px] text-slate-600">
                  {result.conversion_target === "biochar"
                    ? "MWh (fokus karbon tanah)"
                    : "MWh energi bersih"}
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-white p-3">
                <div className="text-[11px] font-semibold text-slate-700">
                  Limbah Panen (RPR)
                </div>
                <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
                  {formatNum(result.metrics.harvestable_residue_ton)} ton
                </div>
                <div className="font-mono text-[10px] tabular-nums text-slate-600">
                  AGB: {formatNum(result.metrics.estimated_biomass_ton)} ton
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-white p-3">
                <div className="text-[11px] font-semibold text-slate-700">
                  Output {result.conversion_target === "biopellet" ? "Biopelet" : "Biochar"}
                </div>
                <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
                  {formatNum(result.metrics.product_yield_ton)} ton
                </div>
                <div className="font-mono text-[10px] tabular-nums text-slate-600">
                  Stok C: {formatNum(result.metrics.biomass_carbon_stock_ton)} ton
                </div>
              </div>
            </div>

            {/* Circular Economy Valuation (IDR) */}
            {typeof result.metrics.total_circular_value_idr === "number" && (
              <div className="space-y-2 rounded-md border border-slate-200 bg-white p-3.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-800">
                    Potensi Nilai Ekonomi Sirkular
                  </span>
                  <span className="font-mono text-sm font-bold tabular-nums text-[#14532D]">
                    {formatIdr(result.metrics.total_circular_value_idr)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2 text-[11px]">
                  <div>
                    <div className="text-slate-600">
                      Nilai Produk ({result.conversion_target === "biopellet" ? "Biopelet" : "Biochar"})
                    </div>
                    <div className="font-mono font-semibold tabular-nums text-slate-900">
                      {formatIdr(result.metrics.estimated_product_revenue_idr ?? 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-600">Potensi Kredit Karbon</div>
                    <div className="font-mono font-semibold tabular-nums text-slate-900">
                      {formatIdr(result.metrics.estimated_carbon_value_idr ?? 0)}
                    </div>
                  </div>
                </div>
                <p className="text-[10px] leading-snug text-slate-600">
                  {result.metrics.carbon_methodology_note
                    ? `${result.metrics.carbon_methodology_note} `
                    : ""}
                  Estimasi nilai kotor (asumsi acuan Rp 1,65 jt/ton biopelet, Rp 2,80 jt/ton biochar, karbon Rp 65 rb–120 rb/tCO2e; belum termasuk biaya produksi &amp; logistik).
                </p>
              </div>
            )}

            {/* Spectral Indices Breakdown */}
            <div className="space-y-2.5 rounded-md border border-slate-200 bg-white p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">
                  Indeks Spektral Sentinel-2
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-600">
                  {(result.satellite.cloud_free_ratio * 100).toFixed(0)}% piksel bersih
                </span>
              </div>
              <div className="space-y-1 border-b border-slate-100 pb-2 text-[11px] text-slate-700">
                <div>
                  <span className="font-semibold">Sumber Data:</span>{" "}
                  <span className="font-medium text-slate-900">
                    {result.satellite.is_mock === false ||
                    (result.satellite.is_mock === undefined &&
                      result.satellite.data_source_mode === "gee_live")
                      ? "Sentinel-2 SR Harmonized (Google Earth Engine Live)"
                      : "Simulasi Lokal (Mode Mock)"}
                  </span>
                </div>
                {typeof result.satellite.cropland_ratio === "number" && (
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Tutupan Pertanian (ESA WorldCover):</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">
                      {(result.satellite.cropland_ratio * 100).toFixed(0)}%
                    </span>
                  </div>
                )}
              </div>
              <SpectralBar
                label="NDVI"
                value={result.spectral_indices.ndvi_mean}
                hint="Kerapatan Vegetasi"
              />
              <SpectralBar
                label="NDRE"
                value={result.spectral_indices.ndre_mean}
                hint="Klorofil Red-Edge"
              />
              <SpectralBar
                label="NBR"
                value={result.spectral_indices.nbr_mean}
                hint="Ambang Bakar 0,10"
                dangerThreshold={0.1}
              />
            </div>

            {/* PDF Audit Export */}
            <button
              type="button"
              onClick={onExportPdf}
              className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-900 bg-slate-900 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-slate-800"
            >
              <Download className="h-4 w-4" />
              Unduh Laporan Audit PDF (jsPDF)
            </button>
          </div>
        )}
      </section>

      {/* 4. Recent Analysis Logs */}
      {recentLogs.length > 0 && (
        <section className="space-y-2 border-t border-slate-200 pt-4">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-800">
            Riwayat Audit Terakhir
          </div>
          <div className="space-y-1.5">
            {recentLogs.slice(0, 4).map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2 text-[11px]"
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate font-semibold text-slate-900">
                    {log.region_name || "Area Analisis Kustom"}
                  </div>
                  <div className="font-mono text-[10px] tabular-nums text-slate-600">
                    {formatNum(log.area_ha, 2)} ha &middot; {log.conversion_target}
                  </div>
                </div>
                <span className="shrink-0 font-mono font-bold tabular-nums text-[#14532D]">
                  {formatNum(log.carbon_offset_tco2e, 2)} tCO2e
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </aside>
  );
}
