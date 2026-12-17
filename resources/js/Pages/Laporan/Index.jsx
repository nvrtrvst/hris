import { useState } from 'react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, PageHeader } from '@/Components/AdminUI';
import FilterSheet from '@/Components/FilterSheet';
import { Head, Link } from '@inertiajs/react';
import { Calendar, Download, FileSpreadsheet, Loader2, Search, FileText, Users, X, ClipboardList, Clock3, UserCheck, ShieldCheck } from 'lucide-react';
import axios from 'axios';
import ComboSelect from '@/Components/ComboSelect';
import HarianDetail from '@/Pages/Laporan/Partials/Preview/HarianDetail';
import MengajarDetail from '@/Pages/Laporan/Partials/Preview/MengajarDetail';
import { fmtJp } from '@/Utils/waktuPresensi';

const fieldId = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const REPORT_GROUPS = [
    {
        id: 'kehadiran',
        label: 'Kehadiran & tugas harian',
        description: 'Cek kehadiran, jam mengajar, piket, dan presensi yang belum lengkap.',
        types: ['detail_harian', 'mengajar_harian', 'rekap_kehadiran', 'rekap_kehadiran_harian', 'rekap_mengajar', 'presensi'],
    },
    {
        id: 'penggajian',
        label: 'Penggajian',
        description: 'Tinjau rekap gaji dan lembur pegawai.',
        types: ['penggajian', 'lemburan'],
    },
];

const REPORT_OPTIONS = {
    detail_harian: 'Detail kehadiran per hari',
    mengajar_harian: 'Jam mengajar & piket per hari',
    rekap_kehadiran: 'Rekap kehadiran per pegawai',
    rekap_kehadiran_harian: 'Matriks kehadiran per tanggal',
    rekap_mengajar: 'Rekap jam mengajar',
    presensi: 'Daftar presensi (audit)',
    penggajian: 'Rekap gaji',
    lemburan: 'Detail lembur & potongan',
};

const Field = ({ label, children }) => (
    <div>
        <label htmlFor={fieldId(label)} className="form-label text-xs">{label}</label>
        <div className="mt-1">{children}</div>
    </div>
);

const NEUTRAL_BADGE = 'bg-surface text-text-secondary ring-border';

const STATUS_STYLES = {
    hadir: 'bg-success-light text-success ring-success/30',
    telat: 'bg-warning-light text-warning ring-warning/30',
    izin: 'bg-info-light text-info ring-info/30',
    sakit: 'bg-info-light text-info ring-info/30',
    cuti: 'bg-info-light text-info ring-info/30',
    alpa: 'bg-danger-light text-danger ring-danger/30',
    disetujui: 'bg-success-light text-success ring-success/30',
    ditolak: 'bg-danger-light text-danger ring-danger/30',
    pending: 'bg-warning-light text-warning ring-warning/30',
    finalized: 'bg-info-light text-info ring-info/30',
    paid: 'bg-success-light text-success ring-success/30',
    draft: 'bg-surface text-text-secondary ring-border',
};

const KpiCard = ({ label, value, accent }) => (
    <div className={`rounded-xl border border-border p-4 ${accent ? 'bg-primary/5 ring-1 ring-primary/30' : 'bg-surface'}`}>
        <p className="text-xs font-medium text-text-muted">{label}</p>
        <p className={`mt-1 text-2xl font-extrabold ${accent ? 'text-primary' : 'text-text-primary'}`}>{value}</p>
    </div>
);

const StatusBadge = ({ status }) => {
    const key = String(status ?? '').toLowerCase();
    const cls = STATUS_STYLES[key] || NEUTRAL_BADGE;
    return (
        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${cls}`}>
            {status}
        </span>
    );
};

const TIPE_STYLES = {
    mengajar: 'bg-success-light text-success ring-success/30',
    kantor: 'bg-info-light text-info ring-info/30',
    lembur: 'bg-warning-light text-warning ring-warning/30',
    'tugas luar': 'bg-accent-100 text-accent-700 ring-accent-500/30',
    penugasan: 'bg-accent-100 text-accent-700 ring-accent-500/30',
};

const TipeBadge = ({ tipe }) => {
    const key = String(tipe ?? '').toLowerCase();
    const cls = TIPE_STYLES[key] || NEUTRAL_BADGE;
    return (
        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${cls}`}>
            {tipe || '-'}
        </span>
    );
};

const LETTER_STYLES = {
    H: 'bg-success-light text-success',
    T: 'bg-warning-light text-warning',
    S: 'bg-info-light text-info',
    I: 'bg-info-light text-info',
    C: 'bg-info-light text-info',
    A: 'bg-danger-light text-danger',
    P: 'bg-sky-50 text-sky-700',
    B: 'bg-slate-100 text-text-muted',
    L: 'bg-border/50 text-text-muted',
};

const computePresensiSummary = (data, headings) => {
    const statusIdx = headings.findIndex((h) => String(h).toLowerCase() === 'status');
    const tally = { hadir: 0, telat: 0, izin: 0, sakit: 0, cuti: 0, alpa: 0 };
    const total = data.length;
    if (statusIdx >= 0) {
        data.forEach((row) => {
            const s = String(row[statusIdx] ?? '').toLowerCase();
            if (s in tally) tally[s] += 1;
        });
    }
    const present = tally.hadir + tally.telat;
    const persen = total > 0 ? Math.round((present / total) * 100) : 0;
    return { total, ...tally, present, persen };
};

export default function LaporanIndex({ auth, units }) {
    const d = new Date();
    const currentMonth = d.getMonth() + 1;
    const currentYear = d.getFullYear();
    const firstDay = `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`;
    const today = d.toISOString().split('T')[0];

    const iso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const dayShift = (n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
    const presets = [
        { label: 'Hari ini', s: today, e: today },
        { label: 'Kemarin', s: iso(dayShift(-1)), e: iso(dayShift(-1)) },
        { label: '7 Hari', s: iso(dayShift(-6)), e: today },
        { label: 'Bulan Ini', s: firstDay, e: today },
        { label: 'Bulan Lalu', s: iso(new Date(currentYear, currentMonth - 2, 1)), e: iso(new Date(currentYear, currentMonth - 1, 0)) },
    ];

    const isSuperadmin = auth.permissions?.includes('view_all_units');
    const userUnitId = auth.user?.unit_sekolah_id;
    const permissions = auth.permissions || [];

    const [filter, setFilter] = useState({
        start_date: firstDay,
        end_date: today,
        report_type: permissions.includes('view_presensi') || permissions.includes('view_dashboard') ? 'presensi' : 'penggajian',
        unit_sekolah_id: isSuperadmin ? '' : (userUnitId || ''),
        jenis_filter: '',
        tipe_filter: '',
        status_filter: '',
        jadwal_filter: '',
        lembur_status: '',
        search: ''
    });

    const [previewData, setPreviewData] = useState(null);
    const [activePreview, setActivePreview] = useState(null);
    const [loading, setLoading] = useState(false);
    const [pdfLoading, setPdfLoading] = useState(false);
    const [viewMode, setViewMode] = useState('rekap');
    const [error, setError] = useState('');
    const [filterSheetOpen, setFilterSheetOpen] = useState(false);
    const activeFilterCount = [filter.jenis_filter, filter.tipe_filter, filter.status_filter, filter.jadwal_filter, filter.lembur_status, filter.search].filter(Boolean).length;
    const resetFilters = () => setFilter({
        ...filter,
        jenis_filter: '',
        tipe_filter: '',
        status_filter: '',
        jadwal_filter: '',
        lembur_status: '',
        search: '',
    });

    const visibleReportGroups = REPORT_GROUPS.map((group) => ({
        ...group,
        types: group.types.filter((type) => group.id === 'penggajian'
            ? permissions.includes('view_payroll') || auth.is_payroll_operator
            : permissions.includes('view_presensi') || permissions.includes('view_dashboard')),
    })).filter((group) => group.types.length > 0);
    const activeGroup = visibleReportGroups.find((group) => group.types.includes(filter.report_type))
        || visibleReportGroups[0]
        || { types: [] };
    const reportLinks = [
        {
            name: 'Rekap Kerja Pegawai',
            description: 'Kehadiran, JP mengajar, pengawasan, piket, dan presensi pulang dalam satu rekap.',
            href: route('laporan.rekap-tu'),
            visible: permissions.includes('view_presensi'),
            Icon: ClipboardList,
        },
        {
            name: 'Pengawasan',
            description: 'Kehadiran, JP guru, dan kelas belum terpantau dalam satu laporan.',
            href: route('laporan.pengawasan'),
            visible: permissions.includes('view_presensi'),
            Icon: ShieldCheck,
        },
        {
            name: 'Presensi Pegawai',
            description: 'Presensi bulanan per pegawai: JP aktual, PH, M, dan B.',
            href: route('laporan.presensi-guru'),
            visible: permissions.includes('view_presensi'),
            Icon: UserCheck,
        },
        {
            name: 'Laporan Piket',
            description: 'Laporan piket, petugas, pos, fase, dan absen siswa.',
            href: route('laporan.piket'),
            visible: permissions.includes('view_presensi') || permissions.includes('view_piket'),
            Icon: ClipboardList,
        },
        {
            name: 'Laporan Absen Siswa',
            description: 'Rekap kehadiran siswa per kelas dan periode.',
            href: route('laporan.absen-siswa'),
            visible: permissions.includes('view_absen_siswa'),
            Icon: FileText,
        },
        {
            name: 'Keterlambatan Gerbang',
            description: 'Catatan siswa terlambat di pos gerbang.',
            href: route('laporan.keterlambatan-siswa'),
            visible: permissions.includes('view_piket') || permissions.includes('view_presensi') || permissions.includes('view_absen_siswa'),
            Icon: Clock3,
        },
        {
            name: 'Laporan KCD',
            description: 'Daftar hadir bulanan untuk sertifikasi KCD.',
            href: route('laporan.kcd'),
            visible: permissions.includes('view_laporan_kcd'),
            Icon: FileSpreadsheet,
        },
    ].filter((link) => link.visible);

    const handlePreview = async () => {
        setLoading(true);
        setError('');
        try {
            const res = await axios.get(route('laporan.preview'), {
                params: {
                    type: filter.report_type,
                    start_date: filter.start_date,
                    end_date: filter.end_date,
                    unit_sekolah_id: filter.unit_sekolah_id,
                    jenis_filter: filter.jenis_filter,
                    tipe_filter: filter.tipe_filter,
                    status_filter: filter.status_filter,
                    jadwal_filter: filter.jadwal_filter,
                    lembur_status: filter.report_type === 'lemburan' ? filter.lembur_status : '',
                    search: filter.search
                }
            });
            setPreviewData(res.data);
            setActivePreview({ ...filter });
        } catch (error) {
            console.error('Preview failed', error);
            const data = error?.response?.data;
            const msg = data?.message
                || Object.values(data?.errors || {}).flat().join('\n')
                || 'Gagal memuat pratinjau data. Pastikan rentang tanggal valid.';
            setError(msg);
        }
        setLoading(false);
    };

    const handleDownload = () => {
        setError('');
        if (['rekap_kehadiran_harian', 'detail_harian', 'mengajar_harian'].includes(filter.report_type)) {
            const s = new Date(filter.start_date + 'T00:00:00');
            const e = new Date(filter.end_date + 'T00:00:00');
            if ((e - s) / 86400000 > 30) {
                setError('Laporan ini maksimal 31 hari per generate. Pecah periode menjadi beberapa generate.');
                return;
            }
        }

        let url = '';
        if (filter.report_type === 'presensi') url = route('laporan.presensi');
        if (filter.report_type === 'penggajian') url = route('laporan.penggajian');
        if (filter.report_type === 'lemburan') url = route('laporan.lemburan');
        if (filter.report_type === 'rekap_mengajar') url = route('laporan.rekap-mengajar');
        if (filter.report_type === 'rekap_kehadiran') url = route('laporan.rekap-kehadiran');
        if (filter.report_type === 'rekap_kehadiran_harian') url = route('laporan.rekap-kehadiran-harian');
        if (filter.report_type === 'detail_harian') url = route('laporan.detail-harian');
        if (filter.report_type === 'mengajar_harian') url = route('laporan.mengajar-harian');

        const params = new URLSearchParams();
        params.append('type', filter.report_type);
        params.append('start_date', filter.start_date);
        params.append('end_date', filter.end_date);
        if (filter.unit_sekolah_id) {
            params.append('unit_sekolah_id', filter.unit_sekolah_id);
        }
        if (filter.jenis_filter) {
            params.append('jenis_filter', filter.jenis_filter);
        }
        if (filter.tipe_filter) {
            params.append('tipe_filter', filter.tipe_filter);
        }
        if (filter.status_filter) {
            params.append('status_filter', filter.status_filter);
        }
        if (filter.jadwal_filter) {
            params.append('jadwal_filter', filter.jadwal_filter);
        }
        if (filter.report_type === 'lemburan' && filter.lembur_status) {
            params.append('lembur_status', filter.lembur_status);
        }
        if (filter.search) {
            params.append('search', filter.search);
        }

        window.location.href = `${url}?${params.toString()}`;
    };

    const cetakDaftarHadir = async () => {
        setError('');
        setPdfLoading(true);
        try {
            const url = route('presensi.rekap-pdf');
            const params = new URLSearchParams();
            params.append('start_date', filter.start_date);
            params.append('end_date', filter.end_date);
            if (filter.unit_sekolah_id) params.append('unit_id', filter.unit_sekolah_id);
            if (filter.jenis_filter) params.append('jenis_filter', filter.jenis_filter);
            if (filter.search) params.append('search', filter.search);

            const res = await fetch(`${url}?${params.toString()}`);
            if (!res.ok) {
                let msg = 'PDF gagal dibuat. Coba lagi atau hubungi administrator.';
                try {
                    const body = await res.json();
                    msg = body.message || body.error || msg;
                } catch { /* non-JSON */ }
                setError(msg);
                return;
            }
            const blob = await res.blob();
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `Rekap_Presensi_Harian_${filter.start_date}.pdf`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(a.href);
        } catch {
            setError('Koneksi terputus saat membuat PDF. Coba perkecil rentang tanggal atau gunakan Export Excel.');
        } finally {
            setPdfLoading(false);
        }
    };

    const handleDownloadPdf = async () => {
        setError('');
        if (!filter.start_date) {
            setError('Isi tanggal mulai terlebih dahulu.');
            return;
        }
        if (!filter.end_date) {
            setError('Isi tanggal akhir terlebih dahulu.');
            return;
        }

        setPdfLoading(true);
        try {
            const url = route('laporan.pdf');
            const params = new URLSearchParams();
            params.append('type', filter.report_type);
            params.append('start_date', filter.start_date);
            params.append('end_date', filter.end_date);
            if (filter.unit_sekolah_id) {
                params.append('unit_sekolah_id', filter.unit_sekolah_id);
            }
            if (filter.jenis_filter) {
                params.append('jenis_filter', filter.jenis_filter);
            }
            if (filter.tipe_filter) {
                params.append('tipe_filter', filter.tipe_filter);
            }
            if (filter.status_filter) {
                params.append('status_filter', filter.status_filter);
            }
            if (filter.jadwal_filter) {
                params.append('jadwal_filter', filter.jadwal_filter);
            }
            if (filter.report_type === 'lemburan' && filter.lembur_status) {
                params.append('lembur_status', filter.lembur_status);
            }
            if (filter.search) {
                params.append('search', filter.search);
            }

            try {
                const res = await fetch(`${url}?${params.toString()}`);
                if (!res.ok) {
                    let msg = 'PDF gagal dibuat. Coba lagi atau hubungi administrator.';
                    try {
                        const body = await res.json();
                        msg = body.message || body.error || msg;
                        if (body.errors) {
                            msg = Object.values(body.errors).flat().join('\n');
                        }
                    } catch {
                        const text = await res.text();
                        msg = text.startsWith('PDF gagal') ? text : msg;
                    }
                    setError(msg);
                    return;
                }
                const blob = await res.blob();
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `${filter.report_type}_${filter.start_date}_to_${filter.end_date}.pdf`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(a.href);
            } catch {
                setError('Koneksi terputus saat membuat PDF. Coba perkecil rentang tanggal atau gunakan Export Excel.');
            }
        } finally {
            setPdfLoading(false);
        }
    };

    const REPORT_LABELS = {
        presensi: 'Presensi',
        penggajian: 'Rekap Gaji',
        lemburan: 'Detail Lembur & Potongan',
        rekap_mengajar: 'Rekap Mengajar',
        rekap_kehadiran: 'Rekap Kehadiran',
        rekap_kehadiran_harian: 'Rekap Kehadiran Harian',
        rekap_presensi_harian: 'Rekap Presensi Harian',
    };

    const REPORT_HINTS = {
        presensi: 'Baris per presensi (kantor/mengajar) — untuk audit detail.',
        rekap_kehadiran: 'Satu baris per pegawai: hadir, telat, izin, sakit, cuti, alpa + % berbobot.',
        rekap_kehadiran_harian: 'Matriks pegawai × tanggal. Maksimal 31 hari per laporan.',
        detail_harian: 'Jam masuk, jam pulang, serta tugas mengajar/piket per hari. Jika pegawai belum presensi pulang, laporan menyebutkannya. Maksimal 31 hari.',
        mengajar_harian: 'Jam mengajar dan piket terjadwal dibanding jam yang tercatat. Maksimal 31 hari.',
        rekap_mengajar: 'JP terjadwal vs hadir per guru, plus kalender mingguan.',
        penggajian: 'Rekap gaji per pegawai pada periode.',
        lemburan: 'Detail lembur + potongan, bisa difilter status persetujuan.',
    };

    return (
        <AdminShell
            user={auth.user}
            header={<h2 className="page-title">Modul Laporan</h2>}
        >
            <Head title="Laporan" />

            <div className="mx-auto w-full max-w-7xl space-y-5">
                <PageHeader
                    eyebrow="Laporan"
                    title="Ekspor & Pratinjau Laporan"
                    description="Pilih jenis laporan, atur periode, lalu pratinjau atau unduh ke Excel."
                    actions={auth.permissions?.includes('view_kpi') ? (
                        <Link href={route('kpi.index')} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-bold text-text-secondary transition-colors hover:border-primary/30 hover:text-primary">
                            Laporan KPI Pegawai
                        </Link>
                    ) : null}
                />

                    {reportLinks.length > 0 && (
                        <section aria-labelledby="laporan-khusus-heading" className="rounded-xl border border-border bg-white p-4 sm:p-5">
                            <div className="mb-3">
                                <h3 id="laporan-khusus-heading" className="text-sm font-bold text-text-primary">Laporan khusus</h3>
                                <p className="mt-1 text-xs text-text-muted">Laporan operasional lain di luar rekap kehadiran pegawai.</p>
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                {reportLinks.map(({ name, description, href, Icon }) => (
                                    <Link key={name} href={href} className="group flex min-h-16 items-start gap-3 rounded-lg border border-border p-3 transition-colors hover:border-primary/40 hover:bg-primary/5">
                                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                                        <span className="min-w-0">
                                            <span className="block text-sm font-semibold text-text-primary group-hover:text-primary">{name}</span>
                                            <span className="mt-0.5 block text-xs leading-relaxed text-text-muted">{description}</span>
                                        </span>
                                    </Link>
                                ))}
                            </div>
                        </section>
                    )}

                    {/* Filter: sheet di mobile, kartu di desktop */}
                    {visibleReportGroups.length > 0 && <FilterSheet
                        open={filterSheetOpen}
                        onOpenChange={setFilterSheetOpen}
                        activeCount={activeFilterCount}
                        onReset={() => { resetFilters(); setFilterSheetOpen(false); }}
                        onApply={handlePreview}
                        applyLabel="Tampilkan"
                        showApplyOnDesktop={false}
                        title="Filter laporan"
                    >
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                            <div className="col-span-full">
                                <span className="form-label text-xs">Kelompok laporan</span>
                                <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label="Kelompok laporan">
                                    {visibleReportGroups.map((group) => (
                                        <button key={group.id} type="button" aria-pressed={activeGroup.id === group.id}
                                            onClick={() => setFilter({ ...filter, report_type: group.types[0] })}
                                            className={`min-h-10 rounded-lg border px-3 text-sm font-semibold ${activeGroup.id === group.id ? 'border-primary bg-primary text-white' : 'border-border bg-white text-text-secondary hover:border-primary/40'}`}>
                                            {group.label}
                                        </button>
                                    ))}
                                </div>
                                <p className="mt-1 text-xs text-text-muted">{activeGroup.description}</p>
                            </div>
                            <Field label="Jenis Laporan">
                                <div className="relative">
                                    <FileText className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                    <select
                                        id={fieldId('Jenis Laporan')}
                                        className="select-field pl-9"
                                        value={filter.report_type}
                                        onChange={(e) => setFilter({ ...filter, report_type: e.target.value, tipe_filter: e.target.value === 'presensi' ? filter.tipe_filter : '', status_filter: ['presensi', 'rekap_kehadiran', 'rekap_kehadiran_harian'].includes(e.target.value) ? filter.status_filter : '' })}
                                    >
                                        {activeGroup.types.map((type) => <option key={type} value={type}>{REPORT_OPTIONS[type]}</option>)}
                                    </select>
                                </div>
                                <p className="mt-1.5 text-xs leading-relaxed text-text-muted">{REPORT_HINTS[filter.report_type] || 'Pilih jenis laporan untuk melihat keterangannya.'}</p>
                            </Field>
                            <Field label="Tanggal Mulai">
                                <div className="relative">
                                    <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                    <input
                                        id={fieldId('Tanggal Mulai')}
                                        type="date"
                                        className="input-field pl-9"
                                        value={filter.start_date}
                                        onChange={(e) => setFilter({ ...filter, start_date: e.target.value })}
                                    />
                                </div>
                            </Field>
                            <Field label="Tanggal Akhir">
                                <div className="relative">
                                    <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                    <input
                                        id={fieldId('Tanggal Akhir')}
                                        type="date"
                                        className="input-field pl-9"
                                        value={filter.end_date}
                                        onChange={(e) => setFilter({ ...filter, end_date: e.target.value })}
                                    />
                                </div>
                            </Field>
                            <div className="col-span-full flex flex-wrap items-center gap-2">
                                <span className="text-xs text-text-muted">Cepat:</span>
                                {presets.map((p) => (
                                    <button
                                        key={p.label}
                                        type="button"
                                        onClick={() => setFilter({ ...filter, start_date: p.s, end_date: p.e })}
                                        className={`inline-flex min-h-11 items-center rounded-full border px-3 text-xs font-semibold transition md:min-h-0 md:py-1 ${filter.start_date === p.s && filter.end_date === p.e ? 'border-primary bg-primary text-white' : 'border-border bg-white text-text-secondary hover:bg-surface hover:text-text-primary'}`}
                                    >
                                        {p.label}
                                    </button>
                                ))}
                            </div>
                            <Field label="Unit Sekolah">
                                <ComboSelect
                                    id={fieldId('Unit Sekolah')}
                                    value={filter.unit_sekolah_id}
                                    onChange={(v) => setFilter({ ...filter, unit_sekolah_id: v })}
                                    options={[
                                        ...(isSuperadmin ? [{ value: '', label: '-- Semua Unit Sekolah --' }] : []),
                                        ...units.map((u) => ({ value: u.id, label: u.nama }))
                                    ]}
                                    disabled={!isSuperadmin}
                                    placeholder={isSuperadmin ? 'Ketik untuk cari unit…' : 'Unit saya'}
                                />
                            </Field>
                            <Field label="Jenis Pegawai (Opsional)">
                                <div className="relative">
                                    <Users className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                    <select
                                        id={fieldId('Jenis Pegawai (Opsional)')}
                                        className="select-field pl-9"
                                        value={filter.jenis_filter}
                                        onChange={(e) => setFilter({ ...filter, jenis_filter: e.target.value })}
                                    >
                                        <option value="">-- Semua Jenis --</option>
                                        <option value="pendidik">Pendidik (Guru)</option>
                                        <option value="kependidikan">Tenaga Kependidikan</option>
                                    </select>
                                </div>
                            </Field>
                            <Field label="Cari Nama Pegawai">
                                <div className="relative">
                                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                    <input
                                        id={fieldId('Cari Nama Pegawai')}
                                        type="text"
                                        className="input-field pl-9 pr-9"
                                        placeholder="Nama pegawai…"
                                        value={filter.search}
                                        onChange={(e) => setFilter({ ...filter, search: e.target.value })}
                                    />
                                    {filter.search && (
                                        <button
                                            type="button"
                                            aria-label="Bersihkan pencarian"
                                            onClick={() => setFilter({ ...filter, search: '' })}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-text-muted hover:bg-black/5 hover:text-primary"
                                        >
                                            <X className="h-4 w-4" />
                                        </button>
                                    )}
                                </div>
                            </Field>
                            {filter.report_type === 'presensi' && (
                                <Field label="Tipe Presensi (Opsional)">
                                    <div className="relative">
                                        <FileText className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                        <select
                                            id={fieldId('Tipe Presensi (Opsional)')}
                                            className="select-field pl-9"
                                            value={filter.tipe_filter}
                                            onChange={(e) => setFilter({ ...filter, tipe_filter: e.target.value })}
                                        >
                                            <option value="">Semua (Kantor + Mengajar)</option>
                                            <option value="kantor">Kantor (Harian)</option>
                                            <option value="mengajar">Mengajar (per JP)</option>
                                        </select>
                                    </div>
                                </Field>
                            )}
                            {filter.report_type === 'presensi' && (
                                <Field label="Jenis Jadwal (Opsional)">
                                    <div className="relative">
                                        <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                        <select
                                            id={fieldId('Jenis Jadwal (Opsional)')}
                                            className="select-field pl-9"
                                            value={filter.jadwal_filter}
                                            onChange={(e) => setFilter({ ...filter, jadwal_filter: e.target.value })}
                                        >
                                            <option value="">-- Semua Jenis --</option>
                                            <option value="mengajar">Mengajar</option>
                                            <option value="pengawas_ujian">Pengawas UAS</option>
                                            <option value="piket">Piket</option>
                                            <option value="ekskul">Ekstrakurikuler</option>
                                            <option value="shift_satpam">Shift Satpam</option>
                                            <option value="shift_kebersihan">Shift Kebersihan</option>
                                            <option value="lainnya">Lainnya</option>
                                        </select>
                                    </div>
                                </Field>
                            )}
                            {['presensi', 'rekap_kehadiran', 'rekap_kehadiran_harian'].includes(filter.report_type) && (
                                <Field label="Status (Opsional)">
                                    <div className="relative">
                                        <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                        <select
                                            id={fieldId('Status (Opsional)')}
                                            className="select-field pl-9"
                                            value={filter.status_filter}
                                            onChange={(e) => setFilter({ ...filter, status_filter: e.target.value })}
                                        >
                                            <option value="">-- Semua Status --</option>
                                            <option value="hadir">Hadir</option>
                                            <option value="telat">Telat</option>
                                            <option value="sakit">Sakit</option>
                                            <option value="izin">Izin</option>
                                            <option value="cuti">Cuti</option>
                                            <option value="alpa">Alpa / Tidak Hadir</option>
                                        </select>
                                    </div>
                                </Field>
                            )}
                            {filter.report_type === 'lemburan' && (
                                <Field label="Status Lembur (Opsional)">
                                    <div className="relative">
                                        <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                        <select
                                            id={fieldId('Status Lembur (Opsional)')}
                                            className="select-field pl-9"
                                            value={filter.lembur_status}
                                            onChange={(e) => setFilter({ ...filter, lembur_status: e.target.value })}
                                        >
                                            <option value="">Semua Status Lembur</option>
                                            <option value="disetujui">Disetujui</option>
                                            <option value="pending">Menunggu</option>
                                            <option value="ditolak">Ditolak</option>
                                        </select>
                                    </div>
                                </Field>
                            )}
                        </div>
                    </FilterSheet>}

                    {error && (
                            <div role="alert" className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-danger/30 bg-danger-light px-4 py-3 text-sm font-semibold text-danger">
                                <span className="whitespace-pre-line">{error}</span>
                                <button
                                    type="button"
                                    aria-label="Tutup pesan"
                                    onClick={() => setError('')}
                                    className="shrink-0 rounded-md p-1 hover:bg-danger/10"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>
                        )}

                    {activeGroup.types.length > 0 && <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                            <Button onClick={handlePreview} disabled={loading}>
                                {loading ? <><Loader2 className="h-4 w-4 animate-spin" /> Memuat...</> : <><Search className="h-4 w-4" /> Tampilkan</>}
                            </Button>
                            <Button variant="secondary" onClick={handleDownload} disabled={loading}>
                                <Download className="h-4 w-4" /> Excel
                            </Button>
                            <Button variant="secondary" onClick={handleDownloadPdf} disabled={loading || pdfLoading}>
                                {pdfLoading ? <><Loader2 className="h-4 w-4 animate-spin" /> Membuat PDF...</> : <><FileText className="h-4 w-4" /> PDF</>}
                            </Button>
                            <span className="hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
                            <Button variant="ghost" className="text-primary" onClick={cetakDaftarHadir} disabled={pdfLoading}>
                                <FileText className="h-4 w-4" /> Cetak daftar hadir (PDF)
                            </Button>
                    </div>}

                    {/* Preview */}
                    {loading && (
                        <Card role="status" className="flex items-center justify-center gap-3 p-12">
                            <Loader2 className="h-6 w-6 animate-spin text-primary" />
                            <span className="text-sm font-semibold text-text-secondary">Memuat Data Pratinjau...</span>
                        </Card>
                    )}

                    {!loading && previewData && activePreview && (
                        <Card className="overflow-hidden">
                            <div className="flex flex-col gap-1 border-b border-border bg-surface px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <h3 className="flex items-center gap-2 text-base font-extrabold uppercase tracking-wide text-primary">
                                        <FileSpreadsheet className="h-5 w-5" />
                                        Pratinjau: Laporan {REPORT_LABELS[activePreview.report_type] || activePreview.report_type}
                                    </h3>
                                    <p className="mt-0.5 text-xs text-text-muted">
                                        Periode: {activePreview.start_date} s/d {activePreview.end_date}
                                    </p>
                                    {previewData.total > previewData.data.length && (
                                        <p className="mt-1 text-xs font-semibold text-warning">
                                            Pratinjau {previewData.data.length} dari {previewData.total} baris — unduh Excel untuk data lengkap.
                                        </p>
                                    )}
                                </div>
                                {activePreview.report_type === 'rekap_mengajar' && previewData.calendar && (
                                    <div className="inline-flex rounded-xl border border-border bg-surface p-1">
                                        {[
                                            { k: 'rekap', label: 'Rekap' },
                                            { k: 'kalender', label: 'Kalender' },
                                        ].map((v) => (
                                            <button
                                                key={v.k}
                                                type="button"
                                                aria-pressed={viewMode === v.k}
                                                onClick={() => setViewMode(v.k)}
                                                className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${viewMode === v.k ? 'bg-primary text-white shadow-sm' : 'text-text-secondary hover:text-primary'}`}
                                            >
                                                {v.label}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {typeof previewData.total === 'number' && previewData.total > previewData.data.length && (
                                <div className="border-b border-warning/30 bg-warning-light px-6 py-2.5 text-xs font-semibold text-warning">
                                    Menampilkan {previewData.data.length} baris pertama dari {previewData.total.toLocaleString('id-ID')} baris. Persempit filter periode/pencarian atau gunakan Export Excel untuk data lengkap.
                                </div>
                            )}

                            {activePreview.report_type === 'rekap_mengajar' && viewMode === 'kalender' && previewData.calendar && (() => {
                                const cal = previewData.calendar;
                                const dateLabel = (ds) => {
                                    const dt = new Date(ds + 'T00:00:00');
                                    return dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
                                };
                                const dayShort = (ds) => {
                                    const dt = new Date(ds + 'T00:00:00');
                                    return ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'][dt.getDay()];
                                };
                                const cellStyle = (cell) => {
                                    if (!cell) return 'bg-border/40 text-text-muted';
                                    const [jp, hadir, telat, alpa] = cell;
                                    if (alpa > 0) return 'bg-danger-light text-danger';
                                    if (telat > 0) return 'bg-warning-light text-warning';
                                    if (hadir >= jp) return 'bg-success-light text-success';
                                    return 'bg-surface text-text-secondary';
                                };
                                return (
                                    <div className="overflow-x-auto">
                                        <table className="min-w-full divide-y divide-border">
                                            <thead className="bg-surface">
                                                <tr>
                                                    <th scope="col" className="sticky left-0 z-10 bg-surface px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-text-muted">Nama Guru</th>
                                                    {cal.dates.map((ds) => (
                                                        <th key={ds} scope="col" className="px-2 py-3 text-center text-xs font-bold uppercase tracking-wider text-text-muted">
                                                            <div>{dayShort(ds)}</div>
                                                            <div className="font-extrabold text-text-secondary">{dateLabel(ds)}</div>
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-border">
                                                {cal.guru.map((g) => (
                                                    <tr key={g.id ?? g.nama} className="transition-colors hover:bg-surface">
                                                        <td className="sticky left-0 z-10 bg-surface-card px-4 py-2.5 text-sm font-semibold text-primary whitespace-nowrap">
                                                            {g.id ? (
                                                                <Link
                                                                    href={route('laporan.rekap-mengajar-detail', {
                                                                        pegawai_id: g.id,
                                                                        start_date: activePreview.start_date,
                                                                        end_date: activePreview.end_date,
                                                                    })}
                                                                    className="hover:underline"
                                                                >
                                                                    {g.nama}
                                                                </Link>
                                                            ) : (
                                                                g.nama
                                                            )}
                                                        </td>
                                                        {cal.dates.map((ds) => {
                                                            const cell = g.cells[ds];
                                                            const [jp, hadir, telat, alpa] = cell || [0, 0, 0, 0];
                                                            const title = cell
                                                                ? `${fmtJp(jp)} JP: ${fmtJp(hadir)} hadir, ${fmtJp(telat)} telat, ${fmtJp(alpa)} alpa`
                                                                : 'Tidak ada jadwal mengajar';
                                                            return (
                                                                <td key={ds} className="px-1 py-1.5 text-center" title={title}>
                                                                    <span className={`inline-flex min-w-[2.2rem] items-center justify-center rounded-lg px-1.5 py-1 text-xs font-bold tabular-nums ${cellStyle(cell)}`}>
                                                                        {cell ? `${fmtJp(hadir + telat)}/${fmtJp(jp)}` : '—'}
                                                                    </span>
                                                                </td>
                                                            );
                                                        })}
                                                    </tr>
                                                ))}
                                                {cal.guru.length === 0 && (
                                                    <tr>
                                                        <td colSpan={cal.dates.length + 1} className="px-4 py-10 text-center text-sm text-text-muted">
                                                            Tidak ada data mengajar untuk periode ini. Ubah filter periode atau unit.
                                                        </td>
                                                    </tr>
                                                )}
                                            </tbody>
                                        </table>
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-6 py-3 text-xs text-text-secondary">
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-success" /> Semua JP hadir</span>
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-warning" /> Ada telat</span>
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-danger" /> Ada alpa</span>
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-border" /> Tanpa jadwal</span>
                                            <span className="ml-auto text-text-muted">Format: hadir+telat / JP</span>
                                        </div>
                                    </div>
                                );
                            })()}

                            {activePreview.report_type === 'rekap_kehadiran_harian' && previewData.matrix && (() => {
                                const mx = previewData.matrix;
                                const dayShort = (ds) => {
                                    const dt = new Date(ds + 'T00:00:00');
                                    return ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'][dt.getDay()];
                                };
                                const dateLabel = (ds) => {
                                    const dt = new Date(ds + 'T00:00:00');
                                    return dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
                                };
                                const LETTER_NAMES = { H: 'Hadir', T: 'Telat', S: 'Sakit', I: 'Izin', C: 'Cuti', A: 'Alpa pada jadwal atau hari kantor wajib', P: 'Hari kantor pilihan; tidak otomatis ALPA pada tanggal ini', B: 'Bebas; kuota minggu ini terpenuhi', L: 'Libur (akhir pekan atau hari libur)' };
                                return (
                                    <div className="overflow-x-auto">
                                        <div className="px-4 py-2 text-xs text-text-muted bg-surface border-b border-border italic">
                                            Hari kantor tambahan bebas dipilih dalam minggu. P menunjukkan hari yang bisa dipilih, bukan alpa pada tanggal itu. Kekurangan target dihitung sebagai ALPA setelah minggu selesai. Untuk minggu yang melewati dua bulan, kekurangannya masuk ke bulan tempat hari Minggu berada.
                                            {previewData.summary?.alpaKuota > 0 && <span className="ml-2 font-semibold text-danger">Total ALPA karena target mingguan: {previewData.summary.alpaKuota} hari.</span>}
                                        </div>
                                        <table className="min-w-full divide-y divide-border">
                                            <thead className="bg-surface">
                                                <tr>
                                                    <th scope="col" className="sticky left-0 z-10 bg-surface px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-text-muted">Nama Pegawai</th>
                                                    {mx.dates.map((ds) => (
                                                        <th key={ds} scope="col" className="px-2 py-3 text-center text-xs font-bold uppercase tracking-wider text-text-muted">
                                                            <div>{dayShort(ds)}</div>
                                                            <div className="font-extrabold text-text-secondary">{dateLabel(ds)}</div>
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-border">
                                                {mx.rows.map((r) => (
                                                    <tr key={r.id ?? r.nama} className="transition-colors hover:bg-surface">
                                                        <td className="sticky left-0 z-10 bg-surface-card px-4 py-2.5 text-sm font-semibold text-primary whitespace-nowrap">
                                                            {r.id ? (
                                                                <Link
                                                                    href={route('laporan.rekap-detail', {
                                                                        pegawai_id: r.id,
                                                                        start_date: activePreview.start_date,
                                                                        end_date: activePreview.end_date,
                                                                    })}
                                                                    className="hover:underline"
                                                                >
                                                                    {r.nama}
                                                                </Link>
                                                            ) : (
                                                                r.nama
                                                            )}
                                                            {r.alpa_kuota > 0 && (
                                                                <div className="mt-0.5 text-xs font-semibold text-danger">
                                                                    ALPA karena target mingguan: {r.alpa_kuota} hari
                                                                    <span className="block font-normal">{r.quota_weeks?.filter((week) => week.alpa_kuota > 0).map((week) => `${dateLabel(week.from)}–${dateLabel(week.to)}: ${week.alpa_kuota}`).join(', ')}</span>
                                                                </div>
                                                            )}
                                                        </td>
                                                        {mx.dates.map((ds) => {
                                                            const letter = r.cells[ds];
                                                            return (
                                                                <td key={ds} className="px-1 py-1.5 text-center" title={letter && LETTER_NAMES[letter] ? LETTER_NAMES[letter] : 'Belum ada catatan presensi'}>
                                                                    <span className={`inline-flex min-w-[2.2rem] items-center justify-center rounded-lg px-1.5 py-1 text-xs font-bold ${LETTER_STYLES[letter] || 'bg-border/40 text-text-muted'}`}>
                                                                        {letter || '—'}
                                                                    </span>
                                                                </td>
                                                            );
                                                        })}
                                                    </tr>
                                                ))}
                                                {mx.rows.length === 0 && (
                                                    <tr>
                                                        <td colSpan={mx.dates.length + 1} className="px-4 py-10 text-center text-sm text-text-muted">
                                                            Tidak ada data kehadiran untuk periode ini. Ubah filter periode atau unit.
                                                        </td>
                                                    </tr>
                                                )}
                                            </tbody>
                                        </table>
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-6 py-3 text-xs text-text-secondary">
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-success" /> H Hadir</span>
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-warning" /> T Telat</span>
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-info" /> S Sakit</span>
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-info" /> I Izin</span>
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-info" /> C Cuti</span>
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-danger" /> A Alpa / Tidak Hadir</span>
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-sky-50 ring-1 ring-sky-200" /> P Hari kantor pilihan</span>
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-slate-100" /> B Bebas (kuota terpenuhi)</span>
                                            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-border/50" /> L Libur</span>
                                        </div>
                                    </div>
                                );
                            })()}

                            {activePreview.report_type === 'presensi' && (() => {
                                const s = previewData.summary || computePresensiSummary(previewData.data, previewData.headings);
                                const segs = [
                                    { key: 'hadir', label: 'Hadir', val: s.hadir, color: 'bg-success' },
                                    { key: 'telat', label: 'Telat', val: s.telat, color: 'bg-warning' },
                                    { key: 'izin', label: 'Izin/Sakit/Cuti', val: s.izin + s.sakit + s.cuti, color: 'bg-info' },
                                    { key: 'alpa', label: 'Alpa', val: s.alpa, color: 'bg-danger' },
                                ].filter((x) => x.val > 0);
                                return (
                                    <div className="space-y-4 px-6 py-5">
                                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                            <KpiCard label="% Kehadiran" value={`${s.persen}%`} accent />
                                            <KpiCard label="Hadir" value={s.hadir} />
                                            <KpiCard label="Alpa" value={s.alpa} />
                                        </div>
                                        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-text-secondary">
                                            <span>{s.total} baris presensi</span>
                                            <span className="text-warning">Telat {s.telat}</span>
                                            <span className="text-info">Izin {s.izin}</span>
                                            <span className="text-info">Sakit {s.sakit}</span>
                                            <span className="text-info">Cuti {s.cuti}</span>
                                        </p>
                                        <div>
                                            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-text-muted">
                                                <span>Distribusi Status Kehadiran</span>
                                                <span>{s.total} record</span>
                                            </div>
                                            <div className="flex h-3 w-full overflow-hidden rounded-full bg-border">
                                                {segs.length === 0 ? (
                                                    <div className="h-full w-full bg-border" />
                                                ) : (
                                                    segs.map((seg) => (
                                                        <div
                                                            key={seg.key}
                                                            className={seg.color}
                                                            style={{ width: `${(seg.val / s.total) * 100}%` }}
                                                            title={`${seg.label}: ${seg.val}`}
                                                        />
                                                    ))
                                                )}
                                            </div>
                                            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                                                {segs.map((seg) => (
                                                    <span key={seg.key} className="flex items-center gap-1.5 text-xs text-text-secondary">
                                                        <span className={`h-2.5 w-2.5 rounded-full ${seg.color}`} />
                                                        {seg.label} ({seg.val})
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                            {activePreview.report_type === 'rekap_mengajar' && previewData.summary && (() => {
                                const s = previewData.summary;
                                return (
                                    <div className="px-6 py-5">
                                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                            <KpiCard label="Rata-rata kehadiran JP" value={`${s.avgKehadiran}%`} accent />
                                            <KpiCard label="Guru dalam laporan" value={s.totalPegawai} />
                                        </div>
                                        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-text-secondary">
                                            <span>JP terjadwal {fmtJp(s.totalTerjadwal)}</span>
                                            <span className="text-success">Hadir {fmtJp(s.totalHadir)}</span>
                                            <span className="text-warning">Telat {fmtJp(s.totalTelat)}</span>
                                            <span className="text-danger">Alpa {fmtJp(s.totalAlpa)}</span>
                                        </p>
                                    </div>
                                );
                            })()}

                            {['rekap_kehadiran', 'rekap_kehadiran_harian'].includes(activePreview.report_type) && previewData.summary && (() => {
                                const s = previewData.summary;
                                return (
                                    <div className="px-6 py-5">
                                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                                            <KpiCard label="Total Pegawai" value={s.totalPegawai} />
                                            <KpiCard label="Rata-rata Kehadiran" value={`${s.avgKehadiran}%`} accent />
                                        </div>
                                    </div>
                                );
                            })()}

                            {activePreview.report_type === 'rekap_kehadiran' && (
                            <div className="overflow-x-auto">
                                <div className="px-4 py-2 text-xs text-text-muted bg-surface border-b border-border italic">
                                    % Kehadiran berbobot = (Hadir + Telat + Sakit/Izin/Cuti berbobot per unit) / Hari Kerja &times; 100. Sakit lengkap (surat + tugas, bila diwajibkan unit) memakai bobot sakit lengkap; Alpa = Hari Kerja &minus; (Hadir + Telat + Sakit + Izin + Cuti).
                                </div>
                                <table className="min-w-full divide-y divide-border">
                                    <thead className="bg-surface">
                                        <tr>
                                            {previewData.headings.map((head, idx) => (
                                                <th key={idx} scope="col" className="whitespace-nowrap px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-text-muted">{head}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {previewData.data.map((row, rowIdx) => (
                                            <tr key={rowIdx} className="transition-colors hover:bg-surface">
                                                {row.map((cell, cellIdx) => {
                                                    const headerStr = previewData.headings[cellIdx] ? previewData.headings[cellIdx].toLowerCase() : '';
                                                    const isPersen = headerStr.includes('%');
                                                    let displayValue = cell;

                                                    if (isPersen && cell !== null && cell !== '-') {
                                                        displayValue = cell;
                                                    } else if (typeof cell === 'number' && !isPersen) {
                                                        displayValue = new Intl.NumberFormat('id-ID').format(cell);
                                                    }

                                                    // Nama pegawai (kolom pertama) - clickable untuk drill-down
                                                    if (cellIdx === 0 && previewData.pegawai_ids) {
                                                        const pegawaiId = previewData.pegawai_ids[rowIdx];

                                                        if (!pegawaiId) {
                                                            return (
                                                                <td key={cellIdx} className="whitespace-nowrap px-4 py-3 text-sm font-semibold text-primary">
                                                                    {displayValue}
                                                                </td>
                                                            );
                                                        }

                                                        return (
                                                            <td key={cellIdx} className="whitespace-nowrap px-4 py-3 text-sm font-semibold text-primary">
                                                                <Link
                                                                    href={route('laporan.rekap-detail', {
                                                                        pegawai_id: pegawaiId,
                                                                        start_date: activePreview.start_date,
                                                                        end_date: activePreview.end_date,
                                                                    })}
                                                                    className="hover:underline"
                                                                >
                                                                    {displayValue}
                                                                </Link>
                                                            </td>
                                                        );
                                                    }

                                                    return (
                                                        <td key={cellIdx} className="whitespace-nowrap px-4 py-3 text-sm text-text-secondary tabular-nums">
                                                            {displayValue}
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                        {previewData.data.length === 0 && (
                                            <tr>
                                                <td colSpan={previewData.headings.length} className="px-4 py-10 text-center text-sm text-text-muted">
                                                    Tidak ada data untuk filter dan rentang tanggal yang dipilih. Ubah filter tanggal atau unit.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            )}

                            {activePreview.report_type === 'detail_harian' && previewData.detail && (
                                <div>
                                    <div className="px-4 py-2 text-xs text-text-muted bg-surface border-b border-border italic">
                                        Chip: ✓ terekam · ✗ terekam sudah lewat (deklarasi masalah) · I izin · • menunggu approval. Klik tanggal untuk buka/tutup.
                                    </div>
                                    <HarianDetail days={previewData.detail} summary={previewData.summary} />
                                </div>
                            )}

                            {activePreview.report_type === 'mengajar_harian' && previewData.detail && (
                                <div>
                                    <div className="px-4 py-2 text-xs text-text-muted bg-surface border-b border-border italic">
                                        Telat memotong jam: jam "Masuk" dihitung dari jam presensi aktual sampai akhir sesi. Klik tanggal untuk buka/tutup.
                                    </div>
                                    <MengajarDetail days={previewData.detail} summary={previewData.summary} />
                                </div>
                            )}

                            {!['rekap_kehadiran', 'rekap_kehadiran_harian', 'detail_harian', 'mengajar_harian'].includes(activePreview.report_type) && !(activePreview.report_type === 'rekap_mengajar' && viewMode === 'kalender') && (
                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-border">
                                    <thead className="bg-surface">
                                        <tr>
                                            {previewData.headings.map((head, idx) => (
                                                <th key={idx} scope="col" className="whitespace-nowrap px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-text-muted">{head}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {previewData.data.map((row, rowIdx) => (
                                            <tr key={rowIdx} className="transition-colors hover:bg-surface">
                                                {row.map((cell, cellIdx) => {
                                                    const headerStr = previewData.headings[cellIdx] ? previewData.headings[cellIdx].toLowerCase() : '';
                                                    const isStatus = headerStr === 'status';
                                                    const isTipe = headerStr === 'tipe presensi';
                                                    const isCurrency = headerStr.includes('(rp)') || headerStr.includes('nominal') || headerStr.includes('rp)');
                                                    let displayValue = cell;

                                                     if (isCurrency && cell !== null && cell !== '-' && !isNaN(cell)) {
                                                        displayValue = new Intl.NumberFormat('id-ID').format(cell);
                                                    }

                                                    // Nama pegawai (kolom pertama) - clickable untuk drill-down
                                                    if (cellIdx === 0 && previewData.pegawai_ids) {
                                                        const pegawaiId = previewData.pegawai_ids[rowIdx];

                                                        if (!pegawaiId) {
                                                            return (
                                                                <td key={cellIdx} className="whitespace-nowrap px-4 py-3 text-sm font-semibold text-primary">
                                                                    {displayValue}
                                                                </td>
                                                            );
                                                        }

                                                        return (
                                                            <td key={cellIdx} className="whitespace-nowrap px-4 py-3 text-sm font-semibold text-primary">
                                                                <Link
                                                                    href={route('laporan.rekap-mengajar-detail', {
                                                                        pegawai_id: pegawaiId,
                                                                        start_date: activePreview.start_date,
                                                                        end_date: activePreview.end_date,
                                                                    })}
                                                                    className="hover:underline"
                                                                >
                                                                    {displayValue}
                                                                </Link>
                                                            </td>
                                                        );
                                                    }

                                                    return (
                                                        <td key={cellIdx} className="whitespace-nowrap px-4 py-3 text-sm text-text-secondary tabular-nums">
                                                            {isStatus ? <StatusBadge status={cell} /> : isTipe ? <TipeBadge tipe={cell} /> : displayValue}
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                        {previewData.data.length === 0 && (
                                            <tr>
                                                <td colSpan={previewData.headings.length} className="px-4 py-10 text-center text-sm text-text-muted">
                                                    Tidak ada data untuk filter dan rentang tanggal yang dipilih. Ubah filter tanggal atau unit.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            )}
                        </Card>
                    )}
            </div>
        </AdminShell>
    );
}
