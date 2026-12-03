import React from 'react';
import { Head, useForm, Link } from '@inertiajs/react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, FormField, Input, PageHeader, Select } from '@/Components/AdminUI';
import Modal from '@/Components/Modal';
import { ArrowLeft, ArrowRight, CalendarDays, ClipboardList, FileText, Info, Loader2, Lock, Sparkles, TrendingUp, UserCheck } from 'lucide-react';

const MONTHS = [
    { val: '01', label: 'Januari' }, { val: '02', label: 'Februari' }, { val: '03', label: 'Maret' },
    { val: '04', label: 'April' }, { val: '05', label: 'Mei' }, { val: '06', label: 'Juni' },
    { val: '07', label: 'Juli' }, { val: '08', label: 'Agustus' }, { val: '09', label: 'September' },
    { val: '10', label: 'Oktober' }, { val: '11', label: 'November' }, { val: '12', label: 'Desember' },
];

const STEPS = [
    { label: 'Pilih Periode', Icon: CalendarDays, active: true },
    { label: 'Periksa Draf Gaji', Icon: ClipboardList },
    { label: 'Finalisasi', Icon: Lock },
];

const PULLS = [
    { Icon: UserCheck, title: 'Kehadiran & Izin', desc: 'Hadir, telat, sakit, izin, cuti — dipotong sesuai status.' },
    { Icon: TrendingUp, title: 'Jam Mengajar', desc: 'Total JP dari jadwal mengajar + jam lembur disetujui.' },
    { Icon: Sparkles, title: 'Komponen Otomatis', desc: 'Masa bakti, kehadiran, pendidikan dengan tarif unit, persentase & fixed.' },
];

export default function RunPayrollIndex({ auth, units = [], canPickAll = false, educationIssues = [] }) {
    const now = new Date();
    const monthInit = String(now.getMonth() + 1).padStart(2, '0');
    const { data, setData, post, processing, errors } = useForm('RunPayroll', {
        month: monthInit,
        year: now.getFullYear().toString(),
        unit_sekolah_id: units[0]?.id ?? '',
    });
    const [showConfirmation, setShowConfirmation] = React.useState(false);

    const submit = (e) => {
        e.preventDefault();
        setShowConfirmation(true);
    };

    const confirmGenerate = () => post(route('penggajian.run.init'), { onFinish: () => setShowConfirmation(false) });

    return (
        <AdminShell user={auth.user} header={<h2 className="page-title">Hitung Gaji</h2>}>
            <Head title="Hitung Gaji" />

            <div className="mx-auto w-full max-w-3xl space-y-5">
                {auth.permissions?.includes('manage_payroll') && <Link href={route('payroll-preparation.index')} className="btn-secondary inline-flex min-h-11 items-center px-4">Persiapan payroll TU / Guru (simulasi)</Link>}
                <PageHeader
                    eyebrow="Penggajian"
                    title="Hitung Gaji"
                    description="Tarik data kehadiran, jam mengajar, dan komponen gaji untuk periode terpilih."
                    actions={
                        <Link href={route('penggajian.index')} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-bold text-text-secondary transition-colors hover:border-primary/30 hover:text-primary">
                            <ArrowLeft className="h-4 w-4" /> Kembali
                        </Link>
                    }
                />

                {/* Wizard steps */}
                    <div className="flex items-center justify-center gap-2 sm:gap-3">
                        {STEPS.map((s, i) => (
                            <React.Fragment key={s.label}>
                                <div className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ${
                                    s.active ? 'bg-primary text-white shadow-card' : 'bg-white border border-border text-text-secondary'
                                }`}>
                                    <s.Icon className="h-3.5 w-3.5" />
                                    <span className="hidden sm:inline">{s.label}</span>
                                    <span className="sm:hidden">{i + 1}</span>
                                </div>
                                {i < STEPS.length - 1 && <ArrowRight className="h-4 w-4 text-border" />}
                            </React.Fragment>
                        ))}
                    </div>

                    <Card className="p-6 sm:p-8">
                        <div className="mb-8 text-center">
                            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
                                <Sparkles className="h-7 w-7 text-primary" />
                            </div>
                            <h2 className="text-2xl font-extrabold text-primary">Hitung Gaji</h2>
                            <p className="mx-auto mt-2 max-w-md text-sm text-text-secondary">
                                Sistem akan menarik data kehadiran, jam mengajar, dan menghitung komponen gaji secara otomatis.
                            </p>
                        </div>

                        <form onSubmit={submit} className="space-y-6">
                            {(errors.education_setup || errors.error) && <div role="alert" className="rounded-xl border border-danger/30 bg-danger-light p-4 text-sm text-danger">
                                <p className="font-semibold">Payroll belum dibuat</p>
                                <p className="mt-1">{errors.education_setup || errors.error}</p>
                                {errors.education_setup && educationIssues.length > 0 && <div className="mt-3">
                                    <p className="font-semibold">Pegawai yang perlu diperiksa:</p>
                                    <ul className="mt-2 max-h-72 space-y-3 overflow-y-auto">
                                        {educationIssues.map((pegawai) => <li key={pegawai.id} className="rounded-lg border border-danger/20 bg-white p-3 text-text-primary">
                                            <Link href={route('pegawai.edit', pegawai.id)} className="font-semibold text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{pegawai.nama}</Link>
                                            <p className="mt-1">{pegawai.reason}</p>
                                        </li>)}
                                    </ul>
                                    <p className="mt-2">Klik nama untuk melengkapi data pegawai, lalu kembali ke halaman ini dan coba hitung gaji lagi.</p>
                                </div>}
                            </div>}
                            <div className="flex items-start gap-2 rounded-xl border border-info/30 bg-info-light p-3 text-xs leading-relaxed text-info">
                                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                                <span>
                                    Periode <strong>{MONTHS.find((m) => m.val === data.month)?.label} {data.year}</strong> — jika draft untuk periode ini sudah ada, draft lama akan <strong>dihitung ulang dari nol</strong>.
                                </span>
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <FormField label="Pilih Bulan" error={errors.month}>
                                    <Select
                                        value={data.month}
                                        onChange={(e) => setData('month', e.target.value)}
                                    >
                                        {MONTHS.map((m) => <option key={m.val} value={m.val}>{m.label}</option>)}
                                    </Select>
                                </FormField>
                                <FormField label="Tahun" error={errors.year}>
                                    <Input
                                        type="number"
                                        min="2020"
                                        max="2100"
                                        value={data.year}
                                        onChange={(e) => setData('year', e.target.value)}
                                    />
                                </FormField>
                            </div>

                            <FormField label="Unit Sekolah" error={errors.unit_sekolah_id}>
                                <Select
                                    value={data.unit_sekolah_id}
                                    onChange={(e) => setData('unit_sekolah_id', e.target.value)}
                                >
                                    {canPickAll && <option value="">Semua Unit</option>}
                                    {units.map((u) => (
                                        <option key={u.id} value={u.id}>{u.singkatan ? `${u.singkatan} — ${u.nama}` : u.nama}</option>
                                    ))}
                                </Select>
                            </FormField>

                            <Button type="submit" size="lg" disabled={processing || (!canPickAll && units.length === 0)} className="w-full py-4 text-base">
                                {processing ? (
                                    <>
                                        <Loader2 className="h-5 w-5 animate-spin" />
                                        Menarik data & menghitung…
                                    </>
                                ) : (
                                    <>
                                        Mulai Penggajian
                                        <ArrowRight className="h-5 w-5" />
                                    </>
                                )}
                            </Button>
                        </form>
                    </Card>

                    {/* Info yang ditarik */}
                    <Card className="p-5">
                        <p className="mb-4 flex items-center gap-2 text-sm font-bold text-primary">
                            <FileText className="h-4 w-4" /> Data yang dihitung otomatis
                        </p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            {PULLS.map((p) => (
                                <div key={p.title} className="rounded-xl border border-border bg-surface/50 p-3">
                                    <p.Icon className="h-4 w-4 text-primary" />
                                    <p className="mt-1.5 text-xs font-bold text-text-primary">{p.title}</p>
                                    <p className="mt-0.5 text-[11px] leading-relaxed text-text-secondary">{p.desc}</p>
                                </div>
                            ))}
                        </div>
                    </Card>
                </div>
            <Modal show={showConfirmation} onClose={() => setShowConfirmation(false)} maxWidth="md">
                <div className="space-y-4 p-6">
                    <h2 className="text-lg font-bold text-text-primary">Hitung ulang draf payroll?</h2>
                    <p className="text-sm text-text-secondary">
                        Periode <strong>{MONTHS.find((m) => m.val === data.month)?.label} {data.year}</strong>
                        {' · '}{data.unit_sekolah_id ? units.find((u) => String(u.id) === String(data.unit_sekolah_id))?.nama : 'Semua unit'}.
                    </p>
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                        Draf yang belum difinalisasi pada cakupan ini akan dihitung ulang dan perubahan manualnya hilang. Data finalized dan paid tetap aman.
                    </div>
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="secondary" disabled={processing} onClick={() => setShowConfirmation(false)}>Batal</Button>
                        <Button type="button" disabled={processing} onClick={confirmGenerate}>
                            {processing ? 'Menghitung…' : 'Ya, hitung ulang'}
                        </Button>
                    </div>
                </div>
            </Modal>
        </AdminShell>
    );
}
