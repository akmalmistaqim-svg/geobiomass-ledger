"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import AnalyticsPanel, { type AnalysisUiState } from "@/components/AnalyticsPanel";
import {
  analyzeBiomassPolygon,
  fetchHealth,
  fetchPresets,
  fetchRecentLogs,
} from "@/lib/api";
import { exportCarbonAuditPdf } from "@/lib/pdfExporter";
import {
  FALLBACK_EAST_JAVA_PRESETS,
  validatePolygonGeometry,
} from "@/lib/spatialValidation";
import type {
  AnalysisLogItem,
  AnalyzeResponse,
  CaseStudyPreset,
  ConversionTarget,
  CropType,
  GeoJSONPolygon,
  HealthResponse,
  SpatialValidationResult,
} from "@/types/geobiomass";

const PRESET_CROP_DEFAULTS: Record<string, CropType> = {
  "ngawi-paddy": "paddy",
  "madiun-sugarcane": "sugarcane",
  "malang-mixed": "mixed",
};

const BiomassMap = dynamic(() => import("@/components/BiomassMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-slate-100 text-xs font-medium text-slate-600">
      Memuat peta geospasial interaktif...
    </div>
  ),
});

export default function HomePage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [presets, setPresets] = useState<CaseStudyPreset[]>(FALLBACK_EAST_JAVA_PRESETS);
  const [recentLogs, setRecentLogs] = useState<AnalysisLogItem[]>([]);

  const [activePresetSlug, setActivePresetSlug] = useState<string | null>(null);
  const [geometry, setGeometry] = useState<GeoJSONPolygon | null>(null);
  const [validation, setValidation] = useState<SpatialValidationResult | null>(null);

  const [regionName, setRegionName] = useState("");
  const [cropType, setCropType] = useState<CropType>("paddy");
  const [conversionTarget, setConversionTarget] = useState<ConversionTarget>("biopellet");

  const [uiState, setUiState] = useState<AnalysisUiState>("empty");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<AnalyzeResponse | null>(null);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    let active = true;
    async function loadInitialData() {
      const [h, p, logs] = await Promise.all([
        fetchHealth(),
        fetchPresets(),
        fetchRecentLogs(),
      ]);
      if (!active) return;
      setHealth(h);
      setPresets(p);
      setRecentLogs(logs);
    }
    loadInitialData();
    return () => {
      active = false;
    };
  }, []);

  const handlePolygonChange = useCallback(
    (
      nextGeometry: GeoJSONPolygon | null,
      source: "created" | "edited" | "cleared" = "created",
      suggestedName?: string
    ) => {
      const cameFromPreset = activePresetSlug !== null;
      setActivePresetSlug(null);
      setAnalysisResult(null);
      setGeometry(nextGeometry);

      if (!nextGeometry) {
        setValidation(null);
        setUiState("empty");
        setErrorMessage(null);
        if (source === "cleared" || cameFromPreset) {
          setRegionName("");
        }
        return;
      }

      if (suggestedName) {
        setRegionName(suggestedName);
      } else if (source === "created" || cameFromPreset || !regionName.trim()) {
        setRegionName("Area Analisis Kustom");
      }

      const check = validatePolygonGeometry(nextGeometry);
      setValidation(check);
      if (!check.valid) {
        setUiState("error");
        setErrorMessage(check.errorMessage);
      } else {
        setUiState("empty");
        setErrorMessage(null);
      }
    },
    [activePresetSlug, regionName]
  );

  const handleSelectPreset = useCallback((preset: CaseStudyPreset) => {
    const resolvedCrop = PRESET_CROP_DEFAULTS[preset.slug] ?? preset.crop_type;

    setActivePresetSlug(preset.slug);
    setRegionName(preset.title);
    setCropType(resolvedCrop);
    setConversionTarget(preset.default_conversion_target);
    setAnalysisResult(null);

    const check = validatePolygonGeometry(preset.geojson_geometry);
    setGeometry(preset.geojson_geometry);
    setValidation(check);
    if (!check.valid) {
      setUiState("error");
      setErrorMessage(check.errorMessage);
    } else {
      setUiState("empty");
      setErrorMessage(null);
    }
  }, []);

  const handleRunAnalysis = useCallback(async () => {
    if (isSubmittingRef.current || uiState === "loading") {
      return;
    }

    if (!geometry) {
      setUiState("error");
      setErrorMessage("Silakan gambar poligon lahan di peta atau pilih preset terlebih dahulu.");
      return;
    }

    const check = validatePolygonGeometry(geometry);
    setValidation(check);
    if (!check.valid) {
      setUiState("error");
      setErrorMessage(check.errorMessage);
      return;
    }

    isSubmittingRef.current = true;
    setUiState("loading");
    setErrorMessage(null);

    try {
      const response = await analyzeBiomassPolygon({
        geometry,
        area_ha: check.areaHa,
        crop_type: cropType,
        conversion_target: conversionTarget,
        region_name: regionName.trim() || "Area Analisis Kustom",
        preset_slug: activePresetSlug || undefined,
      });

      setAnalysisResult(response);
      setUiState("success");

      const logs = await fetchRecentLogs();
      setRecentLogs(logs);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal terhubung ke server analisis FastAPI.";
      setUiState("error");
      setErrorMessage(msg);
    } finally {
      isSubmittingRef.current = false;
    }
  }, [geometry, cropType, conversionTarget, regionName, activePresetSlug, uiState]);

  const handleExportPdf = useCallback(() => {
    if (!analysisResult || !geometry) return;
    exportCarbonAuditPdf(analysisResult, geometry, validation?.centroid ?? null);
  }, [analysisResult, geometry, validation]);

  const statusDotColor =
    health?.status === "ok"
      ? health.mock_gee
        ? "bg-amber-500"
        : "bg-[#166534]"
      : "bg-slate-400";

  const statusLabel =
    health?.status === "ok"
      ? health.mock_gee
        ? "Simulasi Lokal (Mock GEE)"
        : "Sentinel-2 Live"
      : "Menunggu Koneksi API";

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#F8FAFC] lg:h-screen lg:overflow-hidden">
      {/* Compact Top GIS Header Bar (h-14) */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-5">
        <div className="flex items-center gap-3">
          <span className="inline-block h-5 w-1.5 rounded-sm bg-[#14532D]" aria-hidden="true" />
          <div className="flex items-baseline gap-3">
            <h1 className="text-sm font-bold tracking-tight text-slate-900 sm:text-[15px]">
              GeoBiomass &amp; Carbon Ledger
            </h1>
            <span className="hidden border-l border-slate-200 pl-3 font-mono text-[11px] font-medium tabular-nums text-slate-600 md:inline">
              WGS 84 / EPSG:4326
            </span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <span className={`h-2 w-2 rounded-full ${statusDotColor}`} aria-hidden="true" />
            <span>{statusLabel}</span>
          </div>
        </div>
      </header>

      {/* Split-Screen Workspace (~65% Interactive Map / ~35% Analytics Panel) */}
      <main className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-12">
        <section className="relative min-h-[420px] lg:col-span-8 lg:min-h-0">
          <BiomassMap
            geometry={geometry}
            validation={validation}
            analysisResult={analysisResult}
            recentLogs={recentLogs}
            onPolygonChange={handlePolygonChange}
          />
        </section>

        <section className="lg:col-span-4 lg:min-h-0 lg:overflow-hidden">
          <AnalyticsPanel
            presets={presets}
            activePresetSlug={activePresetSlug}
            onSelectPreset={handleSelectPreset}
            geometry={geometry}
            validation={validation}
            regionName={regionName}
            onRegionNameChange={setRegionName}
            cropType={cropType}
            onCropTypeChange={setCropType}
            conversionTarget={conversionTarget}
            onConversionTargetChange={setConversionTarget}
            onRunAnalysis={handleRunAnalysis}
            uiState={uiState}
            errorMessage={errorMessage}
            result={analysisResult}
            onExportPdf={handleExportPdf}
            recentLogs={recentLogs}
          />
        </section>
      </main>
    </div>
  );
}
