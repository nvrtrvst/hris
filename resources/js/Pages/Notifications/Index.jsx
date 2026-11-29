import { useEffect, useRef, useState } from 'react';
import { Head, router } from '@inertiajs/react';
import AdminShell from '@/Layouts/AdminShell';
import { PageHeader } from '@/Components/AdminUI';
import Pagination from '@/Components/Pagination';
import { Archive, ArchiveRestore, Bell, CheckCheck, ChevronRight, Inbox, MailOpen, Search, X } from 'lucide-react';
import { format } from 'date-fns';
import { id as idLocale } from 'date-fns/locale/id';

const NOTIFICATION_ROUTES = {
    status_izin: 'pengajuan-izin.index',
    izin_baru: 'pengajuan-izin.index',
    izin_reply: 'pengajuan-izin.index',
    tembusan_izin: 'pengajuan-izin.index',
    koreksi_baru: 'koreksi-presensi.index',
    status_koreksi: 'koreksi-presensi.index',
    pulang_cepat_baru: 'pulang-cepat.index',
    status_pulang_cepat: 'pulang-cepat.index',
    pulang_awal_baru: 'pulang-cepat.index',
    status_lembur: 'presensi.index',
    announcement: 'pengumuman.index',
};

const NOTIFICATION_LABELS = {
    status_izin: 'Status izin',
    izin_baru: 'Pengajuan izin',
    izin_reply: 'Balasan izin',
    tembusan_izin: 'Tembusan izin',
    koreksi_baru: 'Koreksi presensi',
    status_koreksi: 'Status koreksi',
    pulang_cepat_baru: 'Pulang cepat',
    status_pulang_cepat: 'Status pulang cepat',
    pulang_awal_baru: 'Pulang awal',
    status_lembur: 'Status lembur',
    announcement: 'Pengumuman',
    reminder: 'Pengingat',
};

const getTargetUrl = (notification) => {
    const name = NOTIFICATION_ROUTES[notification.data?.type];

    return name ? route(name) : null;
};

const formatNotificationDate = (value) => {
    if (!value) return 'Waktu tidak tersedia';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Waktu tidak tersedia';

    return format(date, 'd MMM yyyy, HH:mm', { locale: idLocale });
};

export default function NotificationsIndex({ auth, notifications, filters }) {
    const [search, setSearch] = useState(filters?.search || '');
    const [pendingReadId, setPendingReadId] = useState(null);
    const [markingAll, setMarkingAll] = useState(false);
    const [error, setError] = useState('');
    const debounceRef = useRef(null);
    const skipSearchRef = useRef(false);
    const view = filters?.view === 'archived' ? 'archived' : 'all';
    const data = notifications?.data || [];
    const total = notifications?.total ?? data.length;
    const unreadCount = Number(auth?.unread_notifications || 0);

    useEffect(() => {
        if (skipSearchRef.current) {
            skipSearchRef.current = false;
            return undefined;
        }

        const query = search.trim();
        if (query === (filters?.search || '')) return undefined;

        debounceRef.current = setTimeout(() => {
            router.get(route('notifications.index'), {
                ...(view === 'archived' ? { view: 'archived' } : {}),
                ...(query ? { search: query } : {}),
            }, { preserveState: true, preserveScroll: true, replace: true });
        }, 350);

        return () => clearTimeout(debounceRef.current);
    }, [search, view, filters?.search]);

    const switchView = (nextView) => {
        skipSearchRef.current = true;
        setSearch('');
        setError('');
        router.get(route('notifications.index'), nextView === 'archived' ? { view: 'archived' } : {}, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
        });
    };

    const openNotification = (notification) => {
        const targetUrl = getTargetUrl(notification);
        if (notification.read_at) {
            if (targetUrl) router.visit(targetUrl);
            return;
        }

        setError('');
        setPendingReadId(notification.id);
        router.post(route('notifications.read', notification.id), {}, {
            preserveState: true,
            preserveScroll: true,
            onSuccess: () => {
                setPendingReadId(null);
                if (targetUrl) router.visit(targetUrl);
            },
            onError: () => {
                setPendingReadId(null);
                setError('Notifikasi gagal ditandai terbaca. Coba lagi.');
            },
        });
    };

    const markAllRead = () => {
        setError('');
        setMarkingAll(true);
        router.post(route('notifications.read-all'), {}, {
            preserveState: true,
            preserveScroll: true,
            onError: () => setError('Notifikasi gagal ditandai terbaca. Coba lagi.'),
            onFinish: () => setMarkingAll(false),
        });
    };

    const archive = (id) => router.post(route('notifications.archive', id), {}, { preserveState: true, preserveScroll: true });
    const restore = (id) => router.post(route('notifications.restore', id), {}, { preserveState: true, preserveScroll: true });

    const emptyTitle = search.trim()
        ? 'Tidak ada hasil pencarian'
        : view === 'archived'
            ? 'Arsip masih kosong'
            : 'Belum ada notifikasi';
    const emptyDescription = search.trim()
        ? 'Coba kata kunci yang lebih singkat atau berbeda.'
        : view === 'archived'
            ? 'Notifikasi yang diarsipkan akan muncul di sini.'
            : 'Pemberitahuan pengajuan dan aktivitas sistem akan muncul di sini.';

    return (
        <AdminShell header={<h2 className="page-title">Notifikasi</h2>}>
            <Head title="Notifikasi" />
            <div className="mx-auto w-full max-w-4xl space-y-5">
                <PageHeader
                    eyebrow="Inbox"
                    title="Notifikasi"
                    description="Buka pemberitahuan untuk melihat tindak lanjutnya, atau arsipkan yang sudah selesai."
                />

                <section aria-label="Ringkasan notifikasi" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white px-4 py-3">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                        <span className="inline-flex items-center gap-2 font-semibold text-text-primary">
                            <Inbox className="h-4 w-4 text-primary" aria-hidden="true" />
                            {total} {view === 'archived' ? 'notifikasi diarsipkan' : 'notifikasi masuk'}
                        </span>
                        {view === 'all' && (
                            <span className="inline-flex items-center gap-2 text-text-secondary">
                                <MailOpen className="h-4 w-4" aria-hidden="true" />
                                {unreadCount} belum dibaca
                            </span>
                        )}
                    </div>
                    {view === 'all' && unreadCount > 0 && (
                        <button
                            type="button"
                            onClick={markAllRead}
                            disabled={markingAll}
                            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-bold text-white transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 disabled:cursor-wait disabled:opacity-60"
                        >
                            <CheckCheck className="h-4 w-4" aria-hidden="true" />
                            {markingAll ? 'Memproses…' : 'Baca semua'}
                        </button>
                    )}
                </section>

                <section aria-label="Filter notifikasi" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="relative w-full sm:max-w-sm">
                        <label htmlFor="notification-search" className="sr-only">Cari notifikasi</label>
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden="true" />
                        <input
                            id="notification-search"
                            type="search"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder="Cari isi notifikasi…"
                            className="input-field min-h-11 w-full pl-9 pr-10"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => setSearch('')}
                                aria-label="Hapus pencarian"
                                className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-text-muted hover:bg-surface hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                            >
                                <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                        )}
                    </div>

                    <div className="inline-flex w-full rounded-lg border border-border bg-white p-1 sm:w-auto" role="group" aria-label="Folder notifikasi">
                        <button
                            type="button"
                            aria-pressed={view === 'all'}
                            onClick={() => switchView('all')}
                            className={`min-h-10 flex-1 rounded-md px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 sm:flex-none ${view === 'all' ? 'bg-primary text-white' : 'text-text-secondary hover:bg-surface hover:text-text-primary'}`}
                        >
                            Masuk
                        </button>
                        <button
                            type="button"
                            aria-pressed={view === 'archived'}
                            onClick={() => switchView('archived')}
                            className={`min-h-10 flex-1 rounded-md px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 sm:flex-none ${view === 'archived' ? 'bg-primary text-white' : 'text-text-secondary hover:bg-surface hover:text-text-primary'}`}
                        >
                            Diarsipkan
                        </button>
                    </div>
                </section>

                {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{error}</p>}

                {data.length === 0 ? (
                    <div className="card flex flex-col items-center px-6 py-12 text-center" role="status">
                        <Bell className="h-8 w-8 text-text-muted" aria-hidden="true" />
                        <p className="mt-3 text-sm font-bold text-text-primary">{emptyTitle}</p>
                        <p className="mt-1 max-w-sm text-sm text-text-secondary">{emptyDescription}</p>
                    </div>
                ) : (
                    <div className="space-y-2" aria-label="Daftar notifikasi">
                        {data.map((notification) => {
                            const targetUrl = getTargetUrl(notification);
                            const canOpen = Boolean(targetUrl || !notification.read_at);
                            const isUnread = !notification.read_at;
                            const isReading = pendingReadId === notification.id;
                            const type = notification.data?.type;
                            const label = NOTIFICATION_LABELS[type] || 'Pemberitahuan';
                            const message = notification.data?.message || notification.data?.pegawai_nama || 'Notifikasi';

                            return (
                                <article key={notification.id} className={`card overflow-hidden p-0 transition-colors ${isUnread ? 'border-l-4 border-l-primary bg-primary/[0.025]' : ''}`}>
                                    <div className="flex items-stretch gap-2 p-3 sm:gap-3 sm:p-4">
                                        <button
                                            type="button"
                                            onClick={() => openNotification(notification)}
                                            disabled={!canOpen || isReading}
                                            aria-label={`${isUnread ? 'Belum dibaca. ' : ''}${label}: ${message}${canOpen ? '. Buka notifikasi' : ''}`}
                                            aria-busy={isReading || undefined}
                                            className={`flex min-w-0 flex-1 items-start gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-default ${canOpen ? 'cursor-pointer hover:bg-surface/60' : ''}`}
                                        >
                                            {notification.data?.image ? (
                                                <img src={notification.data.image} alt="" loading="lazy" className="mt-1 h-11 w-11 shrink-0 rounded-lg border border-border object-cover" />
                                            ) : (
                                                <span className={`mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${isUnread ? 'bg-primary/10 text-primary' : 'bg-surface text-text-muted'}`} aria-hidden="true">
                                                    {isUnread ? <MailOpen className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                                                </span>
                                            )}
                                            <span className="min-w-0 flex-1 py-0.5">
                                                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                    <span className={`text-sm font-bold ${isUnread ? 'text-text-primary' : 'text-text-secondary'}`}>{label}</span>
                                                    {isUnread && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">Baru</span>}
                                                </span>
                                                {notification.data?.title && notification.data.title !== message && (
                                                    <span className="mt-1 block break-words text-sm font-semibold text-text-primary">{notification.data.title}</span>
                                                )}
                                                <span className="mt-1 block whitespace-pre-line break-words text-sm leading-relaxed text-text-secondary">{message}</span>
                                                <span className="mt-2 block text-xs text-text-muted">{formatNotificationDate(notification.created_at)}</span>
                                            </span>
                                            {targetUrl && <ChevronRight className="mt-3 h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />}
                                        </button>

                                        <div className="flex shrink-0 items-start">
                                            {view === 'all' ? (
                                                <button
                                                    type="button"
                                                    onClick={() => archive(notification.id)}
                                                    aria-label={`Arsipkan: ${message}`}
                                                    title="Arsipkan"
                                                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                                                >
                                                    <Archive className="h-4 w-4" aria-hidden="true" />
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => restore(notification.id)}
                                                    aria-label={`Kembalikan dari arsip: ${message}`}
                                                    title="Kembalikan dari arsip"
                                                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-emerald-700 transition-colors hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                                                >
                                                    <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                )}

                <Pagination links={notifications.links} data={filters} pagination={notifications} className="justify-center" />
            </div>
        </AdminShell>
    );
}
