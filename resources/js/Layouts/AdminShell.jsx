import React from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import { Bell, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, LoaderCircle, LogOut, Megaphone, Menu, Search, User, X } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';
import Avatar from '@/Components/AdminUI/ui/Avatar';
import Dropdown from '@/Components/Dropdown';
import FlashToast from '@/Components/FlashToast';
import { cn } from '@/Components/AdminUI/lib/cn';
import { buildAdminMenu } from '@/Layouts/adminMenu';

const NOTIFICATION_TARGETS = {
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
    status_izin: 'Status izin', izin_baru: 'Pengajuan izin', izin_reply: 'Balasan izin',
    tembusan_izin: 'Tembusan izin', koreksi_baru: 'Koreksi presensi', status_koreksi: 'Status koreksi',
    pulang_cepat_baru: 'Pulang cepat', status_pulang_cepat: 'Status pulang cepat',
    pulang_awal_baru: 'Pulang awal', status_lembur: 'Status lembur', announcement: 'Pengumuman', reminder: 'Pengingat',
};

export default function AdminShell({ user: userProp, header, children }) {
    const page = usePage();
    const { auth } = page.props;
    const { url } = page;
    const user = userProp ?? auth.user;
    const { displayGroups, bottomNavItems } = React.useMemo(() => buildAdminMenu(auth), [auth]);
    const [collapsed, setCollapsed] = React.useState(false);
    const [mobileOpen, setMobileOpen] = React.useState(false);
    const [menuQuery, setMenuQuery] = React.useState('');
    const [notificationOpen, setNotificationOpen] = React.useState(false);
    const [notificationPreview, setNotificationPreview] = React.useState(null);
    const [notificationLoading, setNotificationLoading] = React.useState(false);
    const [notificationError, setNotificationError] = React.useState('');
    const [markingNotificationsRead, setMarkingNotificationsRead] = React.useState(false);
    const notificationPanelRef = React.useRef(null);
    const notificationButtonRef = React.useRef(null);
    const [expandedGroups, setExpandedGroups] = React.useState(() =>
        Object.fromEntries(displayGroups.map((group) => [group.title, true])),
    );

    const currentPath = (url.split('?')[0].split('#')[0] || '/').replace(/\/+$/, '') || '/';
    const pathOf = (href) => {
        try {
            return new URL(href, 'http://localhost').pathname.replace(/\/+$/, '') || '/';
        } catch {
            return '/';
        }
    };
    const isActive = (item) => {
        const target = pathOf(item.href);

        return item.exact
            ? currentPath === target
            : currentPath === target || currentPath.startsWith(`${target}/`);
    };

    const query = menuQuery.trim().toLowerCase();
    const visibleGroups = query === ''
        ? displayGroups
        : displayGroups
            .map((group) => ({
                ...group,
                items: group.items.filter((item) => item.name.toLowerCase().includes(query)),
            }))
            .filter((group) => group.items.length > 0);

    React.useEffect(() => {
        setMobileOpen(false);
        setMenuQuery('');
    }, [url]);

    React.useEffect(() => {
        if (!notificationOpen) return undefined;
        const controller = new AbortController();
        setNotificationLoading(true);
        setNotificationError('');

        fetch(route('notifications.preview'), {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
            signal: controller.signal,
        })
            .then((response) => {
                if (!response.ok) throw new Error('preview_request_failed');
                return response.json();
            })
            .then((data) => setNotificationPreview(data))
            .catch((error) => {
                if (error.name !== 'AbortError') setNotificationError('Notifikasi gagal dimuat. Coba buka kembali.');
            })
            .finally(() => {
                if (!controller.signal.aborted) setNotificationLoading(false);
            });

        return () => controller.abort();
    }, [notificationOpen]);

    React.useEffect(() => {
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
        const targetName = NOTIFICATION_TARGETS[notification.data?.type];
        const target = targetName ? route(targetName) : route('notifications.index');
        setNotificationOpen(false);

        if (notification.read_at) {
            router.visit(target);
            return;
        }

        router.post(route('notifications.read', notification.id), {}, {
            preserveScroll: true,
            onSuccess: () => router.visit(target),
            onError: () => {
                setNotificationOpen(true);
                setNotificationError('Notifikasi gagal dibuka. Coba lagi.');
            },
        });
    };

    const markAllNotificationsRead = () => {
        if (markingNotificationsRead || !notificationPreview?.unread_count) return;
        setMarkingNotificationsRead(true);
        router.post(route('notifications.read-all'), {}, {
            preserveScroll: true,
            onSuccess: () => setNotificationPreview((current) => current ? {
                ...current,
                unread_count: 0,
                notifications: current.notifications.map((notification) => ({ ...notification, read_at: notification.read_at || new Date().toISOString() })),
            } : current),
            onFinish: () => setMarkingNotificationsRead(false),
        });
    };

    React.useEffect(() => {
        if (!mobileOpen) return undefined;
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        return () => {
            document.body.style.overflow = previous;
        };
    }, [mobileOpen]);

    const role = auth.roles?.includes('superadmin')
        ? 'Superadmin'
        : auth.roles?.includes('admin_unit')
            ? 'Admin Unit'
            : auth.roles?.includes('pimpinan')
                ? 'Pimpinan'
                : 'Pegawai';
    const jabatan = user.pegawai?.jabatans?.find((j) => j.pivot?.is_primary)?.nama
        || user.pegawai?.jabatans?.[0]?.nama
        || role;
    const primaryUnit = user.pegawai?.units?.find((unit) => unit.pivot?.is_primary)
        || user.pegawai?.units?.[0];
    const sidebarUnit = role === 'Superadmin'
        ? null
        : (user.unit_sekolah ?? user.unitSekolah ?? primaryUnit);
    const sidebarName = sidebarUnit?.nama || 'Nuurul Muttaqiin';
    const sidebarLogo = sidebarUnit?.logo_url || '/logo.png';
    const sidebarSubtitle = role;
    const permissions = auth.permissions || [];
    const canSeeAnnouncements = permissions.includes('view_dashboard')
        || permissions.includes('manage_master_data')
        || permissions.includes('manage_reminders');

    const navGroups = (drawer = false) => visibleGroups.map((group, groupIndex) => {
        const expanded = query !== '' || expandedGroups[group.title];
        const groupActive = group.items.some(isActive);

        return (
            <div key={group.title} className={drawer ? 'mb-3' : 'space-y-0.5'}>
                {(!collapsed || drawer) && (
                    <button
                        type="button"
                        onClick={() => setExpandedGroups((previous) => ({ ...previous, [group.title]: !expanded }))}
                        aria-expanded={expanded}
                        aria-controls={`admin-group-${drawer ? 'drawer' : 'desktop'}-${groupIndex}`}
                        className={cn(
                            'flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-left transition-colors',
                            drawer ? 'text-white/60 hover:bg-white/5' : 'text-white/45 hover:bg-white/5',
                        )}
                    >
                        <span className="text-[10px] font-bold uppercase tracking-[0.14em]">{group.title}</span>
                        {groupActive && <span className="mr-1 h-1.5 w-1.5 rounded-full bg-accent" />}
                        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', expanded ? '' : '-rotate-90')} />
                    </button>
                )}
                <div
                    id={`admin-group-${drawer ? 'drawer' : 'desktop'}-${groupIndex}`}
                    className={cn('space-y-0.5 overflow-hidden transition-all', expanded || collapsed ? 'max-h-[800px] opacity-100' : 'max-h-0 opacity-0')}
                >
                    {group.items.map((item) => {
                        const active = isActive(item);

                        return (
                            <Link
                                key={`${item.name}-${item.href}`}
                                href={item.href}
                                aria-current={active ? 'page' : undefined}
                                className={cn(
                                    'group flex min-h-11 items-center gap-3 rounded-lg px-3 text-xs font-semibold transition-colors',
                                    drawer ? 'text-sm' : '',
                                    collapsed && !drawer ? 'justify-center px-2' : '',
                                    active
                                        ? 'bg-white/10 text-white'
                                        : 'text-white/65 hover:bg-white/5 hover:text-white',
                                )}
                            >
                                <svg
                                    className={cn('h-[18px] w-[18px] shrink-0 transition-colors', active ? 'text-accent' : 'text-white/45 group-hover:text-white')}
                                    fill="none"
                                    stroke="currentColor"
                                    viewBox="0 0 24 24"
                                    aria-hidden="true"
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d={item.icon} />
                                </svg>
                                {(!collapsed || drawer) && <span className="min-w-0 break-words leading-tight">{item.name}</span>}
                            </Link>
                        );
                    })}
                </div>
            </div>
        );
    });

    const sidebarContent = (drawer = false) => (
        <>
            <div className={cn('flex min-h-16 shrink-0 items-center border-b border-white/10 px-4 py-3', collapsed && !drawer ? 'justify-center px-2' : '')}>
                <Link
                    href={route('dashboard')}
                    className={cn('flex min-w-0 items-center gap-3', collapsed && !drawer ? '' : 'flex-1')}
                    aria-label={`Beranda ${sidebarName}`}
                >
                    <img
                        src={sidebarLogo}
                        alt={`Logo ${sidebarName}`}
                        className="h-10 w-10 shrink-0 object-contain"
                    />
                    {(!collapsed || drawer) && (
                        <span className="min-w-0 flex-1">
                            <span className="block whitespace-normal break-words text-sm font-bold leading-snug text-white">{sidebarName}</span>
                            <span className="mt-0.5 block text-[9px] font-bold uppercase tracking-[0.18em] text-white/45">{sidebarSubtitle}</span>
                        </span>
                    )}
                </Link>
                <button
                    type="button"
                    onClick={() => setMobileOpen(false)}
                    className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white/65 hover:bg-white/10 hover:text-white lg:hidden"
                    aria-label="Tutup menu"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            {(!collapsed || drawer) && (
                <div className="px-3 pt-3">
                    <label className="relative block">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/35" />
                        <input
                            value={menuQuery}
                            onChange={(event) => setMenuQuery(event.target.value)}
                            placeholder="Cari menu..."
                            aria-label="Cari menu"
                            className="h-9 w-full rounded-lg border border-white/10 bg-white/5 pl-9 pr-3 text-xs text-white placeholder:text-white/35 focus:border-accent/50 focus:outline-none focus:ring-2 focus:ring-accent/30"
                        />
                    </label>
                </div>
            )}

            <nav className="sidebar-scroll flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
                {navGroups(drawer)}
                {query !== '' && visibleGroups.length === 0 && (
                    <p className="px-3 py-2 text-xs text-white/45">Menu tidak ditemukan.</p>
                )}
            </nav>

            {/* <div className="border-t border-white/10 p-3">
                <Link href={route('profile.edit')} className={cn('flex items-center gap-3 rounded-xl p-2 hover:bg-white/5', collapsed && !drawer ? 'justify-center' : '')}>
                    <Avatar src={user.pegawai?.foto_url} name={user.name} className="h-8 w-8" textClassName="text-[10px]" />
                    {(!collapsed || drawer) && (
                        <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-bold text-white">{user.name}</span>
                            <span className="block truncate text-[10px] text-white/45">{jabatan}</span>
                        </span>
                    )}
                </Link>
            </div> */}
        </>
    );

    return (
        <div className="flex min-h-screen bg-surface font-sans">
            <div
                aria-hidden="true"
                className={cn('hidden shrink-0 lg:block', collapsed ? 'lg:w-[76px]' : 'lg:w-[240px]')}
            />
            <div
                className={cn('fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] lg:hidden', mobileOpen ? '' : 'hidden')}
                onClick={() => setMobileOpen(false)}
                role="presentation"
            />

            <aside
                className={cn(
                    'fixed inset-y-0 left-0 z-50 flex h-dvh w-[240px] flex-col bg-primary text-white transition-transform duration-200 lg:translate-x-0',
                    mobileOpen ? 'translate-x-0' : '-translate-x-full',
                    collapsed ? 'lg:w-[76px]' : 'lg:w-[240px]',
                )}
            >
                {sidebarContent(false)}
            </aside>

            <div className="flex min-w-0 flex-1 flex-col">
                <header className="sticky top-0 z-30 flex h-[calc(4rem+env(safe-area-inset-top))] items-center gap-1 border-b border-border bg-white/95 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] backdrop-blur sm:gap-3 sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] lg:px-8">
                    <button
                        type="button"
                        onClick={() => setMobileOpen(true)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface hover:text-primary lg:hidden"
                        aria-label="Buka menu"
                    >
                        <Menu className="h-5 w-5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => setCollapsed((value) => !value)}
                        className="hidden h-10 w-10 items-center justify-center rounded-lg text-text-secondary hover:bg-surface hover:text-primary lg:flex"
                        aria-label={collapsed ? 'Perluas sidebar' : 'Persempit sidebar'}
                    >
                        {collapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
                    </button>

                    <div className="min-w-0 flex-1">{header ?? <span className="text-sm font-bold text-primary">Admin</span>}</div>

                    <div ref={notificationPanelRef} className="shrink-0 lg:relative">
                        <button
                            ref={notificationButtonRef}
                            type="button"
                            onClick={() => setNotificationOpen((open) => !open)}
                            className="relative flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            aria-label={`Notifikasi${(notificationPreview?.unread_count ?? auth.unread_notifications) > 0 ? `, ${notificationPreview?.unread_count ?? auth.unread_notifications} belum dibaca` : ''}`}
                            aria-expanded={notificationOpen}
                            aria-controls="admin-notification-panel"
                        >
                            <Bell className={cn('h-4 w-4', (notificationPreview?.unread_count ?? auth.unread_notifications) > 0 && 'translate-y-1')} aria-hidden="true" />
                                    {(notificationPreview?.unread_count ?? auth.unread_notifications) > 0 && (
                                <span className="absolute right-1 top-0 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[8px] font-bold leading-none text-white ring-2 ring-white" aria-hidden="true">
                                            {(notificationPreview?.unread_count ?? auth.unread_notifications) > 99 ? '99+' : (notificationPreview?.unread_count ?? auth.unread_notifications)}
                                </span>
                            )}
                        </button>
                        {notificationOpen && (
                            <section id="admin-notification-panel" aria-label="Notifikasi terbaru" className="absolute left-[max(1rem,env(safe-area-inset-left))] right-[max(1rem,env(safe-area-inset-right))] top-full z-50 ml-auto mt-2 max-h-[min(34rem,calc(100dvh-9rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] max-w-sm overflow-y-auto overscroll-contain rounded-xl border border-border bg-white shadow-elevated lg:left-auto lg:right-0 lg:w-96">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/70 px-4 py-3">
                                    <div className="min-w-0">
                                        <h2 className="text-sm font-bold text-text-primary">Notifikasi</h2>
                                        <p className="mt-0.5 text-xs text-text-secondary">
                                            {notificationPreview?.unread_count ?? auth.unread_notifications} belum dibaca
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={markAllNotificationsRead}
                                        disabled={markingNotificationsRead || notificationLoading || !notificationPreview?.unread_count}
                                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:text-text-muted"
                                    >
                                        <CheckCheck className="h-4 w-4" />
                                        {markingNotificationsRead ? 'Menyimpan…' : 'Tandai semua dibaca'}
                                    </button>
                                </div>

                                <div>
                                    {notificationLoading ? (
                                        <p role="status" className="flex min-h-24 items-center justify-center gap-2 px-4 py-6 text-sm text-text-secondary">
                                            <LoaderCircle className="h-4 w-4 animate-spin" /> Memuat notifikasi…
                                        </p>
                                    ) : notificationError ? (
                                        <div role="alert" className="px-4 py-6 text-center">
                                            <p className="text-sm font-medium text-rose-700">{notificationError}</p>
                                            <button type="button" onClick={() => { setNotificationOpen(false); window.setTimeout(() => setNotificationOpen(true), 0); }} className="mt-2 min-h-10 rounded-lg px-3 text-xs font-bold text-primary hover:bg-primary/5">Coba lagi</button>
                                        </div>
                                    ) : (notificationPreview?.notifications ?? []).length === 0 ? (
                                        <p className="px-4 py-8 text-center text-sm text-text-secondary">Belum ada notifikasi.</p>
                                    ) : (
                                        <ul className="divide-y divide-border/70">
                                            {notificationPreview.notifications.map((notification) => {
                                                const type = notification.data?.type;
                                                const title = notification.data?.title || NOTIFICATION_LABELS[type] || 'Notifikasi';
                                                const message = notification.data?.message || notification.data?.pegawai_nama || title;
                                                const createdAt = notification.created_at ? new Date(notification.created_at) : null;
                                                const timeLabel = createdAt && !Number.isNaN(createdAt.getTime())
                                                    ? formatDistanceToNow(createdAt, { addSuffix: true, locale: idLocale })
                                                    : '';

                                                return (
                                                    <li key={notification.id}>
                                                        <button
                                                            type="button"
                                                            onClick={() => openNotification(notification)}
                                                            className={`flex min-h-16 w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${notification.read_at ? '' : 'bg-primary/[0.025]'}`}
                                                        >
                                                            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${notification.read_at ? 'bg-transparent' : 'bg-primary'}`} aria-hidden="true" />
                                                            <span className="min-w-0 flex-1">
                                                                <span className="block text-sm font-bold text-text-primary [overflow-wrap:anywhere]">{title}</span>
                                                                {message !== title && <span className="mt-1 block text-sm leading-relaxed text-text-secondary [overflow-wrap:anywhere]">{message}</span>}
                                                                {timeLabel && <span className="mt-1 block text-xs text-text-muted">{timeLabel}</span>}
                                                            </span>
                                                        </button>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}
                                </div>

                                <Link href={route('notifications.index')} onClick={() => setNotificationOpen(false)} className="flex min-h-11 items-center justify-center border-t border-border px-4 text-xs font-bold text-primary transition-colors hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/30">
                                    Lihat semua notifikasi
                                </Link>
                            </section>
                        )}
                    </div>
                    {canSeeAnnouncements && (
                        <Link
                            href={route('pengumuman.index')}
                            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            aria-label="Pengumuman"
                        >
                            <Megaphone className="h-5 w-5 shrink-0" aria-hidden="true" />
                            {auth.announcement_count > 0 && (
                                <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent ring-2 ring-white" aria-hidden="true" />
                            )}
                        </Link>
                    )}

                    <Dropdown closeOnOutsideClick>
                        <Dropdown.Trigger>
                            <button type="button" className="flex items-center gap-2 rounded-full border border-border bg-white p-1 pr-2 hover:bg-surface">
                                <Avatar src={user.pegawai?.foto_url} name={user.name} className="h-8 w-8" textClassName="text-[10px]" />
                                <span className="hidden text-left sm:block">
                                    <span className="block text-[11px] font-bold leading-tight text-primary">{user.name}</span>
                                    <span className="block text-[9px] leading-tight text-text-muted">{jabatan}</span>
                                </span>
                                <ChevronDown className="hidden h-3 w-3 text-text-muted sm:block" />
                            </button>
                        </Dropdown.Trigger>
                        <Dropdown.Content align="right" width="48">
                            <Dropdown.Link href={route('profile.edit')}>
                                <span className="flex items-center gap-2"><User className="h-3.5 w-3.5" /> Profil Saya</span>
                            </Dropdown.Link>
                            <Dropdown.Link href={route('logout')} method="post" as="button">
                                <span className="flex items-center gap-2 text-rose-600"><LogOut className="h-3.5 w-3.5" /> Keluar</span>
                            </Dropdown.Link>
                        </Dropdown.Content>
                    </Dropdown>
                </header>

                <main className={cn(
                    'flex-1 px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8',
                    bottomNavItems.length >= 2 ? 'pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-8' : 'pb-4 sm:pb-6 lg:pb-8',
                )}>
                    {children}
                </main>
            </div>

            {bottomNavItems.length >= 2 && (
                <nav aria-label="Navigasi utama" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
                    <div className="flex items-stretch justify-around">
                        {bottomNavItems.map((item) => {
                            const active = item.active();

                            return (
                                <Link
                                    key={item.name}
                                    href={item.href}
                                    aria-current={active ? 'page' : undefined}
                                    className={cn(
                                        'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-bold transition-colors',
                                        active ? 'text-primary' : 'text-text-secondary',
                                    )}
                                >
                                    <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" d={item.icon} />
                                    </svg>
                                    {item.name}
                                </Link>
                            );
                        })}
                    </div>
                </nav>
            )}
            <FlashToast />
        </div>
    );
}
