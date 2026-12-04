import React from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, Input, PageHeader, Select } from '@/Components/AdminUI';
import Modal from '@/Components/Modal';
import { ArrowLeft, Check, ClipboardCheck, Search } from 'lucide-react';

const formatPercent = (value) => value === null || value === undefined ? 'Belum ada data' : `${Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 })}%`;
const normalizedValues = (values) => JSON.stringify(Object.entries(values || {}).sort(([left], [right]) => left.localeCompare(right)).map(([key, value]) => [key, value === null ? null : Number(value)]));
const formatDelay = (row) => [
    row.lateWork?.late_minutes > 0 ? `Mulai kerja ${row.lateWork.late_minutes} menit` : null,
    row.lateLesson?.late_minutes > 0 ? `Pelajaran pertama ${row.lateLesson.late_minutes} menit` : null,
].filter(Boolean).join(' · ') || '—';

function EmployeeReview({ employee, unitId, period }) {
    const { props } = usePage();
    const [open, setOpen] = React.useState(false);
    const [details, setDetails] = React.useState(null);
    const [loading, setLoading] = React.useState(false);
    const [loadError, setLoadError] = React.useState('');
    const [reason, setReason] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const approved = employee.status === 'disetujui';

    React.useEffect(() => {
        if (!open || details) return undefined;
        const controller = new AbortController();
        setLoading(true);
        setLoadError('');
        const endpoint = new URL(route('penggajian.presensi-review.data', { pegawai: employee.id }), window.location.origin);
        endpoint.searchParams.set('unit_sekolah_id', employee.reviewUnitId || unitId);
        endpoint.searchParams.set('periode_bulan', period);

        fetch(endpoint, { headers: { Accept: 'application/json' }, credentials: 'same-origin', signal: controller.signal })
            .then(async (response) => {
                const payload = await response.json();
                if (!response.ok) {
                    const messages = payload.errors ? Object.values(payload.errors).flat().join(' ') : payload.message;
                    throw new Error(messages || 'Data presensi gagal dimuat. Coba lagi.');
                }
                setDetails(payload);
            })
            .catch((error) => {
                if (error.name !== 'AbortError') setLoadError(error.message || 'Data presensi gagal dimuat. Coba lagi.');
            })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });

        return () => controller.abort();
    }, [open, details, employee.id, employee.reviewUnitId, period, unitId]);

    const approve = () => {
        if (!details || details.monthly === null) return;
        setBusy(true);
        router.post(route('penggajian.presensi-review.store'), {
            unit_sekolah_id: employee.reviewUnitId || unitId,
            periode_bulan: period,
            pegawai_id: employee.id,
            alasan_perubahan: reason,
            setujui: true,
        }, { preserveScroll: true, onFinish: () => setBusy(false), onSuccess: () => { setOpen(false); setDetails(null); } });
    };

    const average = details?.monthly;
    const dataChanged = approved && details && (
        normalizedValues(details.daily) !== normalizedValues(employee.daily)
        || normalizedValues(details.weekly) !== normalizedValues(employee.weekly)
        || Number(details.monthly) !== Number(employee.monthly)
    );

    return <article className="rounded-xl border border-border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-text-primary">{employee.name}</h3>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-text-secondary">{employee.group}</span>
                    {approved ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">Disetujui{employee.approver ? ` · ${employee.approver}` : ''}</span> : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">Belum disetujui</span>}
                </div>
                <p className="mt-1 text-sm text-text-secondary">Persentase tersimpan: <strong className="text-text-primary">{formatPercent(employee.monthly)}</strong></p>
            </div>
            <Button type="button" variant="secondary" onClick={() => setOpen(true)}><Search className="h-4 w-4" /> Periksa data</Button>
        </div>
        <Modal show={open} onClose={() => setOpen(false)} maxWidth="4xl" scrollable ariaLabel={`Data presensi ${employee.name}`}>
            <div className="flex h-full min-h-0 flex-col p-4 sm:p-6">
                <div className="mb-4 flex items-center justify-between gap-3">
                    <div><h4 className="text-lg font-bold">Presensi {employee.name}</h4><p className="text-sm text-text-secondary">{period}</p></div>
                    <button type="button" className="min-h-11 px-3 font-semibold text-primary" onClick={() => setOpen(false)}>Tutup</button>
                </div>
                <p className="mb-4 rounded-lg border border-border bg-slate-50 p-3 text-sm text-text-secondary">Angka dimuat otomatis dari catatan presensi dan laporan unit. Jika ada koreksi, ubah dulu di modul Presensi, lalu muat ulang data di sini.</p>
                {loading && <p role="status" className="py-8 text-center text-sm text-text-secondary">Mengambil data presensi…</p>}
                {loadError && <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{loadError}<button type="button" className="ml-2 font-semibold underline" onClick={() => setDetails(null)}>Coba lagi</button></div>}
                {Object.values(props.errors || {}).flat().length > 0 && <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{Object.values(props.errors).flat().join(' ')}</p>}
                {!loading && details && <>
                    {dataChanged && <p role="status" className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Data berubah sejak disetujui. Periksa perubahan, tulis alasan, lalu setujui ulang.</p>}
                    <div className="mb-4 flex flex-wrap items-end justify-between gap-3 rounded-lg bg-primary/5 p-4">
                        <div><p className="text-sm text-text-secondary">Sumber data</p><p className="font-semibold text-text-primary">{details.source}</p></div>
                        <div className="text-right"><p className="text-sm text-text-secondary">Persentase bulan ini</p><p className="text-2xl font-bold text-primary">{formatPercent(average)}</p></div>
                    </div>
                    {details.group === 'Guru' && <>
                        <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {(details.weeks || []).map((week) => <div key={week.number} className="rounded-lg border border-border p-3">
                                <p className="font-semibold">Minggu {week.number}</p>
                                <p className="mt-1 text-sm text-text-secondary">Mingguan: <strong className="text-text-primary">{formatPercent(week.m)}</strong></p>
                                <p className="text-sm text-text-secondary">Mengajar: {week.attendedJp} dari {week.scheduledJp} JP</p>
                            </div>)}
                        </div>
                        <div className="max-h-[38vh] overflow-auto rounded-lg border border-border">
                            <table className="w-full min-w-[720px] text-left text-sm">
                                <thead className="sticky top-0 bg-slate-100 text-text-secondary"><tr><th className="p-2">Tanggal</th><th className="p-2">Status</th><th className="p-2">PH</th><th className="p-2">Keterlambatan</th><th className="p-2">JP mengajar</th></tr></thead>
                                <tbody>{details.details.map((row) => <tr key={row.date} className="border-t border-border"><td className="p-2">{row.label}</td><td className="p-2">{row.status}</td><td className="p-2">{formatPercent(row.ph)}</td><td className="p-2">{formatDelay(row)}</td><td className="p-2">{row.jpAttended} / {row.jpScheduled}</td></tr>)}</tbody>
                            </table>
                        </div>
                    </>}
                    {details.group === 'TU' && <div className="max-h-[45vh] overflow-auto rounded-lg border border-border">
                        <table className="w-full text-left text-sm"><thead className="sticky top-0 bg-slate-100 text-text-secondary"><tr><th className="p-2">Tanggal</th><th className="p-2">Catatan kehadiran</th></tr></thead><tbody>{details.details.map((row) => <tr key={row.date} className="border-t border-border"><td className="p-2">{row.label}</td><td className="p-2">{row.status}</td></tr>)}</tbody></table>
                    </div>}
                    {average === null && <p role="status" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Belum ada angka kehadiran untuk disetujui. Pastikan presensi dan aturan unit sudah tercatat.</p>}
                    {dataChanged && <label className="mt-4 block text-sm font-semibold">Alasan perubahan<Input className="mt-1" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Contoh: presensi dikoreksi setelah pemeriksaan" /></label>}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                        <p className="text-sm text-text-secondary">Sistem membaca ulang data saat tombol persetujuan ditekan.</p>
                        <Button type="button" disabled={busy || average === null || (dataChanged && !reason.trim())} onClick={approve}><Check className="h-4 w-4" /> {busy ? 'Menyetujui…' : approved ? 'Setujui ulang' : 'Setujui presensi'}</Button>
                    </div>
                </>}
            </div>
        </Modal>
    </article>;
}

export default function AttendanceReview({ auth, units = [], unitId = '', canPickAll = false, period, employees = [] }) {
    const { props } = usePage();
    const [unit, setUnit] = React.useState(String(unitId || ''));
    const [month, setMonth] = React.useState(period || '');
    const [search, setSearch] = React.useState('');
    const [creating, setCreating] = React.useState(false);
    const [confirmCreate, setConfirmCreate] = React.useState(false);
    const completed = employees.filter((employee) => employee.status === 'disetujui').length;
    const skippedPreview = employees.filter((employee) => employee.status !== 'disetujui').slice(0, 5).map((employee) => employee.name);
    const remainingSkipped = employees.length - completed - skippedPreview.length;
    const filtered = employees.filter((employee) => employee.name.toLocaleLowerCase('id').includes(search.toLocaleLowerCase('id')));
    const refresh = () => router.get(route('penggajian.presensi-review'), { unit, bulan: month }, { preserveState: true, preserveScroll: true });
    const createWorksheet = () => {
        if (completed === 0 || employees.length === 0) return;
        setCreating(true);
        const [year, monthValue] = month.split('-');
        router.post(route('penggajian.run.init'), { unit_sekolah_id: unit, month: monthValue, year }, { onFinish: () => setCreating(false) });
    };

    return <AdminShell user={auth.user} header={<h2 className="page-title">Periksa presensi payroll</h2>}>
        <Head title="Periksa presensi payroll" />
        <div className="mx-auto w-full max-w-6xl space-y-5">
            <PageHeader eyebrow="Penggajian" title="Periksa & setujui presensi" description="Data diambil otomatis dari catatan presensi. Periksa rincian sebelum membuat worksheet gaji." actions={<Link href={route('penggajian.run')} className="btn-secondary inline-flex min-h-11 items-center gap-2 px-3"><ArrowLeft className="h-4 w-4" /> Kembali</Link>} />
            <Card className="p-4 sm:p-5">
                <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                    <label className="text-sm font-semibold">Unit sekolah<Select className="mt-1" value={unit} onChange={(event) => setUnit(event.target.value)}>{canPickAll && <option value="">Semua unit</option>}{units.map((item) => <option key={item.id} value={item.id}>{item.singkatan ? `${item.singkatan} · ${item.nama}` : item.nama}</option>)}</Select></label>
                    <label className="text-sm font-semibold">Bulan presensi<Input className="mt-1" type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
                    <Button type="button" variant="secondary" onClick={refresh} disabled={!month}>Tampilkan</Button>
                </div>
            </Card>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-4">
                <p className="text-sm"><strong>{completed} dari {employees.length}</strong> pegawai sudah disetujui. Yang belum disetujui akan dilewati.</p>
                <Button type="button" onClick={() => setConfirmCreate(true)} disabled={creating || completed === 0 || employees.length === 0}>{creating ? 'Membuat worksheet…' : `Buat worksheet untuk ${completed} pegawai`} <ClipboardCheck className="h-4 w-4" /></Button>
            </div>
            {props.errors?.attendance_review && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><p className="font-bold">Worksheet belum dibuat</p><p className="mt-1">{props.errors.attendance_review}</p><p className="mt-1">Periksa dan setujui presensi pegawai yang masih tertunda, lalu coba buat worksheet lagi.</p></div>}
            <div className="relative max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" /><Input className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama pegawai" aria-label="Cari nama pegawai" /></div>
            <div className="space-y-2">{filtered.map((employee) => <EmployeeReview key={`${unit}:${month}:${employee.id}`} employee={employee} unitId={unit} period={month} />)}{filtered.length === 0 && <p className="rounded-xl border border-border bg-white p-6 text-center text-sm text-text-secondary">{employees.length ? 'Nama pegawai tidak ditemukan.' : 'Tidak ada pegawai aktif di unit ini.'}</p>}</div>
        </div>
        <Modal show={confirmCreate} onClose={() => setConfirmCreate(false)} maxWidth="md">
            <div className="space-y-4 p-6">
                <h2 className="text-lg font-bold text-text-primary">Buat worksheet gaji?</h2>
                <p className="text-sm text-text-secondary">Worksheet memuat {completed} pegawai yang sudah disetujui. Yang belum disetujui akan dilewati{skippedPreview.length ? `: ${skippedPreview.join(', ')}${remainingSkipped > 0 ? ` dan ${remainingSkipped} pegawai lainnya` : ''}` : ''}. Draf gaji lama yang belum final untuk periode ini dihitung ulang; perubahan manualnya hilang.</p>
                <div className="flex justify-end gap-2"><Button type="button" variant="secondary" disabled={creating} onClick={() => setConfirmCreate(false)}>Kembali</Button><Button type="button" disabled={creating} onClick={() => { setConfirmCreate(false); createWorksheet(); }}>{creating ? 'Membuat…' : 'Ya, buat worksheet'}</Button></div>
            </div>
        </Modal>
    </AdminShell>;
}
