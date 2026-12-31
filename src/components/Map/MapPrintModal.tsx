import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X, Layers, MapPin, GraduationCap, Route, Lightbulb, Tag, Download, Loader2, Eye, ArrowLeft, SlidersHorizontal, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { ProjectData } from '../../types';

type PaperSize = 'A4' | 'A3' | 'F4';
type DpiOption = 150 | 300 | 600;
type ExportFormat = 'PDF' | 'PNG' | 'JPG';
type BasemapOption = 'none' | 'streets' | 'terrain' | 'satellite' | 'google_streets' | 'google_hybrid';

const BASEMAP_OPTIONS: Record<BasemapOption, { label: string; url?: (z: number, x: number, y: number) => string }> = {
    none: { label: 'Polos Kartografi (Vektor)' },
    streets: { label: 'Peta Jalan (OSM)', url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png` },
    terrain: { label: 'Topografi (Esri)', url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}` },
    satellite: { label: 'Satelit (Esri)', url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}` },
    google_streets: { label: 'Google Maps', url: (z, x, y) => `https://mt1.google.com/vt/lyrs=m&x=${x}&y=${y}&z=${z}` },
    google_hybrid: { label: 'Google Hybrid', url: (z, x, y) => `https://mt1.google.com/vt/lyrs=y&x=${x}&y=${y}&z=${z}` }
};

const lonToMercX = (lon: number) => (lon + 180) / 360;
const latToMercY = (lat: number) => {
    const rad = (lat * Math.PI) / 180;
    return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
};

const PAPER_DIMS_MM: Record<PaperSize, { w: number; h: number; cssSize: string; label: string }> = {
    A4: { w: 297, h: 210, cssSize: 'A4 landscape', label: 'A4 (297×210 mm)' },
    A3: { w: 420, h: 297, cssSize: 'A3 landscape', label: 'A3 (420×297 mm)' },
    F4: { w: 330, h: 215, cssSize: '330mm 215mm', label: 'F4 / Folio (330×215 mm)' }
};

interface MapPrintModalProps {
    batasDesaData: any;
    projects: ProjectData[];
    vizMode: 'default' | 'stunting' | 'poverty' | 'priority' | 'kepadatan' | 'budget';
    selectedVersion: string;
    filterYear: string;
    onClose: () => void;
}

const KECAMATAN_COLORS: Record<string, string> = {
    BATULAYAR: '#d9e021',
    GERUNG: '#8dc63f',
    GUNUNGSARI: '#a6ce39',
    KEDIRI: '#f49ac1',
    KURIPAN: '#39b54a',
    LABUAPI: '#b83b8e',
    LEMBAR: '#f7941d',
    LINGSAR: '#00a99d',
    NARMADA: '#c69c6d',
    SEKOTONG: '#f5989d'
};

const norm = (s: string) =>
    (s || '')
        .toLowerCase()
        .replace(/^(desa|kelurahan|kel\.)\s+/i, '')
        .replace(/\s+/g, ' ')
        .trim();

const normKec = (s: string) => {
    const v = norm(s);
    if (v === 'batu layar') return 'BATULAYAR';
    if (v === 'gunung sari') return 'GUNUNGSARI';
    return (s || '').trim().toUpperCase();
};

const getRingsFromGeom = (geom: any): number[][][] => {
    if (!geom) return [];
    if (geom.type === 'Polygon') return [geom.coordinates[0]];
    if (geom.type === 'MultiPolygon') return geom.coordinates.map((p: any) => p[0]);
    return [];
};

const getFeatureCentroid = (geom: any): [number, number] | null => {
    const rings = getRingsFromGeom(geom);
    if (!rings.length || !rings[0].length) return null;
    let sx = 0;
    let sy = 0;
    let n = 0;
    rings[0].forEach(([x, y]) => {
        sx += x;
        sy += y;
        n++;
    });
    return n ? [sx / n, sy / n] : null;
};

const MapPrintModal: React.FC<MapPrintModalProps> = ({
    batasDesaData,
    projects,
    vizMode,
    selectedVersion,
    filterYear,
    onClose
}) => {
    const [step, setStep] = useState<'setup' | 'preview'>('setup');
    const [selectedKec, setSelectedKec] = useState<string>('ALL');
    const [selectedDesa, setSelectedDesa] = useState<string>('ALL');
    const [customTitle, setCustomTitle] = useState<string>('');
    const [paperSize, setPaperSize] = useState<PaperSize>('A4');
    const [dpi, setDpi] = useState<DpiOption>(300);
    const [exportFormat, setExportFormat] = useState<ExportFormat>('PDF');
    const [basemap, setBasemap] = useState<BasemapOption>('none');
    const [printVizMode, setPrintVizMode] = useState<MapPrintModalProps['vizMode']>(vizMode);
    const [zoomFactor, setZoomFactor] = useState<number>(1);
    const [panOffset, setPanOffset] = useState<{ lon: number; lat: number }>({ lon: 0, lat: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const dragStartRef = useRef<{ x: number; y: number; panLon: number; panLat: number } | null>(null);
    const [isExporting, setIsExporting] = useState(false);

    useEffect(() => {
        setZoomFactor(1);
        setPanOffset({ lon: 0, lat: 0 });
    }, [selectedKec, selectedDesa]);

    const mainSvgRef = useRef<SVGSVGElement>(null);
    const insetSvgRef = useRef<SVGSVGElement>(null);

    // Additional overlay layer toggles
    const [showBatas, setShowBatas] = useState(true);
    const [showBatasKec, setShowBatasKec] = useState(true);
    const [showJalan, setShowJalan] = useState(true);
    const [showTkn, setShowTkn] = useState(false);
    const [showSdn, setShowSdn] = useState(false);
    const [showSmpn, setShowSmpn] = useState(false);
    const [showPju, setShowPju] = useState(false);
    const [showTitikBatas, setShowTitikBatas] = useState(false);
    const [showVillageDots, setShowVillageDots] = useState(true);
    const [showLabels, setShowLabels] = useState(true);

    // Loaded GeoJSON layers
    const [neighborsData, setNeighborsData] = useState<any[]>([]);
    const [batasKecData, setBatasKecData] = useState<any[]>([]);
    const [jalanData, setJalanData] = useState<any[]>([]);
    const [tknData, setTknData] = useState<any[]>([]);
    const [sdnData, setSdnData] = useState<any[]>([]);
    const [smpnData, setSmpnData] = useState<any[]>([]);
    const [pjuData, setPjuData] = useState<any[]>([]);
    const [titikBatasData, setTitikBatasData] = useState<any[]>([]);

    useEffect(() => {
        document.body.classList.add('printing-map');
        return () => {
            document.body.classList.remove('printing-map');
        };
    }, []);

    // Dynamic @page size for PDF/Print
    useEffect(() => {
        const styleEl = document.createElement('style');
        styleEl.id = 'dynamic-print-page-size';
        styleEl.textContent = `@media print { @page { size: ${PAPER_DIMS_MM[paperSize].cssSize}; margin: 5mm; } }`;
        document.head.appendChild(styleEl);
        return () => {
            styleEl.remove();
        };
    }, [paperSize]);

    useEffect(() => {
        Promise.all([
            fetch('/lombok_neighbors.json').then(r => r.json()).catch(() => ({ features: [] })),
            fetch('/jaringan_jalan_lobar.geojson').then(r => r.json()).catch(() => ({ features: [] })),
            fetch('/sarpras_pendidikan_tkn.geojson').then(r => r.json()).catch(() => ({ features: [] })),
            fetch('/sarpras_pendidikan_sdn.geojson').then(r => r.json()).catch(() => ({ features: [] })),
            fetch('/sarpras_pendidikan_smpn.geojson').then(r => r.json()).catch(() => ({ features: [] })),
            fetch('/pju_senggigi_inti.geojson').then(r => r.json()).catch(() => ({ features: [] })),
            fetch('/titik_batas_adm.geojson').then(r => r.json()).catch(() => ({ features: [] })),
            fetch('/batas_kecamatan.geojson').then(r => r.json()).catch(() => ({ features: [] }))
        ]).then(([neighbors, jalan, tkn, sdn, smpn, pju, titikBatas, batasKec]) => {
            setNeighborsData(neighbors.features || []);
            setJalanData(jalan.features || []);
            setTknData(tkn.features || []);
            setSdnData(sdn.features || []);
            setSmpnData(smpn.features || []);
            setPjuData(pju.features || []);
            setTitikBatasData(titikBatas.features || []);
            setBatasKecData(batasKec.features || []);
        });
    }, []);

    const allFeatures: any[] = useMemo(() => batasDesaData?.features || [], [batasDesaData]);

    const kecamatanList = useMemo(() => {
        const set = new Set<string>();
        allFeatures.forEach(f => {
            if (f.properties?.KECAMATAN) set.add(normKec(f.properties.KECAMATAN));
        });
        return ['ALL', ...Array.from(set).sort()];
    }, [allFeatures]);

    const desaList = useMemo(() => {
        const list = allFeatures
            .filter(f => selectedKec === 'ALL' || normKec(f.properties?.KECAMATAN || '') === selectedKec)
            .map(f => String(f.properties?.DESA || '').trim())
            .filter(Boolean);
        return ['ALL', ...Array.from(new Set(list)).sort()];
    }, [allFeatures, selectedKec]);

    const focusedFeatures = useMemo(() => {
        return allFeatures.filter(f => {
            const k = normKec(f.properties?.KECAMATAN || '');
            const d = String(f.properties?.DESA || '').trim();
            if (selectedKec !== 'ALL' && k !== selectedKec) return false;
            if (selectedDesa !== 'ALL' && d.toUpperCase() !== selectedDesa.toUpperCase()) return false;
            return true;
        });
    }, [allFeatures, selectedKec, selectedDesa]);

    // Calculate bounding box of focusedFeatures (incorporating interactive zoomFactor & panOffset)
    const baseBbox = useMemo(() => {
        const target = focusedFeatures.length > 0 ? focusedFeatures : allFeatures;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        target.forEach(f => {
            getRingsFromGeom(f.geometry).forEach(ring => {
                ring.forEach(([x, y]) => {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                });
            });
        });
        if (!Number.isFinite(minX)) {
            return { minX: 115.84, maxX: 116.32, minY: -8.90, maxY: -8.46 };
        }
        const padX = Math.max((maxX - minX) * 0.08, 0.008);
        const padY = Math.max((maxY - minY) * 0.08, 0.008);
        return {
            minX: minX - padX,
            maxX: maxX + padX,
            minY: minY - padY,
            maxY: maxY + padY
        };
    }, [focusedFeatures, allFeatures]);

    const bbox = useMemo(() => {
        const cx = (baseBbox.minX + baseBbox.maxX) / 2 + panOffset.lon;
        const cy = (baseBbox.minY + baseBbox.maxY) / 2 + panOffset.lat;
        const halfW = ((baseBbox.maxX - baseBbox.minX) / 2) / zoomFactor;
        const halfH = ((baseBbox.maxY - baseBbox.minY) / 2) / zoomFactor;
        return {
            minX: cx - halfW,
            maxX: cx + halfW,
            minY: cy - halfH,
            maxY: cy + halfH
        };
    }, [baseBbox, zoomFactor, panOffset]);

    // Inset features & bbox:
    // - Jika cetak 1 Desa -> Inset menampilkan Kecamatan dari desa tersebut
    // - Jika cetak 1 Kecamatan atau Kabupaten -> Inset menampilkan Kabupaten Lombok Barat
    const activeKecForDesa = useMemo(() => {
        if (selectedDesa === 'ALL') return selectedKec;
        if (selectedKec !== 'ALL') return selectedKec;
        const found = allFeatures.find(f => String(f.properties?.DESA || '').trim().toUpperCase() === selectedDesa.toUpperCase());
        return found ? normKec(found.properties?.KECAMATAN || '') : 'ALL';
    }, [allFeatures, selectedKec, selectedDesa]);

    const insetFeatures = useMemo(() => {
        if (selectedDesa !== 'ALL' && activeKecForDesa !== 'ALL') {
            return allFeatures.filter(f => normKec(f.properties?.KECAMATAN || '') === activeKecForDesa);
        }
        return allFeatures;
    }, [allFeatures, selectedDesa, activeKecForDesa]);

    const insetBbox = useMemo(() => {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        insetFeatures.forEach(f => {
            getRingsFromGeom(f.geometry).forEach(ring => {
                ring.forEach(([x, y]) => {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                });
            });
        });
        if (!Number.isFinite(minX)) return { minX: 115.84, maxX: 116.32, minY: -8.90, maxY: -8.46 };
        const padX = Math.max((maxX - minX) * 0.08, 0.008);
        const padY = Math.max((maxY - minY) * 0.08, 0.008);
        return { minX: minX - padX, maxX: maxX + padX, minY: minY - padY, maxY: maxY + padY };
    }, [insetFeatures]);

    // SVG Viewport dimensions (landscape map canvas)
    const SVG_W = 860;
    const SVG_H = 580;

    const project = useMemo(() => {
        const mx1 = lonToMercX(bbox.minX);
        const mx2 = lonToMercX(bbox.maxX);
        const my1 = latToMercY(bbox.maxY); // north (smaller mercY)
        const my2 = latToMercY(bbox.minY); // south (larger mercY)
        const spanX = mx2 - mx1;
        const spanY = my2 - my1;
        const scale = Math.min((SVG_W - 24) / spanX, (SVG_H - 24) / spanY);
        const offsetX = (SVG_W - spanX * scale) / 2;
        const offsetY = (SVG_H - spanY * scale) / 2;
        return (lon: number, lat: number): [number, number] => [
            offsetX + (lonToMercX(lon) - mx1) * scale,
            offsetY + (latToMercY(lat) - my1) * scale
        ];
    }, [bbox]);

    // Compute aligned Web Mercator tiles for the chosen basemap
    const basemapTiles = useMemo(() => {
        const cfg = BASEMAP_OPTIONS[basemap];
        if (!cfg.url) return [];
        const mx1 = lonToMercX(bbox.minX);
        const mx2 = lonToMercX(bbox.maxX);
        const my1 = latToMercY(bbox.maxY);
        const my2 = latToMercY(bbox.minY);
        const spanX = mx2 - mx1;
        const spanY = my2 - my1;
        const scale = Math.min((SVG_W - 24) / spanX, (SVG_H - 24) / spanY);
        const offsetX = (SVG_W - spanX * scale) / 2;
        const offsetY = (SVG_H - spanY * scale) / 2;

        // Pick zoom level so tiles are sharp (~256px each)
        const rawZ = Math.round(Math.log2(scale / 256));
        const z = Math.max(10, Math.min(16, rawZ));
        const n = 2 ** z;
        const tileSizePx = scale / n;

        // Cover entire SVG canvas (0..SVG_W, 0..SVG_H)
        const canvasMinMx = mx1 - offsetX / scale;
        const canvasMaxMx = mx1 + (SVG_W - offsetX) / scale;
        const canvasMinMy = my1 - offsetY / scale;
        const canvasMaxMy = my1 + (SVG_H - offsetY) / scale;

        const xStart = Math.max(0, Math.floor(canvasMinMx * n));
        const xEnd = Math.min(n - 1, Math.floor(canvasMaxMx * n));
        const yStart = Math.max(0, Math.floor(canvasMinMy * n));
        const yEnd = Math.min(n - 1, Math.floor(canvasMaxMy * n));

        const tiles: Array<{ key: string; url: string; x: number; y: number; size: number }> = [];
        for (let tx = xStart; tx <= xEnd; tx++) {
            for (let ty = yStart; ty <= yEnd; ty++) {
                const px = offsetX + (tx / n - mx1) * scale;
                const py = offsetY + (ty / n - my1) * scale;
                tiles.push({
                    key: `${basemap}-${z}-${tx}-${ty}`,
                    url: cfg.url!(z, tx, ty),
                    x: px,
                    y: py,
                    size: tileSizePx + 0.6 // slight overlap to avoid hairline seams
                });
            }
        }
        return tiles;
    }, [basemap, bbox]);

    const geomToPath = (geom: any, projFn: (lon: number, lat: number) => [number, number]) => {
        if (!geom) return '';
        const ringToStr = (ring: number[][]) =>
            ring.map(([x, y], idx) => {
                const [px, py] = projFn(x, y);
                return `${idx === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
            }).join(' ') + ' Z';

        if (geom.type === 'Polygon') {
            return geom.coordinates.map(ringToStr).join(' ');
        }
        if (geom.type === 'MultiPolygon') {
            return geom.coordinates.map((poly: any) => poly.map(ringToStr).join(' ')).join(' ');
        }
        return '';
    };

    const lineToPath = (geom: any) => {
        if (!geom) return '';
        const partStr = (coords: number[][]) =>
            coords.map(([x, y], idx) => {
                const [px, py] = project(x, y);
                return `${idx === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
            }).join(' ');
        if (geom.type === 'LineString') return partStr(geom.coordinates);
        if (geom.type === 'MultiLineString') return geom.coordinates.map(partStr).join(' ');
        return '';
    };

    // Thematic color per village
    const getPolygonFill = (feature: any) => {
        const desaStr = norm(feature.properties?.DESA || '');
        const kecStr = normKec(feature.properties?.KECAMATAN || '');
        const isTargetDesa = selectedDesa !== 'ALL' && String(feature.properties?.DESA || '').trim().toUpperCase() === selectedDesa.toUpperCase();
        const isFocused =
            (selectedKec === 'ALL' || kecStr === selectedKec) &&
            (selectedDesa === 'ALL' || isTargetDesa);

        if (!isFocused) return '#f1f5f9';

        if (printVizMode === 'default') {
            if (isTargetDesa) return '#a3e635'; // Hijau stabilo terang untuk desa fokus
            if (feature.properties?.STATUS_DESA === 'Desa Persiapan') return '#e879f9'; // Warna berbeda (magenta) untuk 11 Desa Persiapan
            return KECAMATAN_COLORS[kecStr] || '#cbd5e1';
        }

        const villageProjects = projects.filter(p => norm(p.desaKelurahan || '') === desaStr);
        if (printVizMode === 'budget') {
            const amount = villageProjects.reduce((s, p) => s + (p.paguAnggaran || 0), 0);
            if (amount >= 10000000000) return '#15803d';
            if (amount >= 5000000000) return '#22c55e';
            if (amount >= 2000000000) return '#84cc16';
            if (amount >= 1000000000) return '#eab308';
            if (amount > 0) return '#f97316';
            return '#cbd5e1';
        }
        if (printVizMode === 'stunting') {
            const count = villageProjects[0]?.jumlahBalitaStunting || 0;
            if (count >= 100) return '#7f1d1d';
            if (count >= 50) return '#ef4444';
            if (count >= 25) return '#f97316';
            if (count >= 10) return '#facc15';
            if (count > 0) return '#4ade80';
            return '#cbd5e1';
        }
        if (printVizMode === 'poverty') {
            const count = villageProjects[0]?.jumlahAngkaKemiskinan || 0;
            if (count >= 500) return '#ea580c';
            if (count >= 250) return '#f97316';
            if (count >= 100) return '#f59e0b';
            if (count >= 50) return '#38bdf8';
            if (count > 0) return '#2563eb';
            return '#cbd5e1';
        }
        if (printVizMode === 'kepadatan') {
            const count = Number(villageProjects[0]?.kepadatanPenduduk || 0);
            if (count >= 4500) return '#134e4a';
            if (count >= 3000) return '#0d9488';
            if (count >= 1500) return '#2dd4bf';
            if (count >= 500) return '#a7f3d0';
            return '#e2e8f0';
        }
        if (printVizMode === 'priority') {
            const stunting = villageProjects[0]?.jumlahBalitaStunting || 0;
            const poverty = villageProjects[0]?.jumlahAngkaKemiskinan || 0;
            let score = 0;
            if (stunting >= 50) score += 3;
            else if (stunting >= 30) score += 2;
            else if (stunting >= 15) score += 1;
            if (poverty >= 500) score += 3;
            else if (poverty >= 250) score += 2;
            else if (poverty >= 100) score += 1;
            if (score >= 5) return '#7f1d1d';
            if (score >= 3) return '#ea580c';
            if (score >= 1) return '#f59e0b';
            return '#f1f5f9';
        }
        return '#cbd5e1';
    };

    // Dynamic Luas Wilayah summary for selected Kabupaten / Kecamatan / Desa
    const dynamicLuasSummary = useMemo(() => {
        const desaMap = new Map<string, number>();
        projects.forEach(p => {
            if (!p.desaKelurahan || /persiapan/i.test(p.desaKelurahan)) return;
            const k = normKec(p.kecamatan || '');
            const d = p.desaKelurahan.trim();
            if (selectedKec !== 'ALL' && k !== selectedKec) return;
            if (selectedDesa !== 'ALL' && d.toUpperCase() !== selectedDesa.toUpperCase()) return;
            const key = `${k}|${d.toUpperCase()}`;
            const val = Number(p.luasWilayah || 0);
            if (!desaMap.has(key) || val > (desaMap.get(key) || 0)) {
                desaMap.set(key, val);
            }
        });

        const totalKm2 = Array.from(desaMap.values()).reduce((s, v) => s + v, 0);
        const count = desaMap.size;
        const formatted = totalKm2.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

        if (selectedDesa !== 'ALL') {
            return { label: `Luas Desa ${selectedDesa}`, value: `${formatted} km²` };
        }
        if (selectedKec !== 'ALL') {
            return { label: `Luas Kec. ${selectedKec} (${count} Wil.)`, value: `${formatted} km²` };
        }
        return { label: `Luas Kab. Lobar (${count} Wil.)`, value: `${formatted} km²` };
    }, [projects, selectedKec, selectedDesa]);

    // Dynamic Legend Items (adapts to Kabupaten / Kecamatan / Desa level, printVizMode, and active layers)
    const dynamicLegend = useMemo(() => {
        const pointAndLineItems: Array<{ color: string; stroke?: string; label: string; kind: 'circle' | 'line' | 'box' }> = [];

        if (showBatas) {
            if (selectedDesa !== 'ALL') {
                pointAndLineItems.push({
                    color: printVizMode === 'default' ? '#a3e635' : '#f97316',
                    stroke: '#ff6b00',
                    label: `Desa ${selectedDesa} (Fokus)`,
                    kind: 'box'
                });
                pointAndLineItems.push({
                    color: '#f1f5f9',
                    stroke: '#64748b',
                    label: 'Desa Sekitar',
                    kind: 'box'
                });
            } else if (selectedKec !== 'ALL') {
                pointAndLineItems.push({
                    color: printVizMode === 'default' ? (KECAMATAN_COLORS[selectedKec] || '#a3e635') : 'transparent',
                    stroke: '#ff6b00',
                    label: `Batas Desa (Kec. ${selectedKec})`,
                    kind: 'box'
                });
            } else {
                pointAndLineItems.push({
                    color: 'transparent',
                    stroke: basemap === 'none' ? '#475569' : '#ff6b00',
                    label: 'Batas Administrasi Desa',
                    kind: 'box'
                });
            }
        }

        if (showVillageDots) {
            pointAndLineItems.push({ color: '#0284c7', stroke: '#ffffff', label: 'Titik Kantor Desa', kind: 'circle' });
        }
        if (showBatasKec) {
            pointAndLineItems.push({ color: '#1e3a8a', label: 'Batas Kecamatan (10)', kind: 'line' });
        }
        if (showJalan) {
            pointAndLineItems.push({ color: '#15803d', label: 'Jalan Kab. Mantap', kind: 'line' });
            pointAndLineItems.push({ color: '#dc2626', label: 'Jalan Kab. Tdk Mantap', kind: 'line' });
            pointAndLineItems.push({ color: '#64748b', label: 'Jalan Kab. Non-Kondisi', kind: 'line' });
        }
        if (showTkn) pointAndLineItems.push({ color: '#f57c00', label: 'TK Negeri (TKN)', kind: 'circle' });
        if (showSdn) pointAndLineItems.push({ color: '#2563eb', label: 'SD Negeri (SDN)', kind: 'circle' });
        if (showSmpn) pointAndLineItems.push({ color: '#7c3aed', label: 'SMP Negeri (SMPN)', kind: 'circle' });
        if (showPju) {
            pointAndLineItems.push({ color: '#eab308', label: 'PJU Eksisting', kind: 'circle' });
            pointAndLineItems.push({ color: '#06b6d4', label: 'PJU Usulan Baru', kind: 'circle' });
        }
        if (showTitikBatas) {
            pointAndLineItems.push({ color: '#dc2626', label: 'Titik Batas Simpul 3 Desa', kind: 'circle' });
            pointAndLineItems.push({ color: '#7c3aed', label: 'Titik Batas Adm (TK)', kind: 'circle' });
        }

        // Thematic / Kecamatan Grid
        let thematicGrid: Array<{ color: string; label: string }> = [];
        if (printVizMode === 'default' && selectedKec === 'ALL' && selectedDesa === 'ALL') {
            thematicGrid = Object.entries(KECAMATAN_COLORS).map(([kec, color]) => ({ color, label: kec }));
        } else if (printVizMode === 'budget') {
            thematicGrid = [
                { color: '#15803d', label: '> 10 M' },
                { color: '#22c55e', label: '5–10 M' },
                { color: '#84cc16', label: '2–5 M' },
                { color: '#eab308', label: '1–2 M' },
                { color: '#f97316', label: '< 1 M' }
            ];
        } else if (printVizMode === 'stunting') {
            thematicGrid = [
                { color: '#7f1d1d', label: '> 100 Blt' },
                { color: '#ef4444', label: '50–100' },
                { color: '#f97316', label: '25–50' },
                { color: '#facc15', label: '10–25' },
                { color: '#4ade80', label: '1–10 Blt' }
            ];
        } else if (printVizMode === 'poverty') {
            thematicGrid = [
                { color: '#ea580c', label: '> 500 Jw' },
                { color: '#f97316', label: '250–500' },
                { color: '#f59e0b', label: '100–250' },
                { color: '#38bdf8', label: '50–100' },
                { color: '#2563eb', label: '1–50 Jw' }
            ];
        } else if (printVizMode === 'kepadatan') {
            thematicGrid = [
                { color: '#134e4a', label: '> 4.500' },
                { color: '#0d9488', label: '3–4,5 rb' },
                { color: '#2dd4bf', label: '1,5–3 rb' },
                { color: '#a7f3d0', label: '500–1,5k' },
                { color: '#e2e8f0', label: '< 500' }
            ];
        } else if (printVizMode === 'priority') {
            thematicGrid = [
                { color: '#7f1d1d', label: 'Kritis' },
                { color: '#ea580c', label: 'Waspada' },
                { color: '#f59e0b', label: 'Pantauan' },
                { color: '#f1f5f9', label: 'Stabil' }
            ];
        }

        return { pointAndLineItems, thematicGrid };
    }, [showBatas, showBatasKec, showVillageDots, showJalan, showTkn, showSdn, showSmpn, showPju, showTitikBatas, selectedDesa, selectedKec, basemap, printVizMode]);

    // Unique village dots from projects
    const villageDots = useMemo(() => {
        const map = new Map<string, { desa: string; kec: string; lat: number; lon: number }>();
        projects.forEach(p => {
            if (!p.latitude || !p.longitude || !p.desaKelurahan) return;
            const k = normKec(p.kecamatan || '');
            const d = p.desaKelurahan.trim();
            if (selectedKec !== 'ALL' && k !== selectedKec) return;
            if (selectedDesa !== 'ALL' && d.toUpperCase() !== selectedDesa.toUpperCase()) return;
            const key = `${k}|${d.toUpperCase()}`;
            if (!map.has(key)) {
                map.set(key, { desa: d, kec: k, lat: Number(p.latitude), lon: Number(p.longitude) });
            }
        });
        return Array.from(map.values());
    }, [projects, selectedKec, selectedDesa]);

    // Filter point overlays to current bbox
    const inBbox = (lon: number, lat: number) =>
        lon >= bbox.minX && lon <= bbox.maxX && lat >= bbox.minY && lat <= bbox.maxY;

    const autoTitle = useMemo(() => {
        const modeMap: Record<string, string> = {
            default: 'PETA ADMINISTRASI',
            budget: 'PETA TEMATIK ALOKASI ANGGARAN SDD',
            stunting: 'PETA TEMATIK SEBARAN BALITA STUNTING',
            poverty: 'PETA TEMATIK SEBARAN KEMISKINAN',
            priority: 'PETA PRIORITAS INTERVENSI PEMBANGUNAN',
            kepadatan: 'PETA KEPADATAN PENDUDUK'
        };
        const base = modeMap[printVizMode] || 'PETA ADMINISTRASI';
        if (selectedDesa !== 'ALL') {
            return `${base} — DESA ${selectedDesa.toUpperCase()}${activeKecForDesa !== 'ALL' ? ` (KEC. ${activeKecForDesa})` : ''}`;
        }
        if (selectedKec !== 'ALL') return `${base} — KECAMATAN ${selectedKec}`;
        return `${base} KABUPATEN LOMBOK BARAT`;
    }, [printVizMode, selectedKec, selectedDesa, activeKecForDesa]);

    // Dynamic scale bar calculation
    const scaleBarInfo = useMemo(() => {
        const spanLon = bbox.maxX - bbox.minX;
        const kmTotal = spanLon * 110.5;
        const rawQuarter = kmTotal / 4;
        const niceSteps = [0.25, 0.5, 1, 2, 5, 10, 15, 20];
        const barKm = niceSteps.find(s => s >= rawQuarter * 0.7) || 5;
        return { barKm, label: `${barKm} km` };
    }, [bbox]);

    // Inset projection
    const insetProject = useMemo(() => {
        const W = 170, H = 110;
        const spanX = insetBbox.maxX - insetBbox.minX;
        const spanY = insetBbox.maxY - insetBbox.minY;
        const scale = Math.min((W - 10) / spanX, (H - 10) / spanY);
        const ox = (W - spanX * scale) / 2;
        const oy = (H - spanY * scale) / 2;
        return (lon: number, lat: number): [number, number] => [
            ox + (lon - insetBbox.minX) * scale,
            H - (oy + (lat - insetBbox.minY) * scale)
        ];
    }, [insetBbox]);

    // Grid ticks (3 lat & 3 lon)
    const gridTicks = useMemo(() => {
        const lons = [0.2, 0.5, 0.8].map(t => bbox.minX + t * (bbox.maxX - bbox.minX));
        const lats = [0.2, 0.5, 0.8].map(t => bbox.minY + t * (bbox.maxY - bbox.minY));
        return { lons, lats };
    }, [bbox]);

    const loadImg = (src: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = src;
        });

    const svgToImage = (svgEl: SVGSVGElement, w: number, h: number, stripBasemapImages = false) => {
        const clone = svgEl.cloneNode(true) as SVGSVGElement;
        if (stripBasemapImages) {
            clone.querySelectorAll('image[data-basemap-tile="true"]').forEach(el => el.remove());
        }
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        clone.setAttribute('width', String(w));
        clone.setAttribute('height', String(h));
        const xml = new XMLSerializer().serializeToString(clone);
        const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
        return loadImg(url);
    };

    const handleExport = async () => {
        if (exportFormat === 'PDF') {
            window.print();
            return;
        }
        if (!mainSvgRef.current || !insetSvgRef.current) return;

        setIsExporting(true);
        try {
            const dims = PAPER_DIMS_MM[paperSize];
            const pxW = Math.round((dims.w / 25.4) * dpi);
            const pxH = Math.round((dims.h / 25.4) * dpi);
            const s = pxW / 1160; // scale relative to 1160px design width

            const canvas = document.createElement('canvas');
            canvas.width = pxW;
            canvas.height = pxH;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas 2D context unavailable');

            // Background & Outer Border
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, pxW, pxH);
            const pad = 12 * s;
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 2.5 * s;
            ctx.strokeRect(pad / 2, pad / 2, pxW - pad, pxH - pad);

            // Header Box
            const hdrX = pad;
            const hdrY = pad;
            const hdrW = pxW - pad * 2;
            const hdrH = 66 * s;
            ctx.strokeStyle = '#1e293b';
            ctx.lineWidth = 2 * s;
            ctx.strokeRect(hdrX, hdrY, hdrW, hdrH);

            try {
                const [logoLobar, logoKerja] = await Promise.all([
                    loadImg('/logo_lombok_barat.png'),
                    loadImg('/logo_kerja_nyata.png')
                ]);
                const logoH = 46 * s;
                ctx.drawImage(logoLobar, hdrX + 14 * s, hdrY + 10 * s, (logoLobar.width / logoLobar.height) * logoH, logoH);
                const kW = (logoKerja.width / logoKerja.height) * logoH;
                ctx.drawImage(logoKerja, hdrX + hdrW - kW - 14 * s, hdrY + 10 * s, kW, logoH);
            } catch {
                // Ignore if logo fails to load
            }

            const titleText = (customTitle.trim() || autoTitle).toUpperCase();
            ctx.fillStyle = '#0f172a';
            ctx.textAlign = 'center';
            ctx.font = `900 ${Math.round(16 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText(titleText, hdrX + hdrW / 2, hdrY + 29 * s, hdrW - 180 * s);

            ctx.fillStyle = '#475569';
            ctx.font = `600 ${Math.round(10 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText(
                'PROVINSI NUSA TENGGARA BARAT · SISTEM INFORMASI GEOSPASIAL BERBASIS DESA (SI-GADES)',
                hdrX + hdrW / 2,
                hdrY + 49 * s,
                hdrW - 180 * s
            );

            // Body layout (9/12 Map + 3/12 Sidebar)
            const bodyY = hdrY + hdrH + 8 * s;
            const bodyH = pxH - bodyY - pad;
            const gap = 8 * s;
            const mapW = Math.round((hdrW - gap) * 0.75);
            const sideX = hdrX + mapW + gap;
            const sideW = hdrW - mapW - gap;

            // Map SVG (draw basemap tiles directly on canvas first if selected, then vector SVG overlay)
            if (basemap !== 'none' && basemapTiles.length > 0) {
                ctx.save();
                ctx.beginPath();
                ctx.rect(hdrX, bodyY, mapW, bodyH);
                ctx.clip();
                ctx.fillStyle = '#e3f2fd';
                ctx.fillRect(hdrX, bodyY, mapW, bodyH);
                const sxScale = mapW / SVG_W;
                const syScale = bodyH / SVG_H;
                await Promise.all(
                    basemapTiles.map(async t => {
                        try {
                            const tileImg = await loadImg(t.url);
                            ctx.drawImage(
                                tileImg,
                                hdrX + t.x * sxScale,
                                bodyY + t.y * syScale,
                                t.size * sxScale,
                                t.size * syScale
                            );
                        } catch {
                            // Skip tile if CORS blocks a specific server
                        }
                    })
                );
                ctx.restore();
            }
            const mapImg = await svgToImage(mainSvgRef.current, mapW, bodyH, basemap !== 'none');
            ctx.drawImage(mapImg, hdrX, bodyY, mapW, bodyH);
            ctx.strokeStyle = '#1e293b';
            ctx.lineWidth = 2 * s;
            ctx.strokeRect(hdrX, bodyY, mapW, bodyH);

            // Sidebar Box
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(sideX, bodyY, sideW, bodyH);
            ctx.strokeRect(sideX, bodyY, sideW, bodyH);

            let curY = bodyY + 14 * s;
            const sx = sideX + 10 * s;
            const sw = sideW - 20 * s;
            ctx.textAlign = 'left';

            // Compass & Scale
            ctx.fillStyle = '#0f172a';
            ctx.font = `900 ${Math.round(11 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText('U  ▲', sx, curY + 8 * s);
            ctx.fillStyle = '#64748b';
            ctx.font = `700 ${Math.round(8.5 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText('SKALA BATANG', sx + 48 * s, curY + 2 * s);
            const barX = sx + 48 * s;
            const barW = sw - 48 * s;
            const barH = 8 * s;
            for (let i = 0; i < 4; i++) {
                ctx.fillStyle = i % 2 === 0 ? '#0f172a' : '#ffffff';
                ctx.fillRect(barX + (barW / 4) * i, curY + 6 * s, barW / 4, barH);
            }
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1 * s;
            ctx.strokeRect(barX, curY + 6 * s, barW, barH);
            ctx.fillStyle = '#0f172a';
            ctx.font = `700 ${Math.round(8.5 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText('0', barX, curY + 24 * s);
            ctx.textAlign = 'right';
            ctx.fillText(scaleBarInfo.label, barX + barW, curY + 24 * s);
            ctx.textAlign = 'left';

            curY += 34 * s;
            ctx.strokeStyle = '#cbd5e1';
            ctx.beginPath();
            ctx.moveTo(sx, curY);
            ctx.lineTo(sx + sw, curY);
            ctx.stroke();

            // Coordinate System
            curY += 14 * s;
            ctx.fillStyle = '#0f172a';
            ctx.font = `800 ${Math.round(9.5 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText('SISTEM KOORDINAT', sx, curY);
            curY += 12 * s;
            ctx.fillStyle = '#475569';
            ctx.font = `500 ${Math.round(8.5 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText(`Proyeksi: Geografis (WGS 84) · EPSG:4326`, sx, curY);
            curY += 11 * s;
            ctx.fillText(`Tahun: ${filterYear} · ${selectedVersion}`, sx, curY);

            curY += 8 * s;
            ctx.beginPath();
            ctx.moveTo(sx, curY);
            ctx.lineTo(sx + sw, curY);
            ctx.stroke();

            // Legend
            curY += 14 * s;
            ctx.fillStyle = '#0f172a';
            ctx.font = `800 ${Math.round(9.5 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText('LEGENDA', sx, curY);
            curY += 12 * s;
            ctx.font = `500 ${Math.round(8.2 * s)}px Inter, Arial, sans-serif`;

            dynamicLegend.pointAndLineItems.forEach(li => {
                if (li.kind === 'line') {
                    ctx.fillStyle = li.color;
                    ctx.fillRect(sx, curY - 4 * s, 12 * s, 2.5 * s);
                } else if (li.kind === 'box') {
                    if (li.color !== 'transparent') {
                        ctx.fillStyle = li.color;
                        ctx.fillRect(sx, curY - 7 * s, 11 * s, 8 * s);
                    }
                    ctx.strokeStyle = li.stroke || '#475569';
                    ctx.lineWidth = 1.4 * s;
                    ctx.strokeRect(sx, curY - 7 * s, 11 * s, 8 * s);
                } else {
                    ctx.fillStyle = li.color;
                    ctx.beginPath();
                    ctx.arc(sx + 5 * s, curY - 3 * s, 3.8 * s, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.fillStyle = '#1e293b';
                ctx.fillText(li.label, sx + 16 * s, curY, sw - 16 * s);
                curY += 11.5 * s;
            });

            if (dynamicLegend.thematicGrid.length > 0) {
                curY += 2 * s;
                dynamicLegend.thematicGrid.forEach((entry, idx) => {
                    const colIdx = idx % 2;
                    const rowIdx = Math.floor(idx / 2);
                    const kx = sx + colIdx * (sw / 2);
                    const ky = curY + rowIdx * 11 * s;
                    ctx.fillStyle = entry.color;
                    ctx.fillRect(kx, ky - 7 * s, 9 * s, 7 * s);
                    ctx.strokeStyle = '#64748b';
                    ctx.lineWidth = 0.8 * s;
                    ctx.strokeRect(kx, ky - 7 * s, 9 * s, 7 * s);
                    ctx.fillStyle = '#1e293b';
                    ctx.font = `500 ${Math.round(7.5 * s)}px Inter, Arial, sans-serif`;
                    ctx.fillText(entry.label, kx + 12 * s, ky, sw / 2 - 14 * s);
                });
                curY += Math.ceil(dynamicLegend.thematicGrid.length / 2) * 11 * s + 4 * s;
            }

            // Dynamic Luas Wilayah Box in Canvas Legend
            curY += 4 * s;
            ctx.fillStyle = '#f0f9ff';
            ctx.fillRect(sx, curY - 4 * s, sw, 22 * s);
            ctx.strokeStyle = '#bae6fd';
            ctx.lineWidth = 1 * s;
            ctx.strokeRect(sx, curY - 4 * s, sw, 22 * s);
            ctx.fillStyle = '#0369a1';
            ctx.font = `700 ${Math.round(7.5 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText(dynamicLuasSummary.label, sx + 5 * s, curY + 5 * s, sw - 10 * s);
            ctx.fillStyle = '#0f172a';
            ctx.font = `800 ${Math.round(8.5 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText(dynamicLuasSummary.value, sx + 5 * s, curY + 15 * s, sw - 10 * s);
            curY += 24 * s;

            // Inset Map near bottom
            const insetW = sw;
            const insetH = 105 * s;
            const insetY = bodyY + bodyH - insetH - 58 * s;
            if (insetY > curY + 10 * s) {
                const insetTitle = selectedDesa !== 'ALL' && activeKecForDesa !== 'ALL'
                    ? `INSET KEC. ${activeKecForDesa}`
                    : 'INSET LOMBOK BARAT';
                ctx.fillStyle = '#0f172a';
                ctx.font = `800 ${Math.round(9 * s)}px Inter, Arial, sans-serif`;
                ctx.fillText(insetTitle, sx, insetY - 5 * s);
                const insetImg = await svgToImage(insetSvgRef.current, insetW, insetH);
                ctx.drawImage(insetImg, sx, insetY, insetW, insetH);
                ctx.strokeStyle = '#64748b';
                ctx.strokeRect(sx, insetY, insetW, insetH);
            }

            // Footer Source
            const srcY = bodyY + bodyH - 42 * s;
            ctx.fillStyle = '#0f172a';
            ctx.font = `800 ${Math.round(8.5 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText('SUMBER DATA', sx, srcY);
            ctx.fillStyle = '#475569';
            ctx.font = `500 ${Math.round(7.5 * s)}px Inter, Arial, sans-serif`;
            ctx.fillText('1. Peta RBI Skala 1:25.000 (BIG)', sx, srcY + 10 * s);
            ctx.fillText('2. Database SI-GADES Bapperida Lobar', sx, srcY + 20 * s);
            ctx.fillText(`Dicetak: ${new Date().toLocaleDateString('id-ID')} (${paperSize} · ${dpi} DPI)`, sx, srcY + 30 * s);

            const mime = exportFormat === 'PNG' ? 'image/png' : 'image/jpeg';
            const ext = exportFormat.toLowerCase();
            const slug = (selectedDesa !== 'ALL' ? selectedDesa : selectedKec !== 'ALL' ? selectedKec : 'Lombok_Barat').replace(/\s+/g, '_');

            canvas.toBlob(
                (blob) => {
                    if (!blob) return;
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = `Peta_SIGADES_${slug}_${paperSize}_${dpi}dpi.${ext}`;
                    a.click();
                    URL.revokeObjectURL(a.href);
                },
                mime,
                0.95
            );
        } catch (err) {
            console.error('Export map error:', err);
            alert('Gagal mengekspor gambar peta. Silakan coba resolusi 300 DPI atau format PDF.');
        } finally {
            setIsExporting(false);
        }
    };

    if (step === 'setup') {
        return createPortal(
            <div className="fixed inset-0 z-[1300] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
                <div
                    className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden flex flex-col max-h-[90vh]"
                    onClick={e => e.stopPropagation()}
                >
                    {/* Dialog Header */}
                    <div className="bg-gradient-to-r from-[#002e5d] to-[#004080] text-white px-6 py-4 flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                            <div className="p-2 rounded-xl bg-yellow-400/20 text-yellow-300">
                                <SlidersHorizontal size={18} />
                            </div>
                            <div>
                                <h2 className="text-base font-extrabold tracking-tight">Pengaturan Cetak Peta Kartografi</h2>
                                <p className="text-[11px] text-sky-200">Pilih wilayah fokus, layer tambahan, kertas, dan resolusi</p>
                            </div>
                        </div>
                        <button onClick={onClose} className="p-1.5 rounded-xl bg-white/10 hover:bg-rose-500 text-white transition-colors">
                            <X size={18} />
                        </button>
                    </div>

                    {/* Dialog Body */}
                    <div className="p-6 space-y-5 overflow-y-auto bg-slate-50">
                        {/* Wilayah */}
                        <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">1. Fokus Wilayah Cetak</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Kecamatan</label>
                                    <select
                                        value={selectedKec}
                                        onChange={(e) => {
                                            setSelectedKec(e.target.value);
                                            setSelectedDesa('ALL');
                                        }}
                                        className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 bg-white outline-none focus:border-lobar-blue"
                                    >
                                        {kecamatanList.map(k => (
                                            <option key={k} value={k}>
                                                {k === 'ALL' ? 'Semua Kecamatan (Kabupaten)' : `Kec. ${k}`}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Desa / Kelurahan</label>
                                    <select
                                        value={selectedDesa}
                                        onChange={(e) => setSelectedDesa(e.target.value)}
                                        className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 bg-white outline-none focus:border-lobar-blue"
                                    >
                                        {desaList.map(d => (
                                            <option key={d} value={d}>
                                                {d === 'ALL' ? 'Semua Desa / Kelurahan' : d}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Layer Dasar Peta (Basemap)</label>
                                    <select
                                        value={basemap}
                                        onChange={(e) => setBasemap(e.target.value as BasemapOption)}
                                        className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 bg-white outline-none focus:border-lobar-blue"
                                    >
                                        {(Object.keys(BASEMAP_OPTIONS) as BasemapOption[]).map(key => (
                                            <option key={key} value={key}>{BASEMAP_OPTIONS[key].label}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Layer Tematik / Sosial</label>
                                    <select
                                        value={printVizMode}
                                        onChange={(e) => setPrintVizMode(e.target.value as MapPrintModalProps['vizMode'])}
                                        className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 bg-white outline-none focus:border-lobar-blue"
                                    >
                                        <option value="default">Administrasi (10 Kecamatan)</option>
                                        <option value="stunting">Layer Balita Stunting</option>
                                        <option value="poverty">Layer Angka Kemiskinan</option>
                                        <option value="priority">Layer Prioritas Intervensi</option>
                                        <option value="kepadatan">Layer Kepadatan Penduduk</option>
                                        <option value="budget">Layer Alokasi Anggaran SDD</option>
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-slate-500 mb-1">Judul Peta Kustom (Opsional)</label>
                                <input
                                    type="text"
                                    value={customTitle}
                                    onChange={(e) => setCustomTitle(e.target.value)}
                                    placeholder={autoTitle}
                                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 bg-white outline-none focus:border-lobar-blue"
                                />
                            </div>
                        </div>

                        {/* Layer Tambahan */}
                        <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-2.5">
                            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">2. Layer Penambah Peta</h3>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                                <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                                    <input type="checkbox" checked={showBatas} onChange={e => setShowBatas(e.target.checked)} className="accent-orange-500" />
                                    <span className="font-semibold text-slate-700">Batas Desa (BIG)</span>
                                </label>
                                <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                                    <input type="checkbox" checked={showJalan} onChange={e => setShowJalan(e.target.checked)} className="accent-emerald-500" />
                                    <span className="font-semibold text-slate-700">Jalan Kabupaten</span>
                                </label>
                                <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                                    <input type="checkbox" checked={showTkn} onChange={e => setShowTkn(e.target.checked)} className="accent-amber-500" />
                                    <span className="font-semibold text-slate-700">TK Negeri (25)</span>
                                </label>
                                <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                                    <input type="checkbox" checked={showSdn} onChange={e => setShowSdn(e.target.checked)} className="accent-blue-500" />
                                    <span className="font-semibold text-slate-700">SD Negeri (358)</span>
                                </label>
                                <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                                    <input type="checkbox" checked={showSmpn} onChange={e => setShowSmpn(e.target.checked)} className="accent-violet-500" />
                                    <span className="font-semibold text-slate-700">SMP Negeri (55)</span>
                                </label>
                                <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                                    <input type="checkbox" checked={showPju} onChange={e => setShowPju(e.target.checked)} className="accent-yellow-500" />
                                    <span className="font-semibold text-slate-700">PJU Senggigi Inti</span>
                                </label>
                                <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                                    <input type="checkbox" checked={showTitikBatas} onChange={e => setShowTitikBatas(e.target.checked)} className="accent-violet-600" />
                                    <span className="font-semibold text-slate-700">Titik Batas Adm (237)</span>
                                </label>
                                <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                                    <input type="checkbox" checked={showBatasKec} onChange={e => setShowBatasKec(e.target.checked)} className="accent-blue-900" />
                                    <span className="font-semibold text-slate-700">Batas Kecamatan (10)</span>
                                </label>
                                <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                                    <input type="checkbox" checked={showVillageDots} onChange={e => setShowVillageDots(e.target.checked)} className="accent-sky-500" />
                                    <span className="font-semibold text-slate-700">Titik Kantor Desa</span>
                                </label>
                                <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                                    <input type="checkbox" checked={showLabels} onChange={e => setShowLabels(e.target.checked)} className="accent-slate-600" />
                                    <span className="font-semibold text-slate-700">Label Nama Wilayah</span>
                                </label>
                            </div>
                        </div>

                        {/* Format, Kertas & DPI */}
                        <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">3. Kertas, Resolusi &amp; Format File</h3>
                            <div className="grid grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Ukuran Kertas</label>
                                    <select
                                        value={paperSize}
                                        onChange={(e) => setPaperSize(e.target.value as PaperSize)}
                                        className="w-full border border-slate-300 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800 bg-white outline-none"
                                    >
                                        {(Object.keys(PAPER_DIMS_MM) as PaperSize[]).map(sz => (
                                            <option key={sz} value={sz}>{PAPER_DIMS_MM[sz].label}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Resolusi (DPI)</label>
                                    <select
                                        value={dpi}
                                        onChange={(e) => setDpi(Number(e.target.value) as DpiOption)}
                                        className="w-full border border-slate-300 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800 bg-white outline-none"
                                    >
                                        <option value={150}>150 DPI</option>
                                        <option value={300}>300 DPI</option>
                                        <option value={600}>600 DPI</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Format File</label>
                                    <select
                                        value={exportFormat}
                                        onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                                        className="w-full border border-slate-300 rounded-xl px-2.5 py-2 text-xs font-bold text-lobar-blue bg-white outline-none"
                                    >
                                        <option value="PDF">PDF</option>
                                        <option value="PNG">PNG</option>
                                        <option value="JPG">JPG</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Dialog Footer */}
                    <div className="px-6 py-4 bg-white border-t border-slate-200 flex items-center justify-end gap-3">
                        <button
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors"
                        >
                            Batal
                        </button>
                        <button
                            onClick={() => setStep('preview')}
                            className="px-5 py-2 rounded-xl bg-[#002e5d] hover:bg-[#004080] text-white text-xs font-extrabold flex items-center gap-2 shadow-md transition-colors"
                        >
                            <Eye size={15} />
                            Tampilkan Pratinjau Peta
                        </button>
                    </div>
                </div>
            </div>,
            document.body
        );
    }

    return createPortal(
        <div className="fixed inset-0 z-[1300] bg-slate-900/75 backdrop-blur-sm flex flex-col overflow-hidden">
            {/* Top Toolbar (Hidden when printing) */}
            <div className="bg-[#002e5d] text-white px-4 py-3 border-b border-white/15 flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div className="flex flex-wrap items-center gap-2.5">
                    <button
                        onClick={() => setStep('setup')}
                        className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 transition-colors mr-1"
                    >
                        <ArrowLeft size={14} />
                        Ubah Pengaturan
                    </button>
                    <span className="text-xs font-extrabold uppercase tracking-wider text-yellow-300 flex items-center gap-1.5 mr-2">
                        <Layers size={15} />
                        Pratinjau Cetak
                    </span>

                    {/* Kecamatan */}
                    <select
                        value={selectedKec}
                        onChange={(e) => {
                            setSelectedKec(e.target.value);
                            setSelectedDesa('ALL');
                        }}
                        className="bg-white/10 border border-white/20 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white outline-none"
                    >
                        {kecamatanList.map(k => (
                            <option key={k} value={k} className="bg-slate-800 text-white">
                                {k === 'ALL' ? 'Semua Kecamatan (Kabupaten)' : `Kec. ${k}`}
                            </option>
                        ))}
                    </select>

                    {/* Desa */}
                    <select
                        value={selectedDesa}
                        onChange={(e) => setSelectedDesa(e.target.value)}
                        className="bg-white/10 border border-white/20 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white outline-none max-w-[200px]"
                    >
                        {desaList.map(d => (
                            <option key={d} value={d} className="bg-slate-800 text-white">
                                {d === 'ALL' ? 'Semua Desa / Kelurahan' : d}
                            </option>
                        ))}
                    </select>

                    {/* Custom Title */}
                    <input
                        type="text"
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        placeholder="Judul peta kustom (opsional)..."
                        className="bg-white/10 border border-white/20 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-300 outline-none w-44"
                    />

                    {/* Basemap */}
                    <select
                        value={basemap}
                        onChange={(e) => setBasemap(e.target.value as BasemapOption)}
                        className="bg-white/10 border border-white/20 rounded-lg px-2 py-1.5 text-xs font-bold text-white outline-none"
                        title="Basemap Peta"
                    >
                        {(Object.keys(BASEMAP_OPTIONS) as BasemapOption[]).map(key => (
                            <option key={key} value={key} className="bg-slate-800 text-white">
                                {BASEMAP_OPTIONS[key].label}
                            </option>
                        ))}
                    </select>

                    {/* Layer Sosial / Tematik */}
                    <select
                        value={printVizMode}
                        onChange={(e) => setPrintVizMode(e.target.value as MapPrintModalProps['vizMode'])}
                        className="bg-white/10 border border-white/20 rounded-lg px-2 py-1.5 text-xs font-bold text-white outline-none"
                        title="Layer Sosial / Tematik"
                    >
                        <option value="default" className="bg-slate-800 text-white">Layer: Administrasi</option>
                        <option value="stunting" className="bg-slate-800 text-white">Layer: Stunting</option>
                        <option value="poverty" className="bg-slate-800 text-white">Layer: Kemiskinan</option>
                        <option value="priority" className="bg-slate-800 text-white">Layer: Prioritas</option>
                        <option value="kepadatan" className="bg-slate-800 text-white">Layer: Kepadatan</option>
                        <option value="budget" className="bg-slate-800 text-white">Layer: Anggaran SDD</option>
                    </select>

                    {/* Paper Size */}
                    <select
                        value={paperSize}
                        onChange={(e) => setPaperSize(e.target.value as PaperSize)}
                        className="bg-white/10 border border-white/20 rounded-lg px-2 py-1.5 text-xs font-bold text-white outline-none"
                        title="Ukuran Kertas"
                    >
                        {(Object.keys(PAPER_DIMS_MM) as PaperSize[]).map(sz => (
                            <option key={sz} value={sz} className="bg-slate-800 text-white">
                                {PAPER_DIMS_MM[sz].label}
                            </option>
                        ))}
                    </select>

                    {/* DPI */}
                    <select
                        value={dpi}
                        onChange={(e) => setDpi(Number(e.target.value) as DpiOption)}
                        className="bg-white/10 border border-white/20 rounded-lg px-2 py-1.5 text-xs font-bold text-white outline-none"
                        title="Resolusi Cetak (untuk PNG/JPG)"
                    >
                        <option value={150} className="bg-slate-800 text-white">150 DPI (Standar)</option>
                        <option value={300} className="bg-slate-800 text-white">300 DPI (Cetak Tajam)</option>
                        <option value={600} className="bg-slate-800 text-white">600 DPI (Ultra HD)</option>
                    </select>

                    {/* Export Format */}
                    <select
                        value={exportFormat}
                        onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                        className="bg-white/10 border border-white/20 rounded-lg px-2 py-1.5 text-xs font-bold text-yellow-300 outline-none"
                        title="Format File Output"
                    >
                        <option value="PDF" className="bg-slate-800 text-white">Format: PDF</option>
                        <option value="PNG" className="bg-slate-800 text-white">Format: PNG</option>
                        <option value="JPG" className="bg-slate-800 text-white">Format: JPG</option>
                    </select>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        onClick={handleExport}
                        disabled={isExporting}
                        className="px-4 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-300 disabled:opacity-60 text-slate-900 text-xs font-extrabold flex items-center gap-1.5 shadow-md transition-colors"
                    >
                        {isExporting ? (
                            <Loader2 size={15} className="animate-spin" />
                        ) : exportFormat === 'PDF' ? (
                            <Printer size={15} />
                        ) : (
                            <Download size={15} />
                        )}
                        {isExporting
                            ? 'Merender...'
                            : exportFormat === 'PDF'
                                ? `Cetak / PDF (${paperSize})`
                                : `Unduh ${exportFormat} (${paperSize} · ${dpi} DPI)`}
                    </button>
                    <button
                        onClick={onClose}
                        className="p-2 rounded-xl bg-white/10 hover:bg-rose-500 text-white transition-colors"
                        title="Tutup"
                    >
                        <X size={16} />
                    </button>
                </div>
            </div>

            {/* Layer Toggles Strip (Hidden when printing) */}
            <div className="bg-slate-800 text-slate-100 px-4 py-2 border-b border-slate-700 flex flex-wrap items-center gap-3 text-[11px] print:hidden">
                <span className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Layer Tambahan:</span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showBatas} onChange={e => setShowBatas(e.target.checked)} className="accent-orange-500" />
                    <span>Batas Desa</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showJalan} onChange={e => setShowJalan(e.target.checked)} className="accent-emerald-500" />
                    <Route size={12} className="text-emerald-400" />
                    <span>Jalan Kabupaten</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showTkn} onChange={e => setShowTkn(e.target.checked)} className="accent-amber-500" />
                    <GraduationCap size={12} className="text-amber-400" />
                    <span>TK Negeri (25)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showSdn} onChange={e => setShowSdn(e.target.checked)} className="accent-blue-500" />
                    <span>SD Negeri (358)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showSmpn} onChange={e => setShowSmpn(e.target.checked)} className="accent-violet-500" />
                    <span>SMP Negeri (55)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showPju} onChange={e => setShowPju(e.target.checked)} className="accent-yellow-400" />
                    <Lightbulb size={12} className="text-yellow-300" />
                    <span>PJU Senggigi Inti</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showTitikBatas} onChange={e => setShowTitikBatas(e.target.checked)} className="accent-violet-400" />
                    <span>Titik Batas Adm (237)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showBatasKec} onChange={e => setShowBatasKec(e.target.checked)} className="accent-blue-400" />
                    <span>Batas Kec (10)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showVillageDots} onChange={e => setShowVillageDots(e.target.checked)} className="accent-sky-400" />
                    <MapPin size={12} className="text-sky-400" />
                    <span>Titik Kantor Desa</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showLabels} onChange={e => setShowLabels(e.target.checked)} className="accent-slate-300" />
                    <Tag size={12} className="text-slate-300" />
                    <span>Label Wilayah</span>
                </label>
            </div>

            {/* Printable Cartographic Sheet Preview */}
            <div className="flex-1 overflow-auto p-3 flex justify-center items-start">
                <div
                    id="print-map-sheet"
                    style={{ aspectRatio: `${PAPER_DIMS_MM[paperSize].w} / ${PAPER_DIMS_MM[paperSize].h}` }}
                    className="bg-white h-full max-h-[calc(100vh-130px)] w-auto max-w-full mx-auto my-auto border-2 border-slate-900 shadow-2xl p-2.5 flex flex-col text-slate-900"
                >
                    {/* Header Kartografi */}
                    <div className="border-2 border-slate-800 px-3 py-1.5 flex items-center justify-between gap-3 bg-white mb-1.5 shrink-0">
                        <img src="/logo_lombok_barat.png" alt="Logo Lombok Barat" className="h-8 w-auto object-contain" />
                        <div className="text-center flex-1 min-w-0">
                            <h1 className="text-xs md:text-sm font-black tracking-wide uppercase text-slate-900 leading-tight break-words">
                                {customTitle.trim() || autoTitle}
                            </h1>
                            <p className="text-[9px] font-semibold text-slate-600 uppercase tracking-widest mt-0.5 truncate">
                                PROVINSI NUSA TENGGARA BARAT · SISTEM INFORMASI GEOSPASIAL BERBASIS DESA (SI-GADES)
                            </p>
                        </div>
                        <img src="/logo_kerja_nyata.png" alt="Logo Kerja Nyata" className="h-8 w-auto object-contain" />
                    </div>

                    {/* Main Body: Map Frame + Right Cartographic Sidebar */}
                    <div className="flex-1 grid grid-cols-12 gap-2 min-h-0">
                        {/* Map Canvas (Left 9 cols) */}
                        <div
                            className={`col-span-9 border-2 border-slate-800 relative bg-[#e6f3fa] overflow-hidden flex items-center justify-center select-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
                            onMouseDown={(e) => {
                                setIsDragging(true);
                                dragStartRef.current = { x: e.clientX, y: e.clientY, panLon: panOffset.lon, panLat: panOffset.lat };
                            }}
                            onMouseMove={(e) => {
                                if (!isDragging || !dragStartRef.current) return;
                                const rect = e.currentTarget.getBoundingClientRect();
                                const dx = e.clientX - dragStartRef.current.x;
                                const dy = e.clientY - dragStartRef.current.y;
                                const lonPerPx = (bbox.maxX - bbox.minX) / Math.max(rect.width, 1);
                                const latPerPx = (bbox.maxY - bbox.minY) / Math.max(rect.height, 1);
                                setPanOffset({
                                    lon: dragStartRef.current.panLon - dx * lonPerPx,
                                    lat: dragStartRef.current.panLat + dy * latPerPx
                                });
                            }}
                            onMouseUp={() => {
                                setIsDragging(false);
                                dragStartRef.current = null;
                            }}
                            onMouseLeave={() => {
                                setIsDragging(false);
                                dragStartRef.current = null;
                            }}
                            onWheel={(e) => {
                                e.preventDefault();
                                setZoomFactor(z => Math.max(0.5, Math.min(5, Number((z + (e.deltaY < 0 ? 0.25 : -0.25)).toFixed(2)))));
                            }}
                        >
                            {/* Floating Zoom Controls inside Preview (Hidden when printing) */}
                            <div
                                className="absolute top-2 right-2 z-20 flex items-center gap-1 bg-white/95 backdrop-blur-sm border border-slate-300 rounded-lg p-1 shadow-md print:hidden"
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                <button
                                    onClick={() => setZoomFactor(z => Math.min(5, Number((z + 0.25).toFixed(2))))}
                                    className="p-1 rounded hover:bg-slate-100 text-slate-700"
                                    title="Zoom In"
                                >
                                    <ZoomIn size={14} />
                                </button>
                                <span className="text-[10px] font-bold text-slate-700 px-1 min-w-[36px] text-center">
                                    {Math.round(zoomFactor * 100)}%
                                </span>
                                <button
                                    onClick={() => setZoomFactor(z => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                                    className="p-1 rounded hover:bg-slate-100 text-slate-700"
                                    title="Zoom Out"
                                >
                                    <ZoomOut size={14} />
                                </button>
                                <button
                                    onClick={() => {
                                        setZoomFactor(1);
                                        setPanOffset({ lon: 0, lat: 0 });
                                    }}
                                    className="p-1 rounded hover:bg-slate-100 text-slate-600 border-l border-slate-200 pl-1.5"
                                    title="Reset Zoom & Posisi"
                                >
                                    <RotateCcw size={13} />
                                </button>
                            </div>
                            <svg ref={mainSvgRef} viewBox={`0 0 ${SVG_W} ${SVG_H}`} className="w-full h-full">
                                {/* Ocean / Canvas Background */}
                                <rect x={0} y={0} width={SVG_W} height={SVG_H} fill="#e3f2fd" fillOpacity={basemap === 'none' ? 1 : 0} />

                                {/* Tile Basemap (Topografi / Google Maps / Satelit / OSM) */}
                                {basemap !== 'none' &&
                                    basemapTiles.map(t => (
                                        <image
                                            key={t.key}
                                            data-basemap-tile="true"
                                            href={t.url}
                                            x={t.x}
                                            y={t.y}
                                            width={t.size}
                                            height={t.size}
                                            preserveAspectRatio="none"
                                        />
                                    ))}

                                {/* Coordinate Grid */}
                                {gridTicks.lons.map((lon, i) => {
                                    const [px] = project(lon, bbox.minY);
                                    return (
                                        <g key={`glon-${i}`}>
                                            <line x1={px} y1={0} x2={px} y2={SVG_H} stroke="#94a3b8" strokeWidth={0.5} strokeDasharray="3,3" />
                                            <text x={px + 3} y={12} fontSize="9" fill="#334155" fontFamily="monospace">
                                                {lon.toFixed(3)}°E
                                            </text>
                                        </g>
                                    );
                                })}
                                {gridTicks.lats.map((lat, i) => {
                                    const [, py] = project(bbox.minX, lat);
                                    return (
                                        <g key={`glat-${i}`}>
                                            <line x1={0} y1={py} x2={SVG_W} y2={py} stroke="#94a3b8" strokeWidth={0.5} strokeDasharray="3,3" />
                                            <text x={4} y={py - 4} fontSize="9" fill="#334155" fontFamily="monospace">
                                                {Math.abs(lat).toFixed(3)}°S
                                            </text>
                                        </g>
                                    );
                                })}

                                {/* Neighboring Lombok Regencies & Kota Mataram (so Lombok Island is whole, not hollow) */}
                                {basemap === 'none' &&
                                    neighborsData.map((nf, idx) => {
                                        const d = geomToPath(nf.geometry, project);
                                        if (!d) return null;
                                        const c = getFeatureCentroid(nf.geometry);
                                        const pt = c ? project(c[0], c[1]) : null;
                                        return (
                                            <g key={`nbr-${idx}`}>
                                                <path
                                                    d={d}
                                                    fill="#e5e7eb"
                                                    stroke="#94a3b8"
                                                    strokeWidth={0.8}
                                                />
                                                {pt && (
                                                    <text
                                                        x={pt[0]}
                                                        y={pt[1]}
                                                        textAnchor="middle"
                                                        fontSize="8.5"
                                                        fontWeight="700"
                                                        fill="#64748b"
                                                    >
                                                        {nf.properties?.name}
                                                    </text>
                                                )}
                                            </g>
                                        );
                                    })}

                                {/* Batas Desa Polygons */}
                                {showBatas &&
                                    allFeatures.map((f, idx) => {
                                        const d = geomToPath(f.geometry, project);
                                        if (!d) return null;
                                        const k = normKec(f.properties?.KECAMATAN || '');
                                        const dName = String(f.properties?.DESA || '').trim();
                                        const isTargetDesa = selectedDesa !== 'ALL' && dName.toUpperCase() === selectedDesa.toUpperCase();
                                        const isTarget =
                                            (selectedKec === 'ALL' || k === selectedKec) &&
                                            (selectedDesa === 'ALL' || isTargetDesa);

                                        const isPersiapan = f.properties?.STATUS_DESA === 'Desa Persiapan';
                                        const strokeColor = isTargetDesa
                                            ? '#ff6b00'
                                            : isPersiapan && isTarget
                                                ? '#c026d3'
                                                : isTarget && (selectedKec !== 'ALL' || basemap !== 'none')
                                                    ? '#ff7b00'
                                                    : '#64748b';

                                        const strokeW = isTargetDesa
                                            ? 3.0
                                            : isPersiapan && isTarget
                                                ? 1.8
                                                : isTarget && selectedKec !== 'ALL'
                                                    ? 1.5
                                                    : isTarget
                                                        ? 1.0
                                                        : 0.55;

                                        return (
                                            <path
                                                key={`poly-${idx}`}
                                                d={d}
                                                fill={getPolygonFill(f)}
                                                fillOpacity={
                                                    basemap === 'none'
                                                        ? isTarget ? 0.88 : 0.35
                                                        : isTargetDesa ? 0.38 : isPersiapan && isTarget ? 0.32 : isTarget ? 0.24 : 0.04
                                                }
                                                stroke={strokeColor}
                                                strokeWidth={strokeW}
                                                strokeDasharray={isPersiapan && !isTargetDesa ? '4,2' : undefined}
                                            />
                                        );
                                    })}

                                {/* Jaringan Jalan */}
                                {showJalan &&
                                    jalanData.map((r, idx) => {
                                        const d = lineToPath(r.geometry);
                                        if (!d) return null;
                                        const kat = r.properties?.kategori_kondisi;
                                        const col = kat === 'mantap' ? '#15803d' : kat === 'tidak_mantap' ? '#dc2626' : '#64748b';
                                        return (
                                            <path
                                                key={`road-${idx}`}
                                                d={d}
                                                fill="none"
                                                stroke={col}
                                                strokeWidth={selectedKec !== 'ALL' ? 1.6 : 1.0}
                                                strokeOpacity={0.9}
                                            />
                                        );
                                    })}

                                {/* Titik Kantor Desa */}
                                {showVillageDots &&
                                    villageDots.map((vd, idx) => {
                                        const [px, py] = project(vd.lon, vd.lat);
                                        return (
                                            <circle
                                                key={`dot-${idx}`}
                                                cx={px}
                                                cy={py}
                                                r={selectedKec !== 'ALL' ? 4 : 2.6}
                                                fill="#0284c7"
                                                stroke="#ffffff"
                                                strokeWidth={0.9}
                                            />
                                        );
                                    })}

                                {/* Sarpras Pendidikan */}
                                {showTkn &&
                                    tknData.map((f, idx) => {
                                        const [lon, lat] = f.geometry.coordinates;
                                        if (!inBbox(lon, lat)) return null;
                                        const [px, py] = project(lon, lat);
                                        return <circle key={`tkn-${idx}`} cx={px} cy={py} r={3.5} fill="#f57c00" stroke="#ffffff" strokeWidth={0.8} />;
                                    })}
                                {showSdn &&
                                    sdnData.map((f, idx) => {
                                        const [lon, lat] = f.geometry.coordinates;
                                        if (!inBbox(lon, lat)) return null;
                                        const [px, py] = project(lon, lat);
                                        return <circle key={`sdn-${idx}`} cx={px} cy={py} r={2.7} fill="#2563eb" stroke="#ffffff" strokeWidth={0.7} />;
                                    })}
                                {showSmpn &&
                                    smpnData.map((f, idx) => {
                                        const [lon, lat] = f.geometry.coordinates;
                                        if (!inBbox(lon, lat)) return null;
                                        const [px, py] = project(lon, lat);
                                        return <circle key={`smpn-${idx}`} cx={px} cy={py} r={3.5} fill="#7c3aed" stroke="#ffffff" strokeWidth={0.8} />;
                                    })}

                                {/* PJU Senggigi Inti */}
                                {showPju &&
                                    pjuData.map((f, idx) => {
                                        const [lon, lat] = f.geometry.coordinates;
                                        if (!inBbox(lon, lat)) return null;
                                        const [px, py] = project(lon, lat);
                                        const isEks = f.properties?.status === 'Eksisting 2025';
                                        return (
                                            <circle
                                                key={`pju-${idx}`}
                                                cx={px}
                                                cy={py}
                                                r={2.5}
                                                fill={isEks ? '#eab308' : '#06b6d4'}
                                                stroke="#0f172a"
                                                strokeWidth={0.5}
                                            />
                                        );
                                    })}

                                {/* Batas Kecamatan (10) */}
                                {showBatasKec &&
                                    batasKecData.map((f, idx) => {
                                        const d = geomToPath(f.geometry, project);
                                        if (!d) return null;
                                        return (
                                            <path
                                                key={`batas-kec-${idx}`}
                                                d={d}
                                                fill="none"
                                                stroke="#1e3a8a"
                                                strokeWidth={1.8}
                                                strokeDasharray="6,2.5,1.5,2.5"
                                                strokeLinejoin="round"
                                            />
                                        );
                                    })}

                                {/* Titik Batas Administrasi */}
                                {showTitikBatas &&
                                    titikBatasData.map((f, idx) => {
                                        const [lon, lat] = f.geometry.coordinates;
                                        if (!inBbox(lon, lat)) return null;
                                        const [px, py] = project(lon, lat);
                                        const isTripoint = (f.properties?.JUMLAH_DESA_SIMPUL || 2) >= 3;
                                        return (
                                            <circle
                                                key={`titik-batas-${idx}`}
                                                cx={px}
                                                cy={py}
                                                r={isTripoint ? 3.8 : 2.6}
                                                fill={isTripoint ? '#dc2626' : '#7c3aed'}
                                                stroke="#ffffff"
                                                strokeWidth={0.9}
                                            />
                                        );
                                    })}

                                {/* Labels */}
                                {showLabels &&
                                    (selectedKec === 'ALL'
                                        ? // Show Kecamatan labels at county level
                                          Object.entries(
                                              focusedFeatures.reduce<Record<string, { sx: number; sy: number; n: number }>>((acc, f) => {
                                                  const k = normKec(f.properties?.KECAMATAN || '');
                                                  const c = getFeatureCentroid(f.geometry);
                                                  if (!k || !c) return acc;
                                                  if (!acc[k]) acc[k] = { sx: 0, sy: 0, n: 0 };
                                                  acc[k].sx += c[0];
                                                  acc[k].sy += c[1];
                                                  acc[k].n += 1;
                                                  return acc;
                                              }, {})
                                          ).map(([k, v]) => {
                                              const [px, py] = project(v.sx / v.n, v.sy / v.n);
                                              return (
                                                  <text
                                                      key={`lbl-k-${k}`}
                                                      x={px}
                                                      y={py}
                                                      textAnchor="middle"
                                                      fontSize="10"
                                                      fontWeight="800"
                                                      fill="#0f172a"
                                                      stroke="#ffffff"
                                                      strokeWidth="2.5"
                                                      paintOrder="stroke"
                                                  >
                                                      KEC. {k}
                                                  </text>
                                              );
                                          })
                                        : // Show Village labels when zoomed to Kecamatan/Desa
                                          focusedFeatures.map((f, idx) => {
                                              const c = getFeatureCentroid(f.geometry);
                                              if (!c) return null;
                                              const [px, py] = project(c[0], c[1]);
                                              return (
                                                  <text
                                                      key={`lbl-d-${idx}`}
                                                      x={px}
                                                      y={py}
                                                      textAnchor="middle"
                                                      fontSize="8.5"
                                                      fontWeight="700"
                                                      fill={f.properties?.STATUS_DESA === 'Desa Persiapan' ? '#86198f' : '#0f172a'}
                                                      stroke="#ffffff"
                                                      strokeWidth="2"
                                                      paintOrder="stroke"
                                                  >
                                                      {f.properties?.STATUS_DESA === 'Desa Persiapan'
                                                          ? `Desa Persiapan ${String(f.properties?.DESA || '').replace(/^(desa\s+)?persiapan\s+/i, '').trim()}`
                                                          : f.properties?.DESA}
                                                  </text>
                                              );
                                          }))}
                            </svg>
                        </div>

                        {/* Cartographic Sidebar (Right 3 cols) */}
                        <div className="col-span-3 border-2 border-slate-800 p-2 flex flex-col justify-between gap-1.5 text-[9px] bg-white overflow-hidden">
                            {/* Compass & Scale Bar */}
                            <div className="border-b border-slate-300 pb-1.5 flex items-center justify-between gap-2">
                                <div className="flex flex-col items-center">
                                    <span className="font-black text-[10px]">U</span>
                                    <svg width="26" height="26" viewBox="0 0 24 24">
                                        <polygon points="12,2 15,12 12,10 9,12" fill="#0f172a" />
                                        <polygon points="12,22 15,12 12,14 9,12" fill="#cbd5e1" stroke="#0f172a" strokeWidth="0.8" />
                                    </svg>
                                </div>
                                <div className="flex-1">
                                    <div className="font-bold uppercase text-[8px] text-slate-500 mb-0.5">Skala Batang</div>
                                    <div className="flex h-2 border border-slate-800 w-full">
                                        <div className="w-1/4 bg-slate-900" />
                                        <div className="w-1/4 bg-white" />
                                        <div className="w-1/4 bg-slate-900" />
                                        <div className="w-1/4 bg-white" />
                                    </div>
                                    <div className="flex justify-between text-[8px] font-bold mt-0.5">
                                        <span>0</span>
                                        <span>{scaleBarInfo.label}</span>
                                    </div>
                                </div>
                            </div>

                            {/* Sistem Koordinat */}
                            <div className="border-b border-slate-300 pb-1.5">
                                <div className="font-extrabold uppercase text-[9px] text-slate-800 mb-0.5">Sistem Koordinat</div>
                                <div className="text-[8px] text-slate-600 leading-snug">
                                    <div>Proyeksi: Geografis (WGS 84)</div>
                                    <div>Kode EPSG: 4326 · Tahun: {filterYear}</div>
                                    <div>Skenario: {selectedVersion}</div>
                                </div>
                            </div>

                            {/* Legenda Dinamis */}
                            <div className="border-b border-slate-300 pb-1.5 flex-1 overflow-hidden">
                                <div className="font-extrabold uppercase text-[9px] text-slate-800 mb-1">Legenda</div>
                                <div className="space-y-1 text-[8px]">
                                    {dynamicLegend.pointAndLineItems.map((li, idx) => (
                                        <div key={`leg-${idx}`} className="flex items-center gap-1.5">
                                            {li.kind === 'line' ? (
                                                <span className="w-3 h-0.5 inline-block shrink-0" style={{ backgroundColor: li.color }} />
                                            ) : li.kind === 'box' ? (
                                                <span
                                                    className="w-3 h-2.5 inline-block shrink-0"
                                                    style={{
                                                        backgroundColor: li.color === 'transparent' ? 'transparent' : li.color,
                                                        border: `1.5px solid ${li.stroke || '#475569'}`
                                                    }}
                                                />
                                            ) : (
                                                <span
                                                    className="w-2.5 h-2.5 rounded-full inline-block shrink-0 border border-slate-700"
                                                    style={{ backgroundColor: li.color }}
                                                />
                                            )}
                                            <span className="truncate">{li.label}</span>
                                        </div>
                                    ))}

                                    {dynamicLegend.thematicGrid.length > 0 && (
                                        <div className="pt-1 border-t border-slate-200 grid grid-cols-2 gap-x-1 gap-y-0.5">
                                            {dynamicLegend.thematicGrid.map((item) => (
                                                <div key={item.label} className="flex items-center gap-1 truncate">
                                                    <span className="w-2.5 h-2 shrink-0 border border-slate-500" style={{ backgroundColor: item.color }} />
                                                    <span className="truncate text-[7.5px]">{item.label}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    <div className="mt-1 px-1.5 py-1 rounded bg-sky-50 border border-sky-200">
                                        <div className="text-[7px] font-bold uppercase text-sky-700 leading-tight truncate">{dynamicLuasSummary.label}</div>
                                        <div className="text-[8.5px] font-black text-slate-900 leading-tight">{dynamicLuasSummary.value}</div>
                                    </div>
                                </div>
                            </div>

                            {/* Inset Peta */}
                            <div className="border-b border-slate-300 pb-1.5">
                                <div className="font-extrabold uppercase text-[8.5px] text-slate-800 mb-0.5">
                                    {selectedDesa !== 'ALL' && activeKecForDesa !== 'ALL'
                                        ? `Inset Kec. ${activeKecForDesa}`
                                        : 'Inset Lombok Barat'}
                                </div>
                                <div className="border border-slate-400 bg-[#e3f2fd] flex items-center justify-center">
                                    <svg ref={insetSvgRef} viewBox="0 0 170 110" className="w-full h-20">
                                        {selectedDesa === 'ALL' &&
                                            neighborsData.map((nf, idx) => {
                                                const d = geomToPath(nf.geometry, insetProject);
                                                return d ? <path key={`ins-n-${idx}`} d={d} fill="#e2e8f0" stroke="#94a3b8" strokeWidth={0.35} /> : null;
                                            })}
                                        {insetFeatures.map((f, idx) => {
                                            const d = geomToPath(f.geometry, insetProject);
                                            if (!d) return null;
                                            const isHighlight =
                                                (selectedDesa !== 'ALL' && String(f.properties?.DESA || '').trim().toUpperCase() === selectedDesa.toUpperCase()) ||
                                                (selectedDesa === 'ALL' && selectedKec !== 'ALL' && normKec(f.properties?.KECAMATAN || '') === selectedKec);
                                            return (
                                                <path
                                                    key={`ins-${idx}`}
                                                    d={d}
                                                    fill={isHighlight ? '#f97316' : '#cbd5e1'}
                                                    stroke="#475569"
                                                    strokeWidth={isHighlight ? 0.8 : 0.4}
                                                />
                                            );
                                        })}
                                        {(() => {
                                            const [x1, y2] = insetProject(bbox.minX, bbox.minY);
                                            const [x2, y1] = insetProject(bbox.maxX, bbox.maxY);
                                            return (
                                                <rect
                                                    x={Math.max(1, x1)}
                                                    y={Math.max(1, y1)}
                                                    width={Math.max(6, x2 - x1)}
                                                    height={Math.max(6, y2 - y1)}
                                                    fill="rgba(220,38,38,0.12)"
                                                    stroke="#dc2626"
                                                    strokeWidth={1.3}
                                                />
                                            );
                                        })()}
                                    </svg>
                                </div>
                            </div>

                            {/* Sumber Data */}
                            <div>
                                <div className="font-extrabold uppercase text-[8.5px] text-slate-800 mb-0.5">Sumber Data</div>
                                <div className="text-[7.5px] text-slate-600 leading-tight space-y-0.5">
                                    <div>1. Peta RBI Skala 1:25.000 (BIG)</div>
                                    <div>2. Database SI-GADES Bapperida Lobar</div>
                                    <div>3. Layer Jalan &amp; Sarpras Kab. Lobar</div>
                                    <div className="pt-0.5 font-semibold text-slate-700">
                                        Dicetak: {new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default MapPrintModal;
