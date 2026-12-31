import React, { useState, useRef, useEffect, useCallback } from 'react';
import { MapContainer as LMapContainer, TileLayer, ZoomControl, Marker, Popup, Circle, useMap, GeoJSON } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { Map as MapIcon, Satellite, Mountain, Navigation, Loader2, Layers, Globe, Printer, Crosshair, LayoutGrid } from 'lucide-react';
import SearchControl from './SearchControl';
import ProjectMarkers from './ProjectMarkers';
import MapPrintModal from './MapPrintModal';
import { supabase } from '../../lib/supabase';
import { ProjectData } from '../../types';
import { OpenStreetMapProvider } from 'leaflet-geosearch';

// Fix for default Leaflet marker icons
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';

let DefaultIcon = L.icon({
    iconUrl: icon,
    shadowUrl: iconShadow,
    iconSize: [25, 41],
    iconAnchor: [12, 41]
});
L.Marker.prototype.options.icon = DefaultIcon;



const CENTER: [number, number] = [-8.6756, 116.1157];
const ZOOM = 11;

import { getProjectService } from '../../services/projectService';

interface MapContainerProps {
    selectedProject?: ProjectData | null;
    selectedVersion: string;
    filterYear: string;
    dataSourceMode?: 'supabase' | 'local';
    globalData: ProjectData[];
}

const SearchSyncHandler = ({ onSearchComplete, permanentProjects }: { onSearchComplete: (location: any, projects: ProjectData[]) => void, permanentProjects: ProjectData[] }) => {
    const map = useMap();

    useEffect(() => {
        const handleSearch = (e: any) => {
            const searchTerm = e.location.label || '';
            const searchKeyword = searchTerm.split(',')[0].trim().toLowerCase();

            const foundProjects = permanentProjects.filter(item => 
                (item.desaKelurahan || '').toLowerCase().includes(searchKeyword) ||
                (item.kecamatan || '').toLowerCase().includes(searchKeyword)
            );

            if (foundProjects.length > 0) {
                const updatedProjects = foundProjects.map(p => ({
                    ...p,
                    latitude: p.latitude || e.location.y,
                    longitude: p.longitude || e.location.x
                }));
                onSearchComplete(e.location, updatedProjects);
            } else {
                onSearchComplete(e.location, []);
            }
        };

        map.on('geosearch/showlocation', handleSearch);
        return () => { map.off('geosearch/showlocation', handleSearch); };
    }, [map, onSearchComplete, permanentProjects]);

    return null;
};

const MapFocusHandler = ({ target }: { target: { lat: number; lng: number } | null }) => {
    const map = useMap();

    useEffect(() => {
        if (!target) return;
        const timer = setTimeout(() => {
            map.invalidateSize();
            map.flyTo([target.lat, target.lng], 15, { animate: true, duration: 0.8 });
        }, 150);
        return () => clearTimeout(timer);
    }, [map, target]);

    return null;
};

const MapContainer: React.FC<MapContainerProps> = ({ selectedProject, selectedVersion, filterYear, dataSourceMode = 'supabase', globalData }) => {

    const [activeLayer, setActiveLayer] = useState<'streets' | 'satellite' | 'terrain' | 'google_streets' | 'google_hybrid'>('streets');
    const [vizMode, setVizMode] = useState<'default' | 'stunting' | 'poverty' | 'priority' | 'kepadatan' | 'budget'>('default');
    const [userLocation, setUserLocation] = useState<[number, number] | null>(null);
    const [isLocating, setIsLocating] = useState(false);
    const [activeProjects, setActiveProjects] = useState<ProjectData[]>([]);
    const [searchResult, setSearchResult] = useState<{ lat: number, lng: number, label: string } | null>(null);
    const [projectToFocus, setProjectToFocus] = useState<ProjectData | null>(selectedProject || null);
    const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number } | null>(() =>
        selectedProject?.latitude && selectedProject?.longitude
            ? { lat: Number(selectedProject.latitude), lng: Number(selectedProject.longitude) }
            : null
    );
    const [batasDesaData, setBatasDesaData] = useState<any>(null);
    const [showBatasDesa, setShowBatasDesa] = useState(true);
    const [batasKecamatanData, setBatasKecamatanData] = useState<any>(null);
    const [showBatasKecamatan, setShowBatasKecamatan] = useState(true);
    const [titikBatasData, setTitikBatasData] = useState<any>(null);
    const [showTitikBatas, setShowTitikBatas] = useState(false);
    const [isPrintOpen, setIsPrintOpen] = useState(false);
    const mapRef = useRef<L.Map>(null);

    const permanentProjects = globalData;

    const normalizeName = (name: string) => {
        if (!name) return '';
        return name.toLowerCase()
            .replace(/^desa\s+/, '')
            .replace(/^kelurahan\s+/, '')
            .replace(/^kel\.\s+/, '')
            .trim();
    };

    // Deduplicate combined projects by ID so activeProjects never double-counts permanentProjects
    const mergedProjects = React.useMemo(() => {
        const map = new Map<string, ProjectData>();
        [...permanentProjects, ...activeProjects].forEach(p => {
            if (p.id) map.set(p.id, p);
        });
        return Array.from(map.values());
    }, [permanentProjects, activeProjects]);

    // Calculate total budget per village
    const villageBudgets = React.useMemo(() => {
        const budgets: { [key: string]: number } = {};
        mergedProjects.forEach(p => {
            if (p.desaKelurahan) {
                const name = normalizeName(p.desaKelurahan);
                budgets[name] = (budgets[name] || 0) + (p.paguAnggaran || 0);
            }
        });
        return budgets;
    }, [mergedProjects]);

    const getBudgetColor = (amount: number) => {
        if (amount >= 10000000000) return '#15803d'; // > 10M - Hijau Tua
        if (amount >= 5000000000) return '#22c55e';  // 5-10M - Hijau
        if (amount >= 2000000000) return '#84cc16';  // 2-5M - Lime
        if (amount >= 1000000000) return '#eab308';  // 1-2M - Kuning
        if (amount > 0) return '#f97316';            // < 1M - Oranye
        return '#94a3b8';                            // No Data - Abu
    };

    const getStuntingColor = (count: number) => {
        if (count >= 100) return '#7f1d1d'; // Ekstrem (> 100) - Merah Pekat
        if (count >= 50) return '#ef4444'; // Sangat Tinggi (50-100) - Merah
        if (count >= 25) return '#f97316'; // Tinggi (25-50) - Oranye
        if (count >= 10) return '#facc15'; // Sedang (10-25) - Kuning
        if (count > 0) return '#4ade80';   // Rendah (1-10) - Hijau
        return '#94a3b8';                  // Tidak ada data
    };

    const getPovertyColor = (count: number) => {
        if (count >= 500) return '#ea580c'; // Sangat Tinggi
        if (count >= 250) return '#f97316'; // Tinggi
        if (count >= 100) return '#f59e0b'; // Sedang
        if (count >= 50) return '#38bdf8';  // Rendah
        if (count > 0) return '#2563eb';   // Sangat Rendah
        return '#94a3b8';
    };

    const getPriorityColor = (score: number) => {
        if (score >= 5) return '#7f1d1d'; // Sangat Tinggi / Kritis
        if (score >= 3) return '#ea580c'; // Tinggi / Waspada
        if (score >= 1) return '#f59e0b'; // Sedang / Pantauan
        return '#f1f5f9';                 // Rendah / Stabil
    };

    const getDensityColor = (count: number) => {
        if (count >= 4500) return '#134e4a'; // Sangat Padat
        if (count >= 3000) return '#0d9488'; // Padat
        if (count >= 1500) return '#2dd4bf'; // Sedang
        if (count >= 500) return '#a7f3d0';  // Rendah
        return '#f0fdfa';                  // Sangat Rendah
    };

    const formatCurrency = (value: number) => {
        return new Intl.NumberFormat('id-ID', {
            style: 'currency',
            currency: 'IDR',
            minimumFractionDigits: 0
        }).format(value);
    };

    // Fetch Batas Desa & Titik Batas Administrasi GeoJSON
    useEffect(() => {
        fetch('/batas_desa.json')
            .then(res => res.json())
            .then(data => setBatasDesaData(data))
            .catch(err => console.error("Error loading boundaries:", err));

        fetch('/batas_kecamatan.geojson')
            .then(res => res.json())
            .then(data => setBatasKecamatanData(data))
            .catch(err => console.error("Error loading batas kecamatan:", err));

        fetch('/titik_batas_adm.geojson')
            .then(res => res.json())
            .then(data => setTitikBatasData(data))
            .catch(err => console.error("Error loading titik batas adm:", err));
    }, []);

    // Sync selectedProject (dari DataDesa table) ke projectToFocus dan fetch related
    useEffect(() => {
        const fetchRelatedProjects = async () => {
            if (selectedProject) {
                let relatedProjects: ProjectData[] = [];
                if (selectedProject.desaKelurahan) {
                    relatedProjects = permanentProjects.filter(p => p.desaKelurahan === selectedProject.desaKelurahan);
                }

                if (relatedProjects.length === 0) {
                    relatedProjects = [selectedProject];
                }

                if (selectedProject.latitude && selectedProject.longitude) {
                    setActiveProjects(relatedProjects);
                    setProjectToFocus(selectedProject);
                    setFocusTarget({ lat: selectedProject.latitude, lng: selectedProject.longitude });
                }
                else {
                    const provider = new OpenStreetMapProvider();
                    const query = `Desa ${selectedProject.desaKelurahan}, ${selectedProject.kecamatan}, Lombok Barat`;

                    try {
                        const results = await provider.search({ query });
                        if (results.length > 0) {
                            const { x: lng, y: lat } = results[0];
                            const updatedProjects = relatedProjects.map(p => ({
                                ...p,
                                latitude: p.latitude || lat,
                                longitude: p.longitude || lng
                            }));
                            setActiveProjects(updatedProjects);
                            setProjectToFocus({ ...selectedProject, latitude: lat, longitude: lng });
                            setFocusTarget({ lat, lng });
                        } else {
                            setActiveProjects(relatedProjects);
                        }
                    } catch (error) {
                        console.error("Geocoding error:", error);
                        setActiveProjects(relatedProjects);
                    }
                }
                setSearchResult(null);
            }
        };
        fetchRelatedProjects();
    }, [selectedProject, permanentProjects]);

    const handleSearchComplete = useCallback((location: any, projects: ProjectData[]) => {
        if (projects.length > 0) {
            setActiveProjects(projects);
            setProjectToFocus(projects[0]);
            setSearchResult(null);
        } else {
            setActiveProjects([]);
            setProjectToFocus(null);
            setSearchResult({
                lat: location.y,
                lng: location.x,
                label: location.label
            });
            if (mapRef.current) {
                mapRef.current.flyTo([location.y, location.x], 15);
            }
        }
    }, []);

    useEffect(() => {
        if (userLocation && mapRef.current) {
            mapRef.current.flyTo(userLocation, 15);
        }
    }, [userLocation]);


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

    const handleMyLocation = () => {
        setIsLocating(true);
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const newPos: [number, number] = [pos.coords.latitude, pos.coords.longitude];
                setUserLocation(newPos);
                setIsLocating(false);
            },
            () => setIsLocating(false)
        );
    };


    const initialCenter: [number, number] =
        selectedProject?.latitude && selectedProject?.longitude
            ? [Number(selectedProject.latitude), Number(selectedProject.longitude)]
            : CENTER;
    const initialZoom = selectedProject?.latitude && selectedProject?.longitude ? 15 : ZOOM;

    return (
        <div className="w-full h-full relative z-0">
            <LMapContainer center={initialCenter} zoom={initialZoom} className="w-full h-full" zoomControl={false} ref={mapRef}>
                <TileLayer attribution={layers[activeLayer].attribution} url={layers[activeLayer].url} />
                <ZoomControl position="bottomright" />
                <SearchControl />

                {/* Batas Desa Layer */}
                {showBatasDesa && batasDesaData && (
                    <GeoJSON 
                        key={`${vizMode}-${mergedProjects.length}`} // Force re-render when vizMode or data changes
                        data={batasDesaData} 
                        style={(feature) => {
                            const desaName = normalizeName(feature?.properties.DESA || '');
                            const villageProjects = mergedProjects.filter(p => 
                                normalizeName(p.desaKelurahan || '') === desaName
                            );

                            let value = 0;
                            let fillColor = '#fdba74';
                            let fillOpacity = 0.1;
                            let weight = 2;

                            if (vizMode === 'budget') {
                                value = villageProjects.reduce((sum, p) => sum + (p.paguAnggaran || 0), 0);
                                fillColor = getBudgetColor(value);
                                fillOpacity = 0.7;
                                weight = 1;
                            } else if (vizMode === 'stunting') {
                                value = villageProjects[0]?.jumlahBalitaStunting || 0;
                                fillColor = getStuntingColor(value);
                                fillOpacity = 0.7;
                                weight = 1;
                            } else if (vizMode === 'poverty') {
                                value = villageProjects[0]?.jumlahAngkaKemiskinan || 0;
                                fillColor = getPovertyColor(value);
                                fillOpacity = 0.7;
                                weight = 1;
                            } else if (vizMode === 'kepadatan') {
                                const density = typeof villageProjects[0]?.kepadatanPenduduk === 'string' 
                                    ? parseFloat((villageProjects[0].kepadatanPenduduk as string).replace(/,/g, '')) 
                                    : villageProjects[0]?.kepadatanPenduduk || 0;
                                value = density;
                                fillColor = getDensityColor(value);
                                fillOpacity = 0.7;
                                weight = 1;
                            } else if (vizMode === 'priority') {
                                // Hitung Skor Komposit (Analytical Priority)
                                const stunting = villageProjects[0]?.jumlahBalitaStunting || 0;
                                const poverty = villageProjects[0]?.jumlahAngkaKemiskinan || 0;
                                
                                let score = 0;
                                // Poin Stunting
                                if (stunting >= 50) score += 3;
                                else if (stunting >= 30) score += 2;
                                else if (stunting >= 15) score += 1;
                                
                                // Poin Kemiskinan
                                if (poverty >= 500) score += 3;
                                else if (poverty >= 250) score += 2;
                                else if (poverty >= 100) score += 1;

                                value = score;
                                fillColor = getPriorityColor(score);
                                fillOpacity = 0.8;
                                weight = 1;
                            }

                            const isPersiapan = feature?.properties?.STATUS_DESA === 'Desa Persiapan';
                            return {
                                color: vizMode === 'budget' ? 'white' : (isPersiapan ? '#c026d3' : '#f97316'),
                                weight: isPersiapan && vizMode === 'default' ? 2.8 : weight,
                                dashArray: isPersiapan && vizMode === 'default' ? '6, 4' : undefined,
                                opacity: isPersiapan ? 0.95 : 0.85,
                                fillColor: isPersiapan && vizMode === 'default' ? '#d946ef' : fillColor,
                                fillOpacity: isPersiapan && vizMode === 'default' ? 0.28 : fillOpacity
                            };
                        }}
                        onEachFeature={(feature, layer) => {
                            if (feature.properties && feature.properties.DESA) {
                                const desaNameStr = feature.properties.DESA;
                                const isPersiapan = feature.properties.STATUS_DESA === 'Desa Persiapan';
                                const cleanDesaName = desaNameStr.replace(/^(desa\s+)?persiapan\s+/i, '').trim();
                                const displayDesaTitle = isPersiapan ? `Desa Persiapan ${cleanDesaName}` : `Desa ${desaNameStr}`;
                                const luasKm2 = feature.properties.LUAS_KM2;
                                const luasHa = feature.properties.LUAS_HA;
                                const normalized = normalizeName(desaNameStr);
                                const villageProjects = mergedProjects.filter(p => 
                                    normalizeName(p.desaKelurahan || '') === normalized
                                );
                                const budget = villageBudgets[normalized] || 0;
                                const activeCount = villageProjects.filter(p => !(p.statusPelaksanaan || '').includes('TIDAK DILAKSANAKAN')).length;
                                const realisasiSum = villageProjects.reduce((s, p) => s + (p.realisasiAnggaran || 0), 0);

                                layer.bindPopup(`
                                    <div class="p-1 min-w-[215px]">
                                        <div class="flex items-center justify-between gap-2 border-b pb-1 mb-2">
                                            <h4 class="font-bold ${isPersiapan ? 'text-fuchsia-700' : 'text-lobar-blue'} text-sm">${displayDesaTitle}</h4>
                                            ${isPersiapan ? '<span class="px-1.5 py-0.5 rounded text-[8px] font-bold bg-fuchsia-100 text-fuchsia-700 border border-fuchsia-200 uppercase whitespace-nowrap">Persiapan</span>' : ''}
                                        </div>
                                        <div class="space-y-1.5">
                                            <div class="flex justify-between items-center gap-4">
                                                <span class="text-[9px] text-slate-500 uppercase font-bold">Proyek Aktif / Total</span>
                                                <span class="text-xs font-extrabold text-blue-700">${activeCount} / ${villageProjects.length}</span>
                                            </div>
                                            <div class="flex justify-between items-center gap-4">
                                                <span class="text-[9px] text-slate-500 uppercase font-bold">Pagu Menjadi</span>
                                                <span class="text-xs font-extrabold text-green-700">${formatCurrency(budget)}</span>
                                            </div>
                                            ${luasKm2 ? `
                                            <div class="flex justify-between items-center gap-4">
                                                <span class="text-[9px] text-slate-500 uppercase font-bold">Luas Peta (1:10K)</span>
                                                <span class="text-[10px] font-bold text-slate-700">${Number(luasKm2).toFixed(2)} Km² (${Number(luasHa).toLocaleString('id-ID')} Ha)</span>
                                            </div>
                                            ` : ''}
                                            ${realisasiSum > 0 ? `
                                            <div class="flex justify-between items-center gap-4">
                                                <span class="text-[9px] text-slate-500 uppercase font-bold">Realisasi Des</span>
                                                <span class="text-xs font-extrabold text-emerald-600">${formatCurrency(realisasiSum)}</span>
                                            </div>
                                            ` : ''}
                                            ${vizMode === 'stunting' ? `
                                                <div class="flex justify-between items-center gap-4 border-t pt-1">
                                                    <span class="text-[9px] text-slate-500 uppercase font-bold">Balita Stunting</span>
                                                    <span class="text-xs font-extrabold text-red-600">${villageProjects[0]?.jumlahBalitaStunting || 0}</span>
                                                </div>
                                            ` : vizMode === 'poverty' ? `
                                                <div class="flex justify-between items-center gap-4 border-t pt-1">
                                                    <span class="text-[9px] text-slate-500 uppercase font-bold">Penduduk Miskin</span>
                                                    <span class="text-xs font-extrabold text-orange-600">${villageProjects[0]?.jumlahAngkaKemiskinan || 0} Jiwa</span>
                                                </div>
                                            ` : vizMode === 'priority' ? `
                                                <div class="flex justify-between items-center gap-4 border-t pt-1">
                                                    <span class="text-[9px] text-slate-500 uppercase font-bold">Tingkat Urgensi</span>
                                                    <span class="text-xs font-extrabold ${villageProjects[0]?.jumlahBalitaStunting >= 50 || villageProjects[0]?.jumlahAngkaKemiskinan >= 500 ? 'text-red-700' : 'text-amber-600'}">
                                                        ${(villageProjects[0]?.jumlahBalitaStunting || 0) + (villageProjects[0]?.jumlahAngkaKemiskinan || 0) > 0 ? 
                                                            ((villageProjects[0]?.jumlahBalitaStunting >= 30 && villageProjects[0]?.jumlahAngkaKemiskinan >= 250) ? 'KRITIS' : 'WASPADA') 
                                                            : 'STABIL'}
                                                    </span>
                                                </div>
                                                <div class="text-[8px] text-slate-500 mt-1 italic">
                                                    *Berdasarkan irisan data Stunting & Kemiskinan
                                                </div>
                                            ` : vizMode === 'kepadatan' ? `
                                                <div class="flex justify-between items-center gap-4 border-t pt-1">
                                                    <span class="text-[9px] text-slate-500 uppercase font-bold">Kepadatan Penduduk</span>
                                                    <span class="text-xs font-extrabold text-teal-700">${villageProjects[0]?.kepadatanPenduduk || 0} Jiwa/Km²</span>
                                                </div>
                                            ` : ''}
                                            <div class="flex justify-between items-center gap-4">
                                                <span class="text-[9px] text-slate-500 uppercase font-bold">Kecamatan</span>
                                                <span class="text-[10px] text-slate-700 font-semibold">${feature.properties.KECAMATAN}</span>
                                            </div>
                                        </div>
                                        <p class="text-[8px] text-slate-400 mt-3 italic border-t pt-1">${feature.properties.SUMBER || ''}</p>
                                    </div>
                                `);
                            }
                            const isPersiapanHover = feature?.properties?.STATUS_DESA === 'Desa Persiapan';
                            layer.on({
                                mouseover: (e) => {
                                    const l = e.target;
                                    // Jika sedang dalam mode visualisasi (bukan default), pertahankan opacity tinggi
                                    l.setStyle({ 
                                        fillOpacity: vizMode !== 'default' ? 0.9 : (isPersiapanHover ? 0.45 : 0.3), 
                                        weight: isPersiapanHover ? 3.5 : 3 
                                    });
                                },
                                mouseout: (e) => {
                                    const l = e.target;
                                    l.setStyle({ 
                                        fillOpacity: vizMode !== 'default' ? 0.7 : (isPersiapanHover ? 0.28 : 0.1), 
                                        weight: vizMode !== 'default' ? 1 : (isPersiapanHover ? 2.8 : 2) 
                                    });
                                }
                            });
                        }}
                    />
                )}

                {showBatasKecamatan && batasKecamatanData && (
                    <GeoJSON
                        key={`batas-kecamatan-${showBatasDesa ? 'overlay' : 'solo'}`}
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
                                        <div class="flex justify-between items-center gap-4">
                                            <span class="text-[9px] text-slate-500 uppercase font-bold">Kabupaten</span>
                                            <span class="font-semibold text-slate-700">${p.KABUPATEN || 'Lombok Barat'}</span>
                                        </div>
                                    </div>
                                    <p class="text-[8px] text-slate-400 mt-2 italic border-t pt-1">${p.SUMBER || ''}</p>
                                </div>
                            `);
                            layer.on({
                                mouseover: (e) => e.target.setStyle({ fillOpacity: 0.22, weight: 3.5 }),
                                mouseout: (e) => e.target.setStyle({ fillOpacity: 0.08, weight: 2.8 })
                            });
                        }}
                    />
                )}

                {showTitikBatas && titikBatasData && (
                    <GeoJSON
                        key="titik-batas-adm-layer"
                        data={titikBatasData}
                        pointToLayer={(feature, latlng) => {
                            const isTripoint = (feature?.properties?.JUMLAH_DESA_SIMPUL || 2) >= 3;
                            return L.circleMarker(latlng, {
                                radius: isTripoint ? 6.5 : 4.5,
                                fillColor: isTripoint ? '#dc2626' : '#7c3aed',
                                color: '#ffffff',
                                weight: isTripoint ? 2 : 1.5,
                                opacity: 1,
                                fillOpacity: 0.92
                            });
                        }}
                        onEachFeature={(feature, layer) => {
                            const p = feature.properties || {};
                            const isTripoint = (p.JUMLAH_DESA_SIMPUL || 2) >= 3;
                            layer.bindTooltip(
                                `<div style="font-size:11px;"><strong>${p.KODE_TITIK || 'Titik Batas'}</strong><br/><span style="color:#475569">${p.DESA_BERBATASAN || '-'}</span></div>`,
                                { direction: 'top', offset: [0, -6] }
                            );
                            layer.bindPopup(`
                                <div class="p-1 min-w-[270px] max-w-[320px]">
                                    <div class="flex items-center justify-between gap-2 border-b border-slate-200 pb-1.5 mb-2">
                                        <div>
                                            <div class="text-[9px] font-bold uppercase tracking-wider text-slate-400">Titik Batas Administrasi</div>
                                            <h4 class="font-extrabold text-slate-900 text-xs leading-snug break-all">${p.KODE_TITIK || '-'}</h4>
                                        </div>
                                        <span class="px-1.5 py-0.5 rounded text-[9px] font-bold whitespace-nowrap ${isTripoint ? 'bg-red-100 text-red-700 border border-red-200' : 'bg-violet-100 text-violet-700 border border-violet-200'}">
                                            ${isTripoint ? `Simpul ${p.JUMLAH_DESA_SIMPUL} Desa` : 'Batas 2 Desa'}
                                        </span>
                                    </div>
                                    <div class="space-y-1.5 text-[11px]">
                                        <div class="bg-slate-50 rounded-md p-1.5 border border-slate-100">
                                            <div class="text-[9px] uppercase font-bold text-slate-400">Desa Berbatasan</div>
                                            <div class="font-bold text-slate-800">${p.DESA_BERBATASAN || '-'}</div>
                                            <div class="text-[10px] text-slate-500 mt-0.5">Kec. ${p.KECAMATAN_BERBATASAN || '-'}</div>
                                        </div>
                                        <div class="grid grid-cols-2 gap-1.5 text-[10px]">
                                            <div class="bg-slate-50 rounded p-1.5 border border-slate-100">
                                                <div class="text-[8px] uppercase font-bold text-slate-400">Tipe Titik</div>
                                                <div class="font-semibold text-slate-700">${p.TIPE_TITIK || '-'}</div>
                                            </div>
                                            <div class="bg-slate-50 rounded p-1.5 border border-slate-100">
                                                <div class="text-[8px] uppercase font-bold text-slate-400">Kelas Pilar / FCODE</div>
                                                <div class="font-semibold text-slate-700">${p.KELAS_PILAR || '-'} · ${p.FCODE || '-'}</div>
                                            </div>
                                        </div>
                                        <div class="text-[10px] flex justify-between gap-2 border-t border-slate-100 pt-1">
                                            <span class="text-slate-500 font-semibold">Status Monumen</span>
                                            <span class="font-bold text-slate-700 text-right">${p.STATUS_MONUMEN || '-'}</span>
                                        </div>
                                        <div class="bg-blue-50/70 rounded-md p-1.5 border border-blue-100 space-y-0.5 text-[10px]">
                                            <div class="text-[8px] uppercase font-bold text-blue-600">Koordinat Geografis (WGS84)</div>
                                            <div class="flex justify-between font-mono text-slate-800">
                                                <span>Lat / Lng:</span>
                                                <span class="font-bold">${p.KOORD_LAT ?? '-'}, ${p.KOORD_LNG ?? '-'}</span>
                                            </div>
                                            <div class="flex justify-between font-mono text-slate-700">
                                                <span>DMS:</span>
                                                <span>${p.KOORD_DMS_Y || '-'} | ${p.KOORD_DMS_X || '-'}</span>
                                            </div>
                                        </div>
                                        <div class="bg-emerald-50/70 rounded-md p-1.5 border border-emerald-100 space-y-0.5 text-[10px]">
                                            <div class="text-[8px] uppercase font-bold text-emerald-700">${p.ZONA_UTM || 'UTM Zone 50S'}</div>
                                            <div class="flex justify-between font-mono text-slate-800">
                                                <span>X (Easting):</span>
                                                <span class="font-bold">${p.UTM_X != null ? Number(p.UTM_X).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'} m</span>
                                            </div>
                                            <div class="flex justify-between font-mono text-slate-800">
                                                <span>Y (Northing):</span>
                                                <span class="font-bold">${p.UTM_Y != null ? Number(p.UTM_Y).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'} m</span>
                                            </div>
                                        </div>
                                        <div class="text-[9px] text-slate-400 italic border-t border-slate-100 pt-1">
                                            Sumber: ${p.SUMBER_DATA || 'Batas Desa Skala 1:10.000'}${p.METADATA ? ` (${p.METADATA})` : ''}
                                        </div>
                                    </div>
                                </div>
                            `, { maxWidth: 340 });
                        }}
                    />
                )}

                <SearchSyncHandler onSearchComplete={handleSearchComplete} permanentProjects={permanentProjects} />
                <MapFocusHandler target={focusTarget} />

                {vizMode === 'default' && mergedProjects.length > 0 && (
                    <ProjectMarkers
                        projects={mergedProjects}
                        vizMode={vizMode}
                        focusedCoords={focusTarget ? `${focusTarget.lat},${focusTarget.lng}` : null}
                    />
                )}

                {activeProjects.length === 0 && permanentProjects.length === 0 && searchResult && (
                    <Marker position={[searchResult.lat, searchResult.lng]} icon={DefaultIcon}>
                        <Popup>{searchResult.label}</Popup>
                    </Marker>
                )}

                {userLocation && (
                    <>
                        <Marker position={userLocation}><Popup>Lokasi Anda</Popup></Marker>
                        <Circle center={userLocation} radius={100} pathOptions={{ color: '#009FE3', fillOpacity: 0.2 }} />
                    </>
                )}
            </LMapContainer>

            {/* Float Controls */}
            <div className="absolute top-4 right-4 z-[400] flex flex-col gap-3">
                {/* My Location Button */}
                <div className="group relative">
                    <button
                        onClick={handleMyLocation}
                        className="bg-white p-2.5 rounded-lg shadow-xl border border-slate-200 hover:bg-slate-50 transition-colors"
                    >
                        {isLocating ? <Loader2 size={20} className="animate-spin text-lobar-blue" /> : <Navigation size={20} className={userLocation ? 'text-lobar-blue fill-current' : 'text-slate-600'} />}
                    </button>
                    <span className="absolute right-full mr-3 top-1/2 -translate-y-1/2 px-2 py-1 bg-slate-800 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
                        Lokasi Saya
                    </span>
                </div>

                {/* Batas Desa Toggle */}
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

                {/* Batas Kecamatan Toggle */}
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

                {/* Titik Batas Administrasi Toggle */}
                <div className="group relative">
                    <button
                        onClick={() => setShowTitikBatas(!showTitikBatas)}
                        className={`p-2.5 rounded-lg shadow-xl border transition-all duration-300 ${showTitikBatas ? 'bg-violet-600 text-white border-violet-700' : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'}`}
                    >
                        <Crosshair size={20} />
                    </button>
                    <span className="absolute right-full mr-3 top-1/2 -translate-y-1/2 px-2 py-1 bg-slate-800 text-white text-[10px] font-bold rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none shadow-xl">
                        {showTitikBatas ? 'Sembunyikan Titik Batas Adm (237)' : 'Tampilkan Titik Batas Adm (237)'}
                    </span>
                </div>

                {/* Cetak Peta Kartografi Button */}
                <div className="group relative">
                    <button
                        onClick={() => setIsPrintOpen(true)}
                        className="bg-[#002e5d] text-white p-2.5 rounded-lg shadow-xl border border-white/20 hover:bg-[#004080] transition-colors"
                    >
                        <Printer size={20} />
                    </button>
                    <span className="absolute right-full mr-3 top-1/2 -translate-y-1/2 px-2 py-1 bg-slate-800 text-white text-[10px] font-bold rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none shadow-xl">
                        Cetak Peta Kartografi
                    </span>
                </div>

                {/* Layer Switcher */}
                <div className="bg-white  p-1.5 rounded-xl shadow-2xl border border-white/20 flex flex-col gap-1.5">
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

            {/* Visualization Mode Switcher (Bottom Left) */}
            <div className="absolute bottom-10 left-4 z-[400] bg-white  p-2 rounded-xl shadow-2xl border border-white/20 flex flex-col gap-2 max-w-[200px]">
                <span className="text-[10px] font-bold text-slate-500 uppercase px-1">Mode Visualisasi</span>
                <div className="flex flex-wrap gap-1">
                    <button
                        onClick={() => setVizMode('default')}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${vizMode === 'default' ? 'bg-lobar-blue text-white shadow-md' : 'text-slate-500 hover:bg-slate-100'}`}
                    >
                        Proyek
                    </button>
                    <button
                        onClick={() => setVizMode('budget')}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${vizMode === 'budget' ? 'bg-green-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-100'}`}
                    >
                        Anggaran
                    </button>
                    <button
                        onClick={() => setVizMode('stunting')}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${vizMode === 'stunting' ? 'bg-red-500 text-white shadow-md' : 'text-slate-500 hover:bg-slate-100'}`}
                    >
                        Stunting
                    </button>
                    <button
                        onClick={() => setVizMode('poverty')}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${vizMode === 'poverty' ? 'bg-orange-500 text-white shadow-md' : 'text-slate-500 hover:bg-slate-100'}`}
                    >
                        Kemiskinan
                    </button>
                    <button
                        onClick={() => setVizMode('priority')}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${vizMode === 'priority' ? 'bg-indigo-900 text-white shadow-md' : 'text-slate-500 hover:bg-slate-100'}`}
                    >
                        Prioritas
                    </button>
                    <button
                        onClick={() => setVizMode('kepadatan')}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${vizMode === 'kepadatan' ? 'bg-teal-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-100'}`}
                    >
                        Kepadatan
                    </button>
                </div>

                {(showBatasDesa || showBatasKecamatan) && vizMode === 'default' && (
                    <div className="mt-1 pt-2 border-t border-slate-200">
                        <span className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Batas Wilayah</span>
                        <div className="space-y-1 text-[9px] text-slate-600">
                            {showBatasKecamatan && (
                                <div className="flex items-center gap-1.5">
                                    <span className="w-3 h-0 border-t-2 border-dashed border-blue-900 shrink-0"></span>
                                    <span>Batas Kecamatan (10)</span>
                                </div>
                            )}
                            {showBatasDesa && (
                                <>
                                    <div className="flex items-center gap-1.5">
                                        <span className="w-3 h-2.5 rounded-sm bg-orange-500/20 border-2 border-orange-500 shrink-0"></span>
                                        <span>Desa Definitif (122)</span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <span className="w-3 h-2.5 rounded-sm bg-fuchsia-500/30 border-2 border-dashed border-fuchsia-600 shrink-0"></span>
                                        <span>Desa Persiapan (11)</span>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                )}

                {showTitikBatas && (
                    <div className="mt-1 pt-2 border-t border-slate-200">
                        <span className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Titik Batas Adm (237)</span>
                        <div className="space-y-1 text-[9px] text-slate-600">
                            <div className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-red-600 border border-white shadow-sm shrink-0"></span>
                                <span>Simpul 3 Desa (20)</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-violet-600 border border-white shadow-sm shrink-0 ml-0.5"></span>
                                <span>Titik Batas 2 Desa (217)</span>
                            </div>
                        </div>
                    </div>
                )}

                {vizMode === 'budget' && (
                    <div className="mt-1 pt-2 border-t border-slate-200">
                        <div className="flex flex-col gap-1.5">
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#15803d]"></div>
                                <span className="text-[9px] font-bold text-slate-600">&gt; 10 Miliar</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#22c55e]"></div>
                                <span className="text-[9px] font-bold text-slate-600">5 - 10 Miliar</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#84cc16]"></div>
                                <span className="text-[9px] font-bold text-slate-600">2 - 5 Miliar</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#eab308]"></div>
                                <span className="text-[9px] font-bold text-slate-600">1 - 2 Miliar</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#f97316]"></div>
                                <span className="text-[9px] font-bold text-slate-600">&lt; 1 Miliar</span>
                            </div>
                        </div>
                    </div>
                )}

                {vizMode === 'stunting' && (
                    <div className="mt-1 pt-2 border-t border-slate-200">
                        <div className="flex flex-col gap-1.5">
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#7f1d1d]"></div>
                                <span className="text-[9px] font-bold text-slate-600">&gt; 100 Kasus</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#ef4444]"></div>
                                <span className="text-[9px] font-bold text-slate-600">50 - 100 Kasus</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#f97316]"></div>
                                <span className="text-[9px] font-bold text-slate-600">25 - 50 Kasus</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#facc15]"></div>
                                <span className="text-[9px] font-bold text-slate-600">10 - 25 Kasus</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#4ade80]"></div>
                                <span className="text-[9px] font-bold text-slate-600">1 - 10 Kasus</span>
                            </div>
                        </div>
                    </div>
                )}

                {vizMode === 'poverty' && (
                    <div className="mt-1 pt-2 border-t border-slate-200">
                        <div className="flex flex-col gap-1.5">
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#ea580c]"></div>
                                <span className="text-[9px] font-bold text-slate-600">&gt; 500 Jiwa</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#f97316]"></div>
                                <span className="text-[9px] font-bold text-slate-600">250 - 500 Jiwa</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#f59e0b]"></div>
                                <span className="text-[9px] font-bold text-slate-600">100 - 250 Jiwa</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#38bdf8]"></div>
                                <span className="text-[9px] font-bold text-slate-600">50 - 100 Jiwa</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#2563eb]"></div>
                                <span className="text-[9px] font-bold text-slate-600">1 - 50 Jiwa</span>
                            </div>
                        </div>
                    </div>
                )}

                {vizMode === 'priority' && (
                    <div className="mt-1 pt-2 border-t border-slate-200">
                        <div className="flex flex-col gap-1.5">
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#7f1d1d]"></div>
                                <span className="text-[9px] font-bold text-slate-600">Sangat Tinggi (Kritis)</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#ea580c]"></div>
                                <span className="text-[9px] font-bold text-slate-600">Tinggi (Waspada)</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#f59e0b]"></div>
                                <span className="text-[9px] font-bold text-slate-600">Sedang (Pantauan)</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#f1f5f9] border border-slate-200"></div>
                                <span className="text-[9px] font-bold text-slate-600">Rendah (Stabil)</span>
                            </div>
                        </div>
                        <div className="mt-2 text-[8px] text-slate-400 italic leading-tight text-center">
                            Skor dihitung dari akumulasi tingkat Stunting & Kemiskinan
                        </div>
                    </div>
                )}

                {vizMode === 'kepadatan' && (
                    <div className="mt-1 pt-2 border-t border-slate-200">
                        <div className="flex flex-col gap-1.5">
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#134e4a]"></div>
                                <span className="text-[9px] font-bold text-slate-600">&gt; 4500 Jiwa/Km²</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#0d9488]"></div>
                                <span className="text-[9px] font-bold text-slate-600">3000 - 4500 Jiwa/Km²</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#2dd4bf]"></div>
                                <span className="text-[9px] font-bold text-slate-600">1500 - 3000 Jiwa/Km²</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#a7f3d0]"></div>
                                <span className="text-[9px] font-bold text-slate-600">500 - 1500 Jiwa/Km²</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded bg-[#f0fdfa] border border-slate-200"></div>
                                <span className="text-[9px] font-bold text-slate-600">&lt; 500 Jiwa/Km²</span>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {isPrintOpen && (
                <MapPrintModal
                    batasDesaData={batasDesaData}
                    projects={mergedProjects}
                    vizMode={vizMode}
                    selectedVersion={selectedVersion}
                    filterYear={filterYear}
                    onClose={() => setIsPrintOpen(false)}
                />
            )}
        </div >
    );
};


export default MapContainer;