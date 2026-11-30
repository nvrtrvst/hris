import React, { useMemo, useState } from 'react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, Input, PageHeader } from '@/Components/AdminUI';
import { Head, useForm, router } from '@inertiajs/react';
import { CalendarClock, Loader2, Plus, Save, Trash2, TrendingUp, Info } from 'lucide-react';
import { formatRupiah } from '@/Utils/format';
import PayrollSettingsTabs from './Partials/PayrollSettingsTabs';
import RupiahInput from '@/Components/RupiahInput';

const Field = ({ id, label, required, error, hint, children }) => (
    <div>
        <label htmlFor={id} className="form-label">{label} {required && <span className="text-danger" aria-hidden="true">*</span>}</label>
        {React.cloneElement(children, { id, 'aria-describedby': error ? `${id}-error` : hint ? `${id}-hint` : undefined, 'aria-invalid': error ? true : undefined })}
        {error && <p id={`${id}-error`} role="alert" className="form-error">{error}</p>}
        {hint && !error && <p id={`${id}-hint`} className="form-hint">{hint}</p>}
    </div>
);

export default function SkalaMasaBakti({ auth, skalas }) {
    const [pendingDelete, setPendingDelete] = useState(null);
    const [editing, setEditing] = useState(null);
    const { data, setData, post, put, reset, processing, errors, clearErrors } = useForm({
        masa_kerja_tahun: '',
        nominal_gaji: '',
    });

    const submit = (e) => {
        e.preventDefault();
        const options = {
            onSuccess: () => {
                setEditing(null);
                reset();
                clearErrors();
            }
        };
        if (editing) put(route('skala-masa-bakti.update', editing.id), options);
        else post(route('skala-masa-bakti.store'), options);
    };

    const preview = useMemo(() => {
        const years = Number(data.masa_kerja_tahun);
        const salary = Number(data.nominal_gaji);
        if (!Number.isInteger(years) || years < 0 || !Number.isFinite(salary) || salary < 0) return null;
        const next = [...skalas].filter((item) => Number(item.masa_kerja_tahun) !== years).map((item) => ({ years: Number(item.masa_kerja_tahun), salary: Number(item.nominal_gaji) }));
        next.push({ years, salary });
        next.sort((a, b) => a.years - b.years);
        const index = next.findIndex((item) => item.years === years);
        return { from: years, to: next[index + 1]?.years ?? null, above: next[index - 1] || null };
    }, [data.masa_kerja_tahun, data.nominal_gaji, skalas]);

    return (
        <AdminShell
            user={auth.user}
            header={<h2 className="page-title">Pengaturan Gaji · Masa Bakti</h2>}
        >
            <Head title="Skala Gaji Masa Bakti" />

            <div className="mx-auto w-full max-w-[1400px] space-y-5">
                <PageHeader
                    eyebrow="Penggajian"
                    title="Masa bakti"
                    description="Atur nominal komponen masa bakti. Payroll memakai tingkat tahun tertinggi yang sudah dicapai pegawai."
                />
                <PayrollSettingsTabs />

                <div className="flex flex-col items-start gap-4 lg:flex-row">
                    {/* Form */}
                    <div className="min-w-0 w-full space-y-4 lg:sticky lg:top-6 lg:w-[23rem]">
                        <Card className="p-6">
                            <div className="mb-5">
                                <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-primary">
                                    <Plus className="h-4 w-4" aria-hidden="true" /> {editing ? 'Ubah tingkat masa kerja' : 'Tambah tingkat masa kerja'}
                                </h3>
                                <p className="mt-1.5 text-xs text-text-muted">
                                    Tentukan nominal untuk setiap jumlah tahun. Pegawai mendapat nominal dari tingkat tahun tertinggi yang sudah dicapai.
                                </p>
                            </div>

                            <form onSubmit={submit} className="space-y-4">
                                <Field id="skala-tahun" label="Mulai pada masa kerja" required error={errors.masa_kerja_tahun}
                                    hint="Isi angka tahun penuh. Contoh 5 berarti tingkat ini mulai berlaku saat masa kerja mencapai 5 tahun.">
                                    <Input id="skala-tahun" type="number" min="0" max="100" step="1" value={data.masa_kerja_tahun} onChange={(e) => setData('masa_kerja_tahun', e.target.value)}
                                        placeholder="Contoh: 5 tahun" />
                                </Field>
                                <Field id="skala-nominal" label="Nominal komponen per bulan" required error={errors.nominal_gaji}
                                    hint="Masukkan rupiah. Nilai ini menjadi nominal komponen Masa Bakti, bukan gaji pokok umum.">
                                    <RupiahInput id="skala-nominal" required value={data.nominal_gaji} onChange={(value) => setData('nominal_gaji', value)}
                                        placeholder="Contoh: 200.000" className="input-field" />
                                </Field>

                                {preview && <div className="rounded-lg border border-border bg-surface p-3 text-sm" aria-live="polite">
                                    <p className="font-semibold text-text-primary">Pratinjau cakupan</p>
                                    <p className="mt-1 text-text-secondary">Tingkat {preview.from} tahun berlaku sampai sebelum {preview.to ?? 'tingkat berikutnya'} tahun.{preview.above ? ` Tingkat sebelumnya mulai ${preview.above.years} tahun.` : ' Ini tingkat awal.'}</p>
                                </div>}

                                <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                                    {editing && <Button type="button" variant="secondary" onClick={() => { setEditing(null); reset(); clearErrors(); }}>Batal</Button>}
                                    <Button type="submit" disabled={processing || data.masa_kerja_tahun === '' || data.nominal_gaji === ''}>
                                        {processing ? <><Loader2 className="h-4 w-4 animate-spin" /> Menyimpan…</> : <><Save className="h-4 w-4" /> {editing ? 'Simpan perubahan' : 'Tambah tingkat'}</>}
                                    </Button>
                                </div>
                            </form>
                        </Card>
                    </div>

                    {/* Table */}
                    <div className="min-w-0 w-full lg:flex-1">
                        <Card className="overflow-hidden">
                            <div className="flex items-center justify-between border-b border-border bg-surface px-6 py-4">
                                <h3 className="text-base font-extrabold text-text-primary">Daftar Skala Masa Bakti</h3>
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-text-secondary">
                                    <TrendingUp className="h-3 w-3" /> {skalas.length} skala
                                </span>
                            </div>
                            <div className="border-b border-border bg-surface px-5 py-3 text-sm text-text-secondary sm:px-6">
                                <Info className="mr-2 inline h-4 w-4 align-[-2px] text-primary" aria-hidden="true" />
                                Contoh: masa kerja 7 tahun memakai nominal tingkat 5 tahun jika belum ada tingkat 7 tahun.
                            </div>
                            <div className="overflow-x-auto">
                <table className="w-full table-fixed divide-y divide-border">
                                    <thead className="bg-surface">
                                        <tr>
                                            <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-text-muted sm:px-6">Masa Kerja</th>
                                            <th className="px-4 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-text-muted sm:px-6">Nominal komponen</th>
                                            <th className="w-32 px-2 py-3.5 text-right text-xs font-bold uppercase tracking-wider text-text-muted sm:w-36 sm:px-6">Aksi</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border bg-white">
                                        {skalas.length > 0 ? skalas.map((s) => (
                                            <tr key={s.id} className="transition-colors hover:bg-surface">
                                                <td className="whitespace-nowrap px-4 py-4 sm:px-6">
                                                    <div className="flex items-center gap-3">
                                                        <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 sm:flex">
                                                            <CalendarClock className="h-5 w-5 text-primary" />
                                                        </span>
                                                        <p className="text-sm font-bold text-text-primary">Mulai {s.masa_kerja_tahun} tahun</p>
                                                    </div>
                                                </td>
                                                <td className="whitespace-nowrap px-4 py-4 text-sm font-semibold text-text-primary tabular-nums sm:px-6">
                                                    {formatRupiah(s.nominal_gaji)}
                                                </td>
                                                <td className="px-2 py-4 text-right sm:px-6">
                                                    <Button variant="secondary" size="sm" className="mr-2 px-2 sm:px-3" onClick={() => { setEditing(s); setData({ masa_kerja_tahun: String(s.masa_kerja_tahun), nominal_gaji: String(s.nominal_gaji) }); clearErrors(); }} aria-label={`Ubah tingkat masa kerja ${s.masa_kerja_tahun} tahun`}>
                                                        <span>Ubah</span>
                                                    </Button>
                                                    <Button
                                                        variant="danger"
                                                        size="sm"
                                                        className="px-2 sm:px-3"
                                                        onClick={() => setPendingDelete(s)}
                                                        aria-label={`Hapus tingkat masa kerja ${s.masa_kerja_tahun} tahun`}
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                        <span className="hidden sm:inline">Hapus</span>
                                                        <span className="sr-only sm:hidden">Hapus skala</span>
                                                    </Button>
                                                </td>
                                            </tr>
                                        )) : (
                                            <tr>
                                                <td colSpan="3" className="px-6 py-12 text-center">
                                                    <TrendingUp className="mx-auto h-7 w-7 text-border" />
                                                    <p className="mt-2 text-sm font-semibold text-text-primary">Belum ada skala</p>
                                                    <p className="text-xs text-text-muted">Tambahkan tingkat awal, misalnya 0 tahun, lalu buat tingkat baru saat nominal berubah.</p>
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </Card>
                    </div>
                </div>
            </div>
            {pendingDelete && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPendingDelete(null); }}>
                <section role="alertdialog" aria-modal="true" aria-labelledby="hapus-skala-title" className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
                    <h3 id="hapus-skala-title" className="text-base font-bold text-text-primary">Hapus tingkat {pendingDelete.masa_kerja_tahun} tahun?</h3>
                    <p className="mt-2 text-sm text-text-secondary">Pegawai pada tingkat ini akan memakai tingkat lebih rendah berikutnya saat payroll dihitung ulang.</p>
                    <div className="mt-5 flex justify-end gap-2">
                        <Button type="button" variant="secondary" onClick={() => setPendingDelete(null)}>Batal</Button>
                        <Button type="button" variant="danger" onClick={() => router.delete(route('skala-masa-bakti.destroy', pendingDelete.id), { preserveScroll: true, onFinish: () => setPendingDelete(null) })}>Hapus tingkat</Button>
                    </div>
                </section>
            </div>}
        </AdminShell>
    );
}
