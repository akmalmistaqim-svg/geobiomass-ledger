import type {
  AnalysisLogItem,
  AnalyzeRequest,
  AnalyzeResponse,
  CaseStudyPreset,
  HealthResponse,
} from "@/types/geobiomass";
import { FALLBACK_EAST_JAVA_PRESETS } from "@/lib/spatialValidation";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

async function parseErrorDetail(response: Response): Promise<string> {
  if (response.status === 429) {
    return "Batas laju permintaan tercapai (maks. 15 analisis/menit per IP). Tunggu sekitar 1 menit lalu coba kembali.";
  }

  try {
    const data = await response.json();
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail) && data.detail[0]?.msg) return String(data.detail[0].msg);
    if (typeof data?.error === "string") return data.error;
  } catch {
    // Ignore JSON parse fallback
  }
  return `Permintaan gagal dengan status HTTP ${response.status}.`;
}

export async function fetchHealth(): Promise<HealthResponse | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/health`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as HealthResponse;
  } catch {
    return null;
  }
}

export async function fetchPresets(): Promise<CaseStudyPreset[]> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/presets`, { cache: "no-store" });
    if (!res.ok) return FALLBACK_EAST_JAVA_PRESETS;
    const data = (await res.json()) as CaseStudyPreset[];
    return Array.isArray(data) && data.length > 0 ? data : FALLBACK_EAST_JAVA_PRESETS;
  } catch {
    return FALLBACK_EAST_JAVA_PRESETS;
  }
}

export async function fetchRecentLogs(limit = 6): Promise<AnalysisLogItem[]> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/logs?limit=${limit}`, { cache: "no-store" });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? (data.items as AnalysisLogItem[]) : [];
  } catch {
    return [];
  }
}

export async function analyzeBiomassPolygon(payload: AnalyzeRequest): Promise<AnalyzeResponse> {
  const res = await fetch(`${API_BASE_URL}/api/v1/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const message = await parseErrorDetail(res);
    throw new Error(message);
  }

  return (await res.json()) as AnalyzeResponse;
}
