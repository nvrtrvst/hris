import React from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import MobileLayout from '@/Layouts/MobileLayout';
import { Card, Badge, Empty, MobilePageHeader } from '@/Components/MobileUI';
import { format, parseISO } from 'date-fns';
import { id } from 'date-fns/locale';
import { FileText, Plus, Clock, CheckCircle, XCircle, Ban, ChevronRight, ChevronDown } from 'lucide-react';

const jenisLabel = { sakit: 'Sakit', izin: 'Izin', cuti: 'Cuti' };

const fmtTanggal = (t) => format(parseISO(t), 'd MMM yyyy', { locale: id });
const durasiHari = (mulai, selesai) => Math.round((parseISO(selesai) - parseISO(mulai)) / 86400000) + 1;

// pending_l2 = sudah lolos atasan langsung, tinggal satu tingkat lagi.
function statusOf(item) {
    if (item.status === 'disetujui') return { tone: 'emerald', icon: CheckCircle, label: 'Disetujui' };
    if (item.status === 'ditolak') return { tone: 'rose', icon: XCircle, label: 'Ditolak' };
    if (item.status === 'dibatalkan') return { tone: 'slate', icon: Ban, label: 'Dibatalkan' };
    if (item.approval_stage === 'pending_l2') return { tone: 'sky', icon: Clock, label: 'Menunggu' };
    return { tone: 'amber', icon: Clock, label: 'Menunggu' };
}

export default function Index({ auth, pengajuan, filters = {}, stats = {}, pegawai }) {
    const { flash, errors } = usePage().props;
    const items = pengajuan?.data ?? [];
    const adaFilter = filters.status !== 'semua' || Boolean(filters.jenis) || Boolean(filters.bulan);
    const [confirmingId, setConfirmingId] = React.useState(null);
    const [cancellingId, setCancellingId] = React.useState(null);
    const cancelBusy = cancellingId !== null;

    const submitCancel = (id) => {
        setCancellingId(id);
        router.post(route('presensi.izin.cancel', id), {}, {
            preserveScroll: true,
            onSuccess: () => setConfirmingId(null),
            onFinish: () => setCancellingId(null),
        });
    };

    const chips = [
        { value: 'semua', label: 'Semua', count: stats.total },
        { value: 'pending', label: 'Menunggu', count: stats.pending },
        { value: 'disetujui', label: 'Disetujui', count: stats.disetujui },
        { value: 'ditolak', label: 'Ditolak', count: stats.ditolak },
        { value: 'dibatalkan', label: 'Dibatalkan', count: stats.dibatalkan },
    ];

    // Filter disimpan di URL — tombol back & bookmark ikut benar.
    const applyFilters = (next) => {
        const params = { ...filters, ...next };
        Object.keys(params).forEach((key) => {
            if (!params[key] || params[key] === 'semua') delete params[key];
        });
        router.get(route('presensi.izin.index'), params, { preserveState: true, replace: true });
    };

    return (
        <MobileLayout user={auth.user}>
            <Head title="Pengajuan Izin & Cuti" />

            <MobilePageHeader title="Izin & cuti" description="Ajukan izin, sakit, atau cuti dan pantau persetujuannya."
                action={pegawai?.sisa_cuti != null ? <span className="block rounded-xl bg-emerald-50 px-3 py-2 text-center text-xs font-bold leading-tight text-emerald-800"><span className="block font-mono text-base tabular-nums">{pegawai.sisa_cuti}</span>sisa cuti</span> : null} />

            <Link href={route('presensi.izin.create')} className="mb-3 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-center text-sm font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                <Plus className="h-5 w-5 shrink-0" aria-hidden="true" />
                Buat pengajuan
            </Link>

            <Link href={route('presensi.pulang-cepat.index')} className="mb-4 flex min-h-14 items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                <Clock className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Izin pulang cepat</span><span className="block text-xs text-slate-600">Ajukan pulang lebih awal dan lihat status pengajuan.</span></span>
                <ChevronRight className="h-5 w-5 shrink-0" aria-hidden="true" />
            </Link>

            <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Filter status pengajuan">
                {chips.map((c) => {
                    const active = filters.status === c.value;
                    return (
                        <button
                            key={c.value}
                            type="button"
                            onClick={() => applyFilters({ status: c.value })}
                            aria-pressed={active}
                            className={`min-h-11 shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 ${
                                active ? 'bg-primary text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'
                            }`}
                        >
                            {c.label}
                            <span className={`ml-1 ${active ? 'text-white/70' : 'text-slate-600'}`}>{c.count ?? 0}</span>
                        </button>
                    );
                })}
            </div>

            <div className="mb-4 grid grid-cols-2 gap-2">
                <select
                    value={filters.jenis || ''}
                    onChange={(e) => applyFilters({ jenis: e.target.value })}
                    aria-label="Filter jenis pengajuan"
                    className="min-h-11 rounded-xl border-slate-200 bg-white text-sm font-bold text-slate-700 shadow-sm focus:border-primary focus:ring-primary"
                >
                    <option value="">Semua jenis</option>
                    <option value="sakit">Sakit</option>
                    <option value="izin">Izin</option>
                    <option value="cuti">Cuti</option>
                </select>
                <input
                    type="month"
                    value={filters.bulan || ''}
                    onChange={(e) => applyFilters({ bulan: e.target.value })}
                    aria-label="Filter bulan pengajuan"
                    className="min-h-11 w-full rounded-xl border-slate-200 bg-white text-sm font-bold text-slate-700 shadow-sm focus:border-primary focus:ring-primary"
                />
            </div>

            {flash.message && (
                <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{flash.message}</div>
            )}
            {flash.error && (
                <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{flash.error}</div>
            )}
            {errors?.error && (
                <div role="alert" className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{errors.error}</div>
            )}

            {items.length === 0 ? (
                <Empty
                    icon={FileText}
                    title={adaFilter ? 'Tidak ada pengajuan' : 'Belum ada pengajuan'}
                    subtitle={adaFilter ? 'Tidak ada pengajuan yang cocok dengan filter ini.' : 'Anda belum pernah mengajukan izin, sakit, atau cuti.'}
                />
            ) : (
                <ul className="space-y-3">
                    {items.map((item) => {
                        const st = statusOf(item);
                        const menungguTingkat2 = item.status === 'pending' && item.approval_stage === 'pending_l2';
                        return (
                            <li key={item.id}>
                                <Card className="py-4">
                                    <Link
                                        href={route('presensi.izin.show', item.id)}
                                        className="block rounded-2xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1">
                                                <Badge tone="slate">{jenisLabel[item.jenis_izin] || item.jenis_izin}</Badge>
                                                <p className="mt-2 text-sm font-bold text-slate-800">
                                                    {fmtTanggal(item.tanggal_mulai)}
                                                    {item.tanggal_mulai !== item.tanggal_selesai && ` – ${fmtTanggal(item.tanggal_selesai)}`}
                                                    <span className="ml-1 font-semibold text-slate-600">· {durasiHari(item.tanggal_mulai, item.tanggal_selesai)} hari</span>
                                                </p>
                                                <p className="mt-0.5 line-clamp-2 text-sm text-slate-500">{item.alasan}</p>
                                                {menungguTingkat2 && item.approver_l1?.name && (
                                                    <p className="mt-0.5 text-xs text-slate-600">
                                                        Disetujui {item.approver_l1.name}
                                                        {item.approved_at_l1 ? ` · ${format(new Date(item.approved_at_l1), 'd MMM yyyy', { locale: id })}` : ''}
                                                    </p>
                                                )}
                                            </div>
                                            <div className="flex shrink-0 items-center gap-2">
                                                <Badge tone={st.tone} icon={st.icon}>{st.label}</Badge>
                                                <ChevronRight className="h-4 w-4 flex-shrink-0 text-slate-500" />
                                            </div>
                                        </div>
                                        {item.status === 'ditolak' && item.alasan_penolakan && (
                                            <div className="mt-3 rounded-2xl border border-rose-100 bg-rose-50 p-3">
                                                <p className="text-xs font-bold text-rose-800">Alasan Penolakan:</p>
                                                <p className="mt-0.5 text-sm text-rose-700">{item.alasan_penolakan}</p>
                                            </div>
                                        )}
                                    </Link>
                                    {item.status === 'pending' && (
                                        <div className="mt-3 border-t border-slate-100 pt-3">
                                            {confirmingId === item.id ? (
                                                <div className="space-y-3">
                                                    <div>
                                                        <p className="text-sm font-bold text-slate-800">Batalkan pengajuan ini?</p>
                                                        <p className="mt-0.5 text-xs text-slate-600">Pengajuan tidak akan diproses atasan. Riwayat tetap tersimpan.</p>
                                                    </div>
                                                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                                                        <button
                                                            type="button"
                                                            onClick={() => setConfirmingId(null)}
                                                            disabled={cancelBusy}
                                                            className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-600 transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 disabled:opacity-50"
                                                        >
                                                            Kembali
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => submitCancel(item.id)}
                                                            disabled={cancelBusy}
                                                            className="min-h-11 rounded-xl border border-rose-200 bg-rose-50 px-4 text-sm font-bold text-rose-700 transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-200 disabled:opacity-50"
                                                        >
                                                            {cancellingId === item.id ? 'Membatalkan...' : 'Ya, batalkan'}
                                                        </button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="flex items-center justify-between gap-3">
                                                    <p className="text-xs text-slate-600">Salah pilih jenis atau tanggal?</p>
                                                    <button
                                                        type="button"
                                                        onClick={() => setConfirmingId(item.id)}
                                                        disabled={cancelBusy}
                                                        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 disabled:opacity-50"
                                                    >
                                                        <Ban className="h-4 w-4" /> Batalkan
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </Card>
                            </li>
                        );
                    })}
                </ul>
            )}

            {pengajuan?.next_page_url && (
                <Link
                    href={pengajuan.next_page_url}
                    preserveScroll
                    className="mt-4 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-white py-3 text-sm font-bold text-slate-600 ring-1 ring-slate-200 transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                >
                    <ChevronDown className="h-4 w-4" /> Muat lebih banyak
                </Link>
            )}

        </MobileLayout>
    );
}
