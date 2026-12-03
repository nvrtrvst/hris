import React, { useEffect, useRef, useState } from 'react';
import { Dialog, DialogPanel, DialogTitle, Description } from '@headlessui/react';
import { X } from 'lucide-react';
import RupiahInput from '@/Components/RupiahInput';
const inputClass = 'input-field';
const selectClass = 'select-field';
const CONTROL_TAGS = ['input', 'select', 'textarea'];
const CAKUPAN_PEGAWAI = {
    '': 'Semua pegawai',
    tetap: 'Pegawai tetap (guru dan non-guru)',
    honorer: 'Pegawai non-tetap (guru dan non-guru)',
    guru: 'Semua guru (tetap dan non-tetap)',
    non_guru: 'Semua non-guru (tetap dan non-tetap)',
};

// Field mengasosiasikan label ke kontrol pertama di dalamnya (htmlFor + aria-describedby)
// supaya pesan error dan hint terbaca pembaca layar.
const Field = ({ id, label, required, error, hint, children, className = '' }) => {
    const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
    let attached = false;
    const content = React.Children.map(children, (child) => {
        if (attached || !React.isValidElement(child) || (!CONTROL_TAGS.includes(child.type) && child.type !== RupiahInput)) return child;
        attached = true;

        return React.cloneElement(child, {
            id,
            'aria-describedby': describedBy,
            'aria-invalid': error ? true : undefined,
        });
    });

    return (
        <div className={className}>
            <label htmlFor={attached ? id : undefined} className="form-label text-sm">
                {label} {required && <span className="text-danger" aria-hidden="true">*</span>}
            </label>
            {content}
            {error && <p id={`${id}-error`} role="alert" className="form-error">{error}</p>}
            {hint && !error && <p id={`${id}-hint`} className="form-hint">{hint}</p>}
        </div>
    );
};

const JENIS_META = {
    fixed: { label: 'Fixed', desc: 'Nominal pasti per bulan' },
    persentase: { label: 'Persentase', desc: 'Persentase dikalikan dasar yang dipilih' },
    dinamis_kehadiran: { label: 'Dinamis Kehadiran', desc: 'Berubah sesuai absensi' },
    dinamis_jam_mengajar: { label: 'Honor Jam Mengajar', desc: 'Dihitung dari JTM' },
    dinamis_masa_bakti: { label: 'Masa Bakti', desc: 'Otomatis dari skala' },
    dinamis_pendidikan: { label: 'Poin Pendidikan', desc: 'Poin jenjang × tarif per poin unit, sesuai tanggal berlaku' },
    dinamis_lembur: { label: 'Lembur', desc: 'Dihitung dari jam lembur' },
    dinamis_jabatan: { label: 'Tunjangan Jabatan', desc: 'Jumlah nominal semua jabatan pegawai' },
    dinamis_pengawasan: { label: 'Honor Pengawas UAS', desc: 'Rate x sesi pengawas yang dihadiri' },
};


export default function KomponenFormPanel({ open, onClose, isEditing, data, setData, errors, processing, submit, units, jabatans, komponens, cakupanStatus, jumlahPegawaiPerUnit, editId }) {
    const initial = useRef(JSON.stringify(data));
    const formRef = useRef(null);
    const [confirmDiscard, setConfirmDiscard] = useState(false);
    const [advanced, setAdvanced] = useState(false);
    const employeeCount = Number(jumlahPegawaiPerUnit?.[data.unit_sekolah_id] || 0);
    const comparable = (komponens || []).filter((component) => component.is_active && Number(component.id) !== Number(editId)
        && component.tipe === data.tipe && component.jenis === data.jenis
        && (!component.unit_sekolah_id || !data.unit_sekolah_id || Number(component.unit_sekolah_id) === Number(data.unit_sekolah_id))
        && (!component.applies_to_status_kepegawaian || !data.applies_to_status_kepegawaian
            || component.applies_to_status_kepegawaian === data.applies_to_status_kepegawaian));
    const amountText = data.nilai_default ? (data.jenis === 'persentase' ? `${data.nilai_default}%` : `Rp ${Number(data.nilai_default).toLocaleString('id-ID')}`) : 'nominal belum diisi';
    const summary = `${data.tipe === 'pendapatan' ? 'Pendapatan' : 'Potongan'} ${amountText}${data.jenis === 'dinamis_jam_mengajar' ? ' per JP' : data.jenis === 'persentase' ? ` dari ${({gaji_pokok:'gaji pokok',taxable:'pendapatan kena pajak',total_pendapatan:'total pendapatan'})[data.persentase_base] || 'dasar terpilih'}` : data.jenis === 'fixed' ? ' per bulan' : ''}`;
    useEffect(() => {
        if (open) {
            initial.current = JSON.stringify(data);
            setConfirmDiscard(false);
            setAdvanced(false);
        }
    }, [open]);
    useEffect(() => {
        if (!Object.keys(errors).length) return;
        if (['kode', 'urutan', 'is_taxable', 'tampil_di_matrix'].some((key) => errors[key])) setAdvanced(true);
        requestAnimationFrame(() => formRef.current?.querySelector('[aria-invalid="true"]')?.focus());
    }, [errors]);
    const close = () => {
        if (processing) return;
        if (JSON.stringify(data) !== initial.current) setConfirmDiscard(true);
        else onClose();
    };
    return (
        <Dialog open={open} onClose={close} className="relative z-[100]">
            <div className="fixed inset-0 bg-slate-950/50" aria-hidden="true" />
            <div className="fixed inset-0 flex justify-end">
                <DialogPanel className="flex h-[100dvh] w-full max-w-2xl flex-col bg-white shadow-xl">
                    <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
                        <div>
                            <DialogTitle className="text-lg font-bold text-text-primary">{isEditing ? 'Edit komponen gaji' : 'Tambah komponen gaji'}</DialogTitle>
                            <Description className="mt-1 text-sm text-text-secondary">Tentukan cara hitung dan pegawai yang menerima komponen ini.</Description>
                        </div>
                        <button type="button" onClick={close} disabled={processing} className="btn-secondary flex h-11 w-11 shrink-0 items-center justify-center" aria-label="Tutup form"><X className="h-5 w-5" /></button>
                    </header>
                    <form ref={formRef} onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
                        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
                            {Object.keys(errors).length > 0 && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">Periksa isian sebelum menyimpan.<ul className="mt-2 list-disc pl-5">{Object.entries(errors).map(([key, error]) => <li key={key}>{error}</li>)}</ul></div>}
                            <div className="rounded-lg border border-border bg-surface p-4" aria-live="polite">
                                <p className="text-xs font-semibold text-text-secondary">Ringkasan aturan</p>
                                <p className="mt-1 text-sm font-semibold text-text-primary">{summary}</p>
                                <p className="mt-1 text-xs text-text-secondary">{data.applies_to_status_kepegawaian ? (CAKUPAN_PEGAWAI[data.applies_to_status_kepegawaian] || data.applies_to_status_kepegawaian) : 'Semua pegawai'} · {units.find((unit) => String(unit.id) === String(data.unit_sekolah_id))?.nama || 'Semua unit'}</p>
                            </div>
<section className="space-y-4 border-b border-border pb-6" aria-labelledby="komponen-identitas"><h3 id="komponen-identitas" className="font-semibold text-text-primary">Identitas komponen</h3><Field id="komponen-nama" label="Nama Komponen" required error={errors.nama}>
                                        <input type="text" required autoFocus maxLength={255} value={data.nama} onChange={(e) => setData('nama', e.target.value)}
                                            placeholder="Contoh: Gaji Pokok / PPh21" className={inputClass} />
                                    </Field><Field id="komponen-tipe" label="Tipe" required error={errors.tipe}>
                                        <select value={data.tipe} onChange={(e) => setData('tipe', e.target.value)} className={selectClass}>
                                            <option value="pendapatan">Pendapatan (+), menambah gaji</option>
                                            <option value="potongan">Potongan (-), mengurangi gaji</option>
                                        </select>
                                    </Field></section>
<section className="space-y-4 border-b border-border pb-6" aria-labelledby="komponen-perhitungan"><h3 id="komponen-perhitungan" className="font-semibold text-text-primary">Cara perhitungan</h3><Field id="komponen-jenis" label="Jenis Perhitungan" required error={errors.jenis}>
                                        <select value={data.jenis} onChange={(e) => setData('jenis', e.target.value)} className={selectClass}>
                                            {!JENIS_META[data.jenis] && <option value={data.jenis}>{({lookup_reference: 'Tabel referensi', dinamis_piket: 'Honor piket', dinamis_ekskul: 'Honor ekstrakurikuler'})[data.jenis] || data.jenis}</option>}
                                            <option value="fixed">Fixed (Nominal Pasti)</option>
                                            <option value="persentase">Persentase</option>
                                            <option value="dinamis_kehadiran">Dinamis Kehadiran (Uang Makan / Telat)</option>
                                            <option value="dinamis_jam_mengajar">Dinamis Jam Mengajar (Honor JTM)</option>
                                            <option value="dinamis_masa_bakti">Dinamis Masa Bakti (Otomatis dari Skala)</option>
                                            <option value="dinamis_pendidikan">Poin Pendidikan (Tarif per Unit)</option>
                                            <option value="dinamis_lembur">Dinamis Lembur (Dihitung dari Jam Lembur)</option>
                                            <option value="dinamis_jabatan">Dinamis Jabatan (Tunjangan per Jabatan)</option>
                                            <option value="dinamis_pengawasan">Dinamis Pengawasan (Honor Pengawas UAS)</option>
                                        </select>
                                        {JENIS_META[data.jenis] && (
                                            <p className="mt-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-medium text-text-secondary">
                                                {JENIS_META[data.jenis].desc}
                                            </p>
                                        )}
                                    </Field>
                                    {data.jenis === 'persentase' && <Field id="komponen-dasar-persentase" label="Dasar persentase" error={errors.persentase_base}>
                                        <select value={data.persentase_base} onChange={(e) => setData('persentase_base', e.target.value)} className={selectClass}>
                                            <option value="gaji_pokok">Gaji pokok</option>
                                            <option value="taxable">Pendapatan yang masuk dasar pajak</option>
                                            <option value="total_pendapatan">Total pendapatan</option>
                                        </select>
                                    </Field>}
                                    {data.jenis === 'dinamis_pendidikan' ? <div className="rounded-lg border border-info/30 bg-info-light p-3 text-sm text-info">Poin jenjang dan tarif unit dikelola di tab <strong>Pendidikan</strong>. Nilai komponen ini dihitung otomatis saat payroll dibuat.</div> : <Field id="komponen-nilai-default" label={data.jenis === 'persentase' ? 'Persentase (%)' : 'Nominal / tarif (Rp)'} error={errors.nilai_default}
                                        hint="Biarkan kosong jika nilai diatur spesifik per pegawai. Untuk persentase isi angka saja (cth: 5 = 5%).">
                                        {data.jenis === 'persentase'
                                            ? <input type="number" step="0.01" value={data.nilai_default} onChange={(e) => setData('nilai_default', e.target.value)} placeholder="Contoh: 5 untuk 5%" className={inputClass} />
                                            : <RupiahInput value={data.nilai_default} onChange={(value) => setData('nilai_default', value)} placeholder="Contoh: 5.000.000" className={inputClass} />}
                                    </Field>}{data.jenis === 'dinamis_jabatan' && (
                                        <Field id="komponen-jabatan-nominals" label="Nominal per Jabatan" error={errors.jabatan_nominals}
                                            hint="Rangkap jabatan dijumlah semua (full sebulan). Override manual per pegawai tetap menang.">
                                            <div className="space-y-2">
                                                {(data.jabatan_nominals || []).map((row, i) => (
                                                    <div key={i} className="flex items-center gap-2">
                                                        <select
                                                            value={row.jabatan_id}
                                                            onChange={(e) => {
                                                                const next = [...(data.jabatan_nominals || [])];
                                                                next[i] = { ...next[i], jabatan_id: e.target.value };
                                                                setData('jabatan_nominals', next);
                                                            }}
                                                            className={`${selectClass} flex-1`}
                                                            aria-label="Jabatan"
                                                        >
                                                            <option value="">Pilih jabatan</option>
                                                            {jabatans.map((j) => (
                                                                <option key={j.id} value={j.id} disabled={(data.jabatan_nominals || []).some((r, ri) => ri !== i && String(r.jabatan_id) === String(j.id))}>
                                                                    {j.nama}
                                                                </option>
                                                            ))}
                                                        </select>
                                                        <RupiahInput
                                                            value={row.nominal}
                                                            onChange={(value) => {
                                                                const next = [...(data.jabatan_nominals || [])];
                                                                next[i] = { ...next[i], nominal: value };
                                                                setData('jabatan_nominals', next);
                                                            }}
                                                            placeholder="Contoh: 200.000"
                                                            className={`${inputClass} w-36`}
                                                            aria-label="Nominal"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => setData('jabatan_nominals', (data.jabatan_nominals || []).filter((_, ri) => ri !== i))}
                                                            className="inline-flex min-h-[44px] shrink-0 items-center rounded-button px-3 text-xs font-bold text-danger transition-colors hover:bg-danger-light"
                                                            title={`Hapus nominal jabatan baris ${i + 1}`}
                                                        >
                                                            Hapus
                                                        </button>
                                                    </div>
                                                ))}
                                                <button
                                                    type="button"
                                                    onClick={() => setData('jabatan_nominals', [...(data.jabatan_nominals || []), { jabatan_id: '', nominal: '' }])}
                                                    className="text-xs font-bold text-primary hover:underline"
                                                >
                                                    + Tambah jabatan
                                                </button>
                                            </div>
                                        </Field>
                                    )}
                                    {data.jenis === 'dinamis_jam_mengajar' && (
                                        <Field id="komponen-syarat-jam-mengajar" label="Syarat Bayar Jam Mengajar" error={errors.syarat_bayar_jam_mengajar}
                                            hint="Hanya hadir = bayar JP yang dihadiri. Hadir Harian = semua JP dibayar jika ada presensi hadir/telat. Sebelum JP Pertama = presensi harus sebelum JP pertama, memakai toleransi unit.">
                                            <select value={data.syarat_bayar_jam_mengajar || 'hanya_hadir'} onChange={(e) => setData('syarat_bayar_jam_mengajar', e.target.value)} className={selectClass}>
                                                <option value="hanya_hadir">Hanya Jadwal dengan Presensi Hadir/Telat</option>
                                                <option value="semua_jadwal">Semua Jadwal (tanpa cek presensi)</option>
                                                <option value="hadir_harian">Semua Jadwal Jika Ada Presensi Harian</option>
                                                <option value="hadir_harian_pagi">Semua Jadwal Jika Presensi Sebelum JP Pertama</option>
                                            </select>
                                        </Field>
                                    )}

                                    </section>
<section className="space-y-4 border-b border-border pb-6" aria-labelledby="komponen-cakupan"><h3 id="komponen-cakupan" className="font-semibold text-text-primary">Cakupan penerapan</h3><Field id="komponen-status-kepegawaian" label="Berlaku untuk pegawai" hint="Cakupan ini digabung dengan unit yang dipilih. Semua berarti seluruh status kepegawaian." error={errors.applies_to_status_kepegawaian}>
                                            <select value={data.applies_to_status_kepegawaian} onChange={(e) => setData('applies_to_status_kepegawaian', e.target.value)} className={selectClass}>
                                                {Object.entries(CAKUPAN_PEGAWAI).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                                            </select>
                                        </Field><Field id="komponen-unit" label="Berlaku di unit" error={errors.unit_sekolah_id}
                                        hint="Berlaku untuk semua jenis komponen, termasuk gaji pokok dan potongan.">
                                        <select value={data.unit_sekolah_id} onChange={(e) => setData('unit_sekolah_id', e.target.value)} className={selectClass}>
                                            <option value="">Semua Unit</option>
                                            {units && units.map((u) => (
                                                <option key={u.id} value={u.id}>{u.nama}</option>
                                            ))}
                                        </select>
                                    </Field><label className="flex cursor-pointer items-center justify-between text-sm font-medium text-text-primary">
                                            <span>Aktif untuk perhitungan payroll</span>
                                            <input type="checkbox" checked={data.is_active} onChange={(e) => setData('is_active', e.target.checked)}
                                                className="h-4 w-4 rounded border-border text-primary focus:ring-primary" />
                                        </label></section>
                            <div className="space-y-3 rounded-lg border border-border p-4" aria-live="polite">
                                <p className="text-sm font-semibold text-text-primary">Cakupan saat ini</p>
                                <p className="text-sm text-text-secondary">Sekitar {data.applies_to_status_kepegawaian ? `${(cakupanStatus[data.applies_to_status_kepegawaian] || []).length} kelompok status` : 'semua kelompok status'}{data.unit_sekolah_id ? ` di ${units.find((unit) => String(unit.id) === String(data.unit_sekolah_id))?.nama || 'unit terpilih'}` : ' di seluruh unit'}. Jumlah pegawai aktif {employeeCount || 'belum tersedia'}{!data.unit_sekolah_id ? ' (pilih unit untuk melihat jumlah per unit)' : ''}.</p>
                                {data.is_active && comparable.length > 0 && <div role="status" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">Ada {comparable.length} komponen aktif dengan jenis, tipe, dan cakupan yang mirip: {comparable.map((component) => component.nama).join(', ')}. Pastikan tidak menghitung pembayaran yang sama dua kali.</div>}
                            </div>
                            <details open={advanced} onToggle={(e) => setAdvanced(e.currentTarget.open)}>
                                <summary className="cursor-pointer py-2 font-semibold text-text-primary">Pengaturan tambahan</summary>
                                <div className="space-y-4 pt-3"><Field id="komponen-kode" label="Kode komponen" error={errors.kode}
                                        hint="Kode mengenali komponen dalam perhitungan. Pertahankan kode komponen yang sudah digunakan.">
                                        <input type="text" value={data.kode} onChange={(e) => setData('kode', e.target.value)}
                                            placeholder="cth: gaji_pokok, kehadiran_telat, tunjangan_kehadiran" className={inputClass} />
                                    </Field><Field id="komponen-urutan" label="Urutan Matrix" error={errors.urutan}>
                                            <input type="number" value={data.urutan} onChange={(e) => setData('urutan', e.target.value)} className={inputClass} />
                                        </Field><div className="space-y-2 rounded-xl border border-border bg-surface p-4">
                                        <label className="flex cursor-pointer items-center justify-between text-sm font-medium text-text-primary">
                                            <span>Tampil di Matrix</span>
                                            <input type="checkbox" checked={data.jenis === 'dinamis_pendidikan' ? false : data.tampil_di_matrix} disabled={data.jenis === 'dinamis_pendidikan'} onChange={(e) => setData('tampil_di_matrix', e.target.checked)}
                                                className="h-4 w-4 rounded border-border text-primary focus:ring-primary" />
                                        </label>
                                        {data.jenis === 'dinamis_pendidikan' && <p className="text-xs text-text-secondary">Nominal ditentukan dari profil pendidikan dan tarif unit, jadi tidak dapat diubah per pegawai atau lewat Matrix.</p>}
                                        <label className="flex cursor-pointer items-center justify-between text-sm font-medium text-text-primary">
                                            <span>Masukkan ke dasar pajak</span>
                                            <input type="checkbox" checked={data.is_taxable} onChange={(e) => setData('is_taxable', e.target.checked)}
                                                className="h-4 w-4 rounded border-border text-primary focus:ring-primary" />
                                        </label>
                                        
                                    </div>

                                    </div>
                            </details>
                        </div>
                        <footer className="shrink-0 border-t border-border bg-white px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
                            {confirmDiscard ? <div role="alert">
                                <p className="mb-3 text-sm font-medium text-text-primary">Perubahan belum disimpan. Buang perubahan?</p>
                                <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setConfirmDiscard(false)}>Lanjut mengedit</button><button type="button" className="btn-danger" onClick={onClose}>Buang perubahan</button></div>
                            </div> : <div className="flex items-center justify-end gap-2">
                                <button type="button" onClick={close} disabled={processing} className="btn-secondary">Batal</button>
                                <button type="submit" disabled={processing} className="btn-primary">{processing ? 'Menyimpan...' : isEditing ? 'Simpan perubahan' : 'Tambah komponen'}</button>
                            </div>}
                        </footer>
                    </form>
                </DialogPanel>
            </div>
        </Dialog>
    );
}
