import React, { useMemo, useState } from 'react';
import { Head, router, useForm } from '@inertiajs/react';
import { CalendarDays, GraduationCap, History, Loader2, Pencil, Save, X } from 'lucide-react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, PageHeader } from '@/Components/AdminUI';
import RupiahInput from '@/Components/RupiahInput';
import PayrollSettingsTabs from './Partials/PayrollSettingsTabs';
import { formatRupiah } from '@/Utils/format';

const dateLabel = (value) => {
    if (!value) return '—';
    const [year, month, day] = String(value).slice(0, 10).split('-');
    return `${day}/${month}/${year}`;
};

export default function EducationReference({ auth, levels = [], units = [], rates = [], selectedUnitId, today, currentPeriodStart, canManagePoints = false }) {
    const unitId = String(selectedUnitId || '');
    const [loadingUnit, setLoadingUnit] = useState(false);
    const selectedUnit = units.find((unit) => String(unit.id) === unitId);
    const currentRate = rates.find((rate) => String(rate.berlaku_mulai).slice(0, 10) <= currentPeriodStart);
    const { data, setData, post, processing, errors } = useForm({
        unit_sekolah_id: unitId,
        tarif_per_poin: '',
        berlaku_mulai: currentPeriodStart,
    });
    const previewRate = currentRate ? Number(currentRate.tarif_per_poin) : null;
    const configuredLevels = useMemo(() => levels.filter((level) => level.poin !== null), [levels]);

    const chooseUnit = (event) => {
        const nextUnit = event.target.value;
        setLoadingUnit(true);
        router.get(route('education-reference.index'), { unit: nextUnit }, { preserveState: false, preserveScroll: true, replace: true, onFinish: () => setLoadingUnit(false) });
    };

    const saveRate = (event) => {
        event.preventDefault();
        if (loadingUnit || processing) return;
        post(route('education-reference.rates.store'), { preserveScroll: true, onSuccess: () => setData('tarif_per_poin', '') });
    };

    return <AdminShell user={auth.user} header={<h2 className="page-title">Referensi Pendidikan</h2>}>
        <Head title="Poin Pendidikan" />
        <div className="mx-auto max-w-6xl space-y-5">
            <PageHeader eyebrow="Penggajian" title="Poin dan tarif pendidikan" description="Atur poin tiap jenjang dan tarif per poin untuk setiap unit. Payroll memakai tarif yang berlaku pada periode gaji." />
            <PayrollSettingsTabs />

            <section className="card space-y-5 p-5" aria-labelledby="tarif-unit-heading">
                <div>
                    <h3 id="tarif-unit-heading" className="text-base font-semibold text-text-primary">Tarif per unit</h3>
                    <p className="mt-1 text-sm text-text-secondary">Tarif baru berlaku mulai tanggal yang dipilih. Payroll bulanan memakai tarif pada hari pertama periode; perubahan di tengah bulan mulai dipakai bulan berikutnya. Riwayat tarif tetap tersimpan.</p>
                </div>
                {units.length === 0 ? <p className="rounded-lg border border-border bg-surface p-4 text-sm text-text-secondary">Belum ada unit yang bisa dikelola.</p> : <>
                    <div className="max-w-md">
                        <label htmlFor="education-unit" className="form-label">Unit sekolah</label>
                        <select id="education-unit" value={unitId} disabled={loadingUnit || processing} onChange={chooseUnit} className="select-field">
                            {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.singkatan ? `${unit.singkatan} — ${unit.nama}` : unit.nama}</option>)}
                        </select>
                    </div>

                    {loadingUnit && <p role="status">Memuat tarif unit…</p>}
                    <fieldset disabled={loadingUnit || processing} className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.8fr)]">
                        <div className="rounded-lg border border-border p-4">
                            <p className="text-sm font-semibold text-text-primary">Pratinjau payroll {selectedUnit?.nama || 'unit'}</p>
                            <p className="mt-1 text-xs text-text-secondary">Tarif yang berlaku pada {dateLabel(currentPeriodStart)} (awal bulan berjalan).</p>
                            {previewRate === null ? <p className="mt-3 text-sm text-amber-800">Belum ada tarif pada awal bulan berjalan. Payroll untuk periode ini akan meminta tarif yang berlaku.</p> : <>
                                <p className="mt-1 text-sm text-text-secondary">{formatRupiah(previewRate)} per poin</p>
                                <ul className="mt-3 divide-y divide-border text-sm">
                                    {levels.map((level) => <li key={level.id} className="flex items-center justify-between gap-4 py-2">
                                        <span>{level.nama}{level.poin === null ? ' · poin belum diatur' : ` · ${level.poin} poin`}</span>
                                        <strong className="shrink-0 tabular-nums">{level.poin === null ? '—' : formatRupiah(level.poin * previewRate)}</strong>
                                    </li>)}
                                </ul>
                            </>}
                        </div>

                        <form onSubmit={saveRate} className="space-y-4 rounded-lg border border-border p-4">
                            <h4 className="text-sm font-semibold text-text-primary">Tambahkan tarif</h4>
                            <div>
                                <label htmlFor="education-rate" className="form-label">Tarif per poin (Rp)</label>
                                <RupiahInput id="education-rate" required value={data.tarif_per_poin} onChange={(value) => setData('tarif_per_poin', value)} className="input-field" aria-invalid={!!errors.tarif_per_poin} aria-describedby={errors.tarif_per_poin ? 'education-rate-error' : undefined} />
                                {errors.tarif_per_poin && <p id="education-rate-error" role="alert" className="form-error">{errors.tarif_per_poin}</p>}
                            </div>
                            <div>
                                <label htmlFor="education-rate-date" className="form-label">Berlaku mulai</label>
                                <input id="education-rate-date" type="date" required value={data.berlaku_mulai} onChange={(event) => setData('berlaku_mulai', event.target.value)} className="input-field" aria-invalid={!!errors.berlaku_mulai} aria-describedby={errors.berlaku_mulai ? 'education-rate-date-error' : undefined} />
                                {errors.berlaku_mulai && <p id="education-rate-date-error" role="alert" className="form-error">{errors.berlaku_mulai}</p>}
                            </div>
                            <Button type="submit" disabled={processing || !unitId}>
                                {processing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CalendarDays className="h-4 w-4" aria-hidden="true" />}
                                Simpan tarif unit
                            </Button>
                        </form>
                    </fieldset>

                    <div>
                        <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold text-text-primary"><History className="h-4 w-4" aria-hidden="true" />Riwayat tarif {selectedUnit?.nama}</h4>
                        {rates.length === 0 ? <p className="rounded-lg border border-dashed border-border p-4 text-sm text-text-secondary">Belum ada riwayat tarif.</p> : <div className="overflow-x-auto rounded-lg border border-border">
                            <table className="w-full min-w-[660px] text-left text-sm">
                                <thead className="bg-surface text-xs text-text-secondary"><tr><th className="px-4 py-3 font-semibold">Berlaku mulai</th><th className="px-4 py-3 text-right font-semibold">Tarif per poin</th><th className="px-4 py-3 text-right font-semibold">Disimpan</th><th className="px-4 py-3 text-right font-semibold">Aksi</th></tr></thead>
                                <tbody className="divide-y divide-border">{rates.map((rate) => <RateRow key={rate.id} rate={rate} />)}</tbody>
                            </table>
                        </div>}
                        {rates.length > 0 && <p className="mt-2 text-xs text-text-secondary">Tarif yang diubah dipakai saat draf dihitung ulang. Payroll final dan sudah dibayar tetap tersimpan.</p>}
                    </div>
                </>}
            </section>

            <section className="card overflow-hidden" aria-labelledby="education-levels-heading">
                <div className="border-b border-border p-5">
                    <h3 id="education-levels-heading" className="flex items-center gap-2 text-base font-semibold text-text-primary"><GraduationCap className="h-5 w-5" aria-hidden="true" />Poin per jenjang</h3>
                    <p className="mt-1 text-sm text-text-secondary">Poin berlaku untuk semua unit. Jenjang tanpa poin belum dihitung sebagai tunjangan. Perubahan dipakai saat draf dihitung ulang; payroll final dan sudah dibayar tetap tersimpan.{!canManagePoints && ' Poin hanya dapat diubah pengelola pusat.'}</p>
                </div>
                <div className="divide-y divide-border">
                    {levels.map((level) => <EducationLevelRow key={level.id} level={level} canEdit={canManagePoints} />)}
                </div>
                {configuredLevels.length === 0 && <p className="p-5 text-sm text-amber-800">Belum ada poin jenjang pendidikan yang ditetapkan.</p>}
            </section>
        </div>
    </AdminShell>;
}

function EducationLevelRow({ level, canEdit }) {
    const [points, setPoints] = useState(level.poin ?? '');
    const [editing, setEditing] = useState(false);
    const [processing, setProcessing] = useState(false);
    const [error, setError] = useState('');

    const save = (event) => {
        event.preventDefault();
        setProcessing(true);
        setError('');
        router.put(route('education-reference.levels.update', level.id), { poin: points === '' ? null : points }, {
            preserveScroll: true,
            onSuccess: () => setEditing(false),
            onError: (errors) => setError(errors.poin || 'Gagal menyimpan poin.'),
            onFinish: () => setProcessing(false),
        });
    };

    return <form onSubmit={save} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
            <p className="font-medium text-text-primary">{level.nama}</p>
            <p className="text-sm text-text-secondary">{level.poin === null ? 'Belum diatur' : `${level.poin} poin`}</p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
            {!canEdit ? null : editing ? <>
                <div>
                    <label className="sr-only" htmlFor={`points-${level.id}`}>Poin untuk {level.nama}</label>
                    <input id={`points-${level.id}`} type="number" min="0" max="100" step="1" value={points} onChange={(event) => setPoints(event.target.value)} className="input-field h-11 w-32" aria-describedby={error ? `points-error-${level.id}` : undefined} aria-invalid={!!error} />
                    {error && <p id={`points-error-${level.id}`} role="alert" className="form-error">{error}</p>}
                </div>
                <Button type="button" variant="secondary" onClick={() => { setPoints(level.poin ?? ''); setEditing(false); }}>Batal</Button>
                <Button type="submit" disabled={processing}>{processing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}Simpan poin</Button>
            </> : <Button type="button" variant="secondary" onClick={() => setEditing(true)}>Ubah poin</Button>}
        </div>
    </form>;
}

function RateRow({ rate }) {
    const [editing, setEditing] = useState(false);
    const { data, setData, put, processing, errors } = useForm({
        tarif_per_poin: rate.tarif_per_poin,
        berlaku_mulai: String(rate.berlaku_mulai).slice(0, 10),
    });

    const save = (event) => {
        event.preventDefault();
        put(route('education-reference.rates.update', rate.id), { preserveScroll: true, onSuccess: () => setEditing(false) });
    };

    return <tr>
        <td className="px-4 py-3">
            {editing ? <div><input type="date" value={data.berlaku_mulai} onChange={(event) => setData('berlaku_mulai', event.target.value)} className="input-field h-10" aria-label="Tanggal mulai berlaku" aria-invalid={!!errors.berlaku_mulai} />{errors.berlaku_mulai && <p role="alert" className="form-error">{errors.berlaku_mulai}</p>}</div> : dateLabel(rate.berlaku_mulai)}
        </td>
        <td className="px-4 py-3 text-right tabular-nums">
            {editing ? <div><RupiahInput value={data.tarif_per_poin} onChange={(value) => setData('tarif_per_poin', value)} className="input-field h-10 text-right" aria-label="Tarif per poin" aria-invalid={!!errors.tarif_per_poin} />{errors.tarif_per_poin && <p role="alert" className="form-error">{errors.tarif_per_poin}</p>}</div> : formatRupiah(rate.tarif_per_poin)}
        </td>
        <td className="px-4 py-3 text-right text-text-secondary">{String(rate.created_at || '').slice(0, 10) || '—'}</td>
        <td className="px-4 py-3 text-right">
            {editing ? <div className="inline-flex gap-2"><button type="button" className="btn-secondary inline-flex min-h-10 items-center gap-1" onClick={() => { setData({ tarif_per_poin: rate.tarif_per_poin, berlaku_mulai: String(rate.berlaku_mulai).slice(0, 10) }); setEditing(false); }}><X className="h-4 w-4" aria-hidden="true" />Batal</button><button type="button" disabled={processing} className="btn-primary inline-flex min-h-10 items-center gap-1" onClick={save}>{processing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}Simpan</button></div> : <button type="button" className="btn-secondary inline-flex h-10 w-10 items-center justify-center" aria-label="Ubah tarif" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" aria-hidden="true" /></button>}
        </td>
    </tr>;
}
