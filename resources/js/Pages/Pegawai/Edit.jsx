import React, { useEffect, useMemo, useRef, useState } from 'react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, FormField, PageHeader } from '@/Components/AdminUI';
import { Head, Link, useForm } from '@inertiajs/react';
import { ArrowLeft, BadgeCheck, Camera, Landmark, Loader2, MapPin, Save, Trash2, User, X as XIcon } from 'lucide-react';
import { MapelSection } from '@/Pages/Pegawai/Partials/MapelSection';
import { UnitAssignmentSection } from '@/Pages/Pegawai/Partials/UnitAssignmentSection';
import { statusLabelFrom } from '@/Utils/pegawaiMeta';
import { validateUpload } from '@/Utils/file';

const inputClass = 'input-field';
const selectClass = 'select-field';

const Field = ({ label, required, error, hint, children, className = '', fieldName }) => (
    <FormField label={label} required={required} error={error} description={hint} className={className}>
        <div data-error-field={fieldName}>
        {children}
        </div>
    </FormField>
);

function SectionCard({ Icon, title, description, children }) {
    return (
        <Card className="p-5 sm:p-6">
            <div className="mb-5">
                <h3 className="flex items-center gap-2 text-sm font-bold text-primary">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
                        <Icon className="h-4 w-4 text-primary" />
                    </span>
                    {title}
                </h3>
                {description && <p className="mt-1.5 text-xs text-text-secondary">{description}</p>}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {children}
            </div>
        </Card>
    );
}

export default function Edit({ auth, pegawai, unitSekolahs, jabatans, mapels, statusKepegawaian, pendidikanTerakhir, atasanCandidates = [], lokalis = [], pegawai_lokasis = [], lokasi_pilihan = 'primary' }) {
    const canViewSensitive = auth.permissions?.includes('view_sensitive_data');
    const { data, setData, transform, post, processing, errors, clearErrors } = useForm({
        nik: canViewSensitive ? pegawai.nik_plain ?? pegawai.nik : '',
        nuptk: pegawai.nuptk || '',
        nama_lengkap: pegawai.nama_lengkap,
        email: pegawai.user?.email || '',
        tempat_lahir: pegawai.tempat_lahir,
        tanggal_lahir: pegawai.tanggal_lahir,
        jenis_kelamin: pegawai.jenis_kelamin,
        agama: pegawai.agama,
        status_pernikahan: pegawai.status_pernikahan,
        alamat: pegawai.alamat,
        no_hp: pegawai.no_hp,
        status_kepegawaian: pegawai.status_kepegawaian,
        atasan_langsung_id: pegawai.atasan_langsung_id ?? '',
        jatah_cuti_tahunan: pegawai.jatah_cuti_tahunan ?? 12,
        status_aktif: pegawai.status_aktif,
        tmt_mengajar: pegawai.tmt_mengajar || '',
        pendidikan_terakhir: pegawai.pendidikan_terakhir,
        pendidikan_jurusan: pegawai.pendidikan_jurusan || '',
        pendidikan_tahun_lulus: pegawai.pendidikan_tahun_lulus || '',
        pendidikan_asal_sekolah: pegawai.pendidikan_asal_sekolah || '',
        sk_nomor: pegawai.sk_nomor || '',
        sk_tanggal: pegawai.sk_tanggal || '',
        jumlah_tanggungan: pegawai.jumlah_tanggungan ?? 0,
        no_hp_darurat: pegawai.no_hp_darurat || '',
        tanggal_akhir_kontrak: pegawai.tanggal_akhir_kontrak || '',
        nama_bank: pegawai.nama_bank || '',
        no_rekening: pegawai.no_rekening || '',
        role: pegawai.user?.roles?.[0]?.name || 'pegawai',
        foto: null,
        hapus_foto: false,
        lokasi_pilihan: lokasi_pilihan || 'primary',
        units: (pegawai.units || []).map((u) => ({
            unit_sekolah_id: u.id,
            jabatan_id: u.pivot?.jabatan_id ?? '',
            is_primary: !!u.pivot?.is_primary,
        })),
        mapels: (pegawai.mapels || []).map((m) => ({
            mata_pelajaran_id: m.id,
            unit_sekolah_id: m.pivot?.unit_sekolah_id ?? '',
        })),
    });

    const [fotoPreview, setFotoPreview] = useState(null);
    const [fotoError, setFotoError] = useState(null);
    const fileInputRef = useRef(null);
    const formRef = useRef(null);
    const firstError = Object.keys(errors)[0];
    const serverErrorText = Object.values(errors).filter((value) => typeof value === 'string');

    useEffect(() => {
        if (!firstError || !formRef.current) return;
        const target = formRef.current.querySelector(`[data-error-field="${CSS.escape(firstError)}"]`)
            || formRef.current.querySelector('[aria-invalid="true"]');
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        window.setTimeout(() => target.focus({ preventScroll: true }), 350);
    }, [firstError]);

    const handleFotoChange = (e) => {
        const file = e.target.files[0];
        setFotoError(null);
        clearErrors('foto');
        if (file) {
            const err = validateUpload(file, { maxBytes: 2 * 1024 * 1024, accept: ['image/jpeg', 'image/png', 'image/jpg'], label: 'Foto' });
            if (err) {
                setFotoError(err);
                e.target.value = '';
                return;
            }
            setData('foto', file);
            setData('hapus_foto', false);
            const reader = new FileReader();
            reader.onload = (ev) => setFotoPreview(ev.target.result);
            reader.readAsDataURL(file);
        }
    };

    const clearFoto = () => {
        setData('foto', null);
        setData('hapus_foto', true);
        setFotoPreview(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const hasFoto = pegawai.foto_url && !data.hapus_foto && !fotoPreview;

    const addUnit = () => setData('units', [...data.units, { unit_sekolah_id: '', jabatan_id: '', is_primary: false }]);
    const removeUnit = (unitId) => setData('units', data.units.filter((u) => String(u.unit_sekolah_id) !== String(unitId)));
    const changeUnit = (index, newId) => {
        const old = data.units[index]?.unit_sekolah_id || '';
        setData('units', data.units.map((u, i) => {
            if (old === '') return i === index ? { ...u, unit_sekolah_id: newId } : u;
            return String(u.unit_sekolah_id) === String(old) ? { ...u, unit_sekolah_id: newId } : u;
        }));
    };
    const addJabatan = (unitId) => setData('units', [...data.units, { unit_sekolah_id: unitId, jabatan_id: '', is_primary: false }]);
    const updateJabatan = (index, jabatanId) => {
        const next = [...data.units];
        next[index] = { ...next[index], jabatan_id: jabatanId };
        setData('units', next);
    };
    const removeJabatan = (index) => setData('units', data.units.filter((_, i) => i !== index));
    const setPrimaryUnit = (unitId, value) => setData('units', data.units.map((u) => (
        String(u.unit_sekolah_id) === String(unitId) ? { ...u, is_primary: value } : u
    )));

    const updateMapel = (index, field, value) => {
        const next = [...data.mapels];
        next[index] = { ...next[index], [field]: value };
        if (field === 'unit_sekolah_id') {
            const selectedMapel = mapels.find((item) => item.id == next[index].mata_pelajaran_id);
            if (selectedMapel?.unit_sekolah_id && selectedMapel.unit_sekolah_id != value) {
                next[index].mata_pelajaran_id = '';
            }
        }
        setData('mapels', next);
    };
    const addMapel = () => setData('mapels', [...data.mapels, { mata_pelajaran_id: '', unit_sekolah_id: '' }]);
    const removeMapel = (index) => setData('mapels', data.mapels.filter((_, i) => i !== index));

    // Opsi pendidikan dari PegawaiConstants. Nilai lama yang tidak ada di daftar
    // tetap disertakan agar pegawai dengan data legacy bisa diedit tanpa dipaksa ganti.
    const pendidikanOptions = useMemo(() => {
        const current = pegawai.pendidikan_terakhir;
        if (current && !(pendidikanTerakhir || []).includes(current)) {
            return [current, ...(pendidikanTerakhir || [])];
        }
        return pendidikanTerakhir || [];
    }, [pendidikanTerakhir, pegawai.pendidikan_terakhir]);

    // PHP tidak parse multipart body pada HTTP PUT, jadi put() dengan foto
    // selalu diterima Laravel dengan body kosong (semua field required gagal).
    // Kirim POST dengan _method=PUT (method spoofing) agar multipart tetap terparse.
    transform((request) => ({ ...request, _method: 'PUT' }));

    const submit = (e) => {
        e.preventDefault();
        post(route('pegawai.update', pegawai.id), {
            onError: (validationErrors) => {
                if (validationErrors.foto) setFotoError(validationErrors.foto);
            },
            onHttpException: (response) => {
                setFotoError(response?.status === 413
                    ? 'Ukuran foto terlalu besar. Pilih foto maksimal 2 MB.'
                    : 'Foto gagal diunggah. Periksa koneksi lalu coba lagi.');
            },
            onNetworkError: () => setFotoError('Foto gagal diunggah karena koneksi terputus. Periksa internet lalu coba lagi.'),
        });
    };

    return (
        <AdminShell
            user={auth.user}
            header={<h2 className="page-title">Edit Pegawai: {pegawai.nama_lengkap}</h2>}
        >
            <Head title={`Edit Pegawai - ${pegawai.nama_lengkap}`} />

            <div className="mx-auto max-w-4xl space-y-5">
                {serverErrorText.length > 0 && <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900">
                    <p className="font-semibold">Data belum tersimpan. Perbaiki bagian berikut:</p>
                    <ul className="mt-1 list-inside list-disc">{serverErrorText.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul>
                </div>}
                <Link href={route('pegawai.index')} className="inline-flex items-center gap-1.5 text-sm font-semibold text-text-secondary transition-colors hover:text-primary">
                    <ArrowLeft className="h-4 w-4" /> Kembali ke Daftar Pegawai
                </Link>
                <PageHeader
                    eyebrow="Kepegawaian"
                    title={`Edit Pegawai: ${pegawai.nama_lengkap}`}
                    description="Perbarui data pribadi, kepegawaian, unit, dan komponen terkait."
                />

                <form ref={formRef} onSubmit={submit} className="space-y-4">
                        {Object.keys(errors).length > 0 && <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900">
                            <p className="font-semibold">Data belum tersimpan. Periksa kolom berikut:</p>
                            <ul className="mt-1 list-inside list-disc">{Object.entries(errors).map(([field, message]) => <li key={field}>{message}</li>)}</ul>
                            <p className="mt-1">Layar diarahkan ke kolom pertama yang perlu diperbaiki.</p>
                        </div>}
                        {/* Foto */}
                        <SectionCard Icon={Camera} title="Foto Pegawai">
                            <div className="sm:col-span-2">
                                <div className="flex flex-col sm:flex-row gap-6 items-start">
                                    {(hasFoto || fotoPreview) && (
                                        <div className="relative shrink-0">
                                            <p className="mb-2 text-xs font-medium text-text-muted">{hasFoto ? 'Foto Saat Ini' : 'Foto Baru'}</p>
                                            <div className="relative">
                                                <img
                                                    src={fotoPreview || pegawai.foto_url}
                                                    alt="Foto Pegawai"
                                                    className="w-40 h-48 object-cover rounded-xl border border-border shadow-card"
                                                />
                                                {fotoPreview && (
                                                    <button type="button" onClick={clearFoto}
                                                        className="absolute -top-2 -right-2 bg-white rounded-full p-1 shadow border border-border text-text-muted hover:text-danger transition-colors">
                                                        <XIcon className="w-4 h-4" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                    <div className="flex-1 min-w-0">
                                        <Field label="Upload Foto Baru" error={fotoError || errors.foto} fieldName="foto" hint="JPEG/PNG, maks 2MB. Kosongkan jika tidak ingin mengubah.">
                                            <div className="flex items-center gap-3">
                                                <label className="cursor-pointer inline-flex items-center gap-2 btn-secondary btn-sm">
                                                    <Camera className="w-4 h-4" /> Pilih File
                                                    <input ref={fileInputRef} type="file" onChange={handleFotoChange}
                                                        accept="image/jpeg, image/png, image/jpg" className="hidden" />
                                                </label>
                                                {pegawai.foto_url && !fotoPreview && (
                                                    <button type="button" onClick={clearFoto}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-danger hover:bg-danger-light rounded-lg transition-colors">
                                                        <Trash2 className="w-4 h-4" /> Hapus Foto
                                                    </button>
                                                )}
                                            </div>
                                        </Field>
                                    </div>
                                </div>
                            </div>
                        </SectionCard>

                        {/* Informasi Dasar */}
                        <SectionCard Icon={User} title="Informasi Dasar">
                            <Field label="NIK" required={canViewSensitive} error={errors.nik} fieldName="nik"
                                hint={!canViewSensitive ? 'NIK disembunyikan. Gunakan menu Lihat Detail > NIK untuk akses.' : undefined}>
                                <input type="text" value={canViewSensitive ? data.nik : '(Tersembunyi)'}
                                    onChange={(e) => setData('nik', e.target.value)}
                                    className={inputClass} disabled={!canViewSensitive} readOnly={!canViewSensitive} />
                            </Field>
                            <Field label="NIP / No Induk Guru" error={errors.nuptk} fieldName="nuptk">
                                <input type="text" value={data.nuptk} onChange={(e) => setData('nuptk', e.target.value)}
                                    className={inputClass} placeholder="NIP / No Induk (Opsional)" />
                            </Field>
                            <Field label="Nama Lengkap" required error={errors.nama_lengkap} fieldName="nama_lengkap">
                                <input type="text" value={data.nama_lengkap} onChange={(e) => setData('nama_lengkap', e.target.value)} className={inputClass} />
                            </Field>
                            <Field label="Email Login Mobile" required error={errors.email} fieldName="email" hint="Email ini dipakai untuk login ke portal mobile.">
                                <input type="email" value={data.email} onChange={(e) => setData('email', e.target.value)}
                                    autoComplete="email" className={inputClass} />
                            </Field>
                            <Field label="Tempat Lahir" required error={errors.tempat_lahir} fieldName="tempat_lahir">
                                <input type="text" value={data.tempat_lahir} onChange={(e) => setData('tempat_lahir', e.target.value)} className={inputClass} />
                            </Field>
                            <Field label="Tanggal Lahir" required error={errors.tanggal_lahir} fieldName="tanggal_lahir">
                                <input type="date" value={data.tanggal_lahir} onChange={(e) => setData('tanggal_lahir', e.target.value)} className={inputClass} />
                            </Field>
                            <Field label="Jenis Kelamin" required error={errors.jenis_kelamin} fieldName="jenis_kelamin">
                                <select value={data.jenis_kelamin} onChange={(e) => setData('jenis_kelamin', e.target.value)} className={selectClass}>
                                    <option value="">Pilih Jenis Kelamin</option>
                                    <option value="L">Laki-laki</option>
                                    <option value="P">Perempuan</option>
                                </select>
                            </Field>
                            <Field label="Agama" error={errors.agama} fieldName="agama">
                                <select value={data.agama} onChange={(e) => setData('agama', e.target.value)} className={selectClass}>
                                    <option value="">Pilih Agama</option>
                                    <option value="Islam">Islam</option>
                                    <option value="Kristen">Kristen</option>
                                    <option value="Katolik">Katolik</option>
                                    <option value="Hindu">Hindu</option>
                                    <option value="Buddha">Buddha</option>
                                    <option value="Konghucu">Konghucu</option>
                                </select>
                            </Field>
                            <Field label="Status Pernikahan" error={errors.status_pernikahan} fieldName="status_pernikahan">
                                <select value={data.status_pernikahan} onChange={(e) => setData('status_pernikahan', e.target.value)} className={selectClass}>
                                    <option value="">Pilih Status</option>
                                    <option value="Belum Menikah">Belum Menikah</option>
                                    <option value="Menikah">Menikah</option>
                                    <option value="Cerai Hidup">Cerai Hidup</option>
                                    <option value="Cerai Mati">Cerai Mati</option>
                                </select>
                            </Field>
                            <Field label="No. HP" required error={errors.no_hp} fieldName="no_hp">
                                <input type="text" value={data.no_hp} onChange={(e) => setData('no_hp', e.target.value)} className={inputClass} />
                            </Field>
                            <Field label="No. HP Darurat" error={errors.no_hp_darurat} fieldName="no_hp_darurat">
                                <input type="text" value={data.no_hp_darurat} onChange={(e) => setData('no_hp_darurat', e.target.value)} className={inputClass} />
                            </Field>
                            <Field label="Alamat KTP" required error={errors.alamat} fieldName="alamat" className="sm:col-span-2">
                                <textarea value={data.alamat} onChange={(e) => setData('alamat', e.target.value)}
                                    rows={3} className={inputClass} />
                            </Field>
                            <Field label="Jumlah Tanggungan" error={errors.jumlah_tanggungan} fieldName="jumlah_tanggungan">
                                <input type="number" min="0" value={data.jumlah_tanggungan}
                                    onChange={(e) => setData('jumlah_tanggungan', e.target.value === '' ? null : e.target.value)}
                                    className={inputClass} />
                            </Field>
                        </SectionCard>

                        {/* Status Kepegawaian */}
                        <SectionCard Icon={BadgeCheck} title="Status Kepegawaian">
                            <Field label="Status Kepegawaian" error={errors.status_kepegawaian} fieldName="status_kepegawaian">
                                        <select value={data.status_kepegawaian} onChange={(e) => setData('status_kepegawaian', e.target.value)} className={selectClass}>
                                            {(statusKepegawaian || []).map((s) => (
                                                <option key={s.kode} value={s.kode}>{s.label}</option>
                                            ))}
                                        </select>
                            </Field>
                            <Field label="Atasan Langsung" error={errors.atasan_langsung_id} fieldName="atasan_langsung_id" hint="Kepala Sekolah/Kepala TU sesuai struktur organisasi.">
                                <select value={data.atasan_langsung_id} onChange={(e) => setData('atasan_langsung_id', e.target.value)} className={selectClass}>
                                    <option value="">— Tanpa Atasan —</option>
                                    {(atasanCandidates || []).map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.nama_lengkap}{c.jabatan ? ` — ${c.jabatan}` : ''}{c.unit ? ` · ${c.unit}` : ''}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Jatah Cuti Tahunan (Hari)" error={errors.jatah_cuti_tahunan} fieldName="jatah_cuti_tahunan">
                                <input type="number" min="0" value={data.jatah_cuti_tahunan}
                                    onChange={(e) => setData('jatah_cuti_tahunan', e.target.value)} className={inputClass} />
                            </Field>
                            <Field label="Status Aktif" error={errors.status_aktif} fieldName="status_aktif">
                                <select value={data.status_aktif} onChange={(e) => setData('status_aktif', e.target.value)} className={selectClass}>
                                    <option value="aktif">Aktif</option>
                                    <option value="cuti">Cuti</option>
                                    <option value="nonaktif">Nonaktif</option>
                                    <option value="resign">Resign</option>
                                </select>
                            </Field>
                            <Field label="Tanggal Mulai Kerja" required error={errors.tmt_mengajar} fieldName="tmt_mengajar">
                                <input type="date" value={data.tmt_mengajar}
                                    onChange={(e) => setData('tmt_mengajar', e.target.value)} className={inputClass} />
                            </Field>
                            <Field label="Tanggal Akhir Kontrak" error={errors.tanggal_akhir_kontrak} fieldName="tanggal_akhir_kontrak" hint="Kosongkan jika bukan kontrak.">
                                <input type="date" value={data.tanggal_akhir_kontrak}
                                    onChange={(e) => setData('tanggal_akhir_kontrak', e.target.value)} className={inputClass} />
                            </Field>
                            <Field label="Pendidikan Terakhir" required error={errors.pendidikan_terakhir} fieldName="pendidikan_terakhir">
                                <select value={data.pendidikan_terakhir}
                                    onChange={(e) => setData('pendidikan_terakhir', e.target.value)}
                                    className={selectClass}>
                                    {pendidikanOptions.map((p) => (
                                        <option key={p} value={p}>{p}</option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Jurusan / Program Studi" error={errors.pendidikan_jurusan} fieldName="pendidikan_jurusan">
                                <input type="text" value={data.pendidikan_jurusan}
                                    onChange={(e) => setData('pendidikan_jurusan', e.target.value)} className={inputClass}
                                    placeholder="Misal: Pendidikan Matematika" />
                            </Field>
                            <Field label="Tahun Lulus" error={errors.pendidikan_tahun_lulus} fieldName="pendidikan_tahun_lulus">
                                <input type="number" min="1950" max="2100" value={data.pendidikan_tahun_lulus}
                                    onChange={(e) => setData('pendidikan_tahun_lulus', e.target.value)} className={inputClass}
                                    placeholder="Misal: 2020" />
                            </Field>
                            <Field label="Asal Sekolah / Perguruan Tinggi" error={errors.pendidikan_asal_sekolah} fieldName="pendidikan_asal_sekolah">
                                <input type="text" value={data.pendidikan_asal_sekolah}
                                    onChange={(e) => setData('pendidikan_asal_sekolah', e.target.value)} className={inputClass}
                                    placeholder="Misal: UIN Syarif Hidayatullah" />
                            </Field>
                            <Field label="Nomor SK" error={errors.sk_nomor} fieldName="sk_nomor">
                                <input type="text" value={data.sk_nomor}
                                    onChange={(e) => setData('sk_nomor', e.target.value)} className={inputClass}
                                    placeholder="Nomor SK Pengangkatan" />
                            </Field>
                            <Field label="Tanggal SK" error={errors.sk_tanggal} fieldName="sk_tanggal">
                                <input type="date" value={data.sk_tanggal}
                                    onChange={(e) => setData('sk_tanggal', e.target.value)} className={inputClass} />
                            </Field>
                        </SectionCard>

                        {/* Role Akses */}
                        <SectionCard Icon={BadgeCheck} title="Role Akses">
                            <Field label="Role Akses" error={errors.role} fieldName="role">
                                <select value={data.role} onChange={(e) => setData('role', e.target.value)} className={selectClass}>
                                    <option value="pegawai">Pegawai</option>
                                    <option value="admin_unit">Admin Unit (Kepala Sekolah / Kepala TU)</option>
                                    <option value="pimpinan">Pimpinan (Read-Only)</option>
                                </select>
                            </Field>
                        </SectionCard>

                        {/* Data Finansial */}
                        <SectionCard Icon={Landmark} title="Data Finansial">
                            <Field label="Nama Bank" error={errors.nama_bank} fieldName="nama_bank">
                                <input type="text" value={data.nama_bank} onChange={(e) => setData('nama_bank', e.target.value)} className={inputClass} />
                            </Field>
                            <Field label="No. Rekening" error={errors.no_rekening} fieldName="no_rekening">
                                <input type="text" value={data.no_rekening} onChange={(e) => setData('no_rekening', e.target.value)} className={inputClass} />
                            </Field>
                        </SectionCard>

                        {/* Penugasan Unit & Jabatan */}
                        <UnitAssignmentSection
                            units={data.units}
                            onAddUnit={addUnit}
                            onRemoveUnit={removeUnit}
                            onUnitChange={changeUnit}
                            onAddJabatan={addJabatan}
                            onUpdateJabatan={updateJabatan}
                            onRemoveJabatan={removeJabatan}
                            onPrimaryChange={setPrimaryUnit}
                            unitSekolahs={unitSekolahs}
                            jabatans={jabatans}
                        />

                        {/* Lokasi / Kampus yang Diizinkan */}
                        {lokalis.length > 0 && (() => {
                            const primary = lokalis[0];
                            const secondary = lokalis[1];
                            return (
                                <div className="card p-6">
                                    <div className="flex items-center gap-2 mb-4">
                                        <MapPin className="h-5 w-5 text-primary" />
                                        <h3 className="font-semibold text-text-primary">Lokasi Presensi</h3>
                                    </div>
                                    <p className="text-sm text-text-secondary mb-3">Pilih lokasi yang diizinkan untuk presensi pegawai ini.</p>
                                    <div className="space-y-2">
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                                type="radio"
                                                name="lokasi_pilihan"
                                                value="primary"
                                                checked={data.lokasi_pilihan === 'primary'}
                                                onChange={() => setData('lokasi_pilihan', 'primary')}
                                                className="text-primary focus:ring-primary"
                                            />
                                            <span className="text-sm">{primary?.nama} (Titik Utama)</span>
                                        </label>
                                        {secondary && (
                                            <label className="flex items-center gap-2 cursor-pointer">
                                                <input
                                                    type="radio"
                                                    name="lokasi_pilihan"
                                                    value="secondary"
                                                    checked={data.lokasi_pilihan === 'secondary'}
                                                    onChange={() => setData('lokasi_pilihan', 'secondary')}
                                                    className="text-primary focus:ring-primary"
                                                />
                                                <span className="text-sm">{secondary.nama}</span>
                                            </label>
                                        )}
                                        {secondary && (
                                            <label className="flex items-center gap-2 cursor-pointer">
                                                <input
                                                    type="radio"
                                                    name="lokasi_pilihan"
                                                    value="both"
                                                    checked={data.lokasi_pilihan === 'both'}
                                                    onChange={() => setData('lokasi_pilihan', 'both')}
                                                    className="text-primary focus:ring-primary"
                                                />
                                                <span className="text-sm">Keduanya</span>
                                            </label>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}

                        {/* Mata Pelajaran (Guru) */}
                        <MapelSection
                            mapels={data.mapels}
                            onUpdate={updateMapel}
                            onAdd={addMapel}
                            onRemove={removeMapel}
                            mapelList={mapels}
                            unitSekolahs={unitSekolahs}
                        />

                        {/* Actions */}
                        <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-border bg-white p-4">
                            <Link href={route('pegawai.show', pegawai.id)} className="inline-flex h-10 items-center rounded-lg border border-border bg-white px-4 text-sm font-bold text-text-secondary transition-colors hover:border-primary/30 hover:text-primary">Batal</Link>
                            <Button type="submit" disabled={processing}>
                                {processing ? <><Loader2 className="h-4 w-4 animate-spin" /> Menyimpan...</> : <><Save className="h-4 w-4" /> Perbarui Pegawai</>}
                            </Button>
                        </div>
                    </form>
            </div>
        </AdminShell>
    );
}
