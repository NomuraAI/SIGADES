export interface SchoolItem {
    uid: string;
    fid: number;
    kode: string;
    nama: string;
    jenjang: 'TK Negeri' | 'SD Negeri' | 'SMP Negeri';
    desa: string;
    kecamatan: string;
    latitude: number;
    longitude: number;
    needsNameVerification?: boolean;
    possibleDuplicate?: boolean;
}

export interface RoadItem {
    fid: number;
    nm_ruas: string;
    no_ruas: string;
    kecamatan: string;
    desa: string;
    panjang_km: number;
    kategori_kondisi: 'mantap' | 'tidak_mantap' | 'belum_terdata';
    tipe_keras: string;
    lbr_keras: number | null;
}

export interface DesaSpatialStats {
    tknCount: number;
    sdnCount: number;
    smpnCount: number;
    totalSekolah: number;
    schools: SchoolItem[];
    jalanMantapKm: number;
    jalanTidakMantapKm: number;
    jalanNonKondisiKm: number;
    totalJalanKm: number;
    ruasCount: number;
    roads: RoadItem[];
}

export interface SpatialSummary {
    totals: {
        tkn: number;
        sdn: number;
        smpn: number;
        totalSekolah: number;
        jalanMantapKm: number;
        jalanTidakMantapKm: number;
        jalanNonKondisiKm: number;
        totalJalanKm: number;
        totalRuas: number;
        mantapRuas: number;
        tidakMantapRuas: number;
        nonKondisiRuas: number;
    };
    byDesa: Record<string, DesaSpatialStats>;
    byKecamatan: Record<string, {
        tkn: number;
        sdn: number;
        smpn: number;
        totalSekolah: number;
        jalanMantapKm: number;
        jalanTidakMantapKm: number;
        totalJalanKm: number;
    }>;
    audit: {
        tknUnverified: SchoolItem[];
        sdnDuplicates: SchoolItem[];
        jalanNonKondisiCount: number;
    };
}

export const normalizeDesaKey = (name: string): string => {
    if (!name) return '';
    return name
        .toLowerCase()
        .replace(/^desa\s+/, '')
        .replace(/^kelurahan\s+/, '')
        .replace(/^kel\.\s+/, '')
        .replace(/\s+/g, ' ')
        .trim();
};

export const normalizeKecamatanKey = (name: string): string => {
    if (!name) return '';
    const s = name.toLowerCase().replace(/\s+/g, ' ').trim();
    if (s === 'batu layar') return 'batulayar';
    if (s === 'gunung sari') return 'gunungsari';
    return s;
};

let cachedPromise: Promise<SpatialSummary> | null = null;

const createEmptyDesaStats = (): DesaSpatialStats => ({
    tknCount: 0,
    sdnCount: 0,
    smpnCount: 0,
    totalSekolah: 0,
    schools: [],
    jalanMantapKm: 0,
    jalanTidakMantapKm: 0,
    jalanNonKondisiKm: 0,
    totalJalanKm: 0,
    ruasCount: 0,
    roads: []
});

export const getSpatialSummary = (): Promise<SpatialSummary> => {
    if (cachedPromise) return cachedPromise;

    cachedPromise = Promise.all([
        fetch('/sarpras_pendidikan_tkn.geojson').then(r => r.json()).catch(() => ({ features: [] })),
        fetch('/sarpras_pendidikan_sdn.geojson').then(r => r.json()).catch(() => ({ features: [] })),
        fetch('/sarpras_pendidikan_smpn.geojson').then(r => r.json()).catch(() => ({ features: [] })),
        fetch('/jaringan_jalan_lobar.geojson').then(r => r.json()).catch(() => ({ features: [] }))
    ]).then(([tknGeo, sdnGeo, smpnGeo, jalanGeo]) => {
        const byDesa: Record<string, DesaSpatialStats> = {};
        const byKecamatan: SpatialSummary['byKecamatan'] = {};

        const ensureDesa = (key: string) => {
            if (!byDesa[key]) byDesa[key] = createEmptyDesaStats();
            return byDesa[key];
        };

        const ensureKec = (key: string) => {
            if (!byKecamatan[key]) {
                byKecamatan[key] = {
                    tkn: 0,
                    sdn: 0,
                    smpn: 0,
                    totalSekolah: 0,
                    jalanMantapKm: 0,
                    jalanTidakMantapKm: 0,
                    totalJalanKm: 0
                };
            }
            return byKecamatan[key];
        };

        const tknUnverified: SchoolItem[] = [];
        const sdnDuplicates: SchoolItem[] = [];

        const processSchools = (features: any[], jenjang: 'TK Negeri' | 'SD Negeri' | 'SMP Negeri', prefix: string) => {
            (features || []).forEach(f => {
                const p = f.properties || {};
                const item: SchoolItem = {
                    uid: `${prefix}-${p.fid}`,
                    fid: p.fid,
                    kode: p.kode || '',
                    nama: p.nama || '',
                    jenjang,
                    desa: p.desa || '',
                    kecamatan: p.kecamatan || '',
                    latitude: p.latitude,
                    longitude: p.longitude,
                    needsNameVerification: Boolean(p.needsNameVerification),
                    possibleDuplicate: Boolean(p.possibleDuplicate)
                };

                if (jenjang === 'TK Negeri' && item.needsNameVerification) tknUnverified.push(item);
                if (jenjang === 'SD Negeri' && item.possibleDuplicate) sdnDuplicates.push(item);

                const dKey = normalizeDesaKey(item.desa);
                if (dKey) {
                    const d = ensureDesa(dKey);
                    if (jenjang === 'TK Negeri') d.tknCount += 1;
                    else if (jenjang === 'SD Negeri') d.sdnCount += 1;
                    else d.smpnCount += 1;
                    d.totalSekolah += 1;
                    d.schools.push(item);
                }

                const kKey = normalizeKecamatanKey(item.kecamatan);
                if (kKey) {
                    const k = ensureKec(kKey);
                    if (jenjang === 'TK Negeri') k.tkn += 1;
                    else if (jenjang === 'SD Negeri') k.sdn += 1;
                    else k.smpn += 1;
                    k.totalSekolah += 1;
                }
            });
        };

        processSchools(tknGeo.features, 'TK Negeri', 'tkn');
        processSchools(sdnGeo.features, 'SD Negeri', 'sdn');
        processSchools(smpnGeo.features, 'SMP Negeri', 'smpn');

        let jalanMantapKm = 0;
        let jalanTidakMantapKm = 0;
        let jalanNonKondisiKm = 0;
        let mantapRuas = 0;
        let tidakMantapRuas = 0;
        let nonKondisiRuas = 0;

        (jalanGeo.features || []).forEach((f: any) => {
            const p = f.properties || {};
            const len = Number(p.panjang_km || 0);
            const kat = (p.kategori_kondisi || 'belum_terdata') as RoadItem['kategori_kondisi'];

            if (kat === 'mantap') {
                jalanMantapKm += len;
                mantapRuas += 1;
            } else if (kat === 'tidak_mantap') {
                jalanTidakMantapKm += len;
                tidakMantapRuas += 1;
            } else {
                jalanNonKondisiKm += len;
                nonKondisiRuas += 1;
            }

            const road: RoadItem = {
                fid: p.fid,
                nm_ruas: p.nm_ruas || '',
                no_ruas: p.no_ruas || '',
                kecamatan: p.kecamatan || '',
                desa: p.desa || '',
                panjang_km: len,
                kategori_kondisi: kat,
                tipe_keras: p.tipe_keras || '',
                lbr_keras: p.lbr_keras ?? null
            };

            const dKey = normalizeDesaKey(road.desa);
            if (dKey) {
                const d = ensureDesa(dKey);
                d.ruasCount += 1;
                d.totalJalanKm += len;
                if (kat === 'mantap') d.jalanMantapKm += len;
                else if (kat === 'tidak_mantap') d.jalanTidakMantapKm += len;
                else d.jalanNonKondisiKm += len;
                d.roads.push(road);
            }

            const kKey = normalizeKecamatanKey(road.kecamatan);
            if (kKey) {
                const k = ensureKec(kKey);
                k.totalJalanKm += len;
                if (kat === 'mantap') k.jalanMantapKm += len;
                else if (kat === 'tidak_mantap') k.jalanTidakMantapKm += len;
            }
        });

        const tkn = (tknGeo.features || []).length;
        const sdn = (sdnGeo.features || []).length;
        const smpn = (smpnGeo.features || []).length;
        const totalRuas = (jalanGeo.features || []).length;

        return {
            totals: {
                tkn,
                sdn,
                smpn,
                totalSekolah: tkn + sdn + smpn,
                jalanMantapKm,
                jalanTidakMantapKm,
                jalanNonKondisiKm,
                totalJalanKm: jalanMantapKm + jalanTidakMantapKm + jalanNonKondisiKm,
                totalRuas,
                mantapRuas,
                tidakMantapRuas,
                nonKondisiRuas
            },
            byDesa,
            byKecamatan,
            audit: {
                tknUnverified,
                sdnDuplicates,
                jalanNonKondisiCount: nonKondisiRuas
            }
        };
    });

    return cachedPromise;
};
