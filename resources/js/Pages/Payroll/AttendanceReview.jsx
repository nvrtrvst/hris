import React from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, Input, PageHeader, Select } from '@/Components/AdminUI';
import Modal from '@/Components/Modal';
import { ArrowLeft, Check, ChevronDown, ClipboardCheck, Search } from 'lucide-react';

const pct = (value) => value === '' || value === null || value === undefined ? '' : String(value);
const average = (values) => {
    const numbers = values.map(Number).filter(Number.isFinite);
    return numbers.length ? (numbers.reduce((sum, value) => sum + value, 0) / numbers.length).toFixed(2).replace(/\.00$/, '') : '—';
};

function EmployeeReview({ employee, weeks, unitId, period }) {
    const { props } = usePage();
    const [daily, setDaily] = React.useState(employee.daily || {});
    const [weekly, setWeekly] = React.useState(employee.weekly || {});
    const [sourceNote, setSourceNote] = React.useState(employee.sourceNote || '');
    const [reason, setReason] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const approved = employee.status === 'disetujui';
    const monthAverage = average(Object.values(weekly).filter((value) => pct(value) !== ''));
    const save = (setujui) => {
        setBusy(true);
        router.post(route('penggajian.presensi-review.store'), {
            unit_sekolah_id: employee.reviewUnitId || unitId,
            periode_bulan: period,
            pegawai_id: employee.id,
            harian: daily,
            mingguan: weekly,
            catatan_sumber: sourceNote,
            alasan_perubahan: reason,
            setujui,
        }, { preserveScroll: true, onFinish: () => setBusy(false) });
    };

    return <article className="rounded-xl border border-border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-text-primary">{employee.name}</h3>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-text-secondary">{employee.group}</span>
                    {approved ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">Disetujui{employee.approver ? ` · ${employee.approver}` : ''}</span> : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">Belum disetujui</span>}
                </div>
                <p className="mt-1 text-sm text-text-secondary">Persentase bulanan: <strong className="text-text-primary">{monthAverage}{monthAverage !== '—' ? '%' : ''}</strong> · rata-rata minggu yang terisi</p>
            </div>
            <details className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                    Periksa rincian <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                </summary>
                <div className="fixed inset-0 z-20 overflow-y-auto bg-black/30 p-3 sm:p-8" onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.closest('details').open = false; }}>
                    <section className="mx-auto max-w-5xl rounded-2xl bg-white p-4 shadow-xl sm:p-6" aria-label={`Rincian presensi ${employee.name}`}>
                        <div className="mb-4 flex items-center justify-between gap-3"><h4 className="text-lg font-bold">Rincian presensi · {employee.name}</h4><button type="button" className="min-h-11 px-3 font-semibold text-primary" onClick={(event) => { event.currentTarget.closest('details').open = false; }}>Tutup</button></div>
                        <p className="mb-4 text-sm text-text-secondary">PH adalah persentase harian pada lembar. M adalah persentase tiap minggu pada lembar. Salin nilainya di sini; sistem tidak menebak rumus M. Persentase bulanan adalah rata-rata nilai M yang diisi.</p>
                        {approved && <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Jika worksheet gaji pegawai ini sudah dibuat, hapus draf pegawai itu dulu sebelum mengubah presensinya.</p>}
                        {Object.keys(props.errors || {}).length > 0 && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{Object.values(props.errors).join(' ')}</p>}
                        <div className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
                            {weeks.map((week) => <fieldset key={week.number} className="rounded-xl border border-border p-3">
                                <legend className="px-1 font-semibold">Minggu {week.number}</legend>
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                        {week.days.map((day) => <label key={day.date} className="text-xs text-text-secondary">{day.label} · PH %<Input className="mt-1" type="number" min="0" max="100" step="0.01" value={pct(daily[day.date])} onChange={(event) => setDaily((current) => ({ ...current, [day.date]: event.target.value }))} placeholder="—" /></label>)}
                                    </div>
                                    <label className="text-sm font-semibold text-text-primary">Minggu {week.number} · M %<Input className="mt-1" type="number" min="0" max="100" step="0.01" value={pct(weekly[week.number])} onChange={(event) => setWeekly((current) => ({ ...current, [week.number]: event.target.value }))} placeholder="Salin dari lembar" /></label>
                                </div>
                            </fieldset>)}
                        </div>
                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                            <label className="text-sm font-semibold">Rujukan lembar presensi (opsional)<Input className="mt-1" value={sourceNote} onChange={(event) => setSourceNote(event.target.value)} maxLength={500} placeholder="Contoh: lembar presensi November, ditandatangani 30 Nov" /></label>
                            {approved && <label className="text-sm font-semibold">Alasan perubahan (wajib jika mengubah data disetujui)<Input className="mt-1" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Tuliskan alasan koreksi" /></label>}
                        </div>
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                            <p className="text-sm text-text-secondary">Bulan ini: <strong className="text-text-primary">{monthAverage}{monthAverage !== '—' ? '%' : ''}</strong></p>
                            <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" disabled={busy} onClick={() => save(false)}>Simpan draf</Button><Button type="button" disabled={busy || Object.values(weekly).every((value) => pct(value) === '')} onClick={() => save(true)}><Check className="h-4 w-4" /> {approved ? 'Simpan & setujui' : 'Setujui presensi'}</Button></div>
                        </div>
                    </section>
                </div>
            </details>
        </div>
    </article>;
}

export default function AttendanceReview({ auth, units = [], unitId = '', canPickAll = false, period, weeks = [], employees = [] }) {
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
            <PageHeader eyebrow="Penggajian" title="Periksa & setujui presensi" description="Cocokkan catatan presensi dengan lembar yang sudah ditandatangani sebelum membuat worksheet gaji." actions={<Link href={route('penggajian.run')} className="btn-secondary inline-flex min-h-11 items-center gap-2 px-3"><ArrowLeft className="h-4 w-4" /> Kembali</Link>} />
            <Card className="p-4 sm:p-5">
                <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                    <label className="text-sm font-semibold">Unit sekolah<Select className="mt-1" value={unit} onChange={(event) => setUnit(event.target.value)}>{canPickAll && <option value="">Semua unit</option>}{units.map((item) => <option key={item.id} value={item.id}>{item.singkatan ? `${item.singkatan} · ${item.nama}` : item.nama}</option>)}</Select></label>
                    <label className="text-sm font-semibold">Bulan presensi<Input className="mt-1" type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
                    <Button type="button" variant="secondary" onClick={refresh} disabled={!month}>Tampilkan</Button>
                </div>
            </Card>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-4">
                <p className="text-sm"><strong>{completed} dari {employees.length}</strong> pegawai sudah disetujui. Yang belum disetujui akan dilewati. Persentase bulanan dihitung dari rata-rata nilai M yang terisi.</p>
                <Button type="button" onClick={() => setConfirmCreate(true)} disabled={creating || completed === 0 || employees.length === 0}>{creating ? 'Membuat worksheet…' : `Buat worksheet untuk ${completed} pegawai`} <ClipboardCheck className="h-4 w-4" /></Button>
            </div>
            {props.errors?.attendance_review && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><p className="font-bold">Worksheet belum dibuat</p><p className="mt-1">{props.errors.attendance_review}</p><p className="mt-1">Setujui presensi pegawai yang masih tertunda, lalu coba buat worksheet lagi.</p></div>}
            <div className="relative max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" /><Input className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama pegawai" aria-label="Cari nama pegawai" /></div>
            <div className="space-y-2">{filtered.map((employee) => <EmployeeReview key={`${unit}:${employee.id}`} employee={employee} weeks={weeks} unitId={unit} period={month} />)}{filtered.length === 0 && <p className="rounded-xl border border-border bg-white p-6 text-center text-sm text-text-secondary">{employees.length ? 'Nama pegawai tidak ditemukan.' : 'Tidak ada pegawai aktif di unit ini.'}</p>}</div>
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
