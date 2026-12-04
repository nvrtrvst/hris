import React from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, Input, PageHeader, Select } from '@/Components/AdminUI';
import Modal from '@/Components/Modal';
import { ArrowLeft, Check, ChevronDown, ChevronRight, Download, Search } from 'lucide-react';

const percent = (value) => value === null || value === undefined ? 'Belum ada data' : `${Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 })}%`;
const delayed = (row) => [
    row.lateWork?.late_minutes > 0 ? `Mulai kerja ${row.lateWork.late_minutes} menit` : null,
    row.lateLesson?.late_minutes > 0 ? `Pelajaran pertama ${row.lateLesson.late_minutes} menit` : null,
].filter(Boolean).join('; ') || '-';

function EmployeeDetails({ employee }) {
    const weeks = employee.weeks || [];
    const details = employee.details || [];
    const maxSlot = Math.max(0, ...details.flatMap((row) => row.slots || []));

    return <div className="space-y-3 bg-slate-50 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-text-primary">Rincian harian {employee.group === 'Guru' ? 'dan jam pelajaran' : 'kehadiran kantor'}</p>
            <p className="text-xs text-text-secondary">Sumber: {employee.source}</p>
        </div>
        {employee.group === 'Guru' && <div className="flex flex-wrap gap-2">
            {weeks.map((week) => <div key={week.number} className="rounded-md border border-border bg-white px-3 py-2 text-sm">
                <span className="font-semibold">Minggu {week.number}</span><span className="ml-2">{percent(week.m)}</span>
                <span className="ml-2 text-text-secondary">{week.attendedJp} dari {week.scheduledJp} JP</span>
            </div>)}
        </div>}
        <div className="overflow-auto rounded-lg border border-border bg-white">
            <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-text-secondary"><tr>
                    <th className="whitespace-nowrap p-2">Tanggal</th><th className="p-2">Datang</th><th className="p-2">Keterangan</th>
                    {employee.group === 'Guru' && <><th className="p-2">Terlambat</th>{Array.from({ length: maxSlot }, (_, index) => <th key={index} className="w-7 p-1 text-center">{index + 1}</th>)}<th className="p-2">JP</th><th className="p-2">PH</th></>}
                </tr></thead>
                <tbody>{details.map((row) => <tr key={row.date} className="border-t border-border">
                    <td className="whitespace-nowrap p-2">{row.label}</td><td className="p-2">{row.arrival || '-'}</td><td className="p-2">{row.status || '-'}</td>
                    {employee.group === 'Guru' && <><td className="whitespace-nowrap p-2">{delayed(row)}</td>{Array.from({ length: maxSlot }, (_, index) => <td key={index} className="p-1 text-center">{(row.slots || []).includes(index + 1) ? '✓' : ''}</td>)}<td className="whitespace-nowrap p-2">{row.jpAttended} / {row.jpScheduled}</td><td className="whitespace-nowrap p-2">{percent(row.ph)}</td></>}
                </tr>)}</tbody>
            </table>
        </div>
    </div>;
}

export default function AttendanceReview({ auth, units = [], unitId = '', period }) {
    const { props } = usePage();
    const [unit, setUnit] = React.useState(String(unitId || ''));
    const [month, setMonth] = React.useState(period || '');
    const [search, setSearch] = React.useState('');
    const [rows, setRows] = React.useState([]);
    const [hasLoaded, setHasLoaded] = React.useState(false);
    const [expanded, setExpanded] = React.useState({});
    const [selected, setSelected] = React.useState([]);
    const [loading, setLoading] = React.useState(false);
    const [loadError, setLoadError] = React.useState('');
    const [reason, setReason] = React.useState('');
    const [saving, setSaving] = React.useState(false);
    const [confirm, setConfirm] = React.useState(false);
    const [confirmCreate, setConfirmCreate] = React.useState(false);
    const [creating, setCreating] = React.useState(false);

    const load = async () => {
        if (!unit || !month) return;
        setLoading(true); setLoadError('');
        try {
            const url = new URL(route('penggajian.presensi-review.bulk-data'), window.location.origin);
            url.searchParams.set('unit_sekolah_id', unit); url.searchParams.set('periode_bulan', month);
            const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
            const payload = await response.json();
            if (!response.ok) throw new Error(payload.message || Object.values(payload.errors || {}).flat().join(' ') || 'Rekap presensi gagal dimuat. Coba lagi.');
            const data = payload.employees || [];
            setRows(data);
            setHasLoaded(true);
            setSelected(data.filter((row) => row.monthly !== null && (row.status !== 'disetujui' || row.changedSinceApproval)).map((row) => row.id));
            setExpanded({}); setReason('');
        } catch (error) { setLoadError(error.message || 'Rekap presensi gagal dimuat. Coba lagi.'); }
        finally { setLoading(false); }
    };

    const filtered = rows.filter((row) => row.name.toLocaleLowerCase('id').includes(search.toLocaleLowerCase('id')));
    const pending = rows.filter((row) => row.status !== 'disetujui' && row.monthly !== null).length;
    const approved = rows.filter((row) => row.status === 'disetujui' && !row.changedSinceApproval).length;
    const noData = rows.filter((row) => row.monthly === null).length;
    const selectedRows = rows.filter((row) => selected.includes(row.id));
    const needsReason = selectedRows.some((row) => row.changedSinceApproval);
    const eligibleVisible = filtered.filter((row) => row.monthly !== null && (row.status !== 'disetujui' || row.changedSinceApproval));
    const allVisibleSelected = eligibleVisible.length > 0 && eligibleVisible.every((row) => selected.includes(row.id));
    const approvedCount = rows.filter((row) => row.status === 'disetujui' && !row.changedSinceApproval).length;
    const setSelection = (id, checked) => setSelected((current) => checked ? [...new Set([...current, id])] : current.filter((value) => value !== id));
    const toggleVisible = () => setSelected((current) => allVisibleSelected
        ? current.filter((id) => !eligibleVisible.some((row) => row.id === id))
        : [...new Set([...current, ...eligibleVisible.map((row) => row.id)])]);

    const approveBatch = () => {
        setSaving(true);
        router.post(route('penggajian.presensi-review.approve-batch'), {
            unit_sekolah_id: unit, periode_bulan: month, pegawai_ids: selected, alasan_perubahan: reason,
        }, { preserveScroll: true, onFinish: () => setSaving(false), onSuccess: () => { setConfirm(false); load(); } });
    };

    const createWorksheet = () => {
        if (!approvedCount || !unit || !month) return;
        setCreating(true);
        const [year, monthValue] = month.split('-');
        router.post(route('penggajian.run.init'), { unit_sekolah_id: unit, month: monthValue, year }, { onFinish: () => setCreating(false) });
    };

    return <AdminShell user={auth.user} header={<h2 className="page-title">Periksa presensi payroll</h2>}>
        <Head title="Periksa presensi payroll" />
        <div className="mx-auto w-full max-w-[1500px] space-y-5 px-4 pb-8 sm:px-6">
            <PageHeader eyebrow="Penggajian" title="Periksa presensi sebelum hitung gaji" description="Lihat rekap satu unit sekaligus. Angka mengikuti laporan presensi yang sama, lalu setujui beberapa pegawai dalam satu langkah." actions={<Link href={route('penggajian.run')} className="btn-secondary inline-flex min-h-11 items-center gap-2 px-3"><ArrowLeft className="h-4 w-4" /> Kembali</Link>} />
            <Card className="p-4 sm:p-5">
                <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
                    <label className="text-sm font-semibold">Unit sekolah<Select className="mt-1" value={unit} onChange={(event) => { setUnit(event.target.value); setRows([]); setHasLoaded(false); setSelected([]); }}><option value="">Pilih unit</option>{units.map((item) => <option key={item.id} value={item.id}>{item.singkatan ? `${item.singkatan} - ${item.nama}` : item.nama}</option>)}</Select></label>
                    <label className="text-sm font-semibold">Bulan presensi<Input className="mt-1" type="month" value={month} onChange={(event) => { setMonth(event.target.value); setRows([]); setHasLoaded(false); setSelected([]); }} /></label>
                    <Button type="button" onClick={load} disabled={!unit || !month || loading}>{loading ? 'Mengambil rekap...' : 'Tampilkan rekap'}</Button>
                    <a className={`btn-secondary inline-flex min-h-11 items-center justify-center gap-2 px-3 ${!unit || !month ? 'pointer-events-none opacity-50' : ''}`} href={unit && month ? route('penggajian.presensi-review.download', { unit_sekolah_id: unit, periode_bulan: month }) : undefined}><Download className="h-4 w-4" /> Unduh Excel</a>
                </div>
                {!unit && <p className="mt-3 text-sm text-text-secondary">Pilih satu unit untuk melihat rekap seluruh pegawainya.</p>}
            </Card>

            {loadError && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">{loadError}</div>}
            {Object.values(props.errors || {}).flat().length > 0 && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">{Object.values(props.errors).flat().join(' ')}</div>}
            {props.flash?.message && <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">{props.flash.message}</div>}
            {loading && <p role="status" className="rounded-xl border border-border bg-white p-8 text-center text-sm">Menghitung rekap unit...</p>}
            {hasLoaded && !loading && rows.length === 0 && <p className="rounded-xl border border-border bg-white p-8 text-center text-sm text-text-secondary">Tidak ada pegawai aktif pada unit ini.</p>}

            {rows.length > 0 && <>
                <div className="grid gap-3 sm:grid-cols-3">
                    <Card className="p-4"><p className="text-sm text-text-secondary">Belum disetujui</p><p className="mt-1 text-2xl font-bold">{pending} <span className="text-sm font-normal">pegawai</span></p></Card>
                    <Card className="p-4"><p className="text-sm text-text-secondary">Sudah disetujui</p><p className="mt-1 text-2xl font-bold">{approved} <span className="text-sm font-normal">pegawai</span></p></Card>
                    <Card className="p-4"><p className="text-sm text-text-secondary">Belum ada angka kehadiran</p><p className="mt-1 text-2xl font-bold">{noData} <span className="text-sm font-normal">pegawai</span></p></Card>
                </div>
                <Card className="overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
                        <div><h3 className="font-bold">Rekap {rows.length} pegawai</h3><p className="text-sm text-text-secondary">Tandai yang akan disetujui. Buka rincian bila perlu memeriksa tanggal dan jam pelajaran.</p></div>
                        <div className="flex flex-wrap gap-2">
                            <Button type="button" variant="secondary" onClick={() => setExpanded(Object.fromEntries(filtered.map((row) => [row.id, true])))} disabled={!filtered.length}>Buka rincian</Button>
                            <Button type="button" variant="secondary" onClick={() => setExpanded({})}>Tutup rincian</Button>
                            <Button type="button" onClick={() => setConfirm(true)} disabled={!selected.length || saving}><Check className="h-4 w-4" /> Setujui {selected.length} pegawai</Button>
                        </div>
                    </div>
                    <p className="border-b border-border bg-slate-50 px-4 py-3 text-xs text-text-secondary">Guru: PH adalah persentase harian, M adalah rata-rata per minggu, dan B adalah rata-rata M selama sebulan. JP yang hadir ditampilkan terpisah; menit terlambat hanya dicatat dan tidak mengurangi PH.</p>
                    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={allVisibleSelected} onChange={toggleVisible} aria-label="Pilih semua hasil pencarian yang bisa disetujui" /> Pilih semua hasil pencarian</label>
                        <div className="relative w-full max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" /><Input className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari pegawai" aria-label="Cari pegawai" /></div>
                    </div>
                    <div className="overflow-auto">
                        <table className="w-full min-w-[900px] text-left text-sm">
                            <thead className="bg-slate-100 text-xs uppercase tracking-wide text-text-secondary"><tr><th className="p-3">Pilih</th><th className="p-3">Pegawai</th><th className="p-3">Jenis</th><th className="p-3">Persentase bulan ini</th><th className="p-3">JP hadir / jadwal</th><th className="p-3">M per minggu</th><th className="p-3">Persetujuan</th><th className="p-3">Rincian</th></tr></thead>
                            <tbody>{filtered.map((row) => {
                                const canApprove = row.monthly !== null && (row.status !== 'disetujui' || row.changedSinceApproval);
                                const weekly = Object.values(row.weekly || {}).map((value, index) => `M${index + 1} ${percent(value)}`).join(' / ') || '-';
                                const attendedJp = row.weeks?.reduce((sum, week) => sum + Number(week.attendedJp || 0), 0) || 0;
                                const scheduledJp = row.weeks?.reduce((sum, week) => sum + Number(week.scheduledJp || 0), 0) || 0;
                                return <React.Fragment key={row.id}>
                                    <tr className="border-t border-border align-top hover:bg-slate-50">
                                        <td className="p-3"><input type="checkbox" checked={selected.includes(row.id)} disabled={!canApprove} onChange={(event) => setSelection(row.id, event.target.checked)} aria-label={`Pilih ${row.name}`} /></td>
                                        <td className="p-3 font-semibold">{row.name}{row.changedSinceApproval && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">Data berubah</span>}</td>
                                        <td className="p-3">{row.group}</td><td className="p-3 font-semibold">{percent(row.monthly)}</td>
                                        <td className="p-3">{row.group === 'Guru' ? `${attendedJp} dari ${scheduledJp} JP` : 'Tidak memakai hitungan JP'}</td>
                                        <td className="max-w-xs p-3 text-xs">{weekly}</td>
                                        <td className="p-3">{row.status === 'disetujui' && !row.changedSinceApproval ? <span className="font-semibold text-emerald-800">Disetujui</span> : row.monthly === null ? <span className="font-semibold text-amber-800">Perlu cek data</span> : <span className="font-semibold text-amber-800">Menunggu</span>}</td>
                                        <td className="p-3"><button type="button" className="inline-flex min-h-9 items-center gap-1 font-semibold text-primary" aria-expanded={Boolean(expanded[row.id])} onClick={() => setExpanded((current) => ({ ...current, [row.id]: !current[row.id] }))}>{expanded[row.id] ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}{expanded[row.id] ? 'Tutup' : 'Lihat'}</button></td>
                                    </tr>
                                    {expanded[row.id] && <tr className="border-t border-border"><td colSpan="8" className="p-0"><EmployeeDetails employee={row} /></td></tr>}
                                </React.Fragment>;
                            })}</tbody>
                        </table>
                    </div>
                    {!filtered.length && <p className="p-6 text-center text-sm text-text-secondary">Pegawai tidak ditemukan.</p>}
                </Card>
                <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white/95 p-3 shadow-lg backdrop-blur">
                    <p className="text-sm"><strong>{selected.length} pegawai</strong> dipilih untuk disetujui.</p>
                    <Button type="button" onClick={() => setConfirm(true)} disabled={!selected.length || saving}><Check className="h-4 w-4" /> Setujui pilihan</Button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-4">
                    <p className="text-sm"><strong>{approvedCount} pegawai</strong> siap masuk ke worksheet gaji.</p>
                    <Button type="button" variant="secondary" onClick={() => setConfirmCreate(true)} disabled={!approvedCount || creating}>Lanjut ke worksheet</Button>
                </div>
            </>}
        </div>

        <Modal show={confirm} onClose={() => setConfirm(false)} maxWidth="md" ariaLabel="Setujui presensi terpilih">
            <section className="w-full p-5" aria-labelledby="approve-title">
                <h2 id="approve-title" className="text-lg font-bold">Setujui presensi {selected.length} pegawai?</h2>
                <p className="mt-2 text-sm text-text-secondary">Angka dihitung ulang dari laporan presensi saat disimpan. {selectedRows.filter((row) => row.status !== 'disetujui').length} pegawai baru akan disetujui.</p>
                {needsReason && <label className="mt-4 block text-sm font-semibold">Alasan perubahan presensi<Input className="mt-1" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Contoh: koreksi presensi sudah diperiksa" /></label>}
                <div className="mt-5 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setConfirm(false)} disabled={saving}>Batal</Button><Button type="button" onClick={approveBatch} disabled={saving || (needsReason && !reason.trim())}>{saving ? 'Menyimpan...' : 'Ya, setujui'}</Button></div>
            </section>
        </Modal>
        <Modal show={confirmCreate} onClose={() => setConfirmCreate(false)} maxWidth="md" ariaLabel="Konfirmasi worksheet gaji">
            <section className="w-full p-5" aria-labelledby="worksheet-title">
                <h2 id="worksheet-title" className="text-lg font-bold">Lanjut hitung gaji?</h2>
                <p className="mt-2 text-sm text-text-secondary">Worksheet akan dibuat untuk {approvedCount} pegawai yang presensinya sudah disetujui. Pegawai yang belum disetujui atau belum punya data kehadiran akan dilewati.</p>
                <div className="mt-5 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setConfirmCreate(false)} disabled={creating}>Kembali</Button><Button type="button" onClick={createWorksheet} disabled={creating}>{creating ? 'Membuat worksheet...' : 'Buat worksheet'}</Button></div>
            </section>
        </Modal>
    </AdminShell>;
}
