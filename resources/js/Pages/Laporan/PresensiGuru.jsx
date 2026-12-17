import { useMemo, useState } from 'react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, Input, Label, PageHeader, Select } from '@/Components/AdminUI';
import Modal from '@/Components/Modal';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { Download, Loader2, Search, X } from 'lucide-react';

const fieldId = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const Field = ({ label, children }) => (
    <div>
        <Label htmlFor={fieldId(label)}>{label}</Label>
        {children}
    </div>
);

const Cell = ({ children, className = '' }) => (
    <td className={`px-2 py-1.5 text-center text-xs text-text-secondary ${className}`}>{children}</td>
);

const tugasLabel = (row) => {
    if (!row.tugas) return '-';

    return `TUGAS${row.tugas_tersampaikan ? '' : '!'}`;
};

const latenessText = (row) => {
    const details = [];
    if (row.terlambat_mulai_kerja?.late_minutes > 0) details.push(`Mulai kerja ${row.terlambat_mulai_kerja.late_minutes} mnt`);
    if (row.terlambat_pelajaran_pertama?.late_minutes > 0) details.push(`Pelajaran pertama ${row.terlambat_pelajaran_pertama.late_minutes} mnt`);
    return details;
};

const latenessTitle = (row) => ['terlambat_mulai_kerja', 'terlambat_pelajaran_pertama']
    .map((key) => {
        const value = row[key];
        if (!value || value.late_minutes <= 0) return null;
        const label = key === 'terlambat_mulai_kerja' ? 'Mulai kerja' : 'Pelajaran pertama';
        return `${label}: datang ${value.arrival}, mulai ${value.expected_start}, toleransi ${value.tolerance_minutes} menit, lewat ${value.late_minutes} menit.`;
    })
    .filter(Boolean)
    .join(' ');

export default function PresensiGuru({ auth, units = [], gurus = [], years = [], defaults = {} }) {
    const [unitId, setUnitId] = useState(String(defaults.unit_sekolah_id || ''));
    const [pegawaiId, setPegawaiId] = useState(String(defaults.pegawai_id || ''));
    const [periode, setPeriode] = useState(defaults.periode || new Date().toISOString().slice(0, 7));
    const [tahunAjaran, setTahunAjaran] = useState(defaults.tahun_ajaran || '');
    const [semester, setSemester] = useState(String(defaults.semester || 1));
    const [preview, setPreview] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [tugasRow, setTugasRow] = useState(null);
    const [tugasForm, setTugasForm] = useState({ ada_amanat: false, tersampaikan: false, catatan: '' });
    const [tugasError, setTugasError] = useState('');
    const [tugasSending, setTugasSending] = useState(false);
    const canManageTugas = auth.permissions?.includes('manage_tugas_piket');

    const guruOptions = useMemo(
        () => gurus.filter((guru) => !unitId || guru.unit_ids.includes(Number(unitId))),
        [gurus, unitId],
    );

    const params = () => ({
        unit_sekolah_id: unitId,
        pegawai_id: pegawaiId,
        periode,
        tahun_ajaran: tahunAjaran,
        semester,
    });

    const pilihUnit = (value) => {
        setUnitId(value);
        const first = gurus.find((guru) => guru.unit_ids.includes(Number(value)));
        setPegawaiId(first ? String(first.id) : '');
        setPreview(null);
    };

    const handlePreview = async () => {
        setLoading(true);
        setError('');
        try {
            const res = await axios.get(route('laporan.presensi-guru.preview'), { params: params() });
            setPreview(res.data);
        } catch (e) {
            setError(e?.response?.data?.message || 'Gagal memuat pratinjau. Periksa unit, guru, dan periode.');
        }
        setLoading(false);
    };

    const handleDownload = () => {
        const query = new URLSearchParams(params()).toString();
        window.location.href = `${route('laporan.presensi-guru.pdf')}?${query}`;
    };

    const openTugas = (row) => {
        setTugasError('');
        setTugasForm({
            ada_amanat: Boolean(row.tugas),
            tersampaikan: Boolean(row.tugas_tersampaikan),
            catatan: '',
        });
        setTugasRow(row);
    };

    const simpanTugas = (event) => {
        event.preventDefault();
        if (!tugasRow) return;

        setTugasSending(true);
        setTugasError('');
        router.post(route('laporan.presensi-guru.tugas'), {
            unit_sekolah_id: unitId,
            pegawai_id: preview.pegawai.id,
            tanggal: tugasRow.tanggal_iso,
            ...tugasForm,
        }, {
            preserveScroll: true,
            preserveState: true,
            onSuccess: () => {
                setTugasRow(null);
                handlePreview();
            },
            onError: (errors) => setTugasError(Object.values(errors || {}).flat()[0] || 'Gagal menyimpan tugas.'),
            onFinish: () => setTugasSending(false),
        });
    };

    return (
        <AdminShell user={auth.user} header={<h2 className="page-title">Laporan Presensi Pegawai</h2>}>
            <Head title="Laporan Presensi Pegawai" />
            <div className="mx-auto w-full max-w-7xl space-y-5">
                <PageHeader
                    eyebrow="Laporan"
                    title="Presensi Pegawai Bulanan"
                    description="Laporan per pegawai dengan JP aktual, persentase kehadiran harian, mingguan, dan bulanan."
                />

                    <Card className="p-5">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                            <Field label="Unit Sekolah">
                                <Select id={fieldId('Unit Sekolah')} value={unitId} onChange={(e) => pilihUnit(e.target.value)}>
                                    <option value="">Pilih unit</option>
                                    {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.nama}</option>)}
                                </Select>
                            </Field>

                            <Field label="Pegawai">
                                <Select id={fieldId('Pegawai')} value={pegawaiId} onChange={(e) => { setPegawaiId(e.target.value); setPreview(null); }}>
                                    <option value="">Pilih pegawai</option>
                                    {guruOptions.map((guru) => <option key={guru.id} value={guru.id}>{guru.nama}</option>)}
                                </Select>
                            </Field>

                            <Field label="Bulan">
                                <Input id={fieldId('Bulan')} type="month" value={periode} onChange={(e) => { setPeriode(e.target.value); setPreview(null); }} />
                            </Field>

                            <Field label="Tahun Pelajaran">
                                <Select value={tahunAjaran} onChange={(e) => { setTahunAjaran(e.target.value); setPreview(null); }}>
                                    {years.length === 0 && <option value={tahunAjaran}>{tahunAjaran}</option>}
                                    {years.map((year) => <option key={year} value={year}>{year}</option>)}
                                </Select>
                            </Field>

                            <Field label="Semester">
                                <Select value={semester} onChange={(e) => { setSemester(e.target.value); setPreview(null); }}>
                                    <option value="1">1</option>
                                    <option value="2">2</option>
                                </Select>
                            </Field>
                        </div>

                        {error && (
                            <div role="alert" className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-danger/30 bg-danger-light px-4 py-3 text-sm font-semibold text-danger">
                                <span>{error}</span>
                                <button type="button" aria-label="Tutup pesan" onClick={() => setError('')} className="shrink-0 rounded-md p-1 hover:bg-danger/10">
                                    <X className="h-4 w-4" />
                                </button>
                            </div>
                        )}

                        <div className="mt-5 flex flex-col gap-3 border-t border-border pt-5 sm:flex-row">
                            <Button onClick={handlePreview} disabled={loading || !unitId || !pegawaiId}>
                                {loading ? <><Loader2 className="h-4 w-4 animate-spin" /> Memuat...</> : <><Search className="h-4 w-4" /> Tampilkan Pratinjau</>}
                            </Button>
                            <Button variant="secondary" onClick={handleDownload} disabled={!unitId || !pegawaiId}>
                                <Download className="h-4 w-4" /> Unduh PDF
                            </Button>
                        </div>
                    </Card>

                    {loading && (
                        <Card role="status" className="flex items-center justify-center gap-3 p-12">
                            <Loader2 className="h-6 w-6 animate-spin text-primary" />
                            <span className="text-sm font-semibold text-text-secondary">Memuat...</span>
                        </Card>
                    )}

                    {!loading && preview && (
                        <div className="space-y-4">
                            <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                                <div>
                                    <p className="text-sm font-extrabold text-text-primary">{preview.pegawai.nama}</p>
                                    <p className="text-xs text-text-muted">
                                        {preview.periode_label} · {preview.tahun_ajaran} · Semester {preview.semester}
                                    </p>
                                </div>
                                <div className="flex flex-wrap gap-x-3 gap-y-2 text-xs font-bold text-text-secondary">
                                    <span>JP aktual: {preview.summary.actual_jp}</span>
                                    <span>JP terjadwal: {preview.summary.scheduled_jp}</span>
                                    <span>Persentase bulanan: {preview.summary.b !== null ? `${preview.summary.b}%` : '-'}</span>
                                    {preview.summary.kuota_target > 0 && (
                                        <span>Target kehadiran: {preview.summary.kuota_terpenuhi}/{preview.summary.kuota_target} hari</span>
                                    )}
                                    {preview.summary.alpa_kuota > 0 && <span className="text-danger">ALPA karena target mingguan: {preview.summary.alpa_kuota} hari</span>}
                                </div>
                            </Card>

                            {preview.rows.some((row) => row.tugas) && preview.aturan && !preview.aturan.sakit_wajib_tugas && (
                                <div role="status" className="rounded-xl border border-warning/30 bg-warning-light px-4 py-3 text-sm text-warning">
                                    Aturan unit OFF — TUGAS tidak menaikkan PH. Aktifkan “Sakit wajib tugas untuk 100%” di Unit Sekolah.
                                </div>
                            )}

                            {preview.weeks.map((week) => (
                                <Card key={week.label} className="overflow-hidden">
                                    <div className="border-b border-border bg-surface px-4 py-3">
                                        <h3 className="text-sm font-extrabold text-primary">{week.label}</h3>
                                        <p className="mt-0.5 text-xs text-text-muted">
                                            {week.actual_jp} / {week.scheduled_jp} JP · Persentase mingguan: {week.m ?? '-'}%
                                            {week.target > 0 && ` · Target kehadiran ${week.terpenuhi}/${week.target} hari${week.kurang > 0 ? ` · kurang ${week.kurang}${week.final ? '' : ' (sementara)'}` : ''}`}
                                            {week.alpa_kuota > 0 && ` · ALPA karena target mingguan ${week.alpa_kuota} hari`}
                                        </p>
                                    </div>
                                    <div className="overflow-x-auto">
                                        <table className="min-w-full divide-y divide-border text-xs">
                                            <thead className="bg-surface">
                                                <tr>
                                                    <th className="px-2 py-2 text-center font-bold text-text-muted">No</th>
                                                    <th className="px-2 py-2 text-left font-bold text-text-muted">Tanggal</th>
                                                    <th className="px-2 py-2 text-left font-bold text-text-muted">Hari</th>
                                                    <th className="px-2 py-2 text-center font-bold text-text-muted">Datang</th>
                                                    <th className="px-2 py-2 text-center font-bold text-text-muted">Terlambat</th>
                                                    {Array.from({ length: preview.slot_count }, (_, index) => (
                                                        <th key={index} className="px-1.5 py-2 text-center font-bold text-text-muted">{index + 1}</th>
                                                    ))}
                                                    <th className="px-2 py-2 text-center font-bold text-text-muted">JP</th>
                                                    <th className="px-1.5 py-2 text-center font-bold text-text-muted">S</th>
                                                    <th className="px-1.5 py-2 text-center font-bold text-text-muted">I</th>
                                                    <th className="px-1.5 py-2 text-center font-bold text-text-muted">TK</th>
                                                    <th className="px-1.5 py-2 text-center font-bold text-text-muted">Tugas Piket</th>
                                                    <th className="px-1.5 py-2 text-center font-bold text-text-muted">TL</th>
                                                    <th className="px-2 py-2 text-center font-bold text-text-muted">Pulang</th>
                                                    <th className="px-2 py-2 text-center font-bold text-text-muted">PH</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-border">
                                                {week.rows.map((row, index) => (
                                                    <tr key={row.tanggal_iso} className={row.tanggal_iso === undefined ? '' : ''}>
                                                        <Cell>{index + 1}</Cell>
                                                        <Cell className="text-left font-medium">{row.tanggal}</Cell>
                                                        <Cell className="text-left">{row.hari}</Cell>
                                                        <Cell>{row.jam_datang || '-'}</Cell>
                                                        <Cell title={latenessTitle(row)} className={latenessText(row).length ? 'font-semibold text-amber-800' : ''}>{latenessText(row).join(' · ') || '—'}</Cell>
                                                        {Array.from({ length: preview.slot_count }, (_, slot) => (
                                                            <Cell key={slot} className="font-bold text-emerald-700">{row.slots[slot + 1] ? '✓' : ''}</Cell>
                                                        ))}
                                                        <Cell>{row.jumlah_jp}</Cell>
                                                        <Cell>{row.s ? '✓' : ''}</Cell>
                                                        <Cell>{row.i ? '✓' : ''}</Cell>
                                                        <Cell>{row.tk ? '✓' : ''}</Cell>
                                                        <Cell>
                                                            <div className="flex flex-col items-center gap-1">
                                                                <span title={`Sumber: ${row.tugas_sumber === 'operator' ? 'Override operator' : 'Piket'}`}>
                                                                    {tugasLabel(row)}
                                                                </span>
                                                                {canManageTugas && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => openTugas(row)}
                                                                        className="text-[10px] font-bold text-primary underline underline-offset-2"
                                                                    >
                                                                        Atur
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </Cell>
                                                        <Cell>{row.tugas_luar ? 'TL' : ''}</Cell>
                                                        <Cell>{row.jam_pulang || '-'}</Cell>
                                                        <Cell>{row.ph !== null ? `${row.ph}%` : '-'}</Cell>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </Card>
                            ))}

                            <p className="text-xs text-text-muted">
                                Nomor JP dimulai lagi dari 1 setiap hari. Ceklis mengisi semua JP dalam jadwal yang tercatat; terlambat ditampilkan terpisah dan tidak mengurangi JP. PH = persentase kehadiran harian berbobot unit; M = mingguan; B = bulanan.
                                TUGAS = amanat dari Piket Kelas Kosong; TUGAS! = belum tersampaikan. Sumber TUGAS terlihat saat kursor diarahkan ke sel. TL = penugasan resmi.
                            </p>
                        </div>
                    )}
            </div>

            <Modal show={tugasRow !== null} onClose={() => !tugasSending && setTugasRow(null)} maxWidth="md" closeable={!tugasSending}>
                <form onSubmit={simpanTugas} className="space-y-4 p-5">
                    <div>
                        <h3 className="text-base font-bold text-text-primary">Atur Tugas Piket</h3>
                        <p className="mt-0.5 text-sm text-text-secondary">
                            {preview?.pegawai?.nama} · {tugasRow?.tanggal}
                        </p>
                    </div>

                    <label className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                        <input
                            type="checkbox"
                            checked={tugasForm.ada_amanat}
                            onChange={(e) => setTugasForm({ ...tugasForm, ada_amanat: e.target.checked, tersampaikan: e.target.checked ? tugasForm.tersampaikan : false })}
                            className="h-4 w-4 accent-[#0F3D3E]"
                        />
                        Piket memberikan tugas / amanat
                    </label>

                    <label className={`flex items-center gap-2 text-sm font-semibold ${tugasForm.ada_amanat ? 'text-text-primary' : 'text-text-muted'}`}>
                        <input
                            type="checkbox"
                            disabled={!tugasForm.ada_amanat}
                            checked={tugasForm.tersampaikan}
                            onChange={(e) => setTugasForm({ ...tugasForm, tersampaikan: e.target.checked })}
                            className="h-4 w-4 accent-[#0F3D3E]"
                        />
                        Tugas sudah tersampaikan ke kelas
                    </label>

                    <div>
                        <Label htmlFor="tugas-catatan">Catatan</Label>
                        <textarea
                            id="tugas-catatan"
                            value={tugasForm.catatan}
                            onChange={(e) => setTugasForm({ ...tugasForm, catatan: e.target.value })}
                            className="mt-1 min-h-20 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary shadow-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/10"
                            maxLength={500}
                            placeholder="Contoh: guru lupa mencatat, kelas diberi tugas halaman 12"
                        />
                    </div>

                    {tugasError && <p className="text-[10px] font-semibold text-rose-600">{tugasError}</p>}

                    <div className="flex justify-end gap-2 border-t border-border pt-4">
                        <Button variant="secondary" disabled={tugasSending} onClick={() => setTugasRow(null)}>
                            Batal
                        </Button>
                        <Button type="submit" disabled={tugasSending}>
                            {tugasSending ? 'Menyimpan...' : 'Simpan'}
                        </Button>
                    </div>
                </form>
            </Modal>
        </AdminShell>
    );
}
