import React, { useState, useEffect } from 'react';
import {
    Layers,
    AlertTriangle,
    Database,
    Upload,
    CheckCircle2,
    FileJson,
    GraduationCap,
    Route,
    Map as MapIcon,
    ShieldCheck
} from 'lucide-react';
import { User } from '../../types';
import { getSpatialSummary, SpatialSummary } from '../../services/spatialService';

interface AdminPageProps {
    user: User | null;
    selectedVersion: string;
    dataSourceMode: 'supabase' | 'local';
    setDataSourceMode: (mode: 'supabase' | 'local') => void;
    onNavigatePage?: (page: string) => void;
}

interface UploadedLayerPreview {
    fileName: string;
    featureCount: number;
    geometryTypes: string[];
    sampleKeys: string[];
}

const AdminPage: React.FC<AdminPageProps> = ({
    user,
    selectedVersion,
    dataSourceMode,
    setDataSourceMode,
    onNavigatePage
}) => {
    const [activeTab, setActiveTab] = useState<'layers' | 'audit' | 'system'>('layers');
    const [spatialSummary, setSpatialSummary] = useState<SpatialSummary | null>(null);
    const [uploadPreview, setUploadPreview] = useState<UploadedLayerPreview | null>(null);
    const [uploadError, setUploadError] = useState<string>('');

    useEffect(() => {
        getSpatialSummary().then(setSpatialSummary).catch(console.error);
    }, []);

    const handleGeoJsonUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        setUploadError('');
        setUploadPreview(null);
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            if (parsed.type !== 'FeatureCollection' || !Array.isArray(parsed.features)) {
                setUploadError('File harus berformat GeoJSON FeatureCollection yang valid.');
                return;
            }
            const geomTypes = Array.from(
                new Set(parsed.features.map((f: any) => f.geometry?.type).filter(Boolean))
            ) as string[];
            const sampleKeys = Object.keys(parsed.features[0]?.properties || {});

            setUploadPreview({
                fileName: file.name,
                featureCount: parsed.features.length,
                geometryTypes: geomTypes,
                sampleKeys
            });
        } catch {
            setUploadError('Gagal membaca file. Pastikan file berformat JSON/GeoJSON yang valid.');
        }
    };

    const layerCatalog = [
        {
            name: 'Batas Administrasi Desa',
            file: '/batas_desa.json',
            count: '133 Desa (122 Definitif + 11 Persiapan)',
            type: 'Polygon / MultiPolygon',
            page: 'Peta Interaktif',
            icon: <MapIcon size={18} className="text-orange-600" />,
            bg: 'bg-orange-50'
        },
        {
            name: 'Sarpras Pendidikan — TK Negeri',
            file: '/sarpras_pendidikan_tkn.geojson',
            count: `${spatialSummary?.totals.tkn ?? 25} Unit`,
            type: 'Point',
            page: 'Peta Sarpras Pendidikan',
            icon: <GraduationCap size={18} className="text-amber-600" />,
            bg: 'bg-amber-50'
        },
        {
            name: 'Sarpras Pendidikan — SD Negeri',
            file: '/sarpras_pendidikan_sdn.geojson',
            count: `${spatialSummary?.totals.sdn ?? 358} Unit`,
            type: 'Point',
            page: 'Peta Sarpras Pendidikan',
            icon: <GraduationCap size={18} className="text-blue-600" />,
            bg: 'bg-blue-50'
        },
        {
            name: 'Sarpras Pendidikan — SMP Negeri',
            file: '/sarpras_pendidikan_smpn.geojson',
            count: `${spatialSummary?.totals.smpn ?? 55} Unit`,
            type: 'Point',
            page: 'Peta Sarpras Pendidikan',
            icon: <GraduationCap size={18} className="text-violet-600" />,
            bg: 'bg-violet-50'
        },
        {
            name: 'Infrastruktur — Jaringan Jalan Kabupaten',
            file: '/jaringan_jalan_lobar.geojson',
            count: `${spatialSummary?.totals.totalRuas ?? 394} Ruas (${(spatialSummary?.totals.totalJalanKm ?? 0).toFixed(1)} km)`,
            type: 'LineString / MultiLineString',
            page: 'Peta Infrastruktur Jalan',
            icon: <Route size={18} className="text-emerald-600" />,
            bg: 'bg-emerald-50'
        }
    ];

    return (
        <div className="min-h-full bg-slate-50 p-4 md:p-8">
            <div className="max-w-6xl mx-auto space-y-6">
                {/* Header */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-lobar-blue">
                            <ShieldCheck size={15} />
                            <span>Panel Administrator SI-GADES</span>
                        </div>
                        <h1 className="text-2xl font-black text-slate-800 mt-1">Manajemen Layer & Audit Data</h1>
                        <p className="text-xs text-slate-500 mt-1">
                            Kelola layer geospasial aktif, validasi file GeoJSON baru, dan pantau daftar data yang perlu verifikasi lapangan.
                        </p>
                    </div>

                    <div className="flex bg-slate-100 p-1 rounded-xl">
                        {[
                            { id: 'layers', label: 'Layer Spasial' },
                            { id: 'audit', label: 'Audit Data' },
                            { id: 'system', label: 'Sistem' }
                        ].map(tab => (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id as any)}
                                className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
                                    activeTab === tab.id ? 'bg-white text-lobar-blue shadow-sm' : 'text-slate-500 hover:text-slate-800'
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* TAB 1: LAYER SPASIAL */}
                {activeTab === 'layers' && (
                    <div className="space-y-6">
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2 mb-4">
                                <Layers size={18} className="text-lobar-blue" />
                                Katalog Layer GeoJSON Aktif
                            </h2>
                            <div className="divide-y divide-slate-100">
                                {layerCatalog.map((layer) => (
                                    <div key={layer.file} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                        <div className="flex items-center gap-3">
                                            <div className={`p-2.5 rounded-xl ${layer.bg}`}>{layer.icon}</div>
                                            <div>
                                                <div className="text-sm font-bold text-slate-800">{layer.name}</div>
                                                <div className="text-xs text-slate-500 font-mono">
                                                    {layer.file} · <span className="font-sans">{layer.type}</span>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-bold">
                                                {layer.count}
                                            </span>
                                            {onNavigatePage && (
                                                <button
                                                    onClick={() => onNavigatePage(layer.page)}
                                                    className="px-3 py-1.5 rounded-lg bg-[#002e5d] text-white text-xs font-bold hover:bg-[#004080] transition-colors"
                                                >
                                                    Buka Peta
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Uji Validasi Upload GeoJSON */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2 mb-2">
                                <Upload size={18} className="text-emerald-600" />
                                Uji Validasi File GeoJSON Baru
                            </h2>
                            <p className="text-xs text-slate-500 mb-4">
                                Pilih file `.geojson` atau `.json` untuk mengecek struktur, jumlah fitur, tipe geometri, dan daftar atribut sebelum dimasukkan ke folder `public/`.
                            </p>
                            <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 rounded-2xl p-6 cursor-pointer hover:border-lobar-blue hover:bg-sky-50/40 transition-colors">
                                <FileJson size={28} className="text-slate-400 mb-2" />
                                <span className="text-xs font-bold text-slate-700">Klik untuk memilih file GeoJSON</span>
                                <input type="file" accept=".geojson,.json" onChange={handleGeoJsonUpload} className="hidden" />
                            </label>

                            {uploadError && (
                                <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                                    {uploadError}
                                </div>
                            )}

                            {uploadPreview && (
                                <div className="mt-4 p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs">
                                    <div className="flex items-center gap-2 font-bold text-emerald-800">
                                        <CheckCircle2 size={16} />
                                        <span>Valid GeoJSON: {uploadPreview.fileName}</span>
                                    </div>
                                    <div className="text-slate-700">
                                        <strong>Jumlah Fitur:</strong> {uploadPreview.featureCount} ·{' '}
                                        <strong>Geometri:</strong> {uploadPreview.geometryTypes.join(', ') || '-'}
                                    </div>
                                    <div className="text-slate-600">
                                        <strong>Atribut ({uploadPreview.sampleKeys.length}):</strong>{' '}
                                        <span className="font-mono text-[11px]">{uploadPreview.sampleKeys.join(', ') || '-'}</span>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* TAB 2: AUDIT DATA */}
                {activeTab === 'audit' && (
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
                        <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
                            <AlertTriangle size={18} className="text-amber-500" />
                            Daftar Temuan Data yang Perlu Verifikasi Lapangan
                        </h2>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="p-4 rounded-xl bg-red-50 border border-red-200">
                                <div className="text-[10px] font-bold uppercase text-red-700">TKN Tanpa Nama Asli</div>
                                <div className="text-2xl font-black text-red-900 mt-1">
                                    {spatialSummary?.audit.tknUnverified.length ?? 0} Titik
                                </div>
                                <div className="text-xs text-red-700 mt-1">
                                    {spatialSummary?.audit.tknUnverified.map(s => `FID ${s.fid} · Desa ${s.desa}, Kec. ${s.kecamatan}`).join('; ') || 'Semua terverifikasi'}
                                </div>
                            </div>

                            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
                                <div className="text-[10px] font-bold uppercase text-amber-700">SDN Kode Terduga Ganda</div>
                                <div className="text-2xl font-black text-amber-900 mt-1">
                                    {spatialSummary?.audit.sdnDuplicates.length ?? 0} Titik
                                </div>
                                <div className="text-xs text-amber-800 mt-1">
                                    {spatialSummary?.audit.sdnDuplicates.map(s => `${s.nama} (${s.kode})`).join(' · ') || 'Tidak ada duplikat'}
                                </div>
                            </div>

                            <div className="p-4 rounded-xl bg-slate-100 border border-slate-200">
                                <div className="text-[10px] font-bold uppercase text-slate-600">Ruas Jalan Non-Kondisi</div>
                                <div className="text-2xl font-black text-slate-800 mt-1">
                                    {spatialSummary?.audit.jalanNonKondisiCount ?? 0} Ruas
                                </div>
                                <div className="text-xs text-slate-600 mt-1">
                                    Atribut kondisi jalan bernilai **** pada SHP sumber, panjang dihitung otomatis dari geometri.
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* TAB 3: SISTEM */}
                {activeTab === 'system' && (
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
                        <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
                            <Database size={18} className="text-lobar-blue" />
                            Konfigurasi Sistem & Sumber Data
                        </h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                                <div className="text-[10px] font-bold uppercase text-slate-400">Pengguna Aktif</div>
                                <div className="text-sm font-bold text-slate-800 mt-1">{user?.name || user?.username || '-'}</div>
                                <div className="text-xs text-slate-500 uppercase mt-0.5">Role: {user?.role || 'viewer'}</div>
                            </div>
                            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                                <div className="text-[10px] font-bold uppercase text-slate-400">Versi Data Aktif</div>
                                <div className="text-sm font-bold text-slate-800 mt-1">{selectedVersion}</div>
                                <div className="mt-2 flex items-center gap-2">
                                    <button
                                        onClick={() => setDataSourceMode(dataSourceMode === 'supabase' ? 'local' : 'supabase')}
                                        className="px-3 py-1.5 rounded-lg bg-[#002e5d] text-white font-bold hover:bg-[#004080] transition-colors"
                                    >
                                        Mode: {dataSourceMode === 'supabase' ? 'LIVE (Supabase)' : 'LOKAL'} (Klik untuk ganti)
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default AdminPage;
