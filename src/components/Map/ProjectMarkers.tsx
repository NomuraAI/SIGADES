import React from 'react';
import { CircleMarker, Popup } from 'react-leaflet';
import { ProjectData } from '../../types';

interface ProjectMarkersProps {
    projects: ProjectData[];
    vizMode?: 'default' | 'stunting' | 'poverty' | 'priority' | 'kepadatan';
    focusedCoords?: string | null;
}

const ProjectMarkers: React.FC<ProjectMarkersProps> = ({ projects, vizMode = 'default', focusedCoords = null }) => {
    const markerRefs = React.useRef<Record<string, any>>({});

    React.useEffect(() => {
        if (!focusedCoords) return;
        const timer = setTimeout(() => {
            const marker = markerRefs.current[focusedCoords];
            if (marker && typeof marker.openPopup === 'function') {
                marker.openPopup();
            }
        }, 650);
        return () => clearTimeout(timer);
    }, [focusedCoords]);
    // Deduplicate projects based on ID and Group by location
    const groupedProjects = React.useMemo(() => {
        const uniqueProjects = new Map<string, ProjectData>();
        projects.forEach(p => {
            if (p.id) uniqueProjects.set(p.id, p);
        });

        const groups: { [key: string]: ProjectData[] } = {};
        Array.from(uniqueProjects.values()).forEach(project => {
            if (project.latitude && project.longitude) {
                const key = `${project.latitude},${project.longitude}`;
                if (!groups[key]) {
                    groups[key] = [];
                }
                groups[key].push(project);
            }
        });
        return groups;
    }, [projects]);

    const formatRupiah = (value: number) => {
        return new Intl.NumberFormat('id-ID', {
            style: 'currency',
            currency: 'IDR',
            minimumFractionDigits: 0
        }).format(value);
    };

    // Component internal untuk Popup dengan State pagination & filter status
    const PaginatedPopup = ({ items }: { items: ProjectData[] }) => {
        const hasEvalStatus = items.some(i => Boolean(i.statusPelaksanaan));
        const activeItems = React.useMemo(
            () => items.filter(i => !(i.statusPelaksanaan || '').includes('TIDAK DILAKSANAKAN')),
            [items]
        );
        const [onlyActive, setOnlyActive] = React.useState(false);
        const [currentIndex, setCurrentIndex] = React.useState(0);

        const sortedItems = React.useMemo(() => {
            const base = onlyActive && activeItems.length > 0 ? activeItems : items;
            const rank = (st?: string) => {
                if (!st) return 2;
                if (st === 'DALAM PROSES') return 0;
                if (st === 'SELESAI') return 1;
                return 3;
            };
            return [...base].sort((a, b) => rank(a.statusPelaksanaan) - rank(b.statusPelaksanaan) || (b.paguAnggaran || 0) - (a.paguAnggaran || 0));
        }, [items, activeItems, onlyActive]);

        const safeIndex = currentIndex < sortedItems.length ? currentIndex : 0;
        const item = sortedItems[safeIndex] || items[0];
        const totalItems = sortedItems.length;

        const totalPagu = items.reduce((sum, curr) => sum + (curr.paguAnggaran || 0), 0);
        const totalRealisasi = items.reduce((sum, curr) => sum + (curr.realisasiAnggaran || 0), 0);
        const countSelesai = items.filter(i => i.statusPelaksanaan === 'SELESAI').length;
        const countProses = items.filter(i => i.statusPelaksanaan === 'DALAM PROSES').length;
        const countBatal = items.filter(i => (i.statusPelaksanaan || '').includes('TIDAK DILAKSANAKAN')).length;

        const handleNext = () => {
            setCurrentIndex((prev) => (prev + 1) % totalItems);
        };

        const handlePrev = () => {
            setCurrentIndex((prev) => (prev - 1 + totalItems) % totalItems);
        };

        const statusBadge = (st?: string) => {
            if (!st) return null;
            if (st === 'SELESAI') return <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold uppercase">Selesai</span>;
            if (st === 'DALAM PROSES') return <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold uppercase">Dalam Proses</span>;
            return <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9px] font-extrabold uppercase">Tdk Dilaksanakan</span>;
        };

        return (
            <Popup className="glass-popup" minWidth={270} maxWidth={360}>
                <div className="w-[285px] sm:w-[320px] max-h-[55vh] sm:max-h-[65vh] overflow-y-auto p-2 scrollbar-thin scrollbar-thumb-lobar-blue/50">
                    {/* Header dengan Navigasi jika items > 1 */}
                    <div className="flex justify-between items-start gap-2 mb-2.5 sticky top-0 z-10 px-3 py-2.5 rounded-xl bg-gradient-to-r from-sky-50/95 via-white/90 to-indigo-50/95 backdrop-blur-md border border-sky-200/70 shadow-sm">
                        <div className="flex-1 min-w-0">
                            <h3 className="font-extrabold text-sm sm:text-[15px] text-lobar-blue leading-snug break-words">Desa {item.desaKelurahan}</h3>
                            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">{item.kecamatan}</span>
                                {item.kodeDesa && (
                                    <span className="text-[9px] text-sky-700 bg-sky-100/80 px-1.5 py-0.5 rounded font-mono font-semibold">
                                        {item.kodeDesa}
                                    </span>
                                )}
                            </div>
                        </div>
                        {totalItems > 1 && (
                            <div className="flex items-center gap-1 bg-white/90 border border-slate-200/80 rounded-lg p-1 shadow-sm shrink-0">
                                <button
                                    onClick={(e) => { e.stopPropagation(); handlePrev(); }}
                                    className="px-1.5 py-0.5 hover:bg-sky-50 rounded text-slate-600 text-xs font-bold transition-colors"
                                >
                                    &lt;
                                </button>
                                <span className="text-[10px] text-slate-700 font-mono whitespace-nowrap font-bold px-0.5">
                                    {safeIndex + 1}/{totalItems}
                                </span>
                                <button
                                    onClick={(e) => { e.stopPropagation(); handleNext(); }}
                                    className="px-1.5 py-0.5 hover:bg-sky-50 rounded text-slate-600 text-xs font-bold transition-colors"
                                >
                                    &gt;
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Summary Total Anggaran Desa */}
                    <div className="bg-indigo-50 rounded-lg p-2.5 mb-2.5 border border-indigo-100 shadow-sm space-y-1">
                        <div className="flex justify-between items-center">
                            <span className="text-[10px] font-bold text-slate-500 uppercase">Total Pagu Menjadi</span>
                            <span className="text-xs font-extrabold text-indigo-700">
                                {formatRupiah(totalPagu)}
                            </span>
                        </div>
                        {hasEvalStatus && (
                            <>
                                <div className="flex justify-between items-center">
                                    <span className="text-[10px] font-bold text-slate-500 uppercase">Realisasi Desember</span>
                                    <span className="text-xs font-extrabold text-emerald-700">
                                        {formatRupiah(totalRealisasi)} ({totalPagu > 0 ? ((totalRealisasi / totalPagu) * 100).toFixed(1) : '0.0'}%)
                                    </span>
                                </div>
                                <div className="flex items-center justify-between pt-1 border-t border-indigo-200/60 text-[9px] font-bold gap-1">
                                    <span className="text-emerald-700">Selesai: {countSelesai}</span>
                                    <span className="text-amber-700">Proses: {countProses}</span>
                                    <span className="text-rose-700">Batal: {countBatal}</span>
                                </div>
                            </>
                        )}
                    </div>

                    {hasEvalStatus && countBatal > 0 && activeItems.length > 0 && (
                        <div className="flex gap-1 mb-2.5">
                            <button
                                onClick={(e) => { e.stopPropagation(); setOnlyActive(false); setCurrentIndex(0); }}
                                className={`flex-1 py-1 rounded-md text-[10px] font-bold border transition-colors ${!onlyActive ? 'bg-[#002e5d] text-white border-[#002e5d]' : 'bg-white text-slate-600 border-slate-200'}`}
                            >
                                Semua ({items.length})
                            </button>
                            <button
                                onClick={(e) => { e.stopPropagation(); setOnlyActive(true); setCurrentIndex(0); }}
                                className={`flex-1 py-1 rounded-md text-[10px] font-bold border transition-colors ${onlyActive ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200'}`}
                            >
                                Dilaksanakan ({activeItems.length})
                            </button>
                        </div>
                    )}

                    <div className="space-y-2.5 text-sm pb-2">
                        <div className="flex flex-col">
                            {item.perangkatDaerah && (
                                <div className="mb-1.5">
                                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">OPD Penanggung Jawab</span>
                                    <span className="text-xs text-lobar-blue font-bold">{item.perangkatDaerah}</span>
                                </div>
                            )}
                            <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Paket Pekerjaan</span>
                                {statusBadge(item.statusPelaksanaan)}
                            </div>
                            <span className="text-slate-800 font-bold leading-tight text-xs sm:text-sm">{item.pekerjaan || 'Pembangunan Infrastruktur'}</span>
                            {item.pilar && (
                                <span className="text-[10px] text-slate-500 mt-0.5">{item.pilar}</span>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-2.5 border-y border-dashed py-2">
                            <div>
                                <span className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Pagu Menjadi</span>
                                <span className="text-green-700 font-extrabold text-xs sm:text-sm">{formatRupiah(item.paguAnggaran)}</span>
                            </div>
                            <div>
                                <span className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Realisasi Desember</span>
                                <span className="text-emerald-700 font-extrabold text-xs sm:text-sm">
                                    {item.realisasiAnggaran !== undefined ? formatRupiah(item.realisasiAnggaran) : '-'}
                                </span>
                            </div>
                            {item.paguSemula !== undefined && (
                                <div>
                                    <span className="text-[9px] font-bold text-slate-400 uppercase block">Pagu Awal</span>
                                    <span className="text-slate-600 font-semibold text-[11px]">{formatRupiah(item.paguSemula)}</span>
                                </div>
                            )}
                            {item.paguPerubahan !== undefined && (
                                <div>
                                    <span className="text-[9px] font-bold text-slate-400 uppercase block">Pagu Perubahan</span>
                                    <span className="text-slate-600 font-semibold text-[11px]">{formatRupiah(item.paguPerubahan)}</span>
                                </div>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-0.5">
                            <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/80 flex flex-col justify-center">
                                <span className="text-[9px] font-bold text-slate-500 uppercase block mb-0.5">Luas Wilayah</span>
                                <span className="text-slate-800 font-bold text-xs">{item.luasWilayah || '0'} km²</span>
                            </div>
                            <div className="bg-teal-50 p-2 rounded-lg border border-teal-100 flex flex-col justify-center">
                                <span className="text-[9px] font-bold text-teal-600 uppercase block mb-0.5">Kepadatan</span>
                                <span className="text-teal-700 font-bold text-xs">{item.kepadatanPenduduk?.toLocaleString('id-ID') || '0'} jw/km²</span>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div className="bg-red-50 p-2 rounded-lg border border-red-100 flex flex-col justify-center">
                                <span className="text-[9px] font-bold text-red-600 uppercase block mb-0.5">Kemiskinan</span>
                                <span className="text-red-700 font-bold text-xs">{(item.jumlahAngkaKemiskinan || 0).toLocaleString('id-ID')} Jiwa</span>
                            </div>
                            <div className="bg-orange-50 p-2 rounded-lg border border-orange-100 flex flex-col justify-center">
                                <span className="text-[9px] font-bold text-orange-600 uppercase block mb-0.5">Stunting</span>
                                <span className="text-orange-700 font-bold text-xs">{(item.jumlahBalitaStunting || 0).toLocaleString('id-ID')} Balita</span>
                            </div>
                        </div>

                        {item.potensiDesa && (
                            <div className="bg-blue-50/50 p-2 rounded-lg border border-blue-100 mt-1">
                                <span className="text-[10px] font-bold text-lobar-blue uppercase block mb-1">Potensi Desa</span>
                                <span className="text-xs text-slate-600 italic leading-relaxed block max-h-[80px] overflow-y-auto scrollbar-thin">"{item.potensiDesa}"</span>
                            </div>
                        )}
                    </div>
                </div>
            </Popup>
        );
    };

    return (
        <>
            {Object.entries(groupedProjects).map(([key, groupItems]) => {
                const position = groupItems[0];
                if (!position.latitude || !position.longitude) return null;

                // 1. Find best representative data from group (Greedy Inheritance)
                const groupMaxStunting = Math.max(...groupItems.map(p => Number(p.jumlahBalitaStunting) || 0), 0);
                const groupMaxPoverty = Math.max(...groupItems.map(p => Number(p.jumlahAngkaKemiskinan) || 0), 0);
                const groupMaxKepadatan = Math.max(...groupItems.map(p => Number(p.kepadatanPenduduk) || 0), 0);
                const groupMaxPenduduk = Math.max(...groupItems.map(p => Number(p.jumlahPenduduk) || 0), 0);
                const groupMaxLuas = Math.max(...groupItems.map(p => Number(p.luasWilayah) || 0), 0);

                // 2. Patch ALL items in this group with the max values so the Popup is always correct
                const patchedItems = groupItems.map(item => ({
                    ...item,
                    jumlahBalitaStunting: item.jumlahBalitaStunting || groupMaxStunting,
                    jumlahAngkaKemiskinan: item.jumlahAngkaKemiskinan || groupMaxPoverty,
                    kepadatanPenduduk: item.kepadatanPenduduk || groupMaxKepadatan,
                    jumlahPenduduk: item.jumlahPenduduk || groupMaxPenduduk,
                    luasWilayah: item.luasWilayah || groupMaxLuas
                }));

                // 3. Global Normalization Constants
                const maxStunting = Math.max(...projects.map(p => Number(p.jumlahBalitaStunting) || 0), 1);
                const maxPoverty = Math.max(...projects.map(p => Number(p.jumlahAngkaKemiskinan) || 0), 1);
                const maxKepadatan = Math.max(...projects.map(p => Number(p.kepadatanPenduduk) || 0), 1);

                // 4. Visualization Logic
                let fillColor = '#009FE3';
                let radius = 8;

                if (vizMode === 'stunting') {
                    const ratio = Math.min(groupMaxStunting / maxStunting, 1);
                    const r = Math.round(255 * ratio);
                    const g = Math.round(255 * (1 - ratio));
                    fillColor = `rgb(${r},${g},0)`;
                    radius = 6 + (ratio * 10);
                } else if (vizMode === 'poverty') {
                    const ratio = Math.min(groupMaxPoverty / maxPoverty, 1);
                    const r = Math.round(255 * ratio);
                    const g = Math.round(200 * (1 - ratio));
                    const b = Math.round(255 * (1 - ratio));
                    fillColor = `rgb(${r},${g},${b})`;
                    radius = 6 + (ratio * 10);
                } else if (vizMode === 'priority') {
                    const score = (groupMaxStunting / maxStunting + groupMaxPoverty / maxPoverty) / 2;
                    fillColor = score > 0.7 ? '#4c1d95' : `rgb(${Math.round(200 - 125 * score)}, ${Math.round(200 - 200 * score)}, ${Math.round(200 - 70 * score)})`;
                    radius = 6 + (score * 12);
                } else if (vizMode === 'kepadatan') {
                    const ratio = Math.min(groupMaxKepadatan / maxKepadatan, 1);
                    const r = Math.round(153 + (19 - 153) * ratio);
                    const g = Math.round(246 + (78 - 246) * ratio);
                    const b = Math.round(228 + (74 - 228) * ratio);
                    fillColor = `rgb(${r},${g},${b})`;
                    radius = 8 + (ratio * 15); // Larger markers for density
                }

                const isFocused = focusedCoords === key;

                return (
                    <CircleMarker
                        key={`${key}-${isFocused ? 'focused' : 'normal'}`}
                        center={[position.latitude, position.longitude]}
                        radius={isFocused ? radius + 4 : radius}
                        ref={(ref) => {
                            if (ref) markerRefs.current[key] = ref;
                        }}
                        pathOptions={{
                            fillColor: isFocused ? '#f59e0b' : fillColor,
                            fillOpacity: 0.95,
                            color: isFocused ? '#002e5d' : 'white',
                            weight: isFocused ? 3.5 : 2
                        }}
                    >
                        <PaginatedPopup items={patchedItems} />
                    </CircleMarker>
                );
            })}
        </>
    );
};

export default ProjectMarkers;