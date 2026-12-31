import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
    MapContainer as LMapContainer,
    TileLayer,
    ZoomControl,
    Marker,
    Popup,
    Circle,
    GeoJSON,
    Polyline,
    CircleMarker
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
    Route,
    Search,
    ChevronLeft,
    ChevronRight,
    RotateCcw,
    Check,
    Lightbulb,
    Globe
} from 'lucide-react';
import SearchControl from './SearchControl';

const CENTER: [number, number] = [-8.665, 116.12];
const ZOOM = 11;

type KondisiKey = 'mantap' | 'tidak_mantap' | 'belum_terdata';

interface RoadProperties {
    fid: number;
    nm_ruas: string;
    no_ruas: string;
    status: string;
    fungsi: string;
    kecamatan: string;
    desa: string;
    thn_data: number | null;
    panjang_km: number;
    panjang_geom_km: number;
    lbr_keras: number | null;
    tipe_keras: string;
    kon_baik: number | null;
    kon_sdg: number | null;
    kon_rgn: number | null;
    kon_rusak: number | null;
    kon_mntp: number | null;
    kon_t_mntp: number | null;
    kategori_kondisi: KondisiKey;
    lhrt: number | null;
    jns_pen: string;
    mendukung: string;
    jl_ds_stra: string;
    autoFilledLocation?: boolean;
}

interface RoadFeature {
    type: 'Feature';
    properties: RoadProperties;
    geometry: {
        type: 'LineString' | 'MultiLineString';
        coordinates: number[][] | number[][][];
    };
}

interface PjuFeature {
    type: 'Feature';
    properties: {
        id: string;
        nomor: string;
        nama: string;
        status: 'Eksisting 2025' | 'Usulan Baru';
        koridor: string;
        kecamatan: string;
        desa: string;
        spesifikasi: string;
        estimasi_indikatif?: boolean;
        latitude: number;
        longitude: number;
    };
    geometry: {
        type: 'Point';
        coordinates: [number, number];
    };
}

interface RoadGeoJSON {
    type: 'FeatureCollection';
    features: RoadFeature[];
}

const KONDISI_META: Record<KondisiKey, { label: string; short: string; color: string; badgeClass: string }> = {
    mantap: {
        label: 'Kondisi Mantap',
        short: 'Mantap',
        color: '#16a34a',
        badgeClass: 'bg-emerald-100 text-emerald-800'
    },
    tidak_mantap: {
        label: 'Tidak Mantap',
        short: 'Tdk Mantap',
        color: '#dc2626',
        badgeClass: 'bg-red-100 text-red-800'
    },
    belum_terdata: {
        label: 'Belum Terdata',
        short: 'Non-Kondisi',
        color: '#64748b',
        badgeClass: 'bg-slate-200 text-slate-700'
    }
};

const toLatLngPositions = (geometry: RoadFeature['geometry']): [number, number][] | [number, number][][] => {
    if (geometry.type === 'LineString') {
        return (geometry.coordinates as number[][]).map(([lng, lat]): [number, number] => [lat, lng]);
    }
    return (geometry.coordinates as number[][][]).map(part =>
        part.map(([lng, lat]): [number, number] => [lat, lng])
    );
};

const getFeatureBounds = (geometry: RoadFeature['geometry']): L.LatLngBounds | null => {
    const coords =
        geometry.type === 'LineString'
            ? (geometry.coordinates as number[][])
            : (geometry.coordinates as number[][][]).flat();
    if (!coords.length) return null;
    const latLngs = coords.map(([lng, lat]) => L.latLng(lat, lng));
    return L.latLngBounds(latLngs);
};

const InfrastrukturJalanMap: React.FC = () => {
    const [activeLayer, setActiveLayer] = useState<'streets' | 'satellite' | 'terrain' | 'google_streets' | 'google_hybrid'>('streets');
    const [showBatasDesa, setShowBatasDesa] = useState(true);
    const [batasDesaData, setBatasDesaData] = useState<any>(null);
    const [showBatasKecamatan, setShowBatasKecamatan] = useState(true);
    const [batasKecamatanData, setBatasKecamatanData] = useState<any>(null);
    const [roadsData, setRoadsData] = useState<RoadFeature[]>([]);
    const [pjuData, setPjuData] = useState<PjuFeature[]>([]);
    const [showPjuEksisting, setShowPjuEksisting] = useState(true);
    const [showPjuBaru, setShowPjuBaru] = useState(true);
    const [isLoading, setIsLoading] = useState(true);

    const [visibleKondisi, setVisibleKondisi] = useState<Record<KondisiKey, boolean>>({
        mantap: true,
        tidak_mantap: true,
        belum_terdata: true
    });
    const [selectedKecamatan, setSelectedKecamatan] = useState<string>('Semua');
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [selectedFid, setSelectedFid] = useState<number | null>(null);
    const [isPanelOpen, setIsPanelOpen] = useState(true);

    const [userLocation, setUserLocation] = useState<[number, number] | null>(null);
    const [isLocating, setIsLocating] = useState(false);

    const mapRef = useRef<L.Map>(null);
    const lineRefs = useRef<Record<number, L.Polyline | null>>({});

    useEffect(() => {
        Promise.all([
            fetch('/batas_desa.json').then(res => res.json()).catch(() => null),
            fetch('/batas_kecamatan.geojson').then(res => res.json()).catch(() => null),
            fetch('/jaringan_jalan_lobar.geojson').then(res => res.json()).catch(() => null),
            fetch('/pju_senggigi_inti.geojson').then(res => res.json()).catch(() => null)
        ]).then(([batas, batasKec, roads, pju]: [any, any, RoadGeoJSON | null, { features?: PjuFeature[] } | null]) => {
            if (batas) setBatasDesaData(batas);
            if (batasKec) setBatasKecamatanData(batasKec);
            if (roads?.features) setRoadsData(roads.features);
            if (pju?.features) setPjuData(pju.features);
            setIsLoading(false);
        });
    }, []);

    useEffect(() => {
        if (userLocation && mapRef.current) {
            mapRef.current.flyTo(userLocation, 15);
        }
    }, [userLocation]);

    const kondisiCounts = useMemo(() => {
        const counts: Record<KondisiKey, number> = { mantap: 0, tidak_mantap: 0, belum_terdata: 0 };
        roadsData.forEach(r => {
            counts[r.properties.kategori_kondisi] += 1;
        });
        return counts;
    }, [roadsData]);

    const kecamatanList = useMemo(() => {
        const unique = Array.from(
            new Set(roadsData.map(r => r.properties.kecamatan).filter(Boolean))
        ).sort();
        return ['Semua', ...unique];
    }, [roadsData]);

    const filteredRoads = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return roadsData.filter(r => {
            const p = r.properties;
            if (!visibleKondisi[p.kategori_kondisi]) return false;
            const matchKec =
                selectedKecamatan === 'Semua' ||
                p.kecamatan.toLowerCase() === selectedKecamatan.toLowerCase();
            const matchSearch =
                !q ||
                p.nm_ruas.toLowerCase().includes(q) ||
                p.desa.toLowerCase().includes(q) ||
                p.kecamatan.toLowerCase().includes(q) ||
                p.no_ruas.toLowerCase().includes(q);
            return matchKec && matchSearch;
        });
    }, [roadsData, visibleKondisi, selectedKecamatan, searchQuery]);

    const visiblePjuFeatures = useMemo(() => {
        return pjuData.filter(f => {
            if (f.properties.status === 'Eksisting 2025') return showPjuEksisting;
            return showPjuBaru;
        });
    }, [pjuData, showPjuEksisting, showPjuBaru]);

    const handleFocusSenggigiPju = () => {
        if (mapRef.current) {
            mapRef.current.flyTo([-8.4995, 116.048], 15, { duration: 0.9 });
        }
    };

    const totalLengthKm = useMemo(() => {
        return filteredRoads.reduce((sum, r) => sum + (r.properties.panjang_km || 0), 0);
    }, [filteredRoads]);

    const toggleKondisi = (key: KondisiKey) => {
        setVisibleKondisi(prev => ({ ...prev, [key]: !prev[key] }));
        setSelectedFid(null);
    };

    const handleSelectRoad = (road: RoadFeature) => {
        const { fid } = road.properties;
        setSelectedFid(fid);
        const bounds = getFeatureBounds(road.geometry);
        if (bounds && mapRef.current) {
            mapRef.current.fitBounds(bounds, { padding: [70, 70], maxZoom: 16 });
        }
        setTimeout(() => {
            const layer = lineRefs.current[fid];
            if (layer) layer.openPopup();
        }, 350);
    };

    const handleResetView = () => {
        setSelectedFid(null);
        setSelectedKecamatan('Semua');
        setSearchQuery('');
        setVisibleKondisi({ mantap: true, tidak_mantap: true, belum_terdata: true });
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

    return (
        <div className="w-full h-full relative z-0">
            <LMapContainer center={CENTER} zoom={ZOOM} className="w-full h-full" zoomControl={false} ref={mapRef}>
                <TileLayer attribution={layers[activeLayer].attribution} url={layers[activeLayer].url} />
                <ZoomControl position="bottomright" />
                <SearchControl />

                {/* Batas Desa Layer (133 Desa: 122 Definitif + 11 Desa Persiapan) */}
                {showBatasDesa && batasDesaData && (
                    <GeoJSON
                        key="batas-desa-jalan"
                        data={batasDesaData}
                        style={(feature) => {
                            const isPersiapan = feature?.properties?.STATUS_DESA === 'Desa Persiapan';
                            return {
                                color: isPersiapan ? '#c026d3' : '#f97316',
                                weight: isPersiapan ? 2.5 : 1.4,
                                dashArray: isPersiapan ? '6, 4' : undefined,
                                opacity: isPersiapan ? 0.92 : 0.65,
                                fillColor: isPersiapan ? '#d946ef' : '#fdba74',
                                fillOpacity: isPersiapan ? 0.22 : 0.05
                            };
                        }}
                    />
                )}

                {/* Batas Kecamatan Layer (10 Kecamatan Update 2026) */}
                {showBatasKecamatan && batasKecamatanData && (
                    <GeoJSON
                        key="batas-kec-jalan"
                        data={batasKecamatanData}
                        interactive={false}
                        style={() => ({
                            color: '#1e3a8a',
                            weight: 2.6,
                            dashArray: '8, 4, 2, 4',
                            opacity: 0.9,
                            fill: false
                        })}
                    />
                )}

                {/* Polyline Jaringan Jalan */}
                {filteredRoads.map((road) => {
                    const p = road.properties;
                    const isSelected = selectedFid === p.fid;
                    const meta = KONDISI_META[p.kategori_kondisi];
                    const positions = toLatLngPositions(road.geometry);

                    return (
                        <Polyline
                            key={p.fid}
                            positions={positions}
                            pathOptions={{
                                color: isSelected ? '#0284c7' : meta.color,
                                weight: isSelected ? 6 : 3.5,
                                opacity: isSelected ? 1 : 0.85
                            }}
                            ref={(ref) => {
                                lineRefs.current[p.fid] = ref;
                            }}
                            eventHandlers={{
                                click: () => setSelectedFid(p.fid),
                                mouseover: (e) => {
                                    if (selectedFid !== p.fid) {
                                        e.target.setStyle({ weight: 5.5, opacity: 1 });
                                    }
                                },
                                mouseout: (e) => {
                                    if (selectedFid !== p.fid) {
                                        e.target.setStyle({ weight: 3.5, opacity: 0.85 });
                                    }
                                }
                            }}
                        >
                            <Popup maxWidth={320}>
                                <div className="p-1 min-w-[250px]">
                                    <div className="border-b border-slate-200 pb-2 mb-2">
                                        <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                                            <span className={`inline-block px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${meta.badgeClass}`}>
                                                {meta.label}
                                            </span>
                                            {p.no_ruas && (
                                                <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-100 text-slate-600">
                                                    No. {p.no_ruas}
                                                </span>
                                            )}
                                            {p.thn_data && (
                                                <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-bold bg-sky-50 text-sky-700">
                                                    {p.thn_data}
                                                </span>
                                            )}
                                        </div>
                                        <h4 className="font-bold text-slate-900 text-sm leading-tight">
                                            {p.nm_ruas}
                                        </h4>
                                    </div>

                                    <div className="space-y-1 text-xs">
                                        <div className="flex justify-between gap-3">
                                            <span className="text-[10px] text-slate-500 uppercase font-bold">Kecamatan</span>
                                            <span className="font-semibold text-slate-800 text-right">
                                                {p.kecamatan || '-'}
                                                {p.autoFilledLocation && <span className="ml-1 text-[9px] text-sky-600 font-normal">(auto)</span>}
                                            </span>
                                        </div>
                                        <div className="flex justify-between gap-3">
                                            <span className="text-[10px] text-slate-500 uppercase font-bold">Desa / Kel</span>
                                            <span className="font-semibold text-slate-800 text-right">{p.desa || '-'}</span>
                                        </div>
                                        <div className="flex justify-between gap-3">
                                            <span className="text-[10px] text-slate-500 uppercase font-bold">Status / Fungsi</span>
                                            <span className="font-medium text-slate-700 text-right">{p.status} · {p.fungsi}</span>
                                        </div>
                                        <div className="flex justify-between gap-3">
                                            <span className="text-[10px] text-slate-500 uppercase font-bold">Panjang Ruas</span>
                                            <span className="font-bold text-[#002e5d] text-right">{p.panjang_km.toFixed(2)} km</span>
                                        </div>
                                        <div className="flex justify-between gap-3">
                                            <span className="text-[10px] text-slate-500 uppercase font-bold">Lebar / Perkerasan</span>
                                            <span className="font-medium text-slate-700 text-right">
                                                {p.lbr_keras !== null ? `${p.lbr_keras} m` : '-'} · {p.tipe_keras || '-'}
                                            </span>
                                        </div>
                                        {p.lhrt !== null && (
                                            <div className="flex justify-between gap-3">
                                                <span className="text-[10px] text-slate-500 uppercase font-bold">LHRT</span>
                                                <span className="font-medium text-slate-700 text-right">{p.lhrt.toLocaleString('id-ID')} kend/hari</span>
                                            </div>
                                        )}
                                        {p.jns_pen && (
                                            <div className="flex justify-between gap-3">
                                                <span className="text-[10px] text-slate-500 uppercase font-bold">Penanganan</span>
                                                <span className="font-medium text-slate-700 text-right">{p.jns_pen}</span>
                                            </div>
                                        )}
                                    </div>

                                    {p.kategori_kondisi !== 'belum_terdata' ? (
                                        <div className="mt-2.5 pt-2 border-t border-slate-100">
                                            <div className="text-[10px] font-bold uppercase text-slate-500 mb-1.5">
                                                Rincian Kondisi (km)
                                            </div>
                                            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
                                                <div className="flex justify-between">
                                                    <span className="text-emerald-700 font-semibold">Baik:</span>
                                                    <span className="font-bold">{p.kon_baik ?? 0}</span>
                                                </div>
                                                <div className="flex justify-between">
                                                    <span className="text-sky-700 font-semibold">Sedang:</span>
                                                    <span className="font-bold">{p.kon_sdg ?? 0}</span>
                                                </div>
                                                <div className="flex justify-between">
                                                    <span className="text-amber-700 font-semibold">Rusak Rgn:</span>
                                                    <span className="font-bold">{p.kon_rgn ?? 0}</span>
                                                </div>
                                                <div className="flex justify-between">
                                                    <span className="text-red-700 font-semibold">Rusak Brt:</span>
                                                    <span className="font-bold">{p.kon_rusak ?? 0}</span>
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="mt-2 pt-2 border-t border-slate-100 text-[10px] text-slate-500 italic">
                                            Data kondisi detail belum terisi pada file sumber (panjang dihitung dari geometri: {p.panjang_geom_km.toFixed(2)} km).
                                        </div>
                                    )}
                                </div>
                            </Popup>
                        </Polyline>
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

                {/* Layer PJU Kawasan Senggigi Inti */}
                {visiblePjuFeatures.map((pju) => {
                    const p = pju.properties;
                    const isEks = p.status === 'Eksisting 2025';
                    return (
                        <CircleMarker
                            key={p.id}
                            center={[p.latitude, p.longitude]}
                            radius={isEks ? 5 : 4.5}
                            pathOptions={{
                                fillColor: isEks ? '#eab308' : '#06b6d4',
                                fillOpacity: 0.95,
                                color: '#0f172a',
                                weight: 1
                            }}
                        >
                            <Popup maxWidth={280}>
                                <div className="p-1 min-w-[220px]">
                                    <div className="flex items-center gap-1.5 mb-1">
                                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${isEks ? 'bg-amber-100 text-amber-800' : 'bg-cyan-100 text-cyan-800'}`}>
                                            {p.status}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-100 text-slate-700">
                                            {p.nomor}
                                        </span>
                                    </div>
                                    <h4 className="font-bold text-slate-900 text-sm">{p.nama}</h4>
                                    <div className="mt-2 space-y-1 text-xs">
                                        <div className="flex justify-between gap-2">
                                            <span className="text-[10px] text-slate-500 font-bold uppercase">Koridor</span>
                                            <span className="text-right font-medium text-slate-700">{p.koridor}</span>
                                        </div>
                                        <div className="flex justify-between gap-2">
                                            <span className="text-[10px] text-slate-500 font-bold uppercase">Lokasi</span>
                                            <span className="text-right font-semibold text-slate-800">Desa {p.desa}, Kec. {p.kecamatan}</span>
                                        </div>
                                        <div className="pt-1 border-t border-slate-100 text-[10px] text-slate-600">
                                            <strong>Spek:</strong> {p.spesifikasi}
                                        </div>
                                        {p.estimasi_indikatif && (
                                            <div className="text-[9px] italic text-amber-700 bg-amber-50 px-2 py-1 rounded">
                                                *Titik indikatif mengikuti koridor jalan Google Maps (Alberto – Tanjakan Senggigi View).
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </Popup>
                        </CircleMarker>
                    );
                })}
            </LMapContainer>

            {/* Panel Filter & Daftar Ruas Jalan */}
            <div className="absolute top-16 left-4 z-[400] flex items-start gap-2">
                {isPanelOpen ? (
                    <div className="w-72 sm:w-80 max-h-[calc(100vh-11rem)] bg-white/95 backdrop-blur-md rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
                        {/* Header Panel */}
                        <div className="bg-gradient-to-r from-[#002e5d] to-[#004080] text-white px-4 py-3 flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <div className="p-1.5 rounded-lg bg-emerald-400/20 text-emerald-300">
                                    <Route size={18} />
                                </div>
                                <div>
                                    <h3 className="text-xs font-extrabold uppercase tracking-wider leading-tight">
                                        Infrastruktur Jalan
                                    </h3>
                                    <p className="text-[10px] text-sky-200">
                                        Jalan Kabupaten · Lombok Barat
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

                        {/* Ringkasan */}
                        <div className="grid grid-cols-2 gap-2 px-3 py-2.5 bg-slate-50 border-b border-slate-200">
                            <div className="bg-white rounded-xl p-2 border border-slate-200/80">
                                <div className="text-[9px] font-bold uppercase text-slate-400">Ruas Tampil</div>
                                <div className="text-base font-extrabold text-[#002e5d]">
                                    {filteredRoads.length}
                                    <span className="text-[10px] font-semibold text-slate-400 ml-1">/ {roadsData.length}</span>
                                </div>
                            </div>
                            <div className="bg-white rounded-xl p-2 border border-slate-200/80">
                                <div className="text-[9px] font-bold uppercase text-slate-400">Total Panjang</div>
                                <div className="text-base font-extrabold text-emerald-700">
                                    {totalLengthKm.toFixed(1)}
                                    <span className="text-[10px] font-semibold text-slate-400 ml-1">km</span>
                                </div>
                            </div>
                        </div>

                        {/* Layer Filter Kondisi */}
                        <div className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 space-y-1.5">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
                                Filter Kondisi Jalan
                            </span>
                            <div className="grid grid-cols-3 gap-1.5">
                                {(['mantap', 'tidak_mantap', 'belum_terdata'] as KondisiKey[]).map((key) => {
                                    const active = visibleKondisi[key];
                                    const meta = KONDISI_META[key];
                                    return (
                                        <button
                                            key={key}
                                            onClick={() => toggleKondisi(key)}
                                            className={`flex items-center justify-between px-2 py-1.5 rounded-xl border text-left transition-all ${
                                                active
                                                    ? 'bg-white border-slate-400 text-slate-900 shadow-sm'
                                                    : 'bg-white/60 border-slate-200 text-slate-400 hover:bg-slate-100'
                                            }`}
                                        >
                                            <div className="flex items-center gap-1 min-w-0">
                                                <span
                                                    className="w-2 h-2 rounded-full shrink-0"
                                                    style={{ backgroundColor: active ? meta.color : '#cbd5e1' }}
                                                />
                                                <div className="truncate">
                                                    <div className="text-[10px] font-bold leading-tight truncate">{meta.short}</div>
                                                    <div className="text-[9px] opacity-75">{kondisiCounts[key]}</div>
                                                </div>
                                            </div>
                                            {active && <Check size={10} className="text-slate-700 shrink-0" />}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Layer PJU Senggigi Inti */}
                        {pjuData.length > 0 && (
                            <div className="px-3 py-2 bg-amber-50/60 border-b border-slate-200 space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 flex items-center gap-1">
                                        <Lightbulb size={12} />
                                        PJU Senggigi Inti
                                    </span>
                                    <button
                                        onClick={handleFocusSenggigiPju}
                                        className="text-[10px] font-bold text-sky-700 hover:underline"
                                    >
                                        Fokus Lokasi →
                                    </button>
                                </div>
                                <div className="grid grid-cols-2 gap-1.5">
                                    <button
                                        onClick={() => setShowPjuEksisting(v => !v)}
                                        className={`flex items-center justify-between px-2 py-1 rounded-lg border text-[10px] font-bold transition-all ${showPjuEksisting ? 'bg-white border-amber-400 text-amber-900' : 'bg-white/50 border-slate-200 text-slate-400'}`}
                                    >
                                        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#eab308]" />Eksisting (54)</span>
                                        {showPjuEksisting && <Check size={10} />}
                                    </button>
                                    <button
                                        onClick={() => setShowPjuBaru(v => !v)}
                                        className={`flex items-center justify-between px-2 py-1 rounded-lg border text-[10px] font-bold transition-all ${showPjuBaru ? 'bg-white border-cyan-400 text-cyan-900' : 'bg-white/50 border-slate-200 text-slate-400'}`}
                                    >
                                        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#06b6d4]" />Usulan (65)</span>
                                        {showPjuBaru && <Check size={10} />}
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* Filter & Search */}
                        <div className="p-3 space-y-2 border-b border-slate-200">
                            <div className="relative">
                                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Cari nama ruas atau desa..."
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

                        {/* Daftar Ruas */}
                        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 custom-scrollbar">
                            {isLoading ? (
                                <div className="p-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                                    <Loader2 size={16} className="animate-spin text-sky-600" />
                                    Memuat jaringan jalan...
                                </div>
                            ) : filteredRoads.length === 0 ? (
                                <div className="p-6 text-center text-xs text-slate-400">
                                    Tidak ada ruas jalan yang cocok.
                                </div>
                            ) : (
                                filteredRoads.map((road) => {
                                    const p = road.properties;
                                    const isSelected = selectedFid === p.fid;
                                    const meta = KONDISI_META[p.kategori_kondisi];
                                    return (
                                        <button
                                            key={p.fid}
                                            onClick={() => handleSelectRoad(road)}
                                            className={`w-full px-3.5 py-2.5 text-left flex items-start gap-2.5 transition-colors ${isSelected ? 'bg-sky-50 border-l-4 border-sky-600' : 'hover:bg-slate-50'}`}
                                        >
                                            <span
                                                className="mt-1.5 w-2.5 h-2.5 rounded-full shrink-0"
                                                style={{ backgroundColor: meta.color }}
                                            />
                                            <div className="min-w-0 flex-1">
                                                <div className="text-xs font-bold text-slate-800 truncate">
                                                    {p.nm_ruas}
                                                </div>
                                                <div className="text-[10px] text-slate-500 truncate mt-0.5">
                                                    Kec. {p.kecamatan || '-'} · {p.panjang_km.toFixed(2)} km · {meta.short}
                                                </div>
                                            </div>
                                        </button>
                                    );
                                })
                            )}
                        </div>
                    </div>
                ) : (
                    <button
                        onClick={() => setIsPanelOpen(true)}
                        className="bg-[#002e5d] text-white px-3 py-2.5 rounded-xl shadow-xl border border-white/15 flex items-center gap-2 hover:bg-[#004080] transition-colors"
                        title="Buka panel Infrastruktur Jalan"
                    >
                        <Route size={18} className="text-emerald-300" />
                        <span className="text-xs font-bold">Jalan ({filteredRoads.length})</span>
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

export default InfrastrukturJalanMap;
