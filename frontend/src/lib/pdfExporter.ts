import { jsPDF } from "jspdf";
import {
  CROP_LABELS,
  type AnalyzeResponse,
  type GeoJSONPolygon,
} from "@/types/geobiomass";

function formatNumber(value: number, decimals = 2): string {
  return value.toLocaleString("id-ID", {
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

function describeNdvi(ndvi: number): string {
  if (ndvi >= 0.6) return "Vegetasi rapat dan subur (Band NIR & Merah)";
  if (ndvi >= 0.35) return "Vegetasi sedang / fase tumbuh (Band NIR & Merah)";
  return "Vegetasi jarang / pascapanen (Band NIR & Merah)";
}

function describeNdre(ndre: number): string {
  if (ndre >= 0.4) return "Kadar klorofil tajuk tinggi (Band Red-Edge)";
  if (ndre >= 0.2) return "Kadar klorofil tajuk sedang (Band Red-Edge)";
  return "Kadar klorofil tajuk rendah (Band Red-Edge)";
}

export function exportCarbonAuditPdf(
  result: AnalyzeResponse,
  geometry: GeoJSONPolygon,
  centroid: [number, number] | null,
  saveFile = true
): jsPDF {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  let y = 14;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 14) {
      doc.addPage();
      y = 15;
    }
  };

  const drawHairline = (yPos: number, strong = false) => {
    doc.setDrawColor(strong ? 30 : 210, strong ? 41 : 218, strong ? 59 : 228);
    doc.setLineWidth(strong ? 0.35 : 0.16);
    doc.line(margin, yPos, pageWidth - margin, yPos);
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(16);
    y += 2; // Ensure clean top clearance above ascenders
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.8);
    doc.setTextColor(15, 23, 42);
    doc.text(title, margin, y);
    y += 2;
    drawHairline(y, true);
    y += 4;
  };

  // Top Accent Rule + Clean Institutional Header
  doc.setDrawColor(20, 83, 45);
  doc.setLineWidth(0.7);
  doc.line(margin, y - 3, pageWidth - margin, y - 3);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(20, 83, 45);
  doc.text("GEOBIOMASS & CARBON LEDGER", margin, y + 1);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text("Sistem Koordinat: WGS 84 / EPSG:4326", pageWidth - margin, y + 1, { align: "right" });

  y += 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13.5);
  doc.setTextColor(15, 23, 42);
  doc.text("Laporan Hasil Analisis Potensi Biomassa & Karbon", margin, y);

  y += 5;
  const generatedAt = new Date().toLocaleString("id-ID", {
    dateStyle: "long",
    timeStyle: "short",
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Tanggal Penerbitan: ${generatedAt}`, margin, y);
  if (result.log_id) {
    doc.text(`No. Referensi: ${result.log_id.slice(0, 13).toUpperCase()}`, pageWidth - margin, y, {
      align: "right",
    });
  }

  y += 3;
  drawHairline(y, true);
  y += 4;

  // Executive Summary
  const regionLabel = result.region_name || "Area Lahan Terpilih";
  const cropLabel = CROP_LABELS[result.crop_type];
  const targetShort =
    result.conversion_target === "biopellet" ? "Biopelet Energi" : "Biochar Pembenah Tanah";
  const summaryBody =
    result.conversion_target === "biopellet"
      ? `Pada lahan ${regionLabel} seluas ${formatNumber(result.area_ha)} ha (${cropLabel}), estimasi limbah panen yang dapat dimanfaatkan sebesar ${formatNumber(result.metrics.harvestable_residue_ton)} ton. Jika diolah menjadi ${targetShort}, potensi produksi mencapai ${formatNumber(result.metrics.product_yield_ton)} ton dengan keluaran energi ${formatNumber(result.metrics.energy_potential_mwh)} MWh, pengurangan emisi ${formatNumber(result.metrics.carbon_offset_tco2e)} tCO2e, dan estimasi nilai kotor ${formatIdr(result.metrics.total_circular_value_idr ?? 0)}.`
      : `Pada lahan ${regionLabel} seluas ${formatNumber(result.area_ha)} ha (${cropLabel}), estimasi limbah panen yang dapat dimanfaatkan sebesar ${formatNumber(result.metrics.harvestable_residue_ton)} ton. Pengolahan menjadi ${targetShort} menghasilkan sekitar ${formatNumber(result.metrics.product_yield_ton)} ton biochar, menyimpan dan mengurangi emisi sebesar ${formatNumber(result.metrics.carbon_offset_tco2e)} tCO2e, dengan estimasi nilai kotor ${formatIdr(result.metrics.total_circular_value_idr ?? 0)}.`;

  const summaryLines = doc.splitTextToSize(summaryBody, contentWidth - 10);
  const summaryH = summaryLines.length * 3.8 + 4.5;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.rect(margin, y, contentWidth, summaryH, "FD");
  doc.setFillColor(20, 83, 45);
  doc.rect(margin, y, 1.2, summaryH, "F");

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.1);
  doc.setTextColor(30, 41, 59);
  doc.text(summaryLines, margin + 4.5, y + 4.2);
  y += summaryH + 3.5;

  // Section 1: Profil Lokasi & Sumber Citra Satelit (Full-width clean layout)
  drawSectionHeading("1. Profil Lokasi & Sumber Citra Satelit");

  const coordCount = Math.max(0, (geometry.coordinates[0]?.length ?? 1) - 1);
  const centroidLabel = centroid
    ? `${centroid[0].toFixed(5)}, ${centroid[1].toFixed(5)} (Lat, Lon)`
    : "-";

  const isLiveGee =
    result.satellite.is_mock === false ||
    (result.satellite.is_mock === undefined && result.satellite.data_source_mode === "gee_live");

  const metadataRows: Array<[string, string]> = [
    ["Nama Wilayah / Lahan", regionLabel],
    ["Komoditas & Olahan", `${cropLabel} -> ${targetShort}`],
    ["Luas & Titik Batas", `${formatNumber(result.area_ha)} ha (${coordCount} titik batas)`],
    ["Titik Pusat Lahan", centroidLabel],
    [
      "Sumber Citra Satelit",
      isLiveGee ? "Sentinel-2 L2A (Google Earth Engine Live)" : "Mode Simulasi Lokal",
    ],
    [
      "Kualitas Komposit",
      `Rentang ${result.satellite.window_days_used} hari · ${(result.satellite.cloud_free_ratio * 100).toFixed(0)}% bebas awan`,
    ],
    ...(typeof result.satellite.cropland_ratio === "number"
      ? [
          [
            "Verifikasi Lahan",
            `${(result.satellite.cropland_ratio * 100).toFixed(0)}% lahan pertanian aktif (ESA WorldCover)`,
          ] as [string, string],
        ]
      : []),
  ];

  const labelColW = 48;
  doc.setFontSize(8.1);
  for (const [label, value] of metadataRows) {
    const valLines = doc.splitTextToSize(value, contentWidth - labelColW - 2);
    const rowH = Math.max(4.9, valLines.length * 3.6 + 1.3);
    ensureSpace(rowH + 2);

    doc.setFont("helvetica", "bold");
    doc.setTextColor(71, 85, 105);
    doc.text(label, margin + 1.5, y + 2.6);

    doc.setFont("helvetica", "normal");
    doc.setTextColor(15, 23, 42);
    doc.text(valLines, margin + labelColW, y + 2.6);

    y += rowH;
    drawHairline(y);
  }

  y += 4;

  // Section 2: Kondisi Vegetasi & Deteksi Bakar
  drawSectionHeading("2. Kondisi Vegetasi & Deteksi Bakar (Sentinel-2)");

  const valColX = margin + 88;
  const noteColX = margin + 94;

  const spectralHeaderY = y;
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, spectralHeaderY, contentWidth, 5.8, "F");
  drawHairline(spectralHeaderY);
  drawHairline(spectralHeaderY + 5.8);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text("Indeks Spektral", margin + 2, spectralHeaderY + 4);
  doc.text("Nilai Rata-Rata", valColX, spectralHeaderY + 4, { align: "right" });
  doc.text("Arti & Interpretasi Lapangan", noteColX, spectralHeaderY + 4);
  y = spectralHeaderY + 5.8;

  const spectralRows: Array<[string, string, string]> = [
    [
      "NDVI (Kerapatan Vegetasi)",
      formatNumber(result.spectral_indices.ndvi_mean, 4),
      describeNdvi(result.spectral_indices.ndvi_mean),
    ],
    [
      "NDRE (Klorofil Tajuk)",
      formatNumber(result.spectral_indices.ndre_mean, 4),
      describeNdre(result.spectral_indices.ndre_mean),
    ],
    [
      "NBR (Indeks Bekas Bakar)",
      formatNumber(result.spectral_indices.nbr_mean, 4),
      result.metrics.burn_risk_detected
        ? "WASPADA: Terindikasi bekas pembakaran (< 0,10)"
        : "Normal, tidak ada bekas pembakaran (>= 0,10)",
    ],
  ];

  doc.setFontSize(8);
  for (const [name, val, desc] of spectralRows) {
    const descLines = doc.splitTextToSize(desc, contentWidth - (noteColX - margin) - 2);
    const rowH = Math.max(5.5, descLines.length * 3.5 + 2);
    ensureSpace(rowH + 2);

    doc.setFont("helvetica", "normal");
    doc.setTextColor(15, 23, 42);
    doc.text(name, margin + 2, y + 3.8);

    doc.setFont("helvetica", "bold");
    doc.text(val, valColX, y + 3.8, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setTextColor(51, 65, 85);
    doc.text(descLines, noteColX, y + 3.8);

    y += rowH;
    drawHairline(y);
  }

  if (result.metrics.burn_risk_detected) {
    y += 3;
    const burnText =
      "Peringatan Lapangan: Nilai NBR di bawah 0,10 menandakan adanya jejak pembakaran limbah terbuka pada area ini.";
    const burnLines = doc.splitTextToSize(burnText, contentWidth - 8);
    const burnBoxH = burnLines.length * 3.6 + 4;
    ensureSpace(burnBoxH + 8);

    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(220, 38, 38);
    doc.setLineWidth(0.25);
    doc.rect(margin, y, contentWidth, burnBoxH, "FD");
    doc.setFillColor(185, 28, 28);
    doc.rect(margin, y, 1.2, burnBoxH, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    doc.setTextColor(185, 28, 28);
    doc.text(burnLines, margin + 4, y + 4.4);
    y += burnBoxH + 6.5;
  } else {
    y += 4.5;
  }

  // Section 3: Neraca Biomassa, Energi & Karbon
  drawSectionHeading("3. Neraca Limbah Biomassa, Energi & Pengurangan Emisi");

  const ledgerHeaderY = y;
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, ledgerHeaderY, contentWidth, 5.8, "F");
  drawHairline(ledgerHeaderY);
  drawHairline(ledgerHeaderY + 5.8);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text("Komponen Perhitungan", margin + 2, ledgerHeaderY + 4);
  doc.text("Hasil", valColX, ledgerHeaderY + 4, { align: "right" });
  doc.text("Satuan & Dasar Perhitungan", noteColX, ledgerHeaderY + 4);
  y = ledgerHeaderY + 5.8;

  const energyUnitNote =
    result.conversion_target === "biochar"
      ? "MWh (Fokus biochar: pembenah tanah, bukan bakar)"
      : "MWh (Nilai kalor biopelet 4,20 MWh/ton, Phyllis2)";

  const ledgerRows: Array<[string, string, string]> = [
    ["Total Biomassa Tanaman (AGB)", formatNumber(result.metrics.estimated_biomass_ton), "ton biomassa segar di atas tanah"],
    ["Limbah Panen Dapat Dimanfaatkan", formatNumber(result.metrics.harvestable_residue_ton), "ton residu tersedia (rasio RPR BPS)"],
    [
      result.conversion_target === "biopellet" ? "Estimasi Produksi Biopelet" : "Estimasi Produksi Biochar",
      formatNumber(result.metrics.product_yield_ton),
      result.conversion_target === "biopellet"
        ? "ton biopelet siap pakai (rendemen 80%)"
        : "ton biochar pirolisis (rendemen 30%)",
    ],
    ["Potensi Energi Terbarukan", formatNumber(result.metrics.energy_potential_mwh), energyUnitNote],
    ["Stok Karbon Tersimpan (IPCC)", formatNumber(result.metrics.biomass_carbon_stock_ton), "ton C (fraksi karbon biomassa 0,47)"],
    [
      "Pengurangan Emisi Karbon (Net Offset)",
      formatNumber(result.metrics.carbon_offset_tco2e),
      result.conversion_target === "biochar"
        ? "tCO2e (sekuestrasi tanah IPCC 2019 + cegah bakar)"
        : "tCO2e (pengganti batu bara + cegah bakar terbuka)",
    ],
  ];

  doc.setFontSize(8);
  ledgerRows.forEach(([metric, value, unit], index) => {
    const isTotal = index === ledgerRows.length - 1;
    const unitLines = doc.splitTextToSize(unit, contentWidth - (noteColX - margin) - 2);
    const rowH = Math.max(5.5, unitLines.length * 3.5 + 2);
    ensureSpace(rowH + 2);

    if (isTotal) {
      doc.setFillColor(244, 248, 245);
      doc.rect(margin, y, contentWidth, rowH, "F");
    }

    doc.setFont("helvetica", isTotal ? "bold" : "normal");
    doc.setTextColor(15, 23, 42);
    doc.text(metric, margin + 2, y + 3.8);

    doc.setFont("helvetica", "bold");
    if (isTotal) doc.setTextColor(20, 83, 45);
    doc.text(value, valColX, y + 3.8, { align: "right" });

    doc.setFont("helvetica", isTotal ? "bold" : "normal");
    doc.setTextColor(51, 65, 85);
    doc.text(unitLines, noteColX, y + 3.8);

    y += rowH;
    drawHairline(y, isTotal);
  });

  y += 4.5;

  // Section 4: Estimasi Nilai Ekonomi Sirkular
  if (typeof result.metrics.total_circular_value_idr === "number") {
    drawSectionHeading("4. Estimasi Nilai Ekonomi Sirkular (Nilai Kotor / Gross)");
    const econRows: Array<[string, string]> = [
      [
        `Potensi Nilai Jual Produk (${result.conversion_target === "biopellet" ? "Biopelet" : "Biochar"})`,
        formatIdr(result.metrics.estimated_product_revenue_idr ?? 0),
      ],
      [
        "Potensi Nilai Kredit Karbon",
        formatIdr(result.metrics.estimated_carbon_value_idr ?? 0),
      ],
      [
        "Total Potensi Nilai Ekonomi Sirkular (Gross)",
        formatIdr(result.metrics.total_circular_value_idr),
      ],
    ];

    doc.setFontSize(8);
    econRows.forEach(([label, val], idx) => {
      const isTotal = idx === econRows.length - 1;
      ensureSpace(7);
      if (isTotal) {
        doc.setFillColor(244, 248, 245);
        doc.rect(margin, y, contentWidth, 5.5, "F");
      }
      doc.setFont("helvetica", isTotal ? "bold" : "normal");
      doc.setTextColor(15, 23, 42);
      doc.text(label, margin + 2, y + 3.8);
      doc.setFont("helvetica", "bold");
      if (isTotal) doc.setTextColor(20, 83, 45);
      doc.text(val, pageWidth - margin - 2, y + 3.8, { align: "right" });
      y += 5.5;
      drawHairline(y, isTotal);
    });

    y += 3.2;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    const econNote = doc.splitTextToSize(
      "Asumsi harga pasar acuan: biopelet Rp 1.650.000/ton, biochar Rp 2.800.000/ton, kredit karbon Rp 65.000–120.000/tCO2e. Angka ini merupakan nilai kotor sebelum dikurangi biaya produksi, peralatan, dan transportasi.",
      contentWidth
    );
    ensureSpace(econNote.length * 3.3 + 2);
    doc.text(econNote, margin, y);
    y += econNote.length * 3.3 + 3.5;
  }

  // Optional Satellite Warnings (only shown if any)
  const relevantWarnings = result.satellite.warnings.filter(
    (w) => !w.includes("Mode Simulasi Lokal")
  );
  if (relevantWarnings.length > 0) {
    ensureSpace(12);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(146, 64, 14);
    doc.text("Catatan Kondisi Lapangan & Satelit:", margin, y);
    y += 3.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    for (const warning of relevantWarnings) {
      const wrapped = doc.splitTextToSize(`• ${warning}`, contentWidth);
      ensureSpace(wrapped.length * 3.2 + 1.5);
      doc.text(wrapped, margin, y);
      y += wrapped.length * 3.2;
    }
    y += 2.5;
  }

  // Compact Methodology & Footer Block
  ensureSpace(14);
  drawHairline(y);
  y += 3.8;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.4);
  doc.setTextColor(51, 65, 85);
  doc.text("Metodologi & Standar Acuan:", margin, y);
  y += 3.4;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  const methodLine = doc.splitTextToSize(
    "Data satelit Sentinel-2 L2A & Cloud Score+ (ambang piksel bersih >= 0,60), verifikasi tutupan lahan ESA WorldCover v200, rasio limbah panen BPS, nilai kalor database Phyllis2, serta pedoman karbon IPCC Vol. 4 & IPCC 2019 Refinement.",
    contentWidth
  );
  doc.text(methodLine, margin, y);

  if (saveFile) {
    const safeSlug = (result.region_name || result.crop_type)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    doc.save(`audit-geobiomass-${safeSlug || "lahan"}.pdf`);
  }

  return doc;
}
