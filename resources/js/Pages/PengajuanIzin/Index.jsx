import React, { useState, useEffect, useRef } from 'react';
import AdminShell from '@/Layouts/AdminShell';
import FilterSheet from '@/Components/FilterSheet';
import { Button, Card, Input, PageHeader, Select } from '@/Components/AdminUI';
import { Head, useForm, router } from '@inertiajs/react';
import { format } from 'date-fns';
import { id as idLocale } from 'date-fns/locale/id';
import Modal from '@/Components/Modal';
import Pagination from '@/Components/Pagination';
import { Search, CheckCircle, XCircle, Ban, Clock, Info, User, FileText, Calendar, ChevronRight, CalendarCheck2, Inbox, AlertCircle, X } from 'lucide-react';
import ThreadChat from '@/Components/ThreadChat';

// ponytail: inline SVG fallback agar tidak ada broken icon saat path 403/404 di hard-refresh.
const FOTO_FALLBACK =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="#f1f5f9"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#64748b">Foto tidak tersedia</text></svg>'
    );

const TABS = [
    { key: 'l1', label: 'Approval L1' },
    { key: 'l2', label: 'Approval L2' },
    { key: 'superadmin', label: 'Superadmin' },
    { key: 'semua', label: 'Semua' },
];

// Format lokal Y-m-D — toISOString() bisa mundur 1 hari di UTC+7.
const todayLocalISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function Index({ auth, pengajuans, filters, stats }) {
    const [selectedItem, setSelectedItem] = useState(null);
    const [modalType, setModalType] = useState(null);
    const [bulkIds, setBulkIds] = useState([]);
    const [bulkBusy, setBulkBusy] = useState(false);

    const [search, setSearch] = useState(filters?.search || '');
    const [statusFilter, setStatusFilter] = useState(filters?.status || 'semua');
    const [dateFromFilter, setDateFromFilter] = useState(filters?.tanggal_dari ?? todayLocalISO());
    const [dateToFilter, setDateToFilter] = useState(filters?.tanggal_sampai ?? todayLocalISO());
    const [jenisFilter, setJenisFilter] = useState(filters?.jenis_filter || '');
    const [filterSheetOpen, setFilterSheetOpen] = useState(false);
    const activeFilterCount = [
        statusFilter !== 'semua',
        Boolean(jenisFilter),
        dateFromFilter !== todayLocalISO() || dateToFilter !== todayLocalISO(),
        Boolean(search.trim()),
    ].filter(Boolean).length;
    const [activeTab, setActiveTab] = useState(filters?.tab || 'semua');
    const skipAutoFilterRef = useRef(false);
    const visibleTabs = TABS.filter((tab) => tab.key !== 'superadmin' || auth?.roles?.includes('superadmin'));

    const { data, setData, post, processing, errors, reset } = useForm({
        alasan_penolakan: '',
        catatan_approval: '',
        dihitung_hadir_kcd: false,
        dihitung_setengah: false,
        dengan_surat_dokter: false,
        tugas_terverifikasi: false,
    });

    const openModal = (item, type) => {
        setSelectedItem(item);
        setModalType(type);
        reset();
        setData('catatan_approval', '');
        setData('dihitung_setengah', !!item.dihitung_setengah);
        setData('dengan_surat_dokter', !!item.dengan_surat_dokter);
        setData('tugas_terverifikasi', !!item.tugas_terverifikasi && !!item.dengan_surat_dokter);
    };

    const closeModal = () => {
        setSelectedItem(null);
        setTimeout(() => setModalType(null), 300);
        reset();
        setData('catatan_approval', '');
        setData('dihitung_setengah', false);
        setData('dengan_surat_dokter', false);
        setData('tugas_terverifikasi', false);
    };

    const submitAction = (e) => {
        e.preventDefault();
        if (modalType === 'approve') {
            post(route('pengajuan-izin.approve', selectedItem.id), {
                onSuccess: () => closeModal()
            });
        } else if (modalType === 'reject') {
            post(route('pengajuan-izin.reject', selectedItem.id), {
                onSuccess: () => closeModal()
            });
        }
    };

    const bulkCandidates = pengajuans.data.filter((item) => item.status === 'pending' && item.can_act);
    const bulkType = bulkIds.length ? bulkCandidates.find((item) => item.id === bulkIds[0])?.jenis_izin : null;
    const toggleBulk = (item) => setBulkIds((ids) => ids.includes(item.id)
        ? ids.filter((id) => id !== item.id)
        : (!ids.length || bulkCandidates.find((candidate) => candidate.id === ids[0])?.jenis_izin === item.jenis_izin)
            ? [...ids, item.id]
            : ids);
    const approveBulk = () => {
        if (bulkBusy || !bulkIds.length) return;
        if (!window.confirm(`Setujui ${bulkIds.length} pengajuan ${bulkType} yang dipilih?`)) return;
        const ids = [...bulkIds];
        setBulkBusy(true);
        const approveNext = (index) => {
            if (index >= ids.length) {
                setBulkIds([]);
                setBulkBusy(false);
                return;
            }
            router.post(route('pengajuan-izin.approve', ids[index]), {}, {
                preserveScroll: true,
                onSuccess: () => approveNext(index + 1),
                onError: () => setBulkBusy(false),
                onCancel: () => setBulkBusy(false),
            });
        };
        approveNext(0);
    };

    const handleFilter = (tab) => {
        router.get(route('pengajuan-izin.index'), {
            search,
            status: statusFilter,
            tanggal_dari: dateFromFilter,
            tanggal_sampai: dateToFilter,
            jenis_filter: jenisFilter,
            tab: tab || activeTab,
        }, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
        });
    };

    const switchTab = (tab) => {
        setActiveTab(tab);
        handleFilter(tab);
    };

    useEffect(() => {
        setActiveTab(filters?.tab || 'semua');
    }, [filters?.tab]);

    useEffect(() => {
        setSearch(filters?.search || '');
        setStatusFilter(filters?.status || 'semua');
        setDateFromFilter(filters?.tanggal_dari ?? todayLocalISO());
        setDateToFilter(filters?.tanggal_sampai ?? todayLocalISO());
        setJenisFilter(filters?.jenis_filter || '');
    }, [filters?.search, filters?.status, filters?.tanggal_dari, filters?.tanggal_sampai, filters?.jenis_filter]);

    const isFirstRender = useRef(true);
    useEffect(() => {
        if (isFirstRender.current) {
            isFirstRender.current = false;
            return;
        }
        if (skipAutoFilterRef.current) {
            skipAutoFilterRef.current = false;
            return;
        }
        const timer = setTimeout(() => handleFilter(), 300);
        return () => clearTimeout(timer);
        // `search` sengaja TIDAK di dependency: pencarian manual via tombol Cari / Enter.
    }, [statusFilter, dateFromFilter, dateToFilter, jenisFilter]);

    const getStatusBadge = (status) => {
        switch (status) {
            case 'disetujui':
                return (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-green-100 text-green-800 border border-green-200">
                        <CheckCircle className="w-3.5 h-3.5 mr-1" />
                        Disetujui
                    </span>
                );
            case 'ditolak':
                return (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-800 border border-red-200">
                        <XCircle className="w-3.5 h-3.5 mr-1" />
                        Ditolak
                    </span>
                );
            case 'dibatalkan':
                return (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                        <Ban className="w-3.5 h-3.5 mr-1" />
                        Dibatalkan
                    </span>
                );
            default:
                return (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-yellow-100 text-yellow-800 border border-yellow-200">
                        <Clock className="w-3.5 h-3.5 mr-1" />
                        Pending
                    </span>
                );
        }
    };

    const ApproverLine = ({ item }) => {
        if (item.approved_at_l1) {
            return (
                <p className="mt-1 text-[11px] text-text-muted">
                    Disetujui oleh {item.approver_l1?.name || 'Atasan'}
                    {item.approved_at_l2 && <>, {item.approver_l2?.name || 'Atasan'}</>}
                </p>
            );
        }
        if (item.status === 'ditolak') {
            return (
                <p className="mt-1 text-[11px] text-text-muted">
                    Ditolak oleh {item.rejectedByUser?.name || 'Atasan'}
                </p>
            );
        }
        if (item.status === 'dibatalkan') {
            return (
                <p className="mt-1 text-[11px] text-text-secondary">
                    Dibatalkan oleh pegawai
                </p>
            );
        }
        return item.due_at ? (
            <p className="mt-1 text-[11px] text-text-muted">
                Batas: {new Date(item.due_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
            </p>
        ) : null;
    };

    const getStageBadge = (stage) => {
        switch (stage) {
            case 'pending_l1':
                return (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200 ml-1">
                        L1
                    </span>
                );
            case 'pending_l2':
                return (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-orange-100 text-orange-800 border border-orange-200 ml-1">
                        L2
                    </span>
                );
            case 'pending_superadmin':
                return (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-sky-100 text-sky-800 border border-sky-200 ml-1">
                        Superadmin
                    </span>
                );
            case 'approved':
                return (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200 ml-1">
                        Final
                    </span>
                );
            case 'rejected':
                return (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-red-100 text-red-800 border border-red-200 ml-1">
                        Ditolak
                    </span>
                );
            case 'cancelled':
                return (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 ml-1">
                        Dibatalkan
                    </span>
                );
            default:
                return null;
        }
    };

    const TugasBadge = ({ item }) => {
        if (!item.unit_sakit_wajib_tugas || item.jenis_izin !== 'sakit' || !item.dengan_surat_dokter) return null;
        const done = !!item.tugas_terverifikasi;
        return (
            <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${done ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                {done ? 'Tugas OK' : 'Tugas belum'}
            </span>
        );
    };

    return (
        <AdminShell
            user={auth.user}
            header={<h2 className="page-title">Izin & Cuti</h2>}
        >
            <Head title="Pengajuan Izin" />

            <div className="mx-auto max-w-7xl space-y-5">
                    <PageHeader
                        eyebrow="Kepegawaian"
                        title="Pengajuan Izin / Cuti"
                        description="Tinjau dan proses pengajuan izin, sakit, dan cuti dari pegawai."
                    />

                    <Card className="p-3 sm:p-4">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            {[
                                { label: 'Total Pengajuan', value: stats?.total ?? 0, sub: 'Sesuai tab & filter aktif', Icon: Inbox, tone: 'bg-primary/10 text-primary' },
                                { label: 'Menunggu Persetujuan', value: stats?.pending ?? 0, sub: 'Butuh tindakan Anda', Icon: Clock, tone: 'bg-amber-50 text-amber-600' },
                                { label: 'Selesai Diproses', value: stats?.selesai ?? 0, sub: 'Disetujui / ditolak', Icon: CalendarCheck2, tone: 'bg-emerald-50 text-emerald-600' },
                            ].map(({ label, value, sub, Icon, tone }) => (
                                <div key={label} className="flex items-center gap-3 rounded-lg px-2 py-2.5">
                                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tone}`}>
                                        <Icon className="h-4 w-4" />
                                    </span>
                                    <div className="min-w-0">
                                        <p className="text-xl font-bold leading-tight text-primary tabular-nums">{value}</p>
                                        <p className="truncate text-xs font-semibold text-text-primary">{label}</p>
                                        <p className="truncate text-xs text-text-secondary">{sub}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </Card>

                    <div className="inline-flex max-w-full flex-wrap gap-1 overflow-x-auto rounded-xl border border-border bg-white p-1" role="group" aria-label="Filter tahap approval">
                        {visibleTabs.map((t) => (
                            <Button
                                key={t.key}
                                type="button"
                                aria-pressed={activeTab === t.key}
                                size="sm"
                                variant={activeTab === t.key ? 'primary' : 'ghost'}
                                onClick={() => switchTab(t.key)}
                                className="whitespace-nowrap"
                            >
                                {t.label}
                            </Button>
                        ))}
                    </div>

                    {/* Filter Section */}
                    <FilterSheet
                        open={filterSheetOpen}
                        onOpenChange={setFilterSheetOpen}
                        activeCount={activeFilterCount}
                        onReset={() => {
                            skipAutoFilterRef.current = true;
                            setStatusFilter('semua');
                            setJenisFilter('');
                            setDateFilter(todayLocalISO());
                            setSearch('');
                            setFilterSheetOpen(false);
                            router.get(route('pengajuan-izin.index'), {
                                tanggal_dari: todayLocalISO(),
                                tanggal_sampai: todayLocalISO(),
                                tab: activeTab,
                            }, {
                                preserveState: true,
                                preserveScroll: true,
                                replace: true,
                                onFinish: () => { skipAutoFilterRef.current = false; },
                            });
                        }}
                    >
                        <form
                            className="relative w-full max-w-md flex gap-2"
                            onSubmit={(e) => {
                                e.preventDefault();
                                handleFilter();
                            }}
                        >
                            <div className="relative flex-1">
                                <label htmlFor="izin-search" className="sr-only">Cari nama pegawai atau NIK</label>
                                <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-text-muted" />
                                <Input
                                    id="izin-search"
                                    type="text"
                                    className="pl-9"
                                    placeholder="Cari nama pegawai atau NIK..."
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                />
                            </div>
                            <Button type="submit" size="sm" className="shrink-0 px-4">
                                Cari
                            </Button>
                        </form>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                            <div className="min-w-0">
                                <label htmlFor="izin-status-filter" className="mb-1 block text-xs font-semibold text-text-secondary">Status</label>
                                <Select
                                    id="izin-status-filter"
                                    value={statusFilter}
                                    onChange={(e) => setStatusFilter(e.target.value)}
                                    aria-label="Filter status"
                                    className="w-full"
                                >
                                    <option value="semua">Semua status</option>
                                    <option value="pending">Menunggu</option>
                                    <option value="disetujui">Disetujui</option>
                                    <option value="ditolak">Ditolak</option>
                                    <option value="dibatalkan">Dibatalkan</option>
                                </Select>
                            </div>
                            <div className="min-w-0">
                                <label htmlFor="izin-date-from-filter" className="mb-1 block text-xs font-semibold text-text-secondary">Dari tanggal</label>
                                <Input
                                    id="izin-date-from-filter"
                                    type="date"
                                    value={dateFromFilter}
                                    onChange={(e) => {
                                        const nextDate = e.target.value;
                                        setDateFromFilter(nextDate);
                                        if (nextDate && dateToFilter && nextDate > dateToFilter) {
                                            setDateToFilter(nextDate);
                                        }
                                    }}
                                    aria-label="Tanggal awal rentang pengajuan izin"
                                    className="w-full"
                                />
                            </div>
                            <div className="min-w-0">
                                <label htmlFor="izin-date-to-filter" className="mb-1 block text-xs font-semibold text-text-secondary">Sampai tanggal</label>
                                <Input
                                    id="izin-date-to-filter"
                                    type="date"
                                    min={dateFromFilter || undefined}
                                    value={dateToFilter}
                                    onChange={(e) => setDateToFilter(e.target.value)}
                                    aria-label="Tanggal akhir rentang pengajuan izin"
                                    className="w-full"
                                />
                            </div>
                            <div className="min-w-0">
                                <label htmlFor="izin-employee-type" className="mb-1 block text-xs font-semibold text-text-secondary">Jenis pegawai</label>
                                <Select
                                    id="izin-employee-type"
                                    value={jenisFilter}
                                    onChange={(e) => setJenisFilter(e.target.value)}
                                    aria-label="Filter jenis pegawai"
                                    className="w-full"
                                >
                                    <option value="">Semua jenis</option>
                                    <option value="pendidik">Pendidik (Guru)</option>
                                    <option value="kependidikan">Tenaga Kependidikan</option>
                                </Select>
                            </div>
                            <p className="text-xs text-text-muted sm:col-span-2 xl:col-span-4">
                                Menampilkan pengajuan yang tanggal izinnya beririsan dengan rentang ini. Kosongkan kedua tanggal untuk melihat semua tanggal.
                            </p>
                        </div>
                    </FilterSheet>

                    {/* Mobile: Card list */}
                    <div className="md:hidden space-y-3 mb-6">
                        {pengajuans.data.length === 0 ? (
                            <div className="card px-6 py-12 text-center">
                                <FileText className="w-10 h-10 text-border mx-auto mb-3" />
                                <p className="text-sm font-bold text-primary">Tidak ada data</p>
                                <p className="mt-1 text-xs text-text-secondary">Ubah tanggal atau status filter untuk melihat pengajuan lain.</p>
                            </div>
                        ) : pengajuans.data.map((item) => (
                            <div key={item.id} className="card p-4">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="flex-shrink-0 h-9 w-9 rounded-full bg-primary/10 flex items-center justify-center border border-primary/20">
                                            {item.pegawai?.foto_url ? (
                                                <img src={item.pegawai.foto_url} loading="lazy" className="h-full w-full object-cover rounded-full" alt="" />
                                            ) : (
                                                <span className="text-primary font-bold text-xs">{item.pegawai?.nama_lengkap?.charAt(0) || 'P'}</span>
                                            )}
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-primary truncate">{item.pegawai?.nama_lengkap}</p>
                                            <p className="text-[11px] text-text-muted">{format(new Date(item.created_at), 'd MMM yyyy, HH:mm', { locale: idLocale })}</p>
                                        </div>
                                    </div>
                                    <span className="badge badge-info shrink-0 text-[10px] capitalize">{item.jenis_izin}</span>
                                </div>
                                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/50 pt-3">
                                    <div className="mr-auto text-xs text-text-secondary">
                                        <span className="font-semibold text-text-primary">Periode izin</span>{' · '}
                                        {format(new Date(item.tanggal_mulai), 'd MMM yyyy', { locale: idLocale })}
                                        {item.tanggal_mulai !== item.tanggal_selesai && (
                                            <span> s.d. {format(new Date(item.tanggal_selesai), 'd MMM yyyy', { locale: idLocale })}</span>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {getStatusBadge(item.status)}
                                        {getStageBadge(item.approval_stage)}
                                        <TugasBadge item={item} />
                                    </div>
                                </div>
                                <ApproverLine item={item} />
                                <div className="mt-3 flex justify-end gap-2">
                                    <button type="button" onClick={() => openModal(item, 'detail')} className="btn-secondary min-h-11 px-3">
                                        <Info className="w-3.5 h-3.5" /> Detail
                                    </button>
                                    {(item.status === 'pending' && item.can_act) && (
                                        <>
                                            <button type="button" onClick={() => openModal(item, 'approve')} aria-label={`Setujui pengajuan ${item.pegawai?.nama_lengkap}`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-success-light px-3 text-success hover:bg-success/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/50">
                                                <CheckCircle className="h-4 w-4" aria-hidden="true" />
                                            </button>
                                            <button type="button" onClick={() => openModal(item, 'reject')} aria-label={`Tolak pengajuan ${item.pegawai?.nama_lengkap}`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-danger-light px-3 text-danger hover:bg-danger/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50">
                                                <XCircle className="h-4 w-4" aria-hidden="true" />
                                            </button>
                                        </>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Desktop: Table */}
                    {bulkIds.length > 0 && <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/15 bg-primary/5 p-3">
                        <p className="text-sm text-text-primary">{bulkIds.length} pengajuan <span className="font-semibold uppercase">{bulkType}</span> dipilih</p>
                        <div className="flex gap-2">
                            <button type="button" className="btn-secondary min-h-10" onClick={() => setBulkIds([])} disabled={bulkBusy}>Batal pilih</button>
                            <button type="button" className="btn-primary min-h-10" onClick={approveBulk} disabled={bulkBusy}>{bulkBusy ? 'Memproses…' : `Setujui ${bulkIds.length}`}</button>
                        </div>
                    </div>}
                    <div className="hidden md:block card-table">
                        <div className="overflow-x-auto">
                            <table className="table-base">
                                <thead className="bg-surface/50">
                                    <tr>
                                        <th scope="col" className="w-12 px-3 py-4"><span className="sr-only">Pilih</span></th>
                                        <th scope="col" className="px-6 py-4 text-left text-xs font-bold text-text-muted uppercase tracking-wider">Tanggal Pengajuan</th>
                                        <th scope="col" className="px-6 py-4 text-left text-xs font-bold text-text-muted uppercase tracking-wider">Pegawai</th>
                                        <th scope="col" className="px-6 py-4 text-left text-xs font-bold text-text-muted uppercase tracking-wider">Jenis</th>
                                        <th scope="col" className="px-6 py-4 text-left text-xs font-bold text-text-muted uppercase tracking-wider">Periode Izin/Cuti</th>
                                        <th scope="col" className="px-6 py-4 text-left text-xs font-bold text-text-muted uppercase tracking-wider">Status</th>
                                        <th scope="col" className="px-6 py-4 text-right text-xs font-bold text-text-muted uppercase tracking-wider">Aksi</th>
                                    </tr>
                                </thead>
                                <tbody className="bg-white divide-y divide-border">
                                    {pengajuans.data.length === 0 ? (
                                        <tr>
                                            <td colSpan="7" className="empty-state py-12">
                                                <FileText className="w-12 h-12 text-border mx-auto mb-3" />
                                                <p className="empty-state-desc">Tidak ada data pengajuan yang ditemukan.</p>
                                                <p className="mt-1 text-xs text-text-muted">Ubah kata kunci, tanggal, atau status filter.</p>
                                            </td>
                                        </tr>
                                    ) : pengajuans.data.map((item) => (
                                        <tr key={item.id} className="hover:bg-surface/50 transition-colors group">
                                            <td className="px-3 py-4">{item.status === 'pending' && item.can_act && <input type="checkbox" aria-label={`Pilih ${item.pegawai?.nama_lengkap}`} checked={bulkIds.includes(item.id)} disabled={bulkBusy || (!!bulkType && bulkType !== item.jenis_izin)} onChange={() => toggleBulk(item)} className="h-4 w-4 accent-[#0F3D3E]" />}</td>
                                            <td className="px-6 py-4 whitespace-nowrap text-sm text-text-muted">
                                                {format(new Date(item.created_at), 'd MMM yyyy', { locale: idLocale })}
                                                <div className="text-xs text-text-muted/60">{format(new Date(item.created_at), 'HH:mm', { locale: idLocale })}</div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex items-center">
                                                    <div className="flex-shrink-0 h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center overflow-hidden border border-primary/20">
                                                        {item.pegawai?.foto_url ? (
                                                            <img src={item.pegawai.foto_url} loading="lazy" className="h-full w-full object-cover" alt="" />
                                                        ) : (
                                                            <span className="text-primary font-bold text-sm">
                                                                {item.pegawai?.nama_lengkap?.charAt(0) || 'P'}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="ml-4">
                                                        <div className="text-sm font-bold text-text-primary group-hover:text-primary transition-colors">{item.pegawai?.nama_lengkap}</div>
                                                        <div className="text-xs text-text-muted font-mono mt-0.5">{item.pegawai?.nuptk || '—'}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap">
                                                <span className="badge badge-info uppercase">
                                                    {item.jenis_izin}
                                                </span>
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap">
                                                <div className="text-sm text-text-primary font-medium">
                                                    {format(new Date(item.tanggal_mulai), 'd MMM yyyy', { locale: idLocale })}
                                                </div>
                                                {item.tanggal_mulai !== item.tanggal_selesai && (
                                                    <div className="text-xs text-text-muted flex items-center mt-0.5">
                                                        <span className="text-border mx-1">s.d</span>
                                                        {format(new Date(item.tanggal_selesai), 'd MMM yyyy', { locale: idLocale })}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap">
                                                <div className="flex items-center">
                                                    {getStatusBadge(item.status)}
                                                    {getStageBadge(item.approval_stage)}
                                                    <TugasBadge item={item} />
                                                </div>
                                                <ApproverLine item={item} />
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                                                <div className="flex justify-end space-x-2 opacity-80 group-hover:opacity-100 transition-opacity">
                                                    <button type="button" onClick={() => openModal(item, 'detail')} className="btn-secondary btn-sm min-h-11" title="Detail" aria-label={`Lihat detail pengajuan ${item.pegawai?.nama_lengkap}`}>
                                                        <Info className="w-4 h-4 mr-1" /> Detail
                                                    </button>
                                                    {(item.status === 'pending' && item.can_act) && (
                                                        <>
                                                            <button type="button" onClick={() => openModal(item, 'approve')} className="btn-sm min-h-11 min-w-11 inline-flex items-center justify-center gap-2 font-medium bg-success-light text-success rounded-button hover:bg-success/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/50 disabled:opacity-50" title="Setujui" aria-label={`Setujui pengajuan ${item.pegawai?.nama_lengkap}`}>
                                                                <CheckCircle className="w-4 h-4" aria-hidden="true" />
                                                            </button>
                                                            <button type="button" onClick={() => openModal(item, 'reject')} className="btn-sm min-h-11 min-w-11 inline-flex items-center justify-center gap-2 font-medium bg-danger-light text-danger rounded-button hover:bg-danger/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50 disabled:opacity-50" title="Tolak" aria-label={`Tolak pengajuan ${item.pegawai?.nama_lengkap}`}>
                                                                <XCircle className="w-4 h-4" aria-hidden="true" />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                    </div>
                    <div className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
                        <p role="status" aria-live="polite" className="text-sm text-text-secondary">
                            {pengajuans.total > 0
                                ? `Menampilkan ${pengajuans.from}–${pengajuans.to} dari ${pengajuans.total} pengajuan`
                                : 'Tidak ada pengajuan yang cocok dengan filter.'}
                        </p>
                        <Pagination
                            links={pengajuans.links}
                            data={{ search, status: statusFilter, tanggal_dari: dateFromFilter, tanggal_sampai: dateToFilter, jenis_filter: jenisFilter, tab: activeTab }}
                            className="justify-start sm:justify-end"
                        />
                    </div>
            </div>

            <Modal show={selectedItem !== null} onClose={closeModal} maxWidth={modalType === 'detail' ? '2xl' : 'lg'} scrollable={modalType === 'detail'}>
                {selectedItem && (
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-card bg-white">
                        {/* Modal Header */}
                        <div className={`page-card-header flex shrink-0 items-center justify-between px-4 py-3 sm:px-6 sm:py-4 ${
                            modalType === 'approve' ? 'bg-success-light border-success-light' :
                            modalType === 'reject' ? 'bg-danger-light border-danger-light' :
                            'bg-surface border-border'
                        }`}>
                            <h2 className={`text-lg font-bold flex items-center ${
                                modalType === 'approve' ? 'text-success' :
                                modalType === 'reject' ? 'text-danger' :
                                'text-text-primary'
                            }`}>
                                {modalType === 'approve' && <CheckCircle className="w-5 h-5 mr-2" />}
                                {modalType === 'reject' && <XCircle className="w-5 h-5 mr-2" />}
                                {modalType === 'detail' && <Info className="w-5 h-5 mr-2 text-primary" />}

                                {modalType === 'approve' ? 'Setujui Pengajuan' :
                                 modalType === 'reject' ? 'Tolak Pengajuan' :
                                 'Detail Pengajuan Izin'}
                            </h2>
                            <button type="button" onClick={closeModal} aria-label="Tutup dialog" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-white/70 hover:text-text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
                                <X className="h-5 w-5" aria-hidden="true" />
                            </button>
                        </div>

                        {modalType === 'detail' ? (
                            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-5 p-4 sm:p-6">
                                <section className="rounded-2xl border border-border bg-surface/50 p-4 sm:p-5" aria-label="Ringkasan pengajuan">
                                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                                        <div className="min-w-0">
                                            <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Pegawai</p>
                                            <p className="mt-1 break-words text-lg font-bold text-text-primary">{selectedItem.pegawai?.nama_lengkap || 'Nama tidak tersedia'}</p>
                                            <p className="mt-1 text-sm text-text-secondary">Sisa cuti <span className="font-semibold text-primary">{selectedItem.pegawai?.sisa_cuti ?? 0} hari</span></p>
                                        </div>
                                        <span className="badge badge-info w-fit uppercase font-bold">{selectedItem.jenis_izin}</span>
                                    </div>
                                    <div className="mt-4 grid gap-3 border-t border-border/70 pt-4 sm:grid-cols-2">
                                        <div>
                                            <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Periode izin</p>
                                            <p className="mt-1 flex items-start gap-2 text-sm font-medium text-text-primary">
                                                <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
                                                <span>{format(new Date(selectedItem.tanggal_mulai), 'd MMMM yyyy', { locale: idLocale })}{selectedItem.tanggal_mulai !== selectedItem.tanggal_selesai && ` – ${format(new Date(selectedItem.tanggal_selesai), 'd MMMM yyyy', { locale: idLocale })}`}</span>
                                            </p>
                                        </div>
                                        <div>
                                            <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Tahap persetujuan</p>
                                            <div className="mt-2 flex flex-wrap items-center gap-1 text-sm">
                                                {selectedItem.approval_stage === 'cancelled' ? <span className="badge-neutral">Dibatalkan</span> : <>
                                                    <span className={`rounded px-2 py-0.5 text-xs font-bold ${selectedItem.approval_stage === 'pending_l1' ? 'badge-warning' : selectedItem.approval_stage === 'approved' || selectedItem.approval_stage === 'rejected' ? 'badge-neutral' : 'badge-success'}`}>L1</span>
                                                    {(selectedItem.approver_l2_id || selectedItem.approval_stage === 'pending_l2') && <><ChevronRight className="h-4 w-4 text-border" aria-hidden="true" /><span className={`rounded px-2 py-0.5 text-xs font-bold ${selectedItem.approval_stage === 'pending_l2' ? 'badge-warning' : selectedItem.approval_stage === 'approved' ? 'badge-success' : 'badge-neutral'}`}>L2</span></>}
                                                    {selectedItem.approval_stage === 'approved' && <><ChevronRight className="h-4 w-4 text-border" aria-hidden="true" /><span className="badge-success">Selesai</span></>}
                                                </>}
                                            </div>
                                            {selectedItem.cancelled_at && <p className="mt-2 text-xs text-text-secondary">Dibatalkan {format(new Date(selectedItem.cancelled_at), 'd MMM yyyy, HH:mm', { locale: idLocale })}</p>}
                                            {selectedItem.approved_at_l1 && <p className="mt-2 text-xs text-text-muted">Disetujui oleh {selectedItem.approver_l1?.name || 'Atasan'}{selectedItem.approved_at_l2 && `, ${selectedItem.approver_l2?.name || 'Atasan'}`}</p>}
                                        </div>
                                    </div>
                                </section>

                                <div className="grid gap-4 lg:grid-cols-2">
                                    <section className="min-w-0" aria-label="Alasan pengajuan">
                                        <h3 className="mb-2 text-sm font-semibold text-text-primary">Alasan / keterangan</h3>
                                        <p className="whitespace-pre-wrap break-words rounded-xl border border-border bg-white p-4 text-sm leading-relaxed text-text-secondary">{selectedItem.alasan || 'Tidak ada keterangan.'}</p>
                                    </section>
                                    {selectedItem.status === 'ditolak' && selectedItem.alasan_penolakan && <section className="min-w-0" aria-label="Alasan penolakan">
                                        <h3 className="mb-2 text-sm font-semibold text-danger">Alasan penolakan</h3>
                                        <p className="whitespace-pre-wrap break-words rounded-xl border border-danger/20 bg-danger-light p-4 text-sm leading-relaxed text-danger">{selectedItem.alasan_penolakan}</p>
                                    </section>}
                                    {selectedItem.catatan_approval && <section className="min-w-0" aria-label="Catatan persetujuan">
                                        <h3 className="mb-2 text-sm font-semibold text-text-primary">Catatan persetujuan</h3>
                                        <p className="whitespace-pre-wrap break-words rounded-xl border border-border bg-white p-4 text-sm leading-relaxed text-text-secondary">{selectedItem.catatan_approval}</p>
                                    </section>}
                                </div>

                                {selectedItem.bukti_foto_url && <section aria-label="Bukti lampiran">
                                    <h3 className="mb-2 text-sm font-semibold text-text-primary">Bukti lampiran</h3>
                                    <div className="overflow-hidden rounded-xl border border-border bg-surface p-2">
                                        <img key={selectedItem.bukti_foto_url} src={selectedItem.bukti_foto_url} alt="Bukti lampiran pengajuan" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = FOTO_FALLBACK; }} className="mx-auto max-h-80 w-full object-contain" loading="lazy" />
                                    </div>
                                </section>}

                                <ThreadChat
                                    pengajuanId={selectedItem.id}
                                    isLocked={['approved', 'rejected', 'cancelled'].includes(selectedItem.approval_stage)}
                                    currentUserId={auth.user.id}
                                    commentsRoute="pengajuan-izin.comments"
                                    replyRoute="pengajuan-izin.reply"
                                />

                                <div className="shrink-0 -mx-4 border-t border-border bg-white px-4 pt-3 sm:-mx-6 sm:px-6">
                                    <div className="flex justify-end pb-1">
                                        <button type="button" onClick={closeModal} className="btn-secondary min-h-11">Tutup</button>
                                    </div>
                                </div>
                            </div>
                        ) : <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
                            <div className="bg-surface/50 rounded-card border border-border p-5 mb-6">
                                <div className="flex flex-col md:flex-row gap-6">
                                    <div className="flex-1 space-y-4">
                                        <div>
                                            <span className="section-title block mb-1">Informasi Pegawai</span>
                                            <div className="flex items-center">
                                                <User className="w-4 h-4 text-text-muted mr-2" />
                                                <span className="text-text-primary font-bold">{selectedItem.pegawai?.nama_lengkap}</span>
                                            </div>
                                            <p className="mt-1 text-[11px] text-text-secondary">
                                                Sisa cuti: <span className="font-semibold text-primary">{selectedItem.pegawai?.sisa_cuti ?? 0} hari</span>
                                            </p>
                                        </div>
                                        <div>
                                            <span className="section-title block mb-1">Jenis Pengajuan</span>
                                            <span className="badge badge-info uppercase font-bold">
                                                {selectedItem.jenis_izin}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="section-title block mb-1">Tanggal</span>
                                            <div className="flex items-center text-text-primary">
                                                <Calendar className="w-4 h-4 text-text-muted mr-2" />
                                                {format(new Date(selectedItem.tanggal_mulai), 'd MMMM yyyy', { locale: idLocale })}
                                                {selectedItem.tanggal_mulai !== selectedItem.tanggal_selesai && ` - ${format(new Date(selectedItem.tanggal_selesai), 'd MMMM yyyy', { locale: idLocale })}`}
                                            </div>
                                        </div>
                                        <div>
                                            <span className="section-title block mb-1">Tahap Persetujuan</span>
                                            <div className="flex items-center gap-1 text-sm">
                                                {selectedItem.approval_stage === 'cancelled' ? (
                                                    <span className="badge-neutral">Dibatalkan</span>
                                                ) : (
                                                    <>
                                                        <span className={`px-2 py-0.5 rounded text-xs font-bold ${selectedItem.approval_stage === 'pending_l1' ? 'badge-warning' : selectedItem.approval_stage === 'approved' || selectedItem.approval_stage === 'rejected' ? 'badge-neutral' : 'badge-success'}`}>
                                                            L1
                                                        </span>
                                                        {(selectedItem.approver_l2_id || selectedItem.approval_stage === 'pending_l2') && (
                                                            <>
                                                                <ChevronRight className="w-4 h-4 text-border" />
                                                                <span className={`px-2 py-0.5 rounded text-xs font-bold ${selectedItem.approval_stage === 'pending_l2' ? 'badge-warning' : selectedItem.approval_stage === 'approved' ? 'badge-success' : 'badge-neutral'}`}>
                                                                    L2
                                                                </span>
                                                            </>
                                                        )}
                                                        {selectedItem.approval_stage === 'approved' && (
                                                            <>
                                                                <ChevronRight className="w-4 h-4 text-border" />
                                                                <span className="badge-success">Final</span>
                                                            </>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                            {selectedItem.cancelled_at && (
                                                <p className="mt-2 text-xs text-text-secondary">
                                                    Dibatalkan {format(new Date(selectedItem.cancelled_at), 'd MMM yyyy, HH:mm', { locale: idLocale })}
                                                </p>
                                            )}
                                            {/* Disetujui oleh */}
                                            {selectedItem.approved_at_l1 && (
                                                <p className="mt-2 text-xs text-text-muted">
                                                    Disetujui oleh {selectedItem.approver_l1?.name || 'Atasan'}
                                                    {selectedItem.approved_at_l2 && (
                                                        <>, {selectedItem.approver_l2?.name || 'Atasan'}</>
                                                    )}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex-1 space-y-4">
                                        <div>
                                            <span className="section-title block mb-1">Alasan / Keterangan</span>
                                            <p className="text-text-secondary bg-white p-3 rounded-card border border-border text-sm leading-relaxed">
                                                {selectedItem.alasan}
                                            </p>
                                        </div>
                                        {selectedItem.status === 'ditolak' && selectedItem.alasan_penolakan && (
                                            <div>
                                                <span className="section-title text-danger block mb-1">Alasan Penolakan</span>
                                                <p className="text-danger bg-danger-light p-3 rounded-card border border-danger/20 text-sm leading-relaxed">
                                                    {selectedItem.alasan_penolakan}
                                                </p>
                                            </div>
                                        )}
                                        {selectedItem.catatan_approval && (
                                            <div>
                                                <span className="section-title block mb-1">Catatan Persetujuan</span>
                                                <p className="text-text-secondary bg-white p-3 rounded-card border border-border text-sm leading-relaxed">
                                                    {selectedItem.catatan_approval}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {selectedItem.bukti_foto_url && (
                                    <div className="mt-5 pt-5 border-t border-border">
                                        <span className="section-title block mb-3">Bukti Lampiran</span>
                                        <div className="bg-gray-50/80 rounded-card overflow-hidden border border-border-light">
                                            <img src={selectedItem.bukti_foto_url} alt="Bukti Lampiran" className="w-full h-auto max-h-80 object-contain" />
                                        </div>
                                    </div>
                                )}

                            </div>

                            <form onSubmit={submitAction}>
                                {Object.values(errors).some(Boolean) && (
                                    <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-danger/20 bg-danger-light px-4 py-3 text-sm font-medium text-danger">
                                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                        <span>{Object.values(errors).filter(Boolean).join(' ')}</span>
                                    </div>
                                )}
                                {modalType === 'approve' && (
                                    <>
                                        <div className={`rounded-card p-4 mb-4 ${
                                            selectedItem.can_takeover || (selectedItem.approval_stage === 'pending_l1' && selectedItem.approver_l2_id)
                                                ? 'bg-warning-light border border-warning/30'
                                                : 'bg-success-light border border-success/30'
                                        }`}>
                                            <p className={`text-sm ${
                                                selectedItem.can_takeover || (selectedItem.approval_stage === 'pending_l1' && selectedItem.approver_l2_id)
                                                    ? 'text-warning' : 'text-success'
                                            }`}>
                                                {selectedItem.can_takeover
                                                    ? 'Anda akan mengambil alih approval pengajuan ini sebagai Superadmin. Pengajuan langsung disetujui dan data absensi di-generate.'
                                                    : selectedItem.approval_stage === 'pending_l1' && selectedItem.approver_l2_id
                                                        ? 'Anda akan menyetujui sebagai atasan L1. Pengajuan akan diteruskan ke atasan L2 untuk persetujuan akhir.'
                                                        : 'Anda yakin ingin menyetujui pengajuan ini? Sistem akan meng-generate data absensi secara otomatis.'}
                                            </p>
                                        </div>
                                        <div className="mb-6">
                                            <label className="form-label text-sm font-semibold">
                                                Catatan Persetujuan {selectedItem.can_takeover ? <span className="text-red-500">*</span> : <span className="text-text-muted">(opsional)</span>}
                                            </label>
                                            <textarea
                                                value={data.catatan_approval}
                                                onChange={e => setData('catatan_approval', e.target.value)}
                                                className="input-field w-full"
                                                rows="2"
                                                placeholder={selectedItem.can_takeover ? 'Tuliskan alasan take-over...' : 'Tambahkan catatan untuk pegawai...'}
                                                required={selectedItem.can_takeover}
                                            ></textarea>
                                        </div>
                                        <label className="flex items-start gap-2.5 rounded-card border border-border bg-surface p-3">
                                            <input
                                                type="checkbox"
                                                checked={data.dihitung_hadir_kcd}
                                                onChange={e => setData('dihitung_hadir_kcd', e.target.checked)}
                                                className="mt-0.5 h-4 w-4 accent-[#0F3D3E]"
                                            />
                                            <span className="text-sm text-text-secondary">
                                                Dihitung hadir untuk Laporan KCD <span className="text-text-muted">(izin/sakit ditampilkan sebagai HADIR berdasarkan jam kantor)</span>
                                            </span>
                                        </label>
                                        <label className="mt-2 flex items-start gap-2.5 rounded-card border border-border bg-surface p-3">
                                            <input
                                                type="checkbox"
                                                checked={data.dihitung_setengah}
                                                onChange={e => setData('dihitung_setengah', e.target.checked)}
                                                className="mt-0.5 h-4 w-4 accent-[#0F3D3E]"
                                            />
                                            <span className="text-sm text-text-secondary">
                                                Ada tugas, hitung ½ hari <span className="text-text-muted">(izin disertai tugas dinas: kehadiran 0,5/hari untuk payroll)</span>
                                            </span>
                                        </label>
                                        {selectedItem.jenis_izin === 'sakit' && (
                                            <label className="mt-2 flex items-start gap-2.5 rounded-card border border-border bg-surface p-3">
                                                <input
                                                    type="checkbox"
                                                    checked={data.dengan_surat_dokter}
                                                    onChange={e => {
                                                        setData('dengan_surat_dokter', e.target.checked);
                                                        if (!e.target.checked) setData('tugas_terverifikasi', false);
                                                    }}
                                                    className="mt-0.5 h-4 w-4 accent-[#0F3D3E]"
                                                />
                                                <span className="text-sm text-text-secondary">
                                                    Sakit dengan surat dokter <span className="text-text-muted">(syarat 100% jika unit mewajibkan tugas)</span>
                                                </span>
                                            </label>
                                        )}
                                        {selectedItem.jenis_izin === 'sakit' && (
                                            <label className="mt-2 flex items-start gap-2.5 rounded-card border border-border bg-surface p-3">
                                                <input
                                                    type="checkbox"
                                                    checked={data.tugas_terverifikasi}
                                                    disabled={!data.dengan_surat_dokter}
                                                    onChange={e => setData('tugas_terverifikasi', e.target.checked)}
                                                    className="mt-0.5 h-4 w-4 accent-[#0F3D3E] disabled:opacity-40"
                                                />
                                                <span className="text-sm text-text-secondary">
                                                    Tugas/amanat terverifikasi <span className="text-text-muted">(wajib bersama surat dokter untuk 100% bila aturan unit aktif)</span>
                                                </span>
                                            </label>
                                        )}
                                    </>
                                )}

                                {modalType === 'reject' && (
                                    <div className="mb-6">
                                        <label className="form-label text-sm font-semibold">
                                            Tuliskan Alasan Penolakan <span className="text-red-500">*</span>
                                        </label>
                                        <textarea
                                            value={data.alasan_penolakan}
                                            onChange={e => setData('alasan_penolakan', e.target.value)}
                                            className="input-field w-full"
                                            rows="3"
                                            placeholder="Masukkan alasan mengapa izin ini ditolak..."
                                            required
                                        ></textarea>
                                    </div>
                                )}

                                <div className="sticky bottom-0 -mx-4 flex justify-end gap-3 border-t border-border bg-white/95 px-4 pt-4 pb-1 backdrop-blur sm:-mx-6 sm:px-6">
                                    <button
                                        type="button"
                                        onClick={closeModal}
                                        className="btn-secondary"
                                    >
                                        {modalType === 'detail' ? 'Tutup' : 'Batal'}
                                    </button>

                                    {modalType === 'approve' && (
                                        <button
                                            type="submit"
                                            disabled={processing}
                                            className="btn-primary bg-success hover:bg-green-700"
                                        >
                                            <CheckCircle className="w-4 h-4 mr-2" />
                                            {processing ? 'Memproses…' : 'Ya, Setujui'}
                                        </button>
                                    )}

                                    {modalType === 'reject' && (
                                        <button
                                            type="submit"
                                            disabled={processing}
                                            className="btn-danger"
                                        >
                                            <XCircle className="w-4 h-4 mr-2" />
                                            {processing ? 'Memproses…' : 'Ya, Tolak Pengajuan'}
                                        </button>
                                    )}
                                </div>
                            </form>
                        </div>}
                    </div>
                )}
            </Modal>
        </AdminShell>
    );
}
