"use client";

import "leaflet/dist/leaflet.css";
import "leaflet-draw/dist/leaflet.draw.css";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type LType from "leaflet";
import { centroid, polygon as turfPolygon } from "@turf/turf";
import {
  Layers,
  Loader2,
  LocateFixed,
  Scan,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import type {
  AnalysisLogItem,
  AnalyzeResponse,
  GeoJSONPolygon,
  SpatialValidationResult,
} from "@/types/geobiomass";

export type PolygonChangeSource = "created" | "edited" | "cleared";

interface BiomassMapProps {
  geometry: GeoJSONPolygon | null;
  validation: SpatialValidationResult | null;
  analysisResult: AnalyzeResponse | null;
  recentLogs: AnalysisLogItem[];
  onPolygonChange: (
    geometry: GeoJSONPolygon | null,
    source: PolygonChangeSource,
    suggestedName?: string
  ) => void;
}

type BasemapMode = "satellite" | "street";

interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

interface OverpassElement {
  type: string;
  id: number;
  tags?: {
    landuse?: string;
    name?: string;
  };
  geometry?: Array<{ lat: number; lon: number }>;
}

function extractGeoJSONPolygon(layer: LType.Layer): GeoJSONPolygon | null {
  if (!("toGeoJSON" in layer)) return null;
  const geo = (layer as LType.Polygon).toGeoJSON();
  if (geo?.geometry?.type === "Polygon" && Array.isArray(geo.geometry.coordinates)) {
    return {
      type: "Polygon",
      coordinates: geo.geometry.coordinates as number[][][],
    };
  }
  return null;
}

function create25HaBoxGeoJSON(lat: number, lon: number): GeoJSONPolygon {
  // 500 m x 500 m = 250,000 m² = 25.00 ha
  const halfSideMeters = 250;
  const dLat = halfSideMeters / 111320;
  const dLon = halfSideMeters / (111320 * Math.cos((lat * Math.PI) / 180));

  return {
    type: "Polygon",
    coordinates: [
      [
        [Number((lon - dLon).toFixed(6)), Number((lat - dLat).toFixed(6))],
        [Number((lon + dLon).toFixed(6)), Number((lat - dLat).toFixed(6))],
        [Number((lon + dLon).toFixed(6)), Number((lat + dLat).toFixed(6))],
        [Number((lon - dLon).toFixed(6)), Number((lat + dLat).toFixed(6))],
        [Number((lon - dLon).toFixed(6)), Number((lat - dLat).toFixed(6))],
      ],
    ],
  };
}

function formatShortLocationName(displayName: string): string {
  const parts = displayName
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.slice(0, 2).join(", ") || displayName;
}

export default function BiomassMap({
  geometry,
  validation,
  analysisResult,
  recentLogs,
  onPolygonChange,
}: BiomassMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const leafletRef = useRef<typeof LType | null>(null);
  const drawControlRef = useRef<LType.Control.Draw | null>(null);
  const drawnItemsRef = useRef<LType.FeatureGroup | null>(null);
  const baseLayersRef = useRef<{ satellite?: LType.TileLayer; street?: LType.TileLayer }>({});
  const ndviLayerRef = useRef<LType.TileLayer | null>(null);
  const searchPinRef = useRef<LType.Marker | null>(null);
  const overpassLayerRef = useRef<LType.FeatureGroup | null>(null);
  const historyLayerRef = useRef<LType.LayerGroup | null>(null);
  const overpassAbortRef = useRef<AbortController | null>(null);

  const onPolygonChangeRef = useRef(onPolygonChange);
  const ignoreNextSyncRef = useRef(false);
  const isEditingRef = useRef(false);

  const [basemap, setBasemap] = useState<BasemapMode>("satellite");
  const [mapReady, setMapReady] = useState(false);

  // Location Search & GPS State
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [mapNotice, setMapNotice] = useState<string | null>(null);

  // Overpass Farmland Highlight Toggle
  const [highlightFarmland, setHighlightFarmland] = useState(false);
  const [loadingOverpass, setLoadingOverpass] = useState(false);
  const [overpassCount, setOverpassCount] = useState<number | null>(null);

  useEffect(() => {
    onPolygonChangeRef.current = onPolygonChange;
  }, [onPolygonChange]);

  const enableEditToolbarHandler = useCallback(() => {
    const drawControl = drawControlRef.current as unknown as {
      _toolbars?: {
        edit?: {
          _modes?: {
            edit?: {
              handler?: { enable: () => void; disable: () => void };
            };
          };
        };
      };
    } | null;
    drawControl?._toolbars?.edit?._modes?.edit?.handler?.enable();
  }, []);

  const disableEditToolbarHandler = useCallback(() => {
    const drawControl = drawControlRef.current as unknown as {
      _toolbars?: {
        edit?: {
          _modes?: {
            edit?: {
              handler?: { disable: () => void };
            };
          };
        };
      };
    } | null;
    drawControl?._toolbars?.edit?._modes?.edit?.handler?.disable();
  }, []);

  const spawnQuickBoxAtLocation = useCallback(
    (lat: number, lon: number, label: string) => {
      const L = leafletRef.current;
      const map = mapRef.current;
      const drawnItems = drawnItemsRef.current;
      if (!L || !map || !drawnItems) return;

      disableEditToolbarHandler();
      const boxGeo = create25HaBoxGeoJSON(lat, lon);

      drawnItems.clearLayers();
      const layer = L.geoJSON(boxGeo as GeoJSON.GeoJsonObject, {
        style: {
          color: "#166534",
          fillColor: "#16a34a",
          weight: 2.5,
          fillOpacity: 0.2,
        },
      });
      layer.eachLayer((inner) => {
        drawnItems.addLayer(inner);
      });

      if (searchPinRef.current) {
        searchPinRef.current.closePopup();
      }

      const bounds = drawnItems.getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [64, 64], maxZoom: 16 });
      }

      ignoreNextSyncRef.current = true;
      onPolygonChangeRef.current(boxGeo, "created", label);

      // Immediately activate Leaflet-Draw vertex edit mode so user can adjust corners
      setTimeout(() => {
        enableEditToolbarHandler();
      }, 60);
    },
    [disableEditToolbarHandler, enableEditToolbarHandler]
  );

  const placeSearchPin = useCallback(
    (lat: number, lon: number, fullLabel: string, shortLabel: string) => {
      const L = leafletRef.current;
      const map = mapRef.current;
      if (!L || !map) return;

      if (searchPinRef.current) {
        map.removeLayer(searchPinRef.current);
        searchPinRef.current = null;
      }

      const pinIcon = L.divIcon({
        className: "geobiomass-search-pin",
        html: `<div style="width:18px;height:18px;border-radius:9999px;background:#14532D;border:2px solid #FFFFFF;box-shadow:0 1px 3px rgba(15,23,42,0.45);display:flex;align-items:center;justify-content:center;"><div style="width:5px;height:5px;border-radius:9999px;background:#FFFFFF;"></div></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
        popupAnchor: [0, -10],
      });

      const marker = L.marker([lat, lon], { icon: pinIcon }).addTo(map);

      const container = document.createElement("div");
      container.className = "min-w-[205px] space-y-2 text-xs text-slate-900";

      const titleEl = document.createElement("div");
      titleEl.className = "font-bold text-slate-900 leading-snug";
      titleEl.textContent = shortLabel;

      const subEl = document.createElement("div");
      subEl.className = "font-mono text-[10px] text-slate-600";
      subEl.textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)} · WGS 84`;

      const descEl = document.createElement("div");
      descEl.className = "text-[11px] text-slate-600 line-clamp-2";
      descEl.textContent = fullLabel;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Buat Kotak Lahan (25 Ha)";
      btn.className =
        "w-full rounded border border-[#14532D] bg-[#14532D] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#166534] cursor-pointer";
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        spawnQuickBoxAtLocation(lat, lon, shortLabel);
      });

      container.appendChild(titleEl);
      container.appendChild(subEl);
      if (fullLabel !== shortLabel) {
        container.appendChild(descEl);
      }
      container.appendChild(btn);

      marker.bindPopup(container, { maxWidth: 260 });
      searchPinRef.current = marker;

      map.flyTo([lat, lon], 15, { duration: 0.75 });
      marker.openPopup();
    },
    [spawnQuickBoxAtLocation]
  );

  // Initialize Leaflet + Leaflet-Draw once on mount
  useEffect(() => {
    let isMounted = true;

    async function initMap() {
      if (!mapContainerRef.current || mapRef.current) return;

      const L = (await import("leaflet")).default;
      (window as unknown as { L: typeof L }).L = L;
      await import("leaflet-draw");

      // Patch leaflet-draw 1.0.4 strict-mode bug (undeclared `type` inside GeometryUtil.readableArea)
      const geometryUtil = (
        L as unknown as {
          GeometryUtil?: {
            readableArea?: (
              area: number,
              isMetric?: boolean | string | string[],
              precision?: Record<string, number>
            ) => string;
          };
        }
      ).GeometryUtil;
      if (geometryUtil) {
        geometryUtil.readableArea = (area: number, isMetric = true) => {
          if (isMetric) {
            if (area >= 10000) {
              return `${(area * 0.0001).toFixed(2)} ha`;
            }
            return `${Math.round(area)} m²`;
          }
          return `${(area * 0.000247105).toFixed(2)} ac`;
        };
      }

      if (!isMounted || !mapContainerRef.current) return;
      leafletRef.current = L;

      const map = L.map(mapContainerRef.current, {
        center: [-7.55, 111.95], // Jawa Timur
        zoom: 9,
        zoomControl: true,
      });

      const satelliteLayer = L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        {
          attribution: "Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics",
          maxZoom: 18,
        }
      );

      const streetLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      });

      satelliteLayer.addTo(map);
      baseLayersRef.current = { satellite: satelliteLayer, street: streetLayer };

      const overpassLayer = new L.FeatureGroup();
      map.addLayer(overpassLayer);
      overpassLayerRef.current = overpassLayer;

      const drawnItems = new L.FeatureGroup();
      map.addLayer(drawnItems);
      drawnItemsRef.current = drawnItems;

      const historyLayer = new L.LayerGroup();
      map.addLayer(historyLayer);
      historyLayerRef.current = historyLayer;

      // Keep allowIntersection: true so Turf.js kinks() catches self-intersecting polygons (TC-002)
      const drawControl = new L.Control.Draw({
        position: "topleft",
        draw: {
          polygon: {
            allowIntersection: true,
            showArea: true,
            shapeOptions: {
              color: "#166534",
              weight: 2.5,
              fillOpacity: 0.22,
            },
          },
          polyline: false,
          rectangle: {
            shapeOptions: {
              color: "#166534",
              weight: 2.5,
              fillOpacity: 0.22,
            },
          },
          circle: false,
          circlemarker: false,
          marker: false,
        },
        edit: {
          featureGroup: drawnItems,
          edit: {},
          remove: true,
        },
      });
      map.addControl(drawControl);
      drawControlRef.current = drawControl;

      const syncEditedPolygon = () => {
        const layers = drawnItems.getLayers();
        if (layers.length === 0) return;
        const extracted = extractGeoJSONPolygon(layers[0]);
        if (extracted) {
          ignoreNextSyncRef.current = true;
          onPolygonChangeRef.current(extracted, "edited");
        }
      };

      map.on(L.Draw.Event.CREATED, (event: unknown) => {
        const created = event as { layer: LType.Layer };
        drawnItems.clearLayers();
        drawnItems.addLayer(created.layer);
        const extracted = extractGeoJSONPolygon(created.layer);
        ignoreNextSyncRef.current = true;
        onPolygonChangeRef.current(extracted, "created");
      });

      map.on(L.Draw.Event.EDITSTART, () => {
        isEditingRef.current = true;
      });

      map.on(L.Draw.Event.EDITVERTEX, syncEditedPolygon);
      map.on(L.Draw.Event.EDITMOVE, syncEditedPolygon);

      map.on(L.Draw.Event.EDITSTOP, () => {
        isEditingRef.current = false;
      });

      map.on(L.Draw.Event.EDITED, () => {
        isEditingRef.current = false;
        const layers = drawnItems.getLayers();
        if (layers.length === 0) {
          onPolygonChangeRef.current(null, "cleared");
          return;
        }
        const extracted = extractGeoJSONPolygon(layers[0]);
        ignoreNextSyncRef.current = true;
        onPolygonChangeRef.current(extracted, "edited");
      });

      map.on(L.Draw.Event.DELETED, () => {
        if (drawnItems.getLayers().length === 0) {
          ignoreNextSyncRef.current = true;
          onPolygonChangeRef.current(null, "cleared");
        }
      });

      mapRef.current = map;
      setMapReady(true);
    }

    initMap();

    return () => {
      isMounted = false;
      overpassAbortRef.current?.abort();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Switch basemap
  useEffect(() => {
    const map = mapRef.current;
    const { satellite, street } = baseLayersRef.current;
    if (!map || !satellite || !street) return;

    if (basemap === "satellite") {
      if (map.hasLayer(street)) map.removeLayer(street);
      if (!map.hasLayer(satellite)) satellite.addTo(map);
    } else {
      if (map.hasLayer(satellite)) map.removeLayer(satellite);
      if (!map.hasLayer(street)) street.addTo(map);
    }
  }, [basemap, mapReady]);

  // Sync external polygon changes (e.g., preset clicks or clear button) & update style
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const drawnItems = drawnItemsRef.current;
    if (!L || !map || !drawnItems || !mapReady) return;

    const strokeColor =
      validation && !validation.valid
        ? "#dc2626"
        : analysisResult
          ? "#14532D"
          : "#166534";
    const fillColor =
      validation && !validation.valid
        ? "#fca5a5"
        : analysisResult
          ? "#22c55e"
          : "#16a34a";

    if (ignoreNextSyncRef.current) {
      ignoreNextSyncRef.current = false;
      if (!isEditingRef.current) {
        drawnItems.eachLayer((layer) => {
          if ("setStyle" in layer) {
            (layer as LType.Polygon).setStyle({
              color: strokeColor,
              fillColor,
              weight: 2.5,
              fillOpacity: analysisResult ? 0.3 : 0.2,
            });
          }
        });
      }
      return;
    }

    disableEditToolbarHandler();
    drawnItems.clearLayers();
    if (!geometry) return;

    const geoLayer = L.geoJSON(geometry as GeoJSON.GeoJsonObject, {
      style: {
        color: strokeColor,
        fillColor,
        weight: 2.5,
        fillOpacity: analysisResult ? 0.3 : 0.2,
      },
    });

    geoLayer.eachLayer((inner) => {
      drawnItems.addLayer(inner);
    });

    const bounds = drawnItems.getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
    }
  }, [geometry, validation, analysisResult, mapReady, disableEditToolbarHandler]);

  // Mount or clear live Sentinel-2 NDVI Tile Layer when returned by GEE
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map || !mapReady) return;

    if (ndviLayerRef.current) {
      map.removeLayer(ndviLayerRef.current);
      ndviLayerRef.current = null;
    }

    const tileUrl = analysisResult?.satellite.tile_url;
    if (tileUrl) {
      const layer = L.tileLayer(tileUrl, {
        opacity: 0.78,
        maxZoom: 18,
      });
      layer.addTo(map);
      ndviLayerRef.current = layer;
    }
  }, [analysisResult, mapReady]);

  // Render circleMarker pins for recently analyzed lands
  useEffect(() => {
    const L = leafletRef.current;
    const historyLayer = historyLayerRef.current;
    if (!L || !historyLayer || !mapReady) return;

    historyLayer.clearLayers();

    for (const log of recentLogs) {
      const coords = log.geojson_geometry?.coordinates;
      if (!coords || !coords[0] || coords[0].length < 4) continue;

      try {
        const center = centroid(turfPolygon(coords)).geometry.coordinates;
        const lat = center[1];
        const lon = center[0];
        const label = log.region_name || "Area Analisis Kustom";
        const areaText = log.area_ha.toLocaleString("id-ID", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
        const offsetText = log.carbon_offset_tco2e.toLocaleString("id-ID", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        });

        const marker = L.circleMarker([lat, lon], {
          radius: 5.5,
          color: "#14532D",
          weight: 2,
          fillColor: "#FFFFFF",
          fillOpacity: 1,
        });

        marker.bindTooltip(`${label} · ${areaText} ha (${offsetText} tCO2e)`, {
          direction: "top",
          offset: [0, -6],
        });

        marker.addTo(historyLayer);
      } catch {
        // Skip malformed historical geometry silently
      }
    }
  }, [recentLogs, mapReady]);

  // Fetch agricultural landuse polygons from Overpass API when toggle is ON
  const fetchOverpassLanduse = useCallback(async () => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const overpassLayer = overpassLayerRef.current;
    const drawnItems = drawnItemsRef.current;
    if (!L || !map || !overpassLayer || !drawnItems) return;

    overpassAbortRef.current?.abort();
    const zoom = map.getZoom();
    if (zoom < 12) {
      overpassLayer.clearLayers();
      setOverpassCount(0);
      setMapNotice(
        "Perbesar peta (zoom ≥ 12) atau cari desa/kecamatan agar sorotan petak sawah/kebun dapat dimuat."
      );
      return;
    }

    const bounds = map.getBounds();
    const s = bounds.getSouth().toFixed(5);
    const w = bounds.getWest().toFixed(5);
    const n = bounds.getNorth().toFixed(5);
    const e = bounds.getEast().toFixed(5);

    const query = `[out:json][timeout:20];(way["landuse"~"^(farmland|orchard|plant_nursery)$"](${s},${w},${n},${e}););out geom;`;
    const controller = new AbortController();
    overpassAbortRef.current = controller;

    setLoadingOverpass(true);
    setMapNotice(null);

    try {
      const response = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as { elements?: OverpassElement[] };
      if (controller.signal.aborted) return;

      overpassLayer.clearLayers();
      let rendered = 0;

      for (const el of data.elements ?? []) {
        if (!el.geometry || el.geometry.length < 3) continue;

        const ring = el.geometry.map((pt) => [pt.lon, pt.lat] as [number, number]);
        const first = ring[0];
        const last = ring[ring.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) {
          ring.push([first[0], first[1]]);
        }
        if (ring.length < 4) continue;

        const landuse = el.tags?.landuse || "farmland";
        const isOrchard = landuse === "orchard" || landuse === "plant_nursery";
        const strokeHex = isOrchard ? "#D97706" : "#15803D";
        const labelPrefix =
          landuse === "orchard"
            ? "Kebun / Perkebunan"
            : landuse === "plant_nursery"
              ? "Pembibitan Tanaman"
              : "Lahan Pertanian / Sawah";
        const parcelLabel = el.tags?.name ? `${el.tags.name} (${labelPrefix})` : labelPrefix;

        const polyGeo: GeoJSONPolygon = {
          type: "Polygon",
          coordinates: [ring],
        };

        const latLngs = ring.map(([lon, lat]) => [lat, lon] as [number, number]);
        const poly = L.polygon(latLngs, {
          color: strokeHex,
          weight: 1.5,
          dashArray: "4 4",
          fillColor: strokeHex,
          fillOpacity: 0.12,
        });

        poly.bindTooltip(`Klik untuk pilih: ${parcelLabel}`, { sticky: true });
        poly.on("mouseover", () => {
          poly.setStyle({ weight: 2.2, fillOpacity: 0.24 });
        });
        poly.on("mouseout", () => {
          poly.setStyle({ weight: 1.5, fillOpacity: 0.12 });
        });
        poly.on("click", (evt) => {
          L.DomEvent.stopPropagation(evt);
          disableEditToolbarHandler();
          drawnItems.clearLayers();
          const activeLayer = L.geoJSON(polyGeo as GeoJSON.GeoJsonObject, {
            style: {
              color: "#166534",
              fillColor: "#16a34a",
              weight: 2.5,
              fillOpacity: 0.22,
            },
          });
          activeLayer.eachLayer((inner) => {
            drawnItems.addLayer(inner);
          });
          ignoreNextSyncRef.current = true;
          onPolygonChangeRef.current(polyGeo, "created", parcelLabel);
        });

        poly.addTo(overpassLayer);
        rendered += 1;
      }

      setOverpassCount(rendered);
      if (rendered === 0) {
        setMapNotice("Tidak ditemukan poligon landuse pertanian OSM di area tampilan ini.");
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
      setMapNotice("Gagal memuat layer Overpass API. Coba perbesar peta atau ulangi lagi.");
    } finally {
      if (!controller.signal.aborted) {
        setLoadingOverpass(false);
      }
    }
  }, [disableEditToolbarHandler]);

  useEffect(() => {
    const map = mapRef.current;
    const overpassLayer = overpassLayerRef.current;
    if (!map || !overpassLayer || !mapReady) return;

    if (!highlightFarmland) {
      overpassAbortRef.current?.abort();
      overpassLayer.clearLayers();
      setOverpassCount(null);
      setLoadingOverpass(false);
      return;
    }

    fetchOverpassLanduse();

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const onMoveEnd = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchOverpassLanduse();
      }, 450);
    };

    map.on("moveend", onMoveEnd);
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      map.off("moveend", onMoveEnd);
    };
  }, [highlightFarmland, mapReady, fetchOverpassLanduse]);

  const handleNominatimSearch = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) return;

    setSearching(true);
    setMapNotice(null);
    setShowDropdown(true);

    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=id&limit=5&q=${encodeURIComponent(
        trimmed
      )}`;
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items = (await res.json()) as NominatimResult[];
      setSearchResults(items);
      if (items.length === 0) {
        setMapNotice(`Lokasi "${trimmed}" tidak ditemukan di wilayah Indonesia.`);
      }
    } catch {
      setSearchResults([]);
      setMapNotice("Gagal menghubungi layanan pencarian lokasi Nominatim.");
    } finally {
      setSearching(false);
    }
  };

  const handleSelectSearchResult = (item: NominatimResult) => {
    const lat = Number.parseFloat(item.lat);
    const lon = Number.parseFloat(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

    const shortLabel = formatShortLocationName(item.display_name);
    setSearchQuery(shortLabel);
    setShowDropdown(false);
    setMapNotice(null);
    placeSearchPin(lat, lon, item.display_name, shortLabel);
  };

  const handleLocateGps = () => {
    if (!navigator.geolocation) {
      setMapNotice("Browser ini tidak mendukung fitur geolokasi GPS.");
      return;
    }

    setLocatingGps(true);
    setMapNotice(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const { latitude, longitude } = pos.coords;
        placeSearchPin(latitude, longitude, "Posisi GPS Perangkat Saat Ini", "Lokasi Saya (GPS)");
      },
      () => {
        setLocatingGps(false);
        setMapNotice("Akses GPS ditolak atau koordinat perangkat tidak tersedia.");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleClearPolygon = () => {
    disableEditToolbarHandler();
    drawnItemsRef.current?.clearLayers();
    onPolygonChange(null, "cleared");
  };

  return (
    <div className="relative h-full min-h-[380px] w-full overflow-hidden bg-slate-200 lg:min-h-0">
      <div ref={mapContainerRef} className="h-full min-h-[380px] w-full lg:min-h-0" />

      {/* Top GIS Toolbar Overlay (Location Search + GPS + Overpass + Basemap) */}
      <div className="pointer-events-none absolute left-14 right-3 top-3 z-[400] flex flex-wrap items-start justify-between gap-2">
        {/* Left: Nominatim Location Search & GPS Button */}
        <div className="pointer-events-auto relative w-full max-w-[330px]">
          <form
            onSubmit={handleNominatimSearch}
            className="flex items-center overflow-hidden rounded-md border border-slate-300 bg-white"
          >
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => {
                if (searchResults.length > 0) setShowDropdown(true);
              }}
              placeholder="Cari desa / kecamatan..."
              aria-label="Cari lokasi desa atau kecamatan"
              className="min-w-0 flex-1 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSearchResults([]);
                  setShowDropdown(false);
                }}
                aria-label="Bersihkan pencarian"
                className="px-1.5 text-slate-500 hover:text-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="submit"
              disabled={searching}
              aria-label="Cari lokasi"
              className="flex items-center justify-center border-l border-slate-200 bg-white px-2.5 py-1.5 text-slate-700 hover:bg-slate-100"
            >
              {searching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#14532D]" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={handleLocateGps}
              disabled={locatingGps}
              title="Lokasi Saya (GPS)"
              aria-label="Lokasi Saya"
              className="flex items-center gap-1 border-l border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {locatingGps ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#14532D]" />
              ) : (
                <LocateFixed className="h-3.5 w-3.5 text-[#14532D]" />
              )}
              <span className="hidden sm:inline">Lokasi Saya</span>
            </button>
          </form>

          {/* Search Dropdown */}
          {showDropdown && searchResults.length > 0 && (
            <div className="mt-1 max-h-56 overflow-y-auto rounded-md border border-slate-300 bg-white divide-y divide-slate-200">
              {searchResults.map((item) => (
                <button
                  key={item.place_id}
                  type="button"
                  onClick={() => handleSelectSearchResult(item)}
                  className="block w-full px-3 py-2 text-left hover:bg-slate-50"
                >
                  <div className="truncate text-xs font-semibold text-slate-900">
                    {formatShortLocationName(item.display_name)}
                  </div>
                  <div className="truncate text-[10px] text-slate-600">{item.display_name}</div>
                </button>
              ))}
            </div>
          )}

          {/* Inline GIS Notice (zoom hint, Overpass error, GPS warning) */}
          {mapNotice && (
            <div className="mt-1 flex items-start justify-between gap-2 rounded-md border border-slate-300 border-l-2 border-l-amber-500 bg-white px-2.5 py-1.5 text-[11px] text-slate-800">
              <span>{mapNotice}</span>
              <button
                type="button"
                onClick={() => setMapNotice(null)}
                className="shrink-0 text-slate-500 hover:text-slate-800"
                aria-label="Tutup pemberitahuan"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Overpass Highlight Toggle + Basemap Switcher + Reset */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setHighlightFarmland((prev) => !prev)}
            aria-pressed={highlightFarmland}
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              highlightFarmland
                ? "border-[#14532D] bg-[#14532D] text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            }`}
            title="Sorot poligon sawah, kebun, dan lahan pertanian dari OpenStreetMap"
          >
            {loadingOverpass ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Scan className="h-3.5 w-3.5" />
            )}
            <span>Sorot Sawah/Kebun</span>
            {highlightFarmland && overpassCount !== null && !loadingOverpass && (
              <span className="rounded bg-white/20 px-1 font-mono text-[10px] tabular-nums">
                {overpassCount}
              </span>
            )}
          </button>

          <div className="flex overflow-hidden rounded-md border border-slate-300 bg-white">
            <button
              type="button"
              onClick={() => setBasemap("satellite")}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition-colors ${
                basemap === "satellite"
                  ? "bg-[#14532D] text-white"
                  : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Satelit
            </button>
            <button
              type="button"
              onClick={() => setBasemap("street")}
              className={`border-l border-slate-200 px-3 py-1.5 text-xs font-semibold transition-colors ${
                basemap === "street"
                  ? "bg-[#14532D] text-white"
                  : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              Peta Jalan
            </button>
          </div>

          {geometry && (
            <button
              type="button"
              onClick={handleClearPolygon}
              className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-rose-700"
              title="Hapus poligon aktif"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Bottom-left live Turf.js spatial status badge */}
      <div className="pointer-events-none absolute bottom-7 left-3 z-[400] max-w-md">
        {!geometry ? (
          <div className="pointer-events-auto rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700">
            Cari desa/kecamatan, aktifkan <strong className="text-slate-900">Sorot Sawah/Kebun</strong>, atau gambar poligon di peta.
          </div>
        ) : validation?.valid ? (
          <div className="pointer-events-auto flex items-center gap-2 rounded-md border border-slate-300 border-l-2 border-l-[#166534] bg-white px-3 py-2 text-xs text-slate-800">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#166534]" />
            <div className="flex flex-wrap items-center gap-x-1.5">
              <span className="font-semibold text-slate-900">Geometri Valid:</span>
              <span className="font-mono font-semibold tabular-nums text-[#14532D]">
                {validation.areaHa.toLocaleString("id-ID", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{" "}
                ha
              </span>
              <span className="text-slate-600">&middot;</span>
              <span className="font-mono tabular-nums text-slate-700">
                {validation.vertexCount} simpul
              </span>
            </div>
          </div>
        ) : (
          <div className="pointer-events-auto flex items-start gap-2 rounded-md border border-slate-300 border-l-2 border-l-rose-600 bg-white px-3 py-2 text-xs text-rose-800">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{validation?.errorMessage || "Geometri poligon tidak valid."}</span>
          </div>
        )}
      </div>

      {/* Bottom-right Map Legends (Overpass Landuse + NDVI, raised to bottom-7) */}
      {(highlightFarmland || analysisResult) && (
        <div className="absolute bottom-7 right-3 z-[400] flex flex-col items-end gap-1.5">
          {highlightFarmland && (
            <div className="flex items-center gap-3 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[10px] font-medium text-slate-700">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-3.5 border border-dashed border-[#15803D] bg-[#15803D]/15" />
                Sawah / Pertanian
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-3.5 border border-dashed border-[#D97706] bg-[#D97706]/15" />
                Kebun / Pembibitan
              </span>
            </div>
          )}

          {analysisResult && (
            <div className="min-w-[220px] rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-[11px]">
              <div className="mb-1.5 flex items-center justify-between gap-4 font-semibold text-slate-900">
                <span>Indeks Vegetasi NDVI</span>
                <span className="font-mono tabular-nums text-[#14532D]">
                  {analysisResult.spectral_indices.ndvi_mean.toFixed(4)}
                </span>
              </div>
              <div className="h-2 w-full rounded-sm bg-gradient-to-r from-[#d73027] via-[#fee08b] to-[#1a9850]" />
              <div className="mt-1.5 flex items-center justify-between gap-6 font-mono text-[10px] tabular-nums text-slate-700">
                <span>0.0 (Terbuka)</span>
                <span>0.85+ (Padat)</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
