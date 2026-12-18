import { useEffect, useRef, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import { initPush, disablePush, sendTestPush } from '@/push';
import ApplicationLogo from '@/Components/ApplicationLogo';
import Dropdown from '@/Components/Dropdown';
import FlashToast from '@/Components/FlashToast';
import { BarChart3, Bell, CalendarDays, CheckCheck, Clock, FileText, Home, LoaderCircle, LogOut, Megaphone, User } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';

const notificationTargets = {
    status_izin: (data) => data?.pengajuan_id ? route('presensi.izin.show', data.pengajuan_id) : route('presensi.izin.index'),
    izin_baru: (data) => data?.pengajuan_id ? route('presensi.izin.show', data.pengajuan_id) : route('presensi.izin.index'),
    koreksi_baru: () => route('presensi.koreksi.index'),
    status_koreksi: () => route('presensi.koreksi.index'),
    pulang_cepat_baru: () => route('presensi.pulang-cepat.index'),
    status_pulang_cepat: () => route('presensi.pulang-cepat.index'),
    pulang_awal_baru: () => route('presensi.riwayat'),
    status_lembur: () => route('presensi.riwayat'),
    announcement: () => route('presensi.pengumuman'),
};

const notificationLabels = {
    status_izin: 'Status izin', izin_baru: 'Pengajuan izin', koreksi_baru: 'Koreksi presensi',
    status_koreksi: 'Status koreksi', pulang_cepat_baru: 'Pulang cepat', status_pulang_cepat: 'Status pulang cepat',
    pulang_awal_baru: 'Pulang awal', status_lembur: 'Status lembur', announcement: 'Pengumuman', reminder: 'Pengingat',
};

const navItems = [
    { route: 'presensi.dashboard', label: 'Beranda', match: () => route().current('presensi.dashboard'), icon: Home },
    { route: 'presensi.jadwal', label: 'Jadwal', match: () => route().current('presensi.jadwal*'), icon: CalendarDays },
    { route: 'presensi.absen', label: 'Presensi', match: () => route().current('presensi.absen'), icon: Clock },
    { route: 'presensi.izin.index', label: 'Izin', match: () => route().current('presensi.izin.*'), icon: FileText },
    { route: 'presensi.profile.edit', label: 'Profil', match: () => route().current('presensi.profile.*'), icon: User },
];

export default function MobileLayout({ user, header, children, adaptToKeyboard = false }) {
    const { url, props } = usePage();
    const auth = props.auth;
    const unreadAnnouncements = auth?.announcement_count ?? 0;
    const primaryUnit = user?.pegawai?.units?.find((unit) => unit.pivot?.is_primary) ?? user?.pegawai?.units?.[0];
    const unitLabel = primaryUnit?.singkatan || primaryUnit?.nama || 'Yayasan';
    const [pushPermission, setPushPermission] = useState(
        typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
    );
    const [testMsg, setTestMsg] = useState(null);
    const [pushBusy, setPushBusy] = useState(false);
    const [notificationOpen, setNotificationOpen] = useState(false);
    const [notificationPreview, setNotificationPreview] = useState(null);
    const [notificationLoading, setNotificationLoading] = useState(false);
    const [notificationError, setNotificationError] = useState('');
    const [markingAllRead, setMarkingAllRead] = useState(false);
    const unreadNotifications = notificationPreview?.unread_count ?? auth?.unread_notifications ?? 0;
    const [keyboardInset, setKeyboardInset] = useState(0);
    const notificationPanelRef = useRef(null);
    const notificationButtonRef = useRef(null);

    useEffect(() => {
        const viewport = window.visualViewport;
        if (!adaptToKeyboard || !viewport) return;

        const updateKeyboardInset = () => {
            const editing = document.activeElement?.matches('.mobile-root textarea');
            const inset = Math.round(window.innerHeight - viewport.height);
            // Safari shrinks the visual viewport while keeping fixed elements in the layout viewport.
            setKeyboardInset(editing && viewport.scale === 1 && inset > 100 ? inset : 0);
        };

        viewport.addEventListener('resize', updateKeyboardInset);
        document.addEventListener('focusin', updateKeyboardInset);
        return () => {
            viewport.removeEventListener('resize', updateKeyboardInset);
            document.removeEventListener('focusin', updateKeyboardInset);
        };
    }, [adaptToKeyboard]);

    useEffect(() => {
        if (!keyboardInset) return;

        const frame = requestAnimationFrame(() => {
            const viewport = window.visualViewport;
            const field = document.activeElement;
            if (!viewport || !field?.matches('.mobile-root textarea')) return;

            const { top, bottom } = field.getBoundingClientRect();
            const visibleTop = viewport.offsetTop;
            const visibleBottom = visibleTop + viewport.height;
            if (top < visibleTop || bottom > visibleBottom) {
                window.scrollBy({ top: top - visibleTop - 12, behavior: 'instant' });
            }
        });

        return () => cancelAnimationFrame(frame);
    }, [keyboardInset]);

    // Auto-subscribe: bila izin sudah 'granted' langsung subscribe; bila 'default'
    // minta izin saat buka pertama, lalu subscribe bila diberikan.
    useEffect(() => {
        if (typeof Notification === 'undefined') return;
        if (Notification.permission === 'granted') {
            initPush();
        } else if (Notification.permission === 'default') {
            Notification.requestPermission()
                .then((perm) => {
                    if (perm === 'granted') {
                        initPush();
                        setPushPermission('granted');
                    }
                })
                .catch(() => {});
        }
    }, []);

    useEffect(() => {
        if (!notificationOpen) return undefined;
        const controller = new AbortController();
        setNotificationLoading(true);
        setNotificationError('');
        fetch(route('presensi.notifikasi.preview'), {
            headers: { Accept: 'application/json' }, credentials: 'same-origin', signal: controller.signal,
        })
            .then((response) => {
                if (!response.ok) throw new Error('preview_request_failed');
                return response.json();
            })
            .then(setNotificationPreview)
            .catch((error) => {
                if (error.name !== 'AbortError') setNotificationError('Notifikasi gagal dimuat. Coba buka kembali.');
            })
            .finally(() => { if (!controller.signal.aborted) setNotificationLoading(false); });
        return () => controller.abort();
    }, [notificationOpen]);

    useEffect(() => {
        if (!notificationOpen) return undefined;
        const onPointerDown = (event) => {
            if (!notificationPanelRef.current?.contains(event.target)) setNotificationOpen(false);
        };
        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                setNotificationOpen(false);
                notificationButtonRef.current?.focus();
            }
        };
        document.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [notificationOpen]);

    const openNotification = (notification) => {
        const target = notificationTargets[notification.data?.type]?.(notification.data);
        setNotificationOpen(false);
        if (notification.read_at) {
            if (target) router.visit(target);
            return;
        }
        router.post(route('presensi.notifikasi.read', notification.id), {}, {
            preserveScroll: true,
            onSuccess: () => { if (target) router.visit(target); },
            onError: () => {
                setNotificationOpen(true);
                setNotificationError('Notifikasi gagal dibuka. Coba lagi.');
            },
        });
    };

    const markAllNotificationsRead = () => {
        if (markingAllRead || !notificationPreview?.unread_count) return;
        setMarkingAllRead(true);
        router.post(route('presensi.notifikasi.read-all'), {}, {
            preserveScroll: true,
            onSuccess: () => setNotificationPreview((current) => current ? {
                ...current,
                unread_count: 0,
                notifications: current.notifications.map((notification) => ({ ...notification, read_at: notification.read_at || new Date().toISOString() })),
            } : current),
            onFinish: () => setMarkingAllRead(false),
        });
    };

    const enablePushNotifications = async () => {
        if (pushBusy) return;
        setPushBusy(true);
        try {
            const ok = await initPush();
            setPushPermission(ok ? 'granted' : (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));
        } finally {
            setPushBusy(false);
        }
    };

    const disablePushNotifications = async () => {
        if (pushBusy) return;
        setPushBusy(true);
        try {
            await disablePush();
            setPushPermission(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
        } finally {
            setPushBusy(false);
        }
    };

    return (
        <div className="mobile-root mx-auto max-w-md bg-[#f4f7f5] font-sans font-antialiased text-slate-900 shadow-[0_0_0_1px_rgba(15,23,42,0.04)]">
            <header className={`${keyboardInset ? 'relative' : 'sticky top-0'} z-20 border-b border-emerald-950/10 bg-primary pb-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] text-white`}>
                <div className="flex min-h-11 items-center justify-between">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                        <ApplicationLogo src={primaryUnit?.logo_url || '/logo.png'} alt={`Logo ${primaryUnit?.nama || 'Yayasan'}`} width="44" height="44" className="h-11 w-11 shrink-0 text-white" />
                        <div className="min-w-0">
                            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-100">Portal Pegawai</p>
                            <p className="line-clamp-2 break-words text-sm font-bold leading-tight">Presensi {unitLabel}</p>
                        </div>
                    </div>
                    <div className="ml-2 flex shrink-0 items-center gap-1">
                        <Link href={route('presensi.pengumuman')} className="relative flex min-h-11 min-w-11 items-center justify-center rounded-xl text-white/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" aria-label={unreadAnnouncements > 0 ? `Pengumuman, ${unreadAnnouncements} belum dibaca` : 'Pengumuman'}>
                            <Megaphone className={`h-5 w-5 shrink-0 ${unreadAnnouncements > 0 ? 'translate-y-2' : ''}`} aria-hidden="true" />
                            {unreadAnnouncements > 0 && (
                                <span className="absolute right-0 top-0 flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold leading-none text-amber-950 ring-2 ring-primary" aria-hidden="true">
                                    {unreadAnnouncements > 99 ? '99+' : unreadAnnouncements}
                                </span>
                            )}
                        </Link>
                        <div ref={notificationPanelRef}>
                        <button ref={notificationButtonRef} type="button" onClick={() => setNotificationOpen((open) => !open)} className="relative flex min-h-11 min-w-11 items-center justify-center rounded-xl text-white/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" aria-label={`Notifikasi${unreadNotifications > 0 ? `, ${unreadNotifications} belum dibaca` : ''}`} aria-expanded={notificationOpen} aria-controls="mobile-notification-panel">
                            <Bell className={`h-5 w-5 ${unreadNotifications > 0 ? 'translate-y-2' : ''}`} aria-hidden="true" />
                            {unreadNotifications > 0 && (
                                <span className="absolute right-0 top-0 flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-primary" aria-hidden="true">
                                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                                </span>
                            )}
                        </button>
                        {notificationOpen && <section id="mobile-notification-panel" aria-label="Notifikasi terbaru" className="absolute left-[max(1rem,env(safe-area-inset-left))] right-[max(1rem,env(safe-area-inset-right))] top-full z-50 ml-auto mt-2 max-h-[min(28rem,calc(100dvh-11rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] max-w-[22rem] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xl">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                                <div><h2 className="text-sm font-bold">Notifikasi</h2><p className="mt-0.5 text-xs text-slate-600">{notificationPreview?.unread_count ?? auth?.unread_notifications ?? 0} belum dibaca</p></div>
                                <button type="button" onClick={markAllNotificationsRead} disabled={markingAllRead || notificationLoading || !(notificationPreview?.unread_count)} className="flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"><CheckCheck className="h-4 w-4" />{markingAllRead ? 'Memproses…' : 'Baca semua'}</button>
                            </div>
                            <div>
                                {notificationLoading ? <p role="status" className="flex min-h-24 items-center justify-center gap-2 px-4 py-6 text-sm text-slate-600"><LoaderCircle className="h-4 w-4 animate-spin" /> Memuat notifikasi…</p>
                                    : notificationError ? <p role="alert" className="px-4 py-6 text-center text-sm text-rose-700">{notificationError}</p>
                                        : (notificationPreview?.notifications ?? []).length === 0 ? <p className="px-4 py-8 text-center text-sm text-slate-600">Belum ada notifikasi.</p>
                                            : <ul className="divide-y divide-slate-200">{notificationPreview.notifications.map((notification) => {
                                                const type = notification.data?.type;
                                                const title = notification.data?.title || notificationLabels[type] || 'Notifikasi';
                                                const message = notification.data?.message || notification.data?.pegawai_nama || title;
                                                const createdAt = notification.created_at ? new Date(notification.created_at) : null;
                                                const timeLabel = createdAt && !Number.isNaN(createdAt.getTime()) ? formatDistanceToNow(createdAt, { addSuffix: true, locale: idLocale }) : '';
                                                return (
                                                    <li key={notification.id}>
                                                        <button type="button" onClick={() => openNotification(notification)} className={`flex min-h-16 w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${notification.read_at ? '' : 'bg-primary/[0.035]'}`}>
                                                            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${notification.read_at ? 'bg-transparent' : 'bg-primary'}`} aria-hidden="true" />
                                                            <span className="min-w-0 flex-1">
                                                                <span className="block text-sm font-bold [overflow-wrap:anywhere]">{title}</span>
                                                                {message !== title && <span className="mt-1 block text-sm leading-relaxed text-slate-600 [overflow-wrap:anywhere]">{message}</span>}
                                                                {timeLabel && <span className="mt-1 block text-xs text-slate-500">{timeLabel}</span>}
                                                            </span>
                                                        </button>
                                                    </li>
                                                );
                                            })}</ul>}
                            </div>
                            <Link href={route('presensi.notifikasi.index')} onClick={() => setNotificationOpen(false)} className="flex min-h-11 items-center justify-center border-t border-slate-200 px-4 text-xs font-bold text-primary hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">Lihat semua notifikasi</Link>
                        </section>}
                        </div>
                        <Dropdown closeOnOutsideClick>
                        <Dropdown.Trigger>
                            <button className="flex min-h-11 min-w-11 items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" aria-label="Buka menu akun">
                                <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl border border-white/20 bg-white/10 text-sm font-bold text-white">
                                    {user?.pegawai?.foto_url ? (
                                        <img src={user.pegawai.foto_url} alt="" width="36" height="36" className="h-full w-full object-cover" />
                                    ) : (
                                        user?.name ? user.name.charAt(0).toUpperCase() : 'P'
                                    )}
                                </div>
                            </button>
                        </Dropdown.Trigger>
                        <Dropdown.Content align="right" width="64" contentClasses="py-1 bg-white">
                            <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
                                <p className="truncate text-sm font-bold text-slate-900">{user?.pegawai?.nama_lengkap || user?.name || 'Pegawai'}</p>
                                <p className="mt-0.5 truncate text-xs text-slate-600">{unitLabel} · Akun Pegawai</p>
                            </div>
                            <Dropdown.Link href={route('presensi.gaji.index')} className="flex items-center">
                                <FileText className="mr-3 h-4 w-4 shrink-0 text-slate-500" /> Slip Gaji
                            </Dropdown.Link>
                            {auth?.permissions?.includes('view_kpi_self') && <Dropdown.Link href={route('presensi.kpi')} className="flex items-center">
                                <BarChart3 className="mr-3 h-4 w-4 shrink-0 text-slate-500" /> KPI Saya
                            </Dropdown.Link>}
                            {typeof Notification !== 'undefined' && pushPermission !== 'unsupported' && (
                                <button
                                    type="button"
                                    onClick={pushPermission === 'granted' ? disablePushNotifications : enablePushNotifications}
                                    disabled={pushBusy}
                                    className="flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
                                >
                                    <Bell className="h-4 w-4 shrink-0 text-slate-500" />
                                    <span>{pushBusy ? 'Memperbarui…' : pushPermission === 'granted' ? 'Matikan notifikasi push' : 'Aktifkan notifikasi push'}</span>
                                </button>
                            )}
                            {import.meta.env.DEV && (
                                <button
                                    type="button"
                                    onClick={async () => {
                                        if (pushBusy) return;
                                        setPushBusy(true);
                                        try {
                                            const r = await sendTestPush();
                                            setTestMsg(r?.message || (r?.success ? 'Notifikasi tes terkirim.' : 'Notifikasi tes gagal.'));
                                        } finally {
                                            setPushBusy(false);
                                        }
                                    }}
                                    disabled={pushBusy}
                                    className="flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
                                >
                                    <Bell className="h-4 w-4 shrink-0 text-slate-500" />
                                    <span>{pushBusy ? 'Mengirim…' : 'Kirim tes notifikasi'}</span>
                                </button>
                            )}
                            <Dropdown.Link href={route('presensi.logout')} method="post" as="button" className="mt-1 flex min-h-11 items-center border-t border-slate-100 font-bold text-rose-700">
                                <LogOut className="mr-3 h-4 w-4 shrink-0" /> Keluar
                            </Dropdown.Link>
                        </Dropdown.Content>
                        </Dropdown>
                    </div>
                </div>
            </header>

            {/* Page Header (Optional) */}
            {header && (
                <div className="px-4 pt-5">
                    <h2 className="text-xl font-bold tracking-tight text-slate-900">{header}</h2>
                </div>
            )}

            {import.meta.env.DEV && testMsg && (
                <div className="px-4 pt-2">
                    <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs leading-relaxed text-slate-600">{testMsg}</p>
                </div>
            )}

            <main className="px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5" style={keyboardInset ? { paddingBottom: keyboardInset + 16 } : undefined}>
                {children}
            </main>

            <nav className={`${keyboardInset ? 'hidden' : 'fixed'} bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]`} aria-label="Navigasi utama">
                <div className="mx-auto flex h-16 max-w-md items-stretch justify-between px-1">
                    {navItems.map((item) => {
                        const active = item.match(url);
                        return (
                            <Link
                                key={item.route}
                                href={route(item.route)}
                                className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1 transition-colors [-webkit-tap-highlight-color:transparent] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
                                    active ? 'text-primary' : 'text-slate-500'
                                }`}
                                aria-current={active ? 'page' : undefined}
                            >
                                {active && (
                                    <span className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-primary" />
                                )}
                                <span>
                                    <item.icon className="h-5 w-5" />
                                </span>
                                <span className="truncate text-xs font-semibold">{item.label}</span>
                            </Link>
                        );
                    })}
                </div>
            </nav>

            <FlashToast />
        </div>
    );
}
