import React, { useEffect, useState } from 'react';
import { Head, Link, router, useForm } from '@inertiajs/react';
import AdminShell from '@/Layouts/AdminShell';
import PayrollSettingsTabs from './Partials/PayrollSettingsTabs';
import PreparationWorksheet from './Partials/PreparationWorksheet';

const money = (value) => `Rp ${Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
const amountFields = [
    ['honor_rate', 'Tarif honor (Rp)'], ['transport_rate', 'Tarif transport per hari (Rp)'],
    ['position_allowance', 'Tunjangan jabatan (Rp)'], ['operational_allowance', 'Tunjangan operasional (Rp)'],
    ['education_allowance', 'Tunjangan pendidikan tambahan (Rp)'], ['homeroom_allowance', 'Tunjangan wali kelas (Rp)'],
    ['other_deduction', 'Potongan lain (Rp)'],
];
const inputClass = 'mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 focus:ring-2 focus:ring-primary';

export default function Preparation({ auth, units, employees, filters, sources, preparations, worksheet = [] }) {
    const [selection, setSelection] = useState({ unit: filters.unit, period: filters.period, pegawai: filters.pegawai || '', tahun_ajaran: filters.tahun_ajaran || '', semester: filters.semester || '1' });
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);
    const [pageError, setPageError] = useState('');
    const previous = worksheet.find((row) => row.pegawai_id === Number(filters.pegawai))?.snapshot.input;
    const defaults = { ...selection, scheme: 'tu', workload: '', attendance_percent: '', tenure_points: '', notes: '', deduction_reason: '', ...Object.fromEntries(amountFields.map(([key]) => [key, '0'])) };
    const form = useForm({ ...defaults, ...Object.fromEntries(Object.keys(defaults).filter((key) => !['unit', 'period', 'pegawai', 'tahun_ajaran', 'semester'].includes(key) && previous?.[key] !== undefined).map((key) => [key, previous[key]])) });
    useEffect(() => {
        const key = Object.keys(form.errors)[0];
        if (key) document.getElementById(`prep-${key}`)?.focus();
    }, [form.errors]);
    const choose = (event) => {
        event.preventDefault();
        setBusy(true);
        setPageError('');
        router.get(route('payroll-preparation.index'), Object.fromEntries(Object.entries(selection).filter(([, value]) => value !== '')), { onError: (errors) => setPageError(Object.values(errors).join(' ')), onFinish: () => setBusy(false) });
    };
    const field = (key, label, props = {}) => <label key={key} className="block text-sm font-semibold text-slate-800">{label}
        <input id={`prep-${key}`} className={inputClass} type="number" min="0" step="0.01" required value={form.data[key]} onChange={(e) => form.setData(key, e.target.value)} aria-invalid={Boolean(form.errors[key])} {...props} />
        {form.errors[key] && <span className="mt-1 block text-sm text-red-700">{form.errors[key]}</span>}
    </label>;
    const selectedEmployee = employees.find((employee) => employee.id === Number(filters.pegawai));
    const remove = (row) => {
        if (!window.confirm(`Hapus simulasi ${row.snapshot.employee_name}? Versi ini akan dihapus.`)) return;
        setDeleting(row.id);
        setPageError('');
        router.delete(route('payroll-preparation.destroy', row.id), { preserveScroll: true, onError: (errors) => setPageError(`Simulasi belum dihapus. ${Object.values(errors).join(' ')}`), onFinish: () => setDeleting(null) });
    };
    return <AdminShell user={auth.user} header={<h2 className="page-title">Persiapan payroll TU / Guru</h2>}>
        <Head title="Persiapan payroll TU / Guru" />
        <div className="space-y-5 text-slate-900">
            <header><h1 className="text-2xl font-bold">Persiapan payroll TU / Guru</h1><p className="mt-2 text-sm text-slate-700">Simulasi belum aktif. Hasil tidak masuk slip, pembayaran, atau payroll berjalan. Setiap penyimpanan membuat versi baru.</p></header>
            <PayrollSettingsTabs />
            {pageError && <p role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-800">{pageError}</p>}
            <PreparationWorksheet rows={worksheet} filters={filters} />
            {auth?.user && <Link className="inline-flex min-h-11 items-center text-sm font-semibold underline" href={route('penggajian.run')}>Kembali ke hitung gaji aktif</Link>}
            <form onSubmit={choose} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                    <label className="text-sm font-semibold">Unit<select className={inputClass} value={selection.unit} onChange={(e) => { const next = { ...selection, unit: e.target.value, pegawai: '' }; setSelection(next); setBusy(true); router.get(route('payroll-preparation.index'), { unit: next.unit, period: next.period }, { onFinish: () => setBusy(false) }); }} disabled={busy}>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.nama}</option>)}</select></label>
                    <label className="text-sm font-semibold">Bulan gaji<input className={inputClass} type="month" required value={selection.period} onChange={(e) => setSelection({ ...selection, period: e.target.value })} /></label>
                    <label className="text-sm font-semibold">Pegawai<select className={inputClass} value={selection.pegawai} onChange={(e) => setSelection({ ...selection, pegawai: e.target.value })}><option value="">Pilih pegawai</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.nama_lengkap}</option>)}</select></label>
                    <label className="text-sm font-semibold">Tahun ajaran<input className={inputClass} maxLength={10} placeholder="2026/2027" value={selection.tahun_ajaran} onChange={(e) => setSelection({ ...selection, tahun_ajaran: e.target.value })} /></label>
                    <label className="text-sm font-semibold">Semester<select className={inputClass} value={selection.semester} onChange={(e) => setSelection({ ...selection, semester: e.target.value })}><option value="1">1 (Ganjil)</option><option value="2">2 (Genap)</option></select></label>
                </div>
                <button className="btn-primary mt-4 min-h-11 px-4" disabled={busy}>{busy ? 'Memuat…' : 'Tampilkan sumber data'}</button>
                {employees.length === 0 && <p className="mt-3">Tidak ada pegawai aktif di unit ini.</p>}
            </form>
            {sources && <form onSubmit={(event) => { event.preventDefault(); form.post(route('payroll-preparation.store'), { preserveScroll: true }); }} className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-lg font-bold">{previous ? 'Hitung ulang' : 'Siapkan'}: {selectedEmployee?.nama_lengkap} · {filters.period}</h2>
                {previous && <p className="mt-2 text-sm">Isian berasal dari versi terakhir bulan ini. Jadwal, pendidikan, dan tanggal transport diperbarui dari sumber saat disimpan. Versi sebelumnya tetap tersedia.</p>}
                {sources.schedule_issue && <p role="alert" className="mt-3 rounded bg-red-50 p-3 text-sm text-red-800">{sources.schedule_issue}</p>}
                <p className="mt-2 text-sm">Pendidikan: {sources.education || 'Belum diisi'} · Poin: {sources.education_points ?? 'Belum diatur'} · Pengali: {sources.point_rate == null ? 'Belum diatur' : money(sources.point_rate)} (referensi unit, berlaku {sources.rate_effective_date || '—'}).</p>
                <p className="mt-2 text-sm">Transport: {sources.transport_dates.length} tanggal hadir/telat dengan jam masuk, sampai {sources.transport_cutoff}. Termasuk penugasan yang tercatat sebagai presensi dan lembur disetujui. Satu tanggal dihitung sekali.</p>
                <details className="mt-2 text-sm"><summary className="cursor-pointer py-2 font-semibold">Lihat tanggal transport dan jadwal</summary><p className="break-words py-2">{sources.transport_dates.join(', ') || 'Belum ada tanggal memenuhi syarat.'}</p><p>Beban guru: {sources.weekly_workload ?? 'Tidak tersedia'} JP/minggu. Durasi 1 JP: {sources.jp_minutes} menit.</p><ul className="mt-2 space-y-1">{sources.schedules.map((schedule) => <li key={schedule.id}>{schedule.hari}, {schedule.jam_mulai}–{schedule.jam_selesai} · {schedule.kelas_label || 'Kelas belum diisi'}</li>)}</ul><p className="mt-2">Pastikan jadwal semester ini sesuai seluruh bulan. Perubahan beban di tengah bulan belum dihitung otomatis.</p></details>
                <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    <label className="text-sm font-semibold">Skema<select className={inputClass} value={form.data.scheme} onChange={(e) => form.setData('scheme', e.target.value)}><option value="tu">TU</option><option value="guru">Guru</option></select></label>
                    {form.data.scheme === 'tu' ? field('workload', 'Beban kerja TU (manual)', { step: '0.0001', max: 1000 }) : <p className="self-center text-sm">Honor bulanan memakai beban {sources.weekly_workload || '—'} JP/minggu × tarif × persentase. Tidak dikalikan jumlah minggu.</p>}
                    {field('attendance_percent', 'Kehadiran bulanan (%) · manual', { max: 100, step: '0.0001' })}
                    {field('tenure_points', 'Poin masa bakti · manual', { max: 100, step: 1 })}
                    {amountFields.map(([key, label]) => field(key, label, { max: 999999999 }))}
                </div>
                <label className="mt-4 block text-sm font-semibold">Dasar persentase, poin masa bakti, dan tunjangan (wajib)<textarea id="prep-notes" aria-invalid={Boolean(form.errors.notes)} required minLength={10} maxLength={2000} className={inputClass} rows={3} value={form.data.notes} onChange={(e) => form.setData('notes', e.target.value)} placeholder="Sebutkan sumber rekap bulanan dan penetapan poin/tunjangan." /></label>
                <label className="mt-4 block text-sm font-semibold">Alasan potongan lain<input id="prep-deduction_reason" aria-invalid={Boolean(form.errors.deduction_reason)} className={inputClass} maxLength={500} required={Number(form.data.other_deduction) > 0} value={form.data.deduction_reason} onChange={(e) => form.setData('deduction_reason', e.target.value)} /></label>
                {Object.keys(form.errors).length > 0 && <div role="alert" className="mt-4 rounded-lg bg-red-50 p-4 text-red-800"><p className="font-semibold">Simulasi belum disimpan</p><ul className="mt-2 list-disc pl-5">{Object.entries(form.errors).map(([key, value]) => <li key={key}>{value}</li>)}</ul></div>}
                <p className="mt-4 text-sm text-slate-700">Potongan kehadiran otomatis dari payroll lama tidak digunakan. Nominal nol berarti komponen tidak dibayar. Hasil dibulatkan dua desimal per komponen.</p>
                <button disabled={form.processing || sources.education_points == null || sources.point_rate == null} className="btn-primary mt-4 min-h-11 px-4">{form.processing ? 'Menghitung…' : 'Hitung dan simpan simulasi'}</button>
                {form.recentlySuccessful && <p role="status" className="mt-3 text-sm font-semibold text-teal-800">Simulasi tersimpan. Hasil terbaru tersedia pada worksheet di atas.</p>}
                {sources.education_points == null && selectedEmployee && <Link className="ml-3 inline-flex min-h-11 items-center underline" href={route('pegawai.edit', selectedEmployee.id)}>Periksa pendidikan {selectedEmployee.nama_lengkap}</Link>}
                {(sources.education_points == null || sources.point_rate == null) && <Link className="ml-3 inline-flex min-h-11 items-center underline" href={route('education-reference.index', { unit: filters.unit })}>Lengkapi referensi pendidikan</Link>}
            </form>}
            <details className="rounded-lg border border-slate-200 p-4"><summary className="cursor-pointer py-2 font-semibold">Riwayat versi dan hapus simulasi ({preparations.total})</summary>
            <section aria-labelledby="prep-results" className="space-y-3"><h2 id="prep-results" className="text-lg font-bold">Riwayat simulasi</h2>
                {preparations.data.length === 0 && <p className="rounded-lg border border-slate-200 bg-white p-5">Belum ada simulasi pada unit dan bulan ini. Pilih pegawai untuk mulai.</p>}
                {preparations.data.map((row) => <details key={row.id} className="rounded-xl border border-slate-200 bg-white p-5"><summary className="cursor-pointer text-base font-semibold">{row.snapshot.employee_name} · {row.scheme.toUpperCase()} · {money(row.snapshot.result.net)} <span className="font-normal">· versi #{row.id} · {row.created_at.slice(0, 10)}</span></summary>
                    <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[500px] text-left text-sm"><caption className="pb-3 text-left">Simulasi, bukan slip gaji. Persentase dan masa bakti diisi manual.</caption><thead><tr><th className="p-2">Komponen</th><th className="p-2">Dasar hitung</th><th className="p-2 text-right">Nominal</th></tr></thead><tbody>{row.snapshot.result.components.map((component) => <tr className="border-t border-slate-200" key={component.name}><td className="p-2">{component.name}</td><td className="p-2">{component.formula || 'Penetapan manual'}</td><td className="p-2 text-right tabular-nums">{money(component.amount)}</td></tr>)}<tr className="border-t"><td className="p-2">Potongan lain</td><td className="p-2">{row.snapshot.input.deduction_reason || 'Tidak ada'}</td><td className="p-2 text-right">{money(row.snapshot.result.deduction)}</td></tr><tr className="border-t font-bold"><td className="p-2" colSpan={2}>Total diterima</td><td className="p-2 text-right">{money(row.snapshot.result.net)}</td></tr></tbody></table></div>
                    <p className="mt-3 text-sm">Dasar penetapan: {row.snapshot.input.notes}</p><p className="mt-2 break-words text-sm">Tanggal transport tersimpan: {row.snapshot.input.transport_dates.join(', ') || 'Tidak ada'}</p>
                    <a className="mr-3 inline-flex min-h-11 items-center font-semibold underline" href={route('payroll-preparation.export', row.id)}>Unduh Excel simulasi</a>
                    <button disabled={deleting !== null} type="button" className="mt-3 min-h-11 rounded border border-red-300 px-4 text-sm font-semibold text-red-800" onClick={() => remove(row)}>{deleting === row.id ? 'Menghapus…' : 'Hapus simulasi ini'}</button>
                </details>)}
                <nav aria-label="Halaman simulasi" className="flex flex-wrap gap-2">{preparations.links.filter((link) => link.url).map((link, index) => <Link key={index} href={link.url} aria-current={link.active ? 'page' : undefined} className="inline-flex min-h-11 items-center rounded border border-slate-300 px-4">{index === 0 && link.label.includes('Previous') ? 'Sebelumnya' : link.label.includes('Next') ? 'Berikutnya' : link.label}</Link>)}</nav>
            </section>
            </details>
        </div>
    </AdminShell>;
}
