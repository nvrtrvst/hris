import React, { useMemo, useState } from 'react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, PageHeader } from '@/Components/AdminUI';
import Modal from '@/Components/Modal';
import { Head, router, useForm } from '@inertiajs/react';
import { ChevronDown, ChevronRight, Database, Loader2, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { formatRupiah } from '@/Utils/format';
import PayrollSettingsTabs from './Partials/PayrollSettingsTabs';
import RupiahInput from '@/Components/RupiahInput';

const SOURCE_LABELS = {
    pendidikan_terakhir: 'Pendidikan terakhir',
    jenis_kelamin: 'Jenis kelamin',
    status_pernikahan: 'Status pernikahan',
    status_kepegawaian: 'Status kepegawaian',
    tmt_mengajar: 'Tanggal mulai mengajar',
};
const CONTROL_CLASS = 'input-field';

function Field({ id, label, hint, error, children }) {
    return <div>
        <label htmlFor={id} className="form-label">{label}</label>
        {React.cloneElement(children, { id, 'aria-describedby': error ? `${id}-error` : hint ? `${id}-hint` : undefined, 'aria-invalid': error ? true : undefined })}
        {error ? <p id={`${id}-error`} role="alert" className="form-error">{error}</p> : hint ? <p id={`${id}-hint`} className="form-hint">{hint}</p> : null}
    </div>;
}

function TypeForm({ type, allowedSources, onClose }) {
    const hasValues = (type?.values?.length || 0) > 0;
    const { data, setData, post, put, processing, errors } = useForm({
        kode: type?.kode || '', nama: type?.nama || '', source_field: type?.source_field || '', is_active: type?.is_active ?? true,
    });
    const submit = (event) => {
        event.preventDefault();
        const options = { preserveScroll: true, onSuccess: onClose };
        if (type) put(route('reference-types.update', type.id), options);
        else post(route('reference-types.store'), options);
    };
    return <form onSubmit={submit} className="space-y-5">
        <Field id="reference-name" label="Nama kelompok" hint="Nama yang operator kenali, misalnya Pendidikan atau Status Kepegawaian." error={errors.nama}>
            <input required maxLength={100} value={data.nama} onChange={(e) => setData('nama', e.target.value)} placeholder="Contoh: Pendidikan" className={CONTROL_CLASS} />
        </Field>
        <Field id="reference-source" label="Data pegawai yang dipakai" hint="Payroll mencari nilai pegawai dari data ini, lalu mencocokkannya dengan daftar nilai di bawah." error={errors.source_field}>
            <select required disabled={hasValues} value={data.source_field} onChange={(e) => setData('source_field', e.target.value)} className={CONTROL_CLASS}>
                <option value="">Pilih data pegawai</option>
                {allowedSources.map((field) => <option key={field} value={field}>{SOURCE_LABELS[field] || field}</option>)}
            </select>
        </Field>
        {hasValues && <p className="-mt-3 text-xs text-text-secondary">Data sumber dikunci karena kelompok sudah memiliki nilai. Hapus semua nilainya dulu jika ingin mengganti sumber.</p>}
        <details className="rounded-lg border border-border px-4 py-3">
            <summary className="cursor-pointer text-sm font-semibold text-text-primary">Pengaturan kode</summary>
            <div className="mt-4 space-y-4">
                <Field id="reference-code" label="Kode internal" hint="Dipakai sistem untuk mengenali kelompok. Gunakan huruf kecil dan garis bawah." error={errors.kode}>
                    <input required maxLength={50} pattern="[a-z0-9_-]+" value={data.kode} onChange={(e) => setData('kode', e.target.value)} placeholder="contoh: pendidikan" className={CONTROL_CLASS} />
                </Field>
                <label className="flex min-h-11 items-center justify-between gap-3 text-sm text-text-primary">
                    <span>Aktif untuk perhitungan payroll</span>
                    <input type="checkbox" checked={!!data.is_active} onChange={(e) => setData('is_active', e.target.checked)} className="h-4 w-4 rounded border-border text-primary focus:ring-primary" />
                </label>
            </div>
        </details>
        <div className="flex justify-end gap-2 border-t border-border pt-4">
            <button type="button" onClick={onClose} disabled={processing} className="btn-secondary">Batal</button>
            <button type="submit" disabled={processing} className="btn-primary inline-flex items-center gap-2">{processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{type ? 'Simpan perubahan' : 'Buat kelompok'}</button>
        </div>
    </form>;
}

function ValueForm({ type, komponens, onClose }) {
    const { data, setData, post, processing, errors } = useForm({ komponen_gaji_id: '', reference_key: '', nominal: '' });
    const submit = (event) => {
        event.preventDefault();
        post(route('payroll.reference-values.store', type.id), { preserveScroll: true, onSuccess: onClose });
    };
    return <form onSubmit={submit} className="grid gap-3 md:grid-cols-[1.2fr_1fr_1fr_auto] md:items-end">
        <Field id={`value-component-${type.id}`} label="Komponen gaji" hint="Pilih komponen berjenis Tabel Referensi." error={errors.komponen_gaji_id}>
            <select required value={data.komponen_gaji_id} onChange={(e) => setData('komponen_gaji_id', e.target.value)} className={CONTROL_CLASS}>
                <option value="">Pilih komponen</option>
                {komponens.filter((k) => k.jenis === 'lookup_reference').map((k) => <option key={k.id} value={k.id}>{k.nama}</option>)}
            </select>
        </Field>
        <Field id={`value-key-${type.id}`} label={`Nilai ${SOURCE_LABELS[type.source_field] || 'data pegawai'}`} hint="Harus sama dengan data pegawai." error={errors.reference_key}>
            <input required maxLength={100} value={data.reference_key} onChange={(e) => setData('reference_key', e.target.value)} placeholder={type.source_field === 'tmt_mengajar' ? 'Contoh: 2020-07-01' : type.source_field === 'jenis_kelamin' ? 'Contoh: perempuan' : type.source_field === 'status_pernikahan' ? 'Contoh: menikah' : type.source_field === 'status_kepegawaian' ? 'Contoh: guru_tetap_yayasan' : 'Contoh: S1'} className={CONTROL_CLASS} />
        </Field>
        <Field id={`value-nominal-${type.id}`} label="Nominal (Rp)" error={errors.nominal}>
            <RupiahInput required value={data.nominal} onChange={(value) => setData('nominal', value)} placeholder="Contoh: 500.000" className={CONTROL_CLASS} />
        </Field>
        <button type="submit" disabled={processing} className="btn-primary inline-flex min-h-11 items-center justify-center gap-2">{processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Tambah nilai</button>
    </form>;
}

export default function ReferenceTypes({ auth, types, allowedSources, komponens }) {
    const [formType, setFormType] = useState(undefined);
    const [expandedType, setExpandedType] = useState(null);
    const [pendingDelete, setPendingDelete] = useState(null);
    const [pendingDeleteValue, setPendingDeleteValue] = useState(null);
    const lookupComponents = useMemo(() => komponens.filter((component) => component.jenis === 'lookup_reference'), [komponens]);
    const totalValues = types.reduce((sum, type) => sum + (type.values?.length || 0), 0);
    return <AdminShell user={auth.user} header={<h2 className="page-title">Nilai Gaji Berdasarkan Data Pegawai</h2>}>
        <Head title="Referensi Penggajian" />
        <div className="mx-auto max-w-7xl space-y-5">
            <PageHeader eyebrow="Penggajian" title="Nilai berdasarkan data pegawai" description="Atur nominal komponen yang berbeda menurut data pegawai, seperti pendidikan atau status kepegawaian."
                actions={<Button type="button" onClick={() => setFormType(null)}><Plus className="h-4 w-4" />Buat kelompok</Button>} />
            <PayrollSettingsTabs />
            <section className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between" aria-label="Cara kerja referensi">
                <p className="max-w-3xl text-sm text-text-secondary">Payroll membaca data pegawai, mencari nilai yang sama persis di daftar ini, lalu memakai nominal yang ditetapkan. Pastikan ejaan nilainya sama dengan data pegawai.</p>
                <p className="shrink-0 text-xs font-semibold text-text-secondary">{types.length} kelompok · {totalValues} nilai · {lookupComponents.length} komponen lookup</p>
            </section>
            {types.length === 0 ? <section className="card p-10 text-center">
                <Database className="mx-auto h-7 w-7 text-text-muted" aria-hidden="true" />
                <h3 className="mt-3 text-base font-semibold text-text-primary">Belum ada kelompok nilai</h3>
                <p className="mx-auto mt-1 max-w-lg text-sm text-text-secondary">Buat kelompok untuk menghubungkan data pegawai ke nominal komponen gaji.</p>
                <Button type="button" className="mt-4" onClick={() => setFormType(null)}><Plus className="h-4 w-4" />Buat kelompok</Button>
            </section> : <div className="space-y-3">
                {types.map((type) => {
                    const expanded = expandedType === type.id;
                    const componentNames = [...new Set((type.values || []).map((value) => value.komponen_gaji?.nama).filter(Boolean))];
                    return <section key={type.id} className="card overflow-hidden">
                        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                    <h3 className="text-base font-semibold text-text-primary">{type.nama}</h3>
                                    {!type.is_active && <span className="text-xs font-medium text-text-secondary">Nonaktif</span>}
                                </div>
                                <p className="mt-1 text-sm text-text-secondary">Menggunakan: <span className="font-medium text-text-primary">{SOURCE_LABELS[type.source_field] || type.source_field}</span> · {type.values?.length || 0} nilai · {componentNames.length ? componentNames.join(', ') : 'Belum dipakai komponen'}</p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <button type="button" onClick={() => setExpandedType(expanded ? null : type.id)} aria-expanded={expanded} className="btn-secondary inline-flex min-h-11 items-center gap-2">{expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}{expanded ? 'Tutup nilai' : 'Kelola nilai'}</button>
                                <button type="button" onClick={() => setFormType(type)} aria-label={`Edit ${type.nama}`} className="btn-secondary inline-flex h-11 w-11 items-center justify-center"><Pencil className="h-4 w-4" /></button>
                                <button type="button" onClick={() => setPendingDelete(type)} aria-label={`Hapus ${type.nama}`} className="btn-danger inline-flex h-11 w-11 items-center justify-center"><Trash2 className="h-4 w-4" /></button>
                            </div>
                        </div>
                        {expanded && <div className="border-t border-border bg-surface p-4 sm:p-5">
                            {(type.values || []).length > 0 ? <div className="overflow-x-auto">
                                <table className="w-full min-w-[560px] text-left text-sm">
                                    <thead><tr className="border-b border-border text-xs text-text-secondary"><th className="px-3 py-2 font-semibold">Komponen</th><th className="px-3 py-2 font-semibold">Nilai data pegawai</th><th className="px-3 py-2 font-semibold">Nominal</th><th className="px-3 py-2 text-right font-semibold">Aksi</th></tr></thead>
                                    <tbody className="divide-y divide-border">{type.values.map((value) => <ValueRow key={value.id} value={value} sourceLabel={SOURCE_LABELS[type.source_field] || type.source_field} onDelete={() => setPendingDeleteValue(value)} />)}</tbody>
                                </table>
                            </div> : <p className="rounded-md border border-border bg-white p-4 text-sm text-text-secondary">Belum ada nilai. Tambahkan baris di bawah agar lookup bisa menghasilkan nominal.</p>}
                            <div className="mt-5 border-t border-border pt-4">
                                <h4 className="mb-3 text-sm font-semibold text-text-primary">Tambah nilai untuk kelompok {type.nama}</h4>
                                {lookupComponents.length > 0 ? <ValueForm type={type} komponens={lookupComponents} onClose={() => {}} /> : <p className="text-sm text-text-secondary">Belum ada komponen aktif berjenis Tabel Referensi. Buat komponen itu dulu di halaman Komponen Gaji.</p>}
                            </div>
                        </div>}
                    </section>;
                })}
            </div>}
        </div>
        <Modal show={formType !== undefined} maxWidth="lg" scrollable onClose={() => setFormType(undefined)}>
            <div className="flex h-full flex-col">
                <header className="flex items-start justify-between border-b border-border px-5 py-4"><div><h2 className="text-lg font-bold text-text-primary">{formType ? 'Edit kelompok nilai' : 'Buat kelompok nilai'}</h2><p className="mt-1 text-sm text-text-secondary">Pilih satu data pegawai sebagai kunci pencarian nominal.</p></div><button type="button" className="btn-secondary flex h-11 w-11 items-center justify-center" onClick={() => setFormType(undefined)} aria-label="Tutup"><X className="h-4 w-4" /></button></header>
                <div className="min-h-0 flex-1 overflow-y-auto p-5"><TypeForm type={formType || null} allowedSources={allowedSources} onClose={() => setFormType(undefined)} /></div>
            </div>
        </Modal>
        <Modal show={!!pendingDelete} maxWidth="md" onClose={() => setPendingDelete(null)}>
            <div className="p-5"><h2 className="text-lg font-bold text-text-primary">Hapus kelompok nilai?</h2><p className="mt-2 text-sm text-text-secondary">{pendingDelete?.values?.length ? `Kelompok ini punya ${pendingDelete.values.length} nilai dan tidak dapat dihapus sampai semua nilai dihapus.` : 'Kelompok kosong ini akan dihapus.'}</p><div className="mt-5 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setPendingDelete(null)}>Tutup</button>{!pendingDelete?.values?.length && <button type="button" className="btn-danger" onClick={() => router.delete(route('reference-types.destroy', pendingDelete.id), { preserveScroll: true, onFinish: () => setPendingDelete(null) })}>Hapus kelompok</button>}</div></div>
        </Modal>
        <Modal show={!!pendingDeleteValue} maxWidth="md" onClose={() => setPendingDeleteValue(null)}>
            <div className="p-5">
                <h2 className="text-lg font-bold text-text-primary">Hapus nilai ini?</h2>
                <p className="mt-2 text-sm text-text-secondary">{pendingDeleteValue?.reference_key} untuk {pendingDeleteValue?.komponen_gaji?.nama || 'komponen gaji'} akan dihapus dan tidak lagi dipakai saat payroll menghitung nilai yang cocok.</p>
                <div className="mt-5 flex justify-end gap-2">
                    <button type="button" className="btn-secondary" onClick={() => setPendingDeleteValue(null)}>Batal</button>
                    <button type="button" className="btn-danger" onClick={() => router.delete(route('payroll.reference-values.destroy', pendingDeleteValue.id), { preserveScroll: true, onFinish: () => setPendingDeleteValue(null) })}>Hapus nilai</button>
                </div>
            </div>
        </Modal>
    </AdminShell>;
}

function ValueRow({ value, sourceLabel, onDelete }) {
    const { data, setData, put, processing, errors } = useForm({ reference_key: value.reference_key, nominal: value.nominal });
    const [editing, setEditing] = useState(false);
    const submit = (event) => { event.preventDefault(); put(route('payroll.reference-values.update', value.id), { preserveScroll: true, onSuccess: () => setEditing(false) }); };
    return <tr>
        <td className="px-3 py-3 text-text-primary">{value.komponen_gaji?.nama || 'Komponen dihapus'}</td>
        <td className="px-3 py-3">
            {editing ? <div><input aria-label={sourceLabel} value={data.reference_key} onChange={(e) => setData('reference_key', e.target.value)} className="input-field h-10" />{errors.reference_key && <p role="alert" className="form-error">{errors.reference_key}</p>}</div> : <span className="font-medium">{data.reference_key}</span>}
        </td>
        <td className="px-3 py-3 tabular-nums">{editing ? <div><RupiahInput aria-label="Nominal rupiah" value={data.nominal} onChange={(amount) => setData('nominal', amount)} className="input-field h-10" />{errors.nominal && <p role="alert" className="form-error">{errors.nominal}</p>}</div> : formatRupiah(value.nominal)}</td>
        <td className="px-3 py-3 text-right"><div className="inline-flex gap-2">
            {editing ? <><button type="button" className="btn-secondary min-h-10" onClick={() => { setData({ reference_key: value.reference_key, nominal: value.nominal }); setEditing(false); }}>Batal</button><button type="button" disabled={processing} className="btn-primary inline-flex min-h-10 items-center gap-1" onClick={submit}>{processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Simpan</button></> : <button type="button" className="btn-secondary inline-flex h-10 w-10 items-center justify-center" aria-label="Ubah nilai" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" /></button>}
            <button type="button" className="btn-danger inline-flex h-10 w-10 items-center justify-center" aria-label={`Hapus nilai ${data.reference_key}`} onClick={onDelete}><Trash2 className="h-4 w-4" /></button>
        </div></td>
    </tr>;
}
