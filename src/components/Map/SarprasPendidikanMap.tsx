import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
    MapContainer as LMapContainer,
    TileLayer,
    ZoomControl,
    Marker,
    Popup,
    Circle,
    GeoJSON
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import {
    Map as MapIcon,
    Satellite,
    Mountain,
    Navigation,
    Loader2,
    Layers,
    LayoutGrid,
    GraduationCap,
    Search,
    MapPin,
    ExternalLink,
    AlertTriangle,
    ChevronLeft,
    ChevronRight,
    RotateCcw,
    Check,
    Globe
} from 'lucide-react';
import SearchControl from './SearchControl';

const CENTER: [number, number] = [-8.645, 116.125];
const ZOOM = 11;

type JenjangKey = 'tkn' | 'sdn' | 'smpn';

interface SarprasFeatureProperties {
    uid?: string;
    layerKey?: JenjangKey;
    fid: number;
    kode: string;
    nama: string;
    jenjang: string;
    kategori: string;
    desa: string;
    kecamatan: string;
    kabupaten: string;
    alokasi: string;
    sumber: string;
    output: string;
    latitude: number;
    longitude: number;
    latitude_dms: string;
    longitude_dms: string;
    autoFilledLocation?: boolean;
    needsNameVerification?: boolean;
    possibleDuplicate?: boolean;
}

interface SarprasFeature {
    type: 'Feature';
    properties: SarprasFeatureProperties;
    geometry: {
        type: 'Point';
        coordinates: [number, number];
    };
}

interface SarprasGeoJSON {
    type: 'FeatureCollection';
    name?: string;
    features: SarprasFeature[];
}

const iconCache: Record<string, L.DivIcon> = {};

const getSarprasIcon = (layerKey: JenjangKey, isSelected: boolean, needsReview?: boolean) => {
    const cacheKey = `${layerKey}-${isSelected ? 'sel' : 'def'}-${needsReview ? 'warn' : 'ok'}`;
    if (iconCache[cacheKey]) return iconCache[cacheKey];

    const bg = needsReview
        ? '#dc2626'
        : isSelected
            ? '#0284c7'
            : layerKey === 'tkn'
                ? '#f57c00'
                : layerKey === 'sdn'
                    ? '#2563eb'
                    : '#7c3aed';

    const ring = isSelected
        ? 'box-shadow:0 0 0 4px rgba(2,132,199,0.35),0 6px 14px rgba(0,0,0,0.3);'
        : 'box-shadow:0 3px 8px rgba(0,0,0,0.28);';

    const size = isSelected ? 34 : layerKey === 'sdn' ? 24 : 28;
    const svgSize = isSelected ? 17 : layerKey === 'sdn' ? 12 : 14;

    const icon = L.divIcon({
        className: 'custom-sarpras-marker',
        html: `
            <div style="
                width:${size}px;
                height:${size}px;
                border-radius:9999px;
                background:${bg};
                border:2px solid #ffffff;
                display:flex;
                align-items:center;
                justify-content:center;
                color:#ffffff;
                ${ring}
            ">
                <svg xmlns="http://www.w3.org/2000/svg" width="${svgSize}" height="${svgSize}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M22 10v6M2 10l10-5 10 5-10 5z"/>
                    <path d="M6 12v5c3 3 9 3 12 0v-5"/>
                </svg>
            </div>
        `,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        popupAnchor: [0, -(size / 2)]
    });

    iconCache[cacheKey] = icon;
    return icon;
};

const normalizeName = (name: string) => {
    if (!name) return '';
    return name
        .toLowerCase()
        .replace(/^desa\s+/, '')
        .replace(/^kelurahan\s+/, '')
        .replace(/^kel\.\s+/, '')
        .trim();
};

const SarprasPendidikanMap: React.FC = () => {
    const [activeLayer, setActiveLayer] = useState<'streets' | 'satellite' | 'terrain' | 'google_streets' | 'google_hybrid'>('streets');
    const [showBatasDesa, setShowBatasDesa] = useState(true);
    const [batasDesaData, setBatasDesaData] = useState<any>(null);
    const [showBatasKecamatan, setShowBatasKecamatan] = useState(true);
    const [batasKecamatanData, setBatasKecamatanData] = useState<any>(null);
    const [tknData, setTknData] = useState<SarprasFeature[]>([]);
    const [sdnData, setSdnData] = useState<SarprasFeature[]>([]);
    const [smpnData, setSmpnData] = useState<SarprasFeature[]>([]);
    const [visibleJenjang, setVisibleJenjang] = useState<Record<JenjangKey, boolean>>({
        tkn: true,
        sdn: true,
        smpn: true
    });
    const [isLoading, setIsLoading] = useState(true);

    const [selectedKecamatan, setSelectedKecamatan] = useState<string>('Semua');
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [selectedUid, setSelectedUid] = useState<string | null>(null);
    const [isPanelOpen, setIsPanelOpen] = useState(true);

    const [userLocation, setUserLocation] = useState<[number, number] | null>(null);
    const [isLocating, setIsLocating] = useState(false);

    const mapRef = useRef<L.Map>(null);
    const markerRefs = useRef<Record<string, L.Marker | null>>({});

    useEffect(() => {
        Promise.all([
            fetch('/batas_desa.json').then(res => res.json()).catch(() => null),
            fetch('/batas_kecamatan.geojson').then(res => res.json()).catch(() => null),
            fetch('/sarpras_pendidikan_tkn.geojson').then(res => res.json()).catch(() => null),
            fetch('/sarpras_pendidikan_sdn.geojson').then(res => res.json()).catch(() => null),
            fetch('/sarpras_pendidikan_smpn.geojson').then(res => res.json()).catch(() => null)
        ]).then(([batas, batasKec, tkn, sdn, smpn]: [any, any, SarprasGeoJSON | null, SarprasGeoJSON | null, SarprasGeoJSON | null]) => {
            if (batas) setBatasDesaData(batas);
            if (batasKec) setBatasKecamatanData(batasKec);
            if (tkn?.features) {
                setTknData(
                    tkn.features.map(f => ({
                        ...f,
                        properties: { ...f.properties, uid: `tkn-${f.properties.fid}`, layerKey: 'tkn' }
                    }))
                );
            }
            if (sdn?.features) {
                setSdnData(
                    sdn.features.map(f => ({
                        ...f,
                        properties: { ...f.properties, uid: `sdn-${f.properties.fid}`, layerKey: 'sdn' }
                    }))
                );
            }
            if (smpn?.features) {
                setSmpnData(
                    smpn.features.map(f => ({
                        ...f,
                        properties: { ...f.properties, uid: `smpn-${f.properties.fid}`, layerKey: 'smpn' }
                    }))
                );
            }
            setIsLoading(false);
        });
    }, []);

    useEffect(() => {
        if (userLocation && mapRef.current) {
            mapRef.current.flyTo(userLocation, 15);
        }
    }, [userLocation]);

    const activeLayerFeatures = useMemo(() => {
        const combined: SarprasFeature[] = [];
        if (visibleJenjang.tkn) combined.push(...tknData);
        if (visibleJenjang.sdn) combined.push(...sdnData);
        if (visibleJenjang.smpn) combined.push(...smpnData);
        return combined;
    }, [tknData, sdnData, smpnData, visibleJenjang]);

    const kecamatanList = useMemo(() => {
        const unique = Array.from(
            new Set(activeLayerFeatures.map(f => f.properties.kecamatan).filter(Boolean))
        ).sort();
        return ['Semua', ...unique];
    }, [activeLayerFeatures]);

    const filteredFeatures = useMemo(() => {
        return activeLayerFeatures.filter(f => {
            const props = f.properties;
            const matchKec =
                selectedKecamatan === 'Semua' ||
                props.kecamatan.toLowerCase() === selectedKecamatan.toLowerCase();
            const q = searchQuery.trim().toLowerCase();
            const matchSearch =
                !q ||
                props.nama.toLowerCase().includes(q) ||
                props.desa.toLowerCase().includes(q) ||
                props.kecamatan.toLowerCase().includes(q) ||
                (props.kode || '').toLowerCase().includes(q);
            return matchKec && matchSearch;
        });
    }, [activeLayerFeatures, selectedKecamatan, searchQuery]);

    // Hitung jumlah TKN, SDN & SMPN per desa untuk popup batas desa
    const countsByDesa = useMemo(() => {
        const counts: Record<string, { tkn: number; sdn: number; smpn: number }> = {};
        const addCount = (features: SarprasFeature[], keyName: 'tkn' | 'sdn' | 'smpn') => {
            features.forEach(f => {
                const key = normalizeName(f.properties.desa);
                if (!key) return;
                if (!counts[key]) counts[key] = { tkn: 0, sdn: 0, smpn: 0 };
                counts[key][keyName] += 1;
            });
        };
        addCount(tknData, 'tkn');
        addCount(sdnData, 'sdn');
        addCount(smpnData, 'smpn');
        return counts;
    }, [tknData, sdnData, smpnData]);

    const toggleJenjang = (key: JenjangKey) => {
        setVisibleJenjang(prev => ({ ...prev, [key]: !prev[key] }));
        setSelectedUid(null);
    };

    const handleSelectFeature = (feature: SarprasFeature) => {
        const { uid, latitude, longitude } = feature.properties;
        if (!uid) return;
        setSelectedUid(uid);
        if (mapRef.current) {
            mapRef.current.flyTo([latitude, longitude], 16, { duration: 0.9 });
        }
        setTimeout(() => {
            const marker = markerRefs.current[uid];
            if (marker) marker.openPopup();
        }, 450);
    };

    const handleResetView = () => {
        setSelectedUid(null);
        setSelectedKecamatan('Semua');
        setSearchQuery('');
        setVisibleJenjang({ tkn: true, sdn: true, smpn: true });
        if (mapRef.current) {
            mapRef.current.flyTo(CENTER, ZOOM, { duration: 0.8 });
        }
    };

    const handleMyLocation = () => {
        setIsLocating(true);
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                setUserLocation([pos.coords.latitude, pos.coords.longitude]);
                setIsLocating(false);
            },
            () => setIsLocating(false)
        );
    };

    const layers = {
        streets: {
            url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
            attribution: '&copy; OSM',
            name: 'Peta Jalan',
            icon: <MapIcon size={20} />,
            color: 'bg-blue-500'
        },
        satellite: {
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            attribution: '&copy; Esri',
            name: 'Satelit',
            icon: <Satellite size={20} />,
            color: 'bg-emerald-600'
        },
        terrain: {
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
            attribution: '&copy; Esri',
            name: 'Topografi',
            icon: <Mountain size={20} />,
            color: 'bg-amber-600'
        },
        google_streets: {
            url: 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
            attribution: '&copy; Google Maps',
            name: 'Google Maps',
            icon: <Globe size={20} />,
            color: 'bg-red-600'
        },
        google_hybrid: {
            url: 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
            attribution: '&copy; Google Hybrid',
            name: 'Google Hybrid',
            icon: <Satellite size={20} />,
            color: 'bg-indigo-600'
        }
    };

    const totalAll = tknData.length + sdnData.length + smpnData.length;

    return (
        <div className="w-full h-full relative z-0">
            <LMapContainer center={CENTER} zoom={ZOOM} className="w-full h-full" zoomControl={false} ref={mapRef}>
                <TileLayer attribution={layers[activeLayer].attribution} url={layers[activeLayer].url} />
                <ZoomControl position="bottomright" />
                <SearchControl />

                {/* Batas Desa Layer (133 Desa: 122 Definitif + 11 Desa Persiapan) */}
                {showBatasDesa && batasDesaData && (
                    <GeoJSON
                        key={`batas-sarpras-${tknData.length}-${sdnData.length}-${smpnData.length}`}
                        data={batasDesaData}
                        style={(feature) => {
                            const isPersiapan = feature?.properties?.STATUS_DESA === 'Desa Persiapan';
                            const desaKey = normalizeName(feature?.properties?.DESA || '');
                            const c = countsByDesa[desaKey];
                            const total = (c?.tkn || 0) + (c?.sdn || 0) + (c?.smpn || 0);
                            return {
                                color: isPersiapan ? '#c026d3' : '#f97316',
                                weight: isPersiapan ? 2.8 : (total > 0 ? 2 : 1.5),
                                dashArray: isPersiapan ? '6, 4' : undefined,
                                opacity: isPersiapan ? 0.95 : 0.85,
                                fillColor: isPersiapan ? '#d946ef' : (total > 0 ? '#fb923c' : '#fdba74'),
                                fillOpacity: isPersiapan ? 0.28 : (total > 0 ? 0.14 : 0.08)
                            };
                        }}
                        onEachFeature={(feature, layer) => {
                            if (feature.properties && feature.properties.DESA) {
                                const desaNameStr = feature.properties.DESA;
                                const isPersiapan = feature.properties.STATUS_DESA === 'Desa Persiapan';
                                const cleanDesaName = desaNameStr.replace(/^(desa\s+)?persiapan\s+/i, '').trim();
                                const displayDesaTitle = isPersiapan ? `Desa Persiapan ${cleanDesaName}` : `Desa ${desaNameStr}`;
                                const desaKey = normalizeName(desaNameStr);
                                const c = countsByDesa[desaKey] || { tkn: 0, sdn: 0, smpn: 0 };
                                layer.bindPopup(`
                                    <div class="p-1 min-w-[205px]">
                                        <div class="flex items-center justify-between gap-2 border-b pb-1 mb-2">
                                            <h4 class="font-bold ${isPersiapan ? 'text-fuchsia-700' : 'text-lobar-blue'} text-sm">${displayDesaTitle}</h4>
                                            ${isPersiapan ? '<span class="px-1.5 py-0.5 rounded text-[8px] font-bold bg-fuchsia-100 text-fuchsia-700 border border-fuchsia-200 uppercase whitespace-nowrap">Persiapan</span>' : ''}
                                        </div>
                                        <div class="space-y-1">
                                            <div class="flex justify-between items-center gap-4">
                                                <span class="text-[10px] text-slate-500 uppercase font-bold">Kecamatan</span>
                                                <span class="text-xs font-semibold text-slate-700">${feature.properties.KECAMATAN || '-'}</span>
                                            </div>
                                            <div class="flex justify-between items-center gap-4">
                                                <span class="text-[10px] text-slate-500 uppercase font-bold">TK Negeri</span>
                                                <span class="text-xs font-extrabold text-amber-600">${c.tkn} Unit</span>
                                            </div>
                                            <div class="flex justify-between items-center gap-4">
                                                <span class="text-[10px] text-slate-500 uppercase font-bold">SD Negeri</span>
                                                <span class="text-xs font-extrabold text-blue-600">${c.sdn} Unit</span>
                                            </div>
                                            <div class="flex justify-between items-center gap-4">
                                                <span class="text-[10px] text-slate-500 uppercase font-bold">SMP Negeri</span>
                                                <span class="text-xs font-extrabold text-violet-600">${c.smpn} Unit</span>
                                            </div>
                                        </div>
                                    </div>
                                `);
                            }
                            layer.on({
                                mouseover: (e) => {
                                    e.target.setStyle({ fillOpacity: 0.28, weight: 2.5 });
                                },
                                mouseout: (e) => {
                                    const desaKey = normalizeName(feature?.properties?.DESA || '');
                                    const c = countsByDesa[desaKey];
                                    const total = (c?.tkn || 0) + (c?.sdn || 0) + (c?.smpn || 0);
                                    e.target.setStyle({
                                        fillOpacity: total > 0 ? 0.14 : 0.05,
                                        weight: total > 0 ? 2 : 1.5
                                    });
                                }
                            });
                        }}
                    />
                )}

                {/* Batas Kecamatan Layer (10 Kecamatan Update 2026) */}
                {showBatasKecamatan && batasKecamatanData && (
                    <GeoJSON
                        key={`batas-kec-sarpras-${showBatasDesa ? 'overlay' : 'solo'}`}
                        data={batasKecamatanData}
                        interactive={!showBatasDesa}
                        style={() => ({
                            color: '#1e3a8a',
                            weight: showBatasDesa ? 2.6 : 2.8,
                            dashArray: '8, 4, 2, 4',
                            opacity: 0.9,
                            fill: !showBatasDesa,
                            fillColor: '#1d4ed8',
                            fillOpacity: showBatasDesa ? 0 : 0.08
                        })}
                        onEachFeature={(feature, layer) => {
                            if (showBatasDesa) return;
                            const p = feature.properties || {};
                            layer.bindPopup(`
                                <div class="p-1 min-w-[205px]">
                                    <div class="text-[9px] font-bold uppercase tracking-wider text-blue-600">Batas Administrasi Kecamatan</div>
                                    <h4 class="font-extrabold text-slate-900 text-sm border-b pb-1 mb-2">Kecamatan ${p.KECAMATAN || '-'}</h4>
                                    <div class="space-y-1.5 text-[11px]">
                                        <div class="flex justify-between items-center gap-4">
                                            <span class="text-[9px] text-slate-500 uppercase font-bold">Luas Wilayah</span>
                                            <span class="font-extrabold text-blue-800">${p.LUAS_KM2 != null ? Number(p.LUAS_KM2).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'} Km²</span>
                                        </div>
                                        <div class="flex justify-between items-center gap-4">
                                            <span class="text-[9px] text-slate-500 uppercase font-bold">Luas (Hektar)</span>
                                            <span class="font-semibold text-slate-700">${p.LUAS_HA != null ? Number(p.LUAS_HA).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'} Ha</span>
                                        </div>
                                    </div>
                                </div>
                            `);
                        }}
                    />
                )}

                {/* Marker Sarpras Pendidikan (TKN & SDN) */}
                {filteredFeatures.map((feature) => {
                    const p = feature.properties;
                    const uid = p.uid || `${p.layerKey}-${p.fid}`;
                    const layerKey = p.layerKey || 'tkn';
                    const hasWarning = Boolean(p.needsNameVerification || p.possibleDuplicate);

                    return (
                        <Marker
                            key={uid}
                            position={[p.latitude, p.longitude]}
                            icon={getSarprasIcon(layerKey, selectedUid === uid, p.needsNameVerification)}
                            ref={(ref) => {
                                markerRefs.current[uid] = ref;
                            }}
                            eventHandlers={{
                                click: () => setSelectedUid(uid)
                            }}
                        >
                            <Popup maxWidth={300}>
                                <div className="p-1 min-w-[235px]">
                                    <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2 mb-2">
                                        <div>
                                            <div className="flex items-center gap-1.5 mb-1">
                                                <span className={`inline-block px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                                                    layerKey === 'tkn'
                                                        ? 'bg-amber-100 text-amber-800'
                                                        : layerKey === 'sdn'
                                                            ? 'bg-blue-100 text-blue-800'
                                                            : 'bg-violet-100 text-violet-800'
                                                }`}>
                                                    {p.jenjang}
                                                </span>
                                                {p.kode && (
                                                    <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-100 text-slate-600">
                                                        {p.kode}
                                                    </span>
                                                )}
                                            </div>
                                            <h4 className="font-bold text-slate-900 text-sm leading-tight">
                                                {p.nama}
                                            </h4>
                                        </div>
                                    </div>

                                    {hasWarning && (
                                        <div className="mb-2 px-2 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[10px] text-amber-800 flex items-start gap-1.5">
                                            <AlertTriangle size={12} className="shrink-0 mt-0.5 text-amber-600" />
                                            <span>
                                                {p.needsNameVerification
                                                    ? `Nama sekolah kosong pada KML asli (FID ${p.fid}), perlu verifikasi lapangan.`
                                                    : `Kode ${p.kode} terdeteksi ganda pada data sumber (FID ${p.fid}), perlu pengecekan duplikat.`}
                                            </span>
                                        </div>
                                    )}

                                    <div className="space-y-1.5 text-xs">
                                        <div className="flex justify-between gap-3">
                                            <span className="text-[10px] text-slate-500 uppercase font-bold">Desa</span>
                                            <span className="font-semibold text-slate-800 text-right">
                                                {p.desa || '-'}
                                                {p.autoFilledLocation && (
                                                    <span className="ml-1 text-[9px] text-sky-600 font-normal">(auto)</span>
                                                )}
                                            </span>
                                        </div>
                                        <div className="flex justify-between gap-3">
                                            <span className="text-[10px] text-slate-500 uppercase font-bold">Kecamatan</span>
                                            <span className="font-semibold text-slate-800 text-right">{p.kecamatan || '-'}</span>
                                        </div>
                                        <div className="flex justify-between gap-3">
                                            <span className="text-[10px] text-slate-500 uppercase font-bold">Alokasi</span>
                                            <span className="font-medium text-slate-700 text-right">{p.alokasi || '-'}</span>
                                        </div>
                                        <div className="flex justify-between gap-3">
                                            <span className="text-[10px] text-slate-500 uppercase font-bold">Sumber</span>
                                            <span className="font-medium text-slate-700 text-right">{p.sumber || '-'}</span>
                                        </div>
                                        <div className="flex justify-between gap-3">
                                            <span className="text-[10px] text-slate-500 uppercase font-bold">Output</span>
                                            <span className="font-medium text-slate-700 text-right">{p.output || '-'}</span>
                                        </div>
                                        <div className="pt-1.5 mt-1.5 border-t border-slate-100 text-[10px] text-slate-500">
                                            <div>Koordinat: <span className="font-mono text-slate-700">{p.latitude}, {p.longitude}</span></div>
                                            <div className="text-[9px] text-slate-400">{p.latitude_dms} · {p.longitude_dms}</div>
                                        </div>
                                    </div>

                                    <a
                                        href={`https://www.google.com/maps?q=${p.latitude},${p.longitude}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="mt-2.5 w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#002e5d] text-white text-[11px] font-semibold hover:bg-[#004080] transition-colors"
                                    >
                                        <ExternalLink size={12} />
                                        Buka di Google Maps
                                    </a>
                                </div>
                            </Popup>
                        </Marker>
                    );
                })}

                {userLocation && (
                    <>
                        <Marker position={userLocation}>
                            <Popup>Lokasi Anda</Popup>
                        </Marker>
                        <Circle center={userLocation} radius={100} pathOptions={{ color: '#009FE3', fillOpacity: 0.2 }} />
                    </>
                )}
            </LMapContainer>

            {/* Panel Daftar & Layer Filter Sarpras Pendidikan */}
            <div className="absolute top-16 left-4 z-[400] flex items-start gap-2">
                {isPanelOpen ? (
                    <div className="w-72 sm:w-80 max-h-[calc(100vh-11rem)] bg-white/95 backdrop-blur-md rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
                        {/* Header Panel */}
                        <div className="bg-gradient-to-r from-[#002e5d] to-[#004080] text-white px-4 py-3 flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <div className="p-1.5 rounded-lg bg-amber-400/20 text-amber-300">
                                    <GraduationCap size={18} />
                                </div>
                                <div>
                                    <h3 className="text-xs font-extrabold uppercase tracking-wider leading-tight">
                                        Sarpras Pendidikan
                                    </h3>
                                    <p className="text-[10px] text-sky-200">
                                        Lombok Barat · {totalAll} Unit Terdata
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-1">
                                <button
                                    onClick={handleResetView}
                                    className="p-1.5 rounded-lg hover:bg-white/15 text-sky-200 hover:text-white transition-colors"
                                    title="Reset tampilan & filter"
                                >
                                    <RotateCcw size={14} />
                                </button>
                                <button
                                    onClick={() => setIsPanelOpen(false)}
                                    className="p-1.5 rounded-lg hover:bg-white/15 text-sky-200 hover:text-white transition-colors"
                                    title="Sembunyikan panel"
                                >
                                    <ChevronLeft size={16} />
                                </button>
                            </div>
                        </div>

                        {/* Layer Filter Jenjang */}
                        <div className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                                    Layer Jenjang Sekolah
                                </span>
                                <span className="text-[10px] font-bold text-[#002e5d]">
                                    Tampil: {filteredFeatures.length}
                                </span>
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                                <button
                                    onClick={() => toggleJenjang('tkn')}
                                    className={`flex items-center justify-between px-2 py-1.5 rounded-xl border text-left transition-all ${
                                        visibleJenjang.tkn
                                            ? 'bg-amber-50 border-amber-400 text-amber-900 shadow-sm'
                                            : 'bg-white border-slate-200 text-slate-400 hover:bg-slate-100'
                                    }`}
                                >
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className={`w-2 h-2 rounded-full shrink-0 ${visibleJenjang.tkn ? 'bg-[#f57c00]' : 'bg-slate-300'}`} />
                                        <div className="truncate">
                                            <div className="text-[10px] font-bold leading-tight">TKN</div>
                                            <div className="text-[9px] opacity-75">{tknData.length}</div>
                                        </div>
                                    </div>
                                    {visibleJenjang.tkn && <Check size={11} className="text-amber-600 shrink-0" />}
                                </button>

                                <button
                                    onClick={() => toggleJenjang('sdn')}
                                    className={`flex items-center justify-between px-2 py-1.5 rounded-xl border text-left transition-all ${
                                        visibleJenjang.sdn
                                            ? 'bg-blue-50 border-blue-400 text-blue-900 shadow-sm'
                                            : 'bg-white border-slate-200 text-slate-400 hover:bg-slate-100'
                                    }`}
                                >
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className={`w-2 h-2 rounded-full shrink-0 ${visibleJenjang.sdn ? 'bg-[#2563eb]' : 'bg-slate-300'}`} />
                                        <div className="truncate">
                                            <div className="text-[10px] font-bold leading-tight">SDN</div>
                                            <div className="text-[9px] opacity-75">{sdnData.length}</div>
                                        </div>
                                    </div>
                                    {visibleJenjang.sdn && <Check size={11} className="text-blue-600 shrink-0" />}
                                </button>

                                <button
                                    onClick={() => toggleJenjang('smpn')}
                                    className={`flex items-center justify-between px-2 py-1.5 rounded-xl border text-left transition-all ${
                                        visibleJenjang.smpn
                                            ? 'bg-violet-50 border-violet-400 text-violet-900 shadow-sm'
                                            : 'bg-white border-slate-200 text-slate-400 hover:bg-slate-100'
                                    }`}
                                >
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className={`w-2 h-2 rounded-full shrink-0 ${visibleJenjang.smpn ? 'bg-[#7c3aed]' : 'bg-slate-300'}`} />
                                        <div className="truncate">
                                            <div className="text-[10px] font-bold leading-tight">SMPN</div>
                                            <div className="text-[9px] opacity-75">{smpnData.length}</div>
                                        </div>
                                    </div>
                                    {visibleJenjang.smpn && <Check size={11} className="text-violet-600 shrink-0" />}
                                </button>
                            </div>
                        </div>

                        {/* Filter & Search */}
                        <div className="p-3 space-y-2 border-b border-slate-200">
                            <div className="relative">
                                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Cari nama sekolah, kode, atau desa..."
                                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:border-sky-500 bg-slate-50 focus:bg-white transition-colors"
                                />
                            </div>
                            <select
                                value={selectedKecamatan}
                                onChange={(e) => setSelectedKecamatan(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:border-sky-500 bg-slate-50 focus:bg-white font-medium text-slate-700"
                            >
                                {kecamatanList.map(kec => (
                                    <option key={kec} value={kec}>
                                        {kec === 'Semua' ? 'Semua Kecamatan' : `Kec. ${kec}`}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Daftar Titik */}
                        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 custom-scrollbar">
                            {isLoading ? (
                                <div className="p-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                                    <Loader2 size={16} className="animate-spin text-sky-600" />
                                    Memuat data sarpras...
                                </div>
                            ) : !visibleJenjang.tkn && !visibleJenjang.sdn && !visibleJenjang.smpn ? (
                                <div className="p-6 text-center text-xs text-slate-400">
                                    Aktifkan minimal satu layer jenjang di atas untuk menampilkan sekolah.
                                </div>
                            ) : filteredFeatures.length === 0 ? (
                                <div className="p-6 text-center text-xs text-slate-400">
                                    Tidak ada data sekolah yang cocok.
                                </div>
                            ) : (
                                filteredFeatures.map((feature) => {
                                    const p = feature.properties;
                                    const uid = p.uid || `${p.layerKey}-${p.fid}`;
                                    const isSelected = selectedUid === uid;
                                    const layerKey = p.layerKey || 'tkn';
                                    const badgeLabel = layerKey === 'tkn' ? 'TKN' : layerKey === 'sdn' ? 'SDN' : 'SMPN';

                                    return (
                                        <button
                                            key={uid}
                                            onClick={() => handleSelectFeature(feature)}
                                            className={`w-full px-3.5 py-2.5 text-left flex items-start gap-2.5 transition-colors ${isSelected ? 'bg-sky-50 border-l-4 border-sky-600' : 'hover:bg-slate-50'}`}
                                        >
                                            <div className={`mt-0.5 p-1.5 rounded-lg shrink-0 ${
                                                p.needsNameVerification
                                                    ? 'bg-red-100 text-red-600'
                                                    : layerKey === 'tkn'
                                                        ? 'bg-amber-100 text-amber-700'
                                                        : layerKey === 'sdn'
                                                            ? 'bg-blue-100 text-blue-700'
                                                            : 'bg-violet-100 text-violet-700'
                                            }`}>
                                                <MapPin size={13} />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-xs font-bold text-slate-800 truncate">
                                                        {p.nama}
                                                    </span>
                                                </div>
                                                <div className="text-[10px] text-slate-500 truncate mt-0.5">
                                                    {badgeLabel} · Desa {p.desa || '-'} · Kec. {p.kecamatan || '-'}
                                                </div>
                                            </div>
                                        </button>
                                    );
                                })
                            )}
                        </div>

                        {/* Legenda Mini */}
                        <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[10px] text-slate-600">
                            <div className="flex items-center gap-1">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#f57c00] inline-block border border-white shadow-sm"></span>
                                <span>TKN</span>
                            </div>
                            <div className="flex items-center gap-1">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#2563eb] inline-block border border-white shadow-sm"></span>
                                <span>SDN</span>
                            </div>
                            <div className="flex items-center gap-1">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#7c3aed] inline-block border border-white shadow-sm"></span>
                                <span>SMPN</span>
                            </div>
                            <div className="flex items-center gap-1">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626] inline-block border border-white shadow-sm"></span>
                                <span>Verifikasi</span>
                            </div>
                        </div>
                    </div>
                ) : (
                    <button
                        onClick={() => setIsPanelOpen(true)}
                        className="bg-[#002e5d] text-white px-3 py-2.5 rounded-xl shadow-xl border border-white/15 flex items-center gap-2 hover:bg-[#004080] transition-colors"
                        title="Buka panel Sarpras Pendidikan"
                    >
                        <GraduationCap size={18} className="text-amber-300" />
                        <span className="text-xs font-bold">Sarpras ({filteredFeatures.length})</span>
                        <ChevronRight size={15} />
                    </button>
                )}
            </div>

            {/* Float Controls (Kanan Atas - Sama dengan Base Map Utama) */}
            <div className="absolute top-4 right-4 z-[400] flex flex-col gap-3">
                <div className="group relative">
                    <button
                        onClick={handleMyLocation}
                        className="bg-white p-2.5 rounded-lg shadow-xl border border-slate-200 hover:bg-slate-50 transition-colors"
                    >
                        {isLocating ? (
                            <Loader2 size={20} className="animate-spin text-lobar-blue" />
                        ) : (
                            <Navigation size={20} className={userLocation ? 'text-lobar-blue fill-current' : 'text-slate-600'} />
                        )}
                    </button>
                    <span className="absolute right-full mr-3 top-1/2 -translate-y-1/2 px-2 py-1 bg-slate-800 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
                        Lokasi Saya
                    </span>
                </div>

                <div className="group relative">
                    <button
                        onClick={() => setShowBatasDesa(!showBatasDesa)}
                        className={`p-2.5 rounded-lg shadow-xl border transition-all duration-300 ${showBatasDesa ? 'bg-orange-500 text-white border-orange-600' : 'bg-white text-slate-400 border-slate-200 hover:bg-slate-50'}`}
                    >
                        <Layers size={20} />
                    </button>
                    <span className="absolute right-full mr-3 top-1/2 -translate-y-1/2 px-2 py-1 bg-slate-800 text-white text-[10px] font-bold rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none shadow-xl">
                        {showBatasDesa ? 'Sembunyikan Batas Desa (133)' : 'Tampilkan Batas Desa (133)'}
                    </span>
                </div>

                <div className="group relative">
                    <button
                        onClick={() => setShowBatasKecamatan(!showBatasKecamatan)}
                        className={`p-2.5 rounded-lg shadow-xl border transition-all duration-300 ${showBatasKecamatan ? 'bg-blue-900 text-white border-blue-950' : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'}`}
                    >
                        <LayoutGrid size={20} />
                    </button>
                    <span className="absolute right-full mr-3 top-1/2 -translate-y-1/2 px-2 py-1 bg-slate-800 text-white text-[10px] font-bold rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none shadow-xl">
                        {showBatasKecamatan ? 'Sembunyikan Batas Kecamatan (10)' : 'Tampilkan Batas Kecamatan (10)'}
                    </span>
                </div>

                <div className="bg-white p-1.5 rounded-xl shadow-2xl border border-white/20 flex flex-col gap-1.5">
                    {(Object.keys(layers) as Array<keyof typeof layers>).map((key) => (
                        <div key={key} className="group relative">
                            <button
                                onClick={() => setActiveLayer(key)}
                                className={`p-2.5 rounded-lg transition-all duration-300 flex items-center justify-center
                                    ${activeLayer === key
                                        ? `${layers[key].color} text-white shadow-lg scale-105`
                                        : 'text-slate-400 hover:bg-slate-100 hover:text-slate-600'}`}
                            >
                                {layers[key].icon}
                            </button>
                            <span className="absolute right-full mr-3 top-1/2 -translate-y-1/2 px-2 py-1 bg-slate-800 text-white text-[10px] font-bold rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none shadow-xl">
                                {layers[key].name}
                            </span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default SarprasPendidikanMap;
