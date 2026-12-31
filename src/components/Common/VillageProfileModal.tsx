import React from 'react';
import { X, MapPin, Wallet, Users, Baby, GraduationCap, Route, Sprout, Building2 } from 'lucide-react';
import { ProjectData } from '../../types';
import { DesaSpatialStats } from '../../services/spatialService';
import { mapDBPilarToId } from '../BreakdownAnggaran/PilarAlokasiCard';

interface VillageProfileModalProps {
    desaName: string;
    projects: ProjectData[];
    spatialStats?: DesaSpatialStats;
    onClose: () => void;
    onOpenMap?: (project: ProjectData) => void;
}

const formatRupiah = (val: number) =>
    new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0
    }).format(val);

const VillageProfileModal: React.FC<VillageProfileModalProps> = ({
    desaName,
    projects,
    spatialStats,
    onClose,
    onOpenMap
}) => {
    const sample = projects[0];
    const kecamatan = sample?.kecamatan || spatialStats?.schools[0]?.kecamatan || spatialStats?.roads[0]?.kecamatan || '-';
    const totalPagu = projects.reduce((sum, p) => sum + Number(p.paguAnggaran || 0), 0);

    const pilarBreakdown = React.useMemo(() => {
        const totals: Record<string, number> = { ekonomi: 0, sdm: 0, infrastruktur: 0, sosial: 0 };
        projects.forEach(p => {
            const id = mapDBPilarToId(p.pilar || '');
            if (id) totals[id] += Number(p.paguAnggaran || 0);
        });
        return totals;
    }, [projects]);

    const pilarMeta = [
        { id: 'ekonomi', label: 'Penguatan Ekonomi Desa', color: 'bg-amber-500' },
        { id: 'sdm', label: 'Peningkatan Kualitas Sumber Daya Manusia', color: 'bg-blue-500' },
        { id: 'infrastruktur', label: 'Pembangunan Infrastruktur Dasar', color: 'bg-emerald-500' },
        { id: 'sosial', label: 'Penguatan Sosial & Kelembagaan', color: 'bg-slate-500' }
    ];

    return (
        <div className="fixed inset-0 z-[1200] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
            <div
                className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="bg-gradient-to-r from-[#002e5d] to-[#004080] text-white px-6 py-4 flex items-center justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2 text-xs text-sky-200 font-semibold uppercase tracking-wider">
                            <Building2 size={14} />
                            <span>Profil Desa 360° · Kec. {kecamatan}</span>
                        </div>
                        <h2 className="text-xl font-black tracking-tight mt-0.5">Desa {desaName}</h2>
                    </div>
                    <div className="flex items-center gap-2">
                        {sample && onOpenMap && (
                            <button
                                onClick={() => {
                                    onOpenMap(sample);
                                    onClose();
                                }}
                                className="px-3.5 py-2 rounded-xl bg-yellow-400 text-slate-900 text-xs font-extrabold flex items-center gap-1.5 hover:bg-yellow-300 transition-colors shadow-sm"
                            >
                                <MapPin size={14} />
                                Fokus di Peta
                            </button>
                        )}
                        <button
                            onClick={onClose}
                            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
                            title="Tutup"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-slate-50">
                    {/* KPI Row */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                            <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center justify-between">
                                Total Pagu <Wallet size={13} className="text-blue-500" />
                            </div>
                            <div className="text-base font-black text-[#002e5d] mt-1">{formatRupiah(totalPagu)}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">{projects.length} Kegiatan</div>
                        </div>

                        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                            <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center justify-between">
                                Kemiskinan <Users size={13} className="text-red-500" />
                            </div>
                            <div className="text-lg font-black text-slate-800 mt-1">
                                {(sample?.jumlahAngkaKemiskinan || 0).toLocaleString('id-ID')} <span className="text-xs font-medium text-slate-400">Jiwa</span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                                Penduduk: {(sample?.jumlahPenduduk || 0).toLocaleString('id-ID')}
                            </div>
                        </div>

                        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                            <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center justify-between">
                                Balita Stunting <Baby size={13} className="text-orange-500" />
                            </div>
                            <div className="text-lg font-black text-slate-800 mt-1">
                                {(sample?.jumlahBalitaStunting || 0).toLocaleString('id-ID')} <span className="text-xs font-medium text-slate-400">Anak</span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                                Potensi: {sample?.potensiDesa || '-'}
                            </div>
                        </div>

                        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                            <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center justify-between">
                                Spasial Desa <Sprout size={13} className="text-emerald-500" />
                            </div>
                            <div className="text-lg font-black text-emerald-700 mt-1">
                                {spatialStats?.totalSekolah || 0} <span className="text-xs font-medium text-slate-500">Sekolah</span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                                Jalan: {(spatialStats?.totalJalanKm || 0).toFixed(2)} km ({spatialStats?.ruasCount || 0} ruas)
                            </div>
                        </div>
                    </div>

                    {/* 4 Pilar Anggaran */}
                    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                        <h3 className="text-sm font-bold text-slate-800 mb-3">Komposisi Anggaran 4 Pilar</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {pilarMeta.map(pm => {
                                const val = pilarBreakdown[pm.id] || 0;
                                const pct = totalPagu > 0 ? (val / totalPagu) * 100 : 0;
                                return (
                                    <div key={pm.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                                        <div className="flex justify-between text-xs font-bold text-slate-700 mb-1">
                                            <span>{pm.label}</span>
                                            <span>{pct.toFixed(1)}%</span>
                                        </div>
                                        <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden mb-1.5">
                                            <div className={`h-full ${pm.color}`} style={{ width: `${Math.min(100, pct)}%` }} />
                                        </div>
                                        <div className="text-xs font-extrabold text-slate-900">{formatRupiah(val)}</div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Sarpras Pendidikan & Infrastruktur Jalan */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Sekolah */}
                        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col">
                            <div className="flex items-center justify-between mb-3">
                                <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                                    <GraduationCap size={16} className="text-amber-600" />
                                    Sarpras Pendidikan
                                </h3>
                                <div className="flex gap-1.5 text-[10px] font-bold">
                                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">TKN: {spatialStats?.tknCount || 0}</span>
                                    <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">SDN: {spatialStats?.sdnCount || 0}</span>
                                    <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-800">SMPN: {spatialStats?.smpnCount || 0}</span>
                                </div>
                            </div>
                            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                                {!spatialStats || spatialStats.schools.length === 0 ? (
                                    <p className="text-slate-400 italic py-4 text-center">Belum ada titik sekolah terdata di desa ini.</p>
                                ) : (
                                    spatialStats.schools.map(s => (
                                        <div key={s.uid} className="py-2 flex items-center justify-between gap-2">
                                            <span className="font-semibold text-slate-800 truncate">{s.nama}</span>
                                            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">{s.jenjang}</span>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>

                        {/* Jalan */}
                        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col">
                            <div className="flex items-center justify-between mb-3">
                                <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                                    <Route size={16} className="text-emerald-600" />
                                    Jaringan Jalan Kabupaten
                                </h3>
                                <div className="flex gap-1.5 text-[10px] font-bold">
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                        Mantap: {(spatialStats?.jalanMantapKm || 0).toFixed(1)} km
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800">
                                        Tdk Mantap: {(spatialStats?.jalanTidakMantapKm || 0).toFixed(1)} km
                                    </span>
                                </div>
                            </div>
                            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                                {!spatialStats || spatialStats.roads.length === 0 ? (
                                    <p className="text-slate-400 italic py-4 text-center">Tidak ada ruas jalan kabupaten terdata di desa ini.</p>
                                ) : (
                                    spatialStats.roads.map(r => (
                                        <div key={r.fid} className="py-2 flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="font-semibold text-slate-800 truncate">{r.nm_ruas}</div>
                                                <div className="text-[10px] text-slate-500">{r.panjang_km.toFixed(2)} km · {r.tipe_keras || 'Non-Data'}</div>
                                            </div>
                                            <span className={`text-[10px] px-2 py-0.5 rounded font-bold shrink-0 ${
                                                r.kategori_kondisi === 'mantap'
                                                    ? 'bg-emerald-100 text-emerald-800'
                                                    : r.kategori_kondisi === 'tidak_mantap'
                                                        ? 'bg-red-100 text-red-800'
                                                        : 'bg-slate-100 text-slate-600'
                                            }`}>
                                                {r.kategori_kondisi === 'mantap' ? 'Mantap' : r.kategori_kondisi === 'tidak_mantap' ? 'Tdk Mantap' : 'Non-Kondisi'}
                                            </span>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default VillageProfileModal;
