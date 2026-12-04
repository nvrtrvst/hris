import React, { useMemo, useState } from 'react';
import AdminShell from '@/Layouts/AdminShell';
import { PageHeader } from '@/Components/AdminUI';
import { Head, useForm, router, Link } from '@inertiajs/react';
import { AlertTriangle, Grid3X3, Loader2, Plus, Search, Trash2, Users as UsersIcon } from 'lucide-react';
import Modal from '@/Components/Modal';
import KomponenFormPanel from './Partials/KomponenFormPanel';
import PayrollSettingsTabs from './Partials/PayrollSettingsTabs';
import { formatRupiah } from '@/Utils/format';

const aksiHapusClass = 'btn-danger btn-sm inline-flex h-11 w-11 items-center justify-center';
const CAKUPAN_PEGAWAI = {
    '': 'Semua pegawai',
    tetap: 'Pegawai tetap',
    honorer: 'Pegawai non-tetap',
    guru: 'Semua guru',
    non_guru: 'Semua non-guru',
};

const JENIS_META = {
    fixed: { label: 'Fixed', desc: 'Nominal pasti per bulan' },
    persentase: { label: 'Persentase', desc: 'Persentase dikalikan dasar yang dipilih' },
    dinamis_kehadiran: { label: 'Dinamis Kehadiran', desc: 'Berubah sesuai absensi' },
    dinamis_jam_mengajar: { label: 'Honor Jam Mengajar', desc: 'Dihitung dari JTM' },
    dinamis_masa_bakti: { label: 'Masa Bakti', desc: 'Otomatis dari skala' },
    dinamis_pendidikan: { label: 'Poin Pendidikan', desc: 'Poin jenjang × tarif per poin unit' },
    dinamis_lembur: { label: 'Lembur', desc: 'Dihitung dari jam lembur' },
    dinamis_jabatan: { label: 'Tunjangan Jabatan', desc: 'Jumlah nominal semua jabatan pegawai' },
    dinamis_pengawasan: { label: 'Honor Pengawas UAS', desc: 'Rate x sesi pengawas yang dihadiri' },
};

export default function Komponen({ auth, komponens, units, jabatans = [], jabatanMappings = {}, cakupanStatus = {}, jumlahPegawaiPerUnit = {}, pegawaiOptions = [], pegawaiSettings = {} }) {
    const [formOpen, setFormOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editId, setEditId] = useState(null);
    const [search, setSearch] = useState('');
    const [tipeFilter, setTipeFilter] = useState('');
    const [konfirmasiHapus, setKonfirmasiHapus] = useState(null);
    const [menghapus, setMenghapus] = useState(false);

    const { data, setData, post, put, reset, transform, processing, errors, clearErrors } = useForm({
        nama: '',
        kode: '',
        tipe: 'pendapatan',
        jenis: 'fixed',
        persentase_base: 'gaji_pokok',
        payroll_reference_type_id: null,
        mata_pelajaran_id: null,
        applies_to_status_kepegawaian: '',
        application_mode: 'all',
        pegawai_data: pegawaiOptions.map((pegawai) => ({ id: pegawai.id, is_applicable: true, nominal: '' })),
        syarat_bayar_jam_mengajar: '',
        nilai_default: '',
        unit_sekolah_id: '',
        is_taxable: true,
        is_active: true,
        tampil_di_matrix: true,
        urutan: 99,
        jabatan_nominals: [],
    });

    const handleEdit = (k) => {
        const settings = new Map((pegawaiSettings[k.id] || []).map((row) => [Number(row.pegawai_id), row]));
        setFormOpen(true);
        setIsEditing(true);
        setEditId(k.id);
        setData({
            nama: k.nama,
            kode: k.kode || '',
            tipe: k.tipe,
            jenis: k.jenis,
            persentase_base: k.persentase_base || 'gaji_pokok',
            payroll_reference_type_id: k.payroll_reference_type_id ?? null,
            mata_pelajaran_id: k.mata_pelajaran_id ?? null,
            applies_to_status_kepegawaian: k.applies_to_status_kepegawaian || '',
            application_mode: k.application_mode || 'all',
            pegawai_data: pegawaiOptions.map((pegawai) => {
                const row = settings.get(Number(pegawai.id));
                return { id: pegawai.id, is_applicable: row ? Boolean(row.is_applicable) : (k.application_mode || 'all') === 'all', nominal: row?.nominal ?? '' };
            }),
            syarat_bayar_jam_mengajar: k.syarat_bayar_jam_mengajar || '',
            nilai_default: k.nilai_default ?? '',
            unit_sekolah_id: k.unit_sekolah_id || '',
            is_taxable: k.is_taxable == 1,
            is_active: k.is_active == 1,
            urutan: k.urutan ?? 99,
            tampil_di_matrix: k.tampil_di_matrix == 1,
            jabatan_nominals: (jabatanMappings[k.id] || []).map((m) => ({ jabatan_id: String(m.jabatan_id), nominal: m.nominal })),
        });
        clearErrors();
    };

    const handleCancel = () => {
        setFormOpen(false);
        setIsEditing(false);
        setEditId(null);
        reset();
        clearErrors();
    };

    const submit = (e) => {
        e.preventDefault();
        const statusKodes = data.applies_to_status_kepegawaian ? (cakupanStatus[data.applies_to_status_kepegawaian] || []) : null;
        const eligibleIds = new Set(pegawaiOptions.filter((pegawai) =>
            (!data.unit_sekolah_id || pegawai.unit_ids.some((id) => String(id) === String(data.unit_sekolah_id)))
            && (!statusKodes || statusKodes.includes(pegawai.status))
        ).map((pegawai) => Number(pegawai.id)));
        transform((payload) => ({ ...payload, pegawai_data: payload.pegawai_data.filter((row) => eligibleIds.has(Number(row.id))) }));
        if (isEditing) {
            put(route('komponen-gaji.update', editId), {
                preserveScroll: true,
                onSuccess: () => handleCancel()
            });
        } else {
            post(route('komponen-gaji.store'), {
                preserveScroll: true,
                onSuccess: () => handleCancel()
            });
        }
    };

    const hapusKomponen = () => {
        if (!konfirmasiHapus) return;

        setMenghapus(true);
        router.delete(route('komponen-gaji.destroy', konfirmasiHapus.id), {
            preserveScroll: true,
            onFinish: () => {
                setMenghapus(false);
                setKonfirmasiHapus(null);
            },
        });
    };

    // Filter instan (client-side), data master kecil, tanpa round-trip server.
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();

        return komponens.filter((k) => {
            if (tipeFilter && k.tipe !== tipeFilter) return false;
            if (!q) return true;

            return k.nama.toLowerCase().includes(q)
                || (k.kode || '').toLowerCase().includes(q);
        });
    }, [komponens, search, tipeFilter]);

    const stats = {
        total: komponens.length,
        pendapatan: komponens.filter((k) => k.tipe === 'pendapatan').length,
        potongan: komponens.filter((k) => k.tipe === 'potongan').length,
        aktif: komponens.filter((k) => k.is_active == 1).length,
    };

    const tipeCounts = {
        '': komponens.length,
        pendapatan: stats.pendapatan,
        potongan: stats.potongan,
    };

    const isLoading = processing || menghapus;

    return (
        <AdminShell
            user={auth.user}
            header={<h2 className="page-title">Komponen Gaji</h2>}
        >
            <Head title="Komponen Gaji" />

            <div className="mx-auto w-full max-w-7xl space-y-5">
                    <PageHeader
                        eyebrow="Penggajian"
                        title="Komponen Gaji"
                        description="Atur cara hitung, cakupan, dan pegawai penerima dalam satu panel."
                        actions={
                            <div className="flex flex-wrap gap-2">
                                <Link href={route('komponen-gaji.matrix')} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-bold text-text-secondary transition-colors hover:border-primary/30 hover:text-primary">
                                    <Grid3X3 className="h-4 w-4" /> Matrix Gaji
                                </Link>
                                <button type="button" onClick={() => { handleCancel(); setFormOpen(true); }} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-bold text-white transition-colors hover:bg-primary-600">
                                    <Plus className="h-4 w-4" /> Tambah Komponen
                                </button>
                            </div>
                        }
                    />

                    <PayrollSettingsTabs />

                    {/* Ringkasan satu baris (audit 001 #4): angka sudah terlihat di tabel,
                        kartu metrik hanya menfonduang tempat tanpa memandu keputusan. */}
                    <p className="text-xs font-semibold text-text-secondary">
                        {stats.total} komponen · {stats.pendapatan} pendapatan · {stats.potongan} potongan · {stats.aktif} aktif
                    </p>

                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                        {/* Tabel */}
                        <div className="min-w-0 w-full lg:flex-1">
                            <div className="card overflow-hidden">
                                <div className="flex flex-col gap-3 border-b border-border bg-surface px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                                    <h3 className="flex flex-wrap items-baseline gap-2 text-base font-extrabold text-text-primary">
                                        Daftar Komponen
                                        <span className="text-xs font-semibold text-text-muted">{filtered.length} dari {komponens.length}</span>
                                    </h3>
                                    <div className="flex flex-wrap items-center gap-2">
                                        {/* Segmented filter tipe */}
                                        <div className="flex rounded-lg border border-border bg-surface p-0.5" role="group" aria-label="Filter tipe komponen">
                                            {[{ k: '', label: `Semua (${tipeCounts['']})` }, { k: 'pendapatan', label: `+ Pendapatan (${tipeCounts.pendapatan})` }, { k: 'potongan', label: `- Potongan (${tipeCounts.potongan})` }].map((t) => (
                                                <button
                                                    key={t.k}
                                                    type="button"
                                                    onClick={() => setTipeFilter(t.k)}
                                                    aria-pressed={tipeFilter === t.k}
                                                    className={`inline-flex min-h-[44px] items-center rounded-md px-3 text-xs font-bold transition-colors ${tipeFilter === t.k ? 'bg-primary text-white' : 'text-text-secondary hover:bg-surface hover:text-primary'}`}
                                                >
                                                    {t.label}
                                                </button>
                                            ))}
                                        </div>
                                        <div className="relative sm:w-56">
                                            <label htmlFor="komponen-cari" className="sr-only">Cari komponen</label>
                                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden="true" />
                                            <input
                                                id="komponen-cari"
                                                type="text"
                                                value={search}
                                                onChange={(e) => setSearch(e.target.value)}
                                                placeholder="Cari nama / kode…"
                                                className="input-field h-11 pl-9 text-xs"
                                            />
                                        </div>
                                    </div>
                                </div>
                                <div className="overflow-x-auto lg:max-h-[72vh] lg:overflow-y-auto">
                                    <table className="w-full table-fixed divide-y divide-border" aria-busy={isLoading}>
                                        <caption className="sr-only">
                                            Daftar komponen gaji, menampilkan {filtered.length} dari {komponens.length} komponen
                                        </caption>
                                        <thead className="sticky top-0 z-10 bg-surface">
                                            <tr>
                                                <th scope="col" className="px-4 py-3.5 text-left text-xs font-semibold text-text-secondary sm:px-6">Nama</th>
                                                <th scope="col" className="px-4 py-3.5 text-left text-xs font-semibold text-text-secondary sm:px-6">Kategori</th>
                                                <th scope="col" className="hidden px-4 py-3.5 text-left text-xs font-semibold text-text-secondary sm:px-6 md:table-cell">Nilai Default</th>
                                                <th scope="col" className="hidden px-4 py-3.5 text-left text-xs font-semibold text-text-secondary sm:px-6 md:table-cell">Status</th>
                                                <th scope="col" className="w-40 px-2 py-3.5 text-right text-xs font-semibold text-text-secondary md:w-48 md:px-6">Aksi</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border bg-white">
                                            {isLoading ? (
                                                <tr>
                                                    <td colSpan="5" className="px-4 py-4 sm:px-6">
                                                        <span className="sr-only">Memuat data komponen gaji</span>
                                                        <div className="space-y-3">
                                                            {[0, 1, 2, 3].map((i) => (
                                                                <div key={i} className="flex items-center gap-3">
                                                                    <span className="h-10 w-10 shrink-0 rounded-xl bg-border/60" />
                                                                    <span className="h-3.5 w-44 rounded-full bg-border/60" />
                                                                    <span className="ml-auto h-3.5 w-24 rounded-full bg-border/60" />
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ) : filtered.length > 0 ? filtered.map((k) => (
                                                <tr key={k.id} className="transition-colors hover:bg-surface">
                                                    <td className="px-4 py-3.5 sm:px-6">
                                                        <p className="text-sm font-bold text-text-primary">{k.nama}</p>
                                                        {k.kode && <p className="mt-0.5 text-[11px] text-text-secondary">{k.kode}</p>}
                                                        <p className="mt-1 text-[11px] font-medium text-text-secondary md:hidden">
                                                            {k.nilai_default !== null && k.nilai_default !== '' && k.nilai_default != 0
                                                                ? (k.jenis === 'persentase' ? `${k.nilai_default}%` : formatRupiah(k.nilai_default))
                                                                : 'Default / per pegawai'} · {k.is_active ? 'Aktif' : 'Nonaktif'}
                                                        </p>
                                                    </td>
                                                    <td className="px-4 py-3.5 sm:px-6">
                                                        {/* Satu badge berwarna hanya untuk tipe (audit 001 #1):
                                                            pendapatan = emerald, potongan = netral dengan marker minus. */}
                                                        <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold ${k.tipe === 'pendapatan' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-border bg-surface text-text-secondary'}`}>
                                                            {k.tipe === 'pendapatan' ? '+ Pendapatan' : '- Potongan'}
                                                        </span>
                                                        <p className="mt-1 text-xs font-medium text-text-primary">{JENIS_META[k.jenis]?.label || k.jenis}</p>
                                                        {(() => {
                                                            // Atribut opsional jadi satu baris teks kecil (audit 001 #2),
                                                            // hanya yang di-set: bukan lima pill berwarna.
                                                            const attr = [
                                                                CAKUPAN_PEGAWAI[k.applies_to_status_kepegawaian || ''] || k.applies_to_status_kepegawaian,
                                                                k.jenis === 'dinamis_jam_mengajar' ? ({ hanya_hadir: 'Dibayar per JP yang dihadiri', hadir_harian: 'Berdasarkan hadir harian', hadir_harian_pagi: 'Hadir sebelum JP pertama', semua_jadwal: 'Seluruh JP terjadwal' }[k.syarat_bayar_jam_mengajar || 'hanya_hadir']) : null,
                                                                k.unit_sekolah_id ? (units.find((unit) => String(unit.id) === String(k.unit_sekolah_id))?.nama || 'Unit tidak ditemukan') : 'Semua unit',
                                                                k.is_taxable == 1 ? 'Masuk dasar pajak' : null,
                                                            ].filter(Boolean);
                                                            return attr.length > 0 && <p className="text-[11px] text-text-secondary">{attr.join(' · ')}</p>;
                                                        })()}
                                                    </td>
                                                    <td className="hidden whitespace-nowrap px-4 py-3.5 text-sm font-medium text-text-secondary tabular-nums sm:px-6 md:table-cell">
                                                        {k.jenis === 'dinamis_pendidikan'
                                                            ? <span className="text-xs italic text-text-muted">Poin × tarif unit</span>
                                                            : k.nilai_default !== null && k.nilai_default !== '' && k.nilai_default != 0
                                                            ? (k.jenis === 'persentase' ? `${k.nilai_default}%` : formatRupiah(k.nilai_default))
                                                            : <span className="text-xs italic text-text-muted">Default / per pegawai</span>}
                                                    </td>
                                                    <td className="hidden whitespace-nowrap px-4 py-3.5 sm:px-6 md:table-cell">
                                                        {/* Titik status (audit 001 #8): aktif/nonaktif cukup dot + teks,
                                                            info matrix sekunder satu baris teks, du dua tidak bertumpuk. */}
                                                        <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${k.is_active ? 'text-emerald-700' : 'text-text-secondary'}`}>
                                                            <span className={`h-2 w-2 rounded-full ${k.is_active ? 'bg-emerald-500' : 'bg-slate-300'}`} aria-hidden="true" />
                                                            {k.is_active ? 'Aktif' : 'Nonaktif'}
                                                        </span>
                                                        <p className="text-[11px] text-text-secondary">
                                                            {k.tampil_di_matrix ? `Matrix · urutan ${k.urutan}` : 'Di luar Matrix'}
                                                        </p>
                                                    </td>
                                                    <td className="w-40 px-2 py-3.5 text-right md:w-48 md:px-6">
                                                        <div className="flex items-center justify-end gap-1.5">
                                                            <button type="button" onClick={() => handleEdit(k)} className="btn-secondary inline-flex min-h-11 items-center justify-center gap-2 px-3 text-xs font-semibold" aria-label={`Edit ${k.nama} dan pilih pegawai`}>
                                                                <UsersIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> Edit & pilih pegawai
                                                            </button>
                                                            <button type="button" onClick={() => setKonfirmasiHapus(k)} className={aksiHapusClass} title="Hapus komponen ini">
                                                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                                                                <span className="sr-only">Hapus {k.nama}</span>
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )) : (
                                                <tr>
                                                    <td colSpan="5" className="px-4 py-12 text-center sm:px-6">
                                                        <Search className="mx-auto h-7 w-7 text-text-muted" aria-hidden="true" />
                                                        <p className="mt-2 text-sm font-semibold text-text-primary">
                                                            {komponens.length === 0 ? 'Belum ada komponen gaji' : 'Tidak ada komponen yang cocok'}
                                                        </p>
                                                        <p className="text-xs text-text-secondary">
                                                            {komponens.length === 0
                                                                ? 'Konfigurasi komponen pertama untuk memulai perhitungan payroll.'
                                                                : 'Coba ubah kata kunci atau filter tipe.'}
                                                        </p>
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    </div>
            </div>

            <KomponenFormPanel open={formOpen} onClose={handleCancel} isEditing={isEditing}
                data={data} setData={setData} errors={errors} processing={processing} submit={submit}
                units={units} jabatans={jabatans} komponens={komponens} cakupanStatus={cakupanStatus}
                jumlahPegawaiPerUnit={jumlahPegawaiPerUnit} pegawaiOptions={pegawaiOptions} editId={editId} />
            <Modal show={!!konfirmasiHapus} maxWidth="sm" onClose={() => { if (!menghapus) setKonfirmasiHapus(null); }}>
                <div className="p-6">
                    <div className="flex items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-danger-light text-danger" aria-hidden="true">
                            <AlertTriangle className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                            <h3 className="text-base font-extrabold text-text-primary">Hapus komponen gaji?</h3>
                            <p className="mt-1 text-sm text-text-secondary">
                                {konfirmasiHapus?.nama} akan dihapus permanen dari master komponen. Perhitungan payroll berikutnya tidak lagi memakai komponen ini.
                            </p>
                        </div>
                    </div>
                    <div className="mt-5 flex justify-end gap-2">
                        <button type="button" className="btn-secondary" onClick={() => setKonfirmasiHapus(null)} disabled={menghapus}>
                            Batal
                        </button>
                        <button type="button" className="btn-danger inline-flex items-center gap-2" onClick={hapusKomponen} disabled={menghapus}>
                            {menghapus ? <><Loader2 className="h-4 w-4 animate-spin" /> Menghapus</> : <><Trash2 className="h-4 w-4" /> Hapus</>}
                        </button>
                    </div>
                </div>
            </Modal>
        </AdminShell>
    );
}
