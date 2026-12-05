import React from 'react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, PageHeader } from '@/Components/AdminUI';
import { Head, Link, useForm } from '@inertiajs/react';
import { ArrowLeft } from 'lucide-react';

export default function Create({ auth, pegawais, units, mapel, lokalis, pekanUjians = [] }) {
    const [jumlahJp, setJumlahJp] = React.useState(1);
    const [apiKelas, setApiKelas] = React.useState([]);
    const [isManualRuang, setIsManualRuang] = React.useState(false);
    const [kelasLoading, setKelasLoading] = React.useState(false);
    const [kelasLoadFailed, setKelasLoadFailed] = React.useState(false);
    const { data, setData, post, processing, errors } = useForm({
        pegawai_id: '',
        unit_sekolah_id: '',
        unit_lokasi_id: '',
        kelas_label: '',
        mata_pelajaran_id: '',
        hari: [],
        jam_mulai: '',
        jam_selesai: '',
        jenis_jadwal: 'mengajar',
        pekan_ujian_id: '',
        tahun_ajaran: '2026/2027',
        semester: '1',
    });

    const selectedUnit = React.useMemo(() => units.find(u => u.id == data.unit_sekolah_id), [data.unit_sekolah_id, units]);
    const durasiJp = selectedUnit?.durasi_jp || 45;

    const filteredPegawais = React.useMemo(() => {
        if (!data.unit_sekolah_id) return [];
        return (pegawais || []).filter(p => (p.units || []).some(u => u.id == data.unit_sekolah_id));
    }, [data.unit_sekolah_id, pegawais]);

    const filteredLokalis = React.useMemo(() => {
        if (!data.unit_sekolah_id) return [];
        return (lokalis || []).filter(l => l.unit_sekolah_id == data.unit_sekolah_id);
    }, [data.unit_sekolah_id, lokalis]);

    const filteredPekanUjians = React.useMemo(() => {
        if (!data.unit_sekolah_id) return [];
        return (pekanUjians || []).filter((p) => p.unit_sekolah_id == data.unit_sekolah_id);
    }, [data.unit_sekolah_id, pekanUjians]);
    const filteredMapel = React.useMemo(() => (mapel || []).filter((m) => !m.unit_sekolah_id || (data.unit_sekolah_id && m.unit_sekolah_id == data.unit_sekolah_id)), [data.unit_sekolah_id, mapel]);
    const pilihanRuang = React.useMemo(() => apiKelas.map((k) => ({
        label: [k.grade || k.tingkat, k.name || k.nama].filter(Boolean).join(' - '),
    })).filter((item) => item.label), [apiKelas]);

    const prevUnit = React.useRef(data.unit_sekolah_id);
    React.useEffect(() => {
        setData('unit_lokasi_id', '');
        if (prevUnit.current !== data.unit_sekolah_id) {
            prevUnit.current = data.unit_sekolah_id;
            setData('pegawai_id', '');
            if (data.mata_pelajaran_id && !filteredMapel.some((m) => m.id == data.mata_pelajaran_id)) setData('mata_pelajaran_id', '');
        }
    }, [data.unit_sekolah_id, filteredMapel]);

    // Prefill jam kantor unit untuk jadwal piket (hanya bila jam masih kosong).
    React.useEffect(() => {
        if (data.jenis_jadwal !== 'piket' || !selectedUnit || data.jam_mulai) return;
        setData('jam_mulai', String(selectedUnit.jam_masuk_kantor || '07:30').slice(0, 5));
        setData('jam_selesai', String(selectedUnit.jam_pulang_kantor || '15:00').slice(0, 5));
    }, [data.jenis_jadwal, data.unit_sekolah_id]);

    React.useEffect(() => {
        if (!['mengajar', 'pengawas_ujian'].includes(data.jenis_jadwal) || !data.unit_sekolah_id || !selectedUnit?.nama) {
            setApiKelas([]);
            setKelasLoading(false);
            setKelasLoadFailed(false);
            return;
        }
        const controller = new AbortController();
        setApiKelas([]);
        setKelasLoading(true);
        setKelasLoadFailed(false);
        fetch(route('jadwal.kelas-by-unit', { q: selectedUnit.nama }), { signal: controller.signal })
            .then(r => {
                if (!r.ok) throw new Error('Daftar kelas gagal dimuat.');
                return r.json();
            })
            .then(res => {
                if (res.success === false) throw new Error('Daftar kelas belum tersedia.');
                const classes = res.data?.classes || [];
                setApiKelas(classes);
                if (data.jenis_jadwal === 'pengawas_ujian') setIsManualRuang(classes.length === 0);
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setApiKelas([]);
                    setKelasLoadFailed(true);
                    if (data.jenis_jadwal === 'pengawas_ujian') setIsManualRuang(true);
                }
            })
            .finally(() => { if (!controller.signal.aborted) setKelasLoading(false); });
        return () => controller.abort();
    }, [data.unit_sekolah_id, data.jenis_jadwal]);

    React.useEffect(() => {
        if (data.jenis_jadwal === 'piket') return;
        if (!data.jam_mulai || !jumlahJp) return;
        const [h, m] = data.jam_mulai.split(':').map(Number);
        const totalMenit = h * 60 + m + jumlahJp * durasiJp;
        const jamSelesai = String(Math.floor(totalMenit / 60) % 24).padStart(2, '0') + ':' + String(totalMenit % 60).padStart(2, '0');
        setData('jam_selesai', jamSelesai);
    }, [data.jam_mulai, jumlahJp, durasiJp]);

    const submit = (e) => {
        e.preventDefault();
        post(route('jadwal.store'));
    };

    return (
        <AdminShell
            user={auth.user}
            header={<h2 className="page-title">Tambah Jadwal Pegawai</h2>}
        >
            <Head title="Tambah Jadwal" />

            <div className="mx-auto max-w-3xl space-y-5">
                    <Link href={route('jadwal.index')} className="inline-flex items-center gap-1.5 text-sm font-semibold text-text-secondary transition-colors hover:text-primary">
                        <ArrowLeft className="h-4 w-4" /> Kembali ke Jadwal Mingguan
                    </Link>
                    <PageHeader
                        eyebrow="Kepegawaian"
                        title="Tambah Jadwal"
                        description="Atur pegawai, unit, kelas, dan waktu pelaksanaan jadwal."
                    />
                    <Card className="p-5 sm:p-6">
                            
                            {errors.conflict && (
                                <div className="mb-6 bg-danger-light border-l-4 border-danger p-4 rounded-r-md">
                                    <div className="flex">
                                        <div className="flex-shrink-0">
                                            <svg className="h-5 w-5 text-danger" viewBox="0 0 20 20" fill="currentColor">
                                                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                                            </svg>
                                        </div>
                                        <div className="ml-3">
                                            <p className="text-sm text-danger font-medium">
                                                {errors.conflict}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}

                            <form onSubmit={submit} className="form-section space-y-6">
                                <div>
                                    <h3 className="section-title text-text-primary border-b border-border pb-2 mb-4">Informasi Pegawai & Unit</h3>
                                    <div className="form-grid">
                                        <div>
                                            <label className="form-label">Unit Sekolah <span className="text-red-500">*</span></label>
                                            <select value={data.unit_sekolah_id} onChange={e => setData('unit_sekolah_id', e.target.value)} className="select-field">
                                                <option value="">Pilih Unit</option>
                                                {units.map(u => (
                                                    <option key={u.id} value={u.id}>{u.nama}</option>
                                                ))}
                                            </select>
                                            {errors.unit_sekolah_id && <p className="form-error">{errors.unit_sekolah_id}</p>}
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className="form-label">Pegawai <span className="text-red-500">*</span></label>
                                            <select value={data.pegawai_id} onChange={e => setData('pegawai_id', e.target.value)} disabled={!data.unit_sekolah_id} className={`select-field ${errors.pegawai_id ? 'input-error' : ''}`}>
                                                <option value="">{data.unit_sekolah_id ? 'Pilih Pegawai' : 'Pilih unit dulu'}</option>
                                                {filteredPegawais.map(p => (
                                                    <option key={p.id} value={p.id}>{p.nama_lengkap}</option>
                                                ))}
                                            </select>
                                            {!data.unit_sekolah_id && <p className="form-hint">Pilih unit dulu untuk melihat pegawai terdaftar.</p>}
                                            {errors.pegawai_id && <p className="form-error">{errors.pegawai_id}</p>}
                                        </div>
                                        {filteredLokalis.length > 0 && (
                                            <div>
                                                <label className="form-label">Lokasi / Kampus</label>
                                                <select value={data.unit_lokasi_id} onChange={e => setData('unit_lokasi_id', e.target.value)} className="select-field">
                                                    <option value="">Pilih Lokasi (Opsional)</option>
                                                    {filteredLokalis.map(l => (
                                                        <option key={l.id} value={l.id}>{l.nama}</option>
                                                    ))}
                                                </select>
                                                <p className="form-hint">Kosongkan = koordinat unit utama.</p>
                                                {errors.unit_lokasi_id && <p className="form-error">{errors.unit_lokasi_id}</p>}
                                            </div>
                                        )}
                                        <div>
                                            <label className="form-label">Jenis Jadwal <span className="text-red-500">*</span></label>
                                            <select value={data.jenis_jadwal} onChange={e => setData('jenis_jadwal', e.target.value)} className="select-field">
                                                <option value="mengajar">Mengajar</option>
                                                <option value="piket">Piket</option>
                                                <option value="pengawas_ujian">Pengawas UAS</option>
                                                <option value="ekskul">Ekstrakurikuler</option>
                                                <option value="shift_satpam">Shift Satpam</option>
                                                <option value="shift_kebersihan">Shift Kebersihan</option>
                                                <option value="lainnya">Lainnya</option>
                                            </select>
                                            {errors.jenis_jadwal && <p className="form-error">{errors.jenis_jadwal}</p>}
                                        </div>
                                        {data.jenis_jadwal === 'pengawas_ujian' && (
                                            <div className="md:col-span-2">
                                                <label className="form-label">Pekan UAS <span className="text-red-500">*</span></label>
                                                <select value={data.pekan_ujian_id} onChange={e => setData('pekan_ujian_id', e.target.value)} className={`select-field ${errors.pekan_ujian_id ? 'input-error' : ''}`}>
                                                    <option value="">Pilih Pekan UAS</option>
                                                    {filteredPekanUjians.map((p) => (
                                                        <option key={p.id} value={p.id}>{p.nama} ({String(p.tanggal_mulai).slice(0, 10)} - {String(p.tanggal_selesai).slice(0, 10)})</option>
                                                    ))}
                                                </select>
                                                {errors.pekan_ujian_id && <p className="form-error">{errors.pekan_ujian_id}</p>}
                                                {filteredPekanUjians.length === 0 && (
                                                    <p className="form-hint text-warning mt-1">Belum ada Pekan UAS untuk unit ini. <a href={route('pekan-ujian.index')} className="font-bold underline">Tambah periode dulu</a>.</p>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {data.jenis_jadwal === 'mengajar' && (
                                    <div className="bg-primary-50 p-4 rounded-card border border-primary/10">
                                        <h3 className="section-title text-primary mb-4">Detail Mengajar</h3>
                                        <div className="form-grid">
                                            <div>
                                                <label className="form-label text-primary">Kelas</label>
                                                <select value={data.kelas_label} onChange={e => setData('kelas_label', e.target.value)} className="select-field">
                                                    <option value="">Pilih Kelas (Opsional)</option>
                                                    {apiKelas.map((k, i) => (
                                                        <option key={k.id || i} value={`${k.grade || k.tingkat || ''} - ${k.name || k.nama || ''}`}>{k.grade || k.tingkat || ''} - {k.name || k.nama || ''}</option>
                                                    ))}
                                                </select>
                                                {apiKelas.length === 0 && data.unit_sekolah_id && data.jenis_jadwal === 'mengajar' && (
                                                    <p className="form-hint text-warning mt-1">Data kelas tidak tersedia dari aplikasi keuangan.</p>
                                                )}
                                            </div>
                                            <div>
                                                <label className="form-label text-primary">Mata Pelajaran <span className="text-red-500">*</span></label>
                                                <select value={data.mata_pelajaran_id} onChange={e => setData('mata_pelajaran_id', e.target.value)} className={`select-field ${errors.mata_pelajaran_id ? 'input-error' : ''}`} required disabled={!data.unit_sekolah_id}>
                                                    <option value="">{data.unit_sekolah_id ? 'Pilih Mata Pelajaran' : 'Pilih unit dulu'}</option>
                                                    {filteredMapel.map(m => (
                                                        <option key={m.id} value={m.id}>{m.nama}</option>
                                                    ))}
                                                </select>
                                                {errors.mata_pelajaran_id && <p className="form-error">{errors.mata_pelajaran_id}</p>}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {data.jenis_jadwal !== 'mengajar' && (
                                    <div className="bg-surface p-4 rounded-card border border-border">
                                        <h3 className="section-title text-text-primary mb-4">
                                            {data.jenis_jadwal === 'pengawas_ujian' ? 'Detail Pengawasan' : 'Detail Kegiatan'}
                                        </h3>
                                        <div className="form-grid">
                                            <div className="md:col-span-2">
                                                <label className="form-label">
                                                    {data.jenis_jadwal === 'pengawas_ujian' ? 'Ruang' : 'Kelas / Keterangan'}
                                                    {data.jenis_jadwal === 'pengawas_ujian' && <span className="text-red-500"> *</span>}
                                                </label>
                                                {data.jenis_jadwal === 'pengawas_ujian' ? (
                                                    <div className="space-y-2">
                                                        <p className="form-hint">Pilih ruang dari daftar, atau tulis nama ruang sendiri.</p>
                                                        <div className="flex flex-wrap gap-2" role="group" aria-label="Cara memilih ruang">
                                                            <button
                                                                type="button"
                                                                aria-pressed={!isManualRuang}
                                                                disabled={pilihanRuang.length === 0}
                                                                onClick={() => setIsManualRuang(false)}
                                                                className={`min-h-11 rounded-lg border px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${!isManualRuang ? 'border-primary bg-primary text-white' : 'border-border bg-white text-text-secondary'} disabled:cursor-not-allowed disabled:opacity-50`}
                                                            >
                                                                Pilih dari daftar
                                                            </button>
                                                            <button
                                                                type="button"
                                                                aria-pressed={isManualRuang}
                                                                onClick={() => setIsManualRuang(true)}
                                                                className={`min-h-11 rounded-lg border px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${isManualRuang ? 'border-primary bg-primary text-white' : 'border-border bg-white text-text-secondary'}`}
                                                            >
                                                                Tulis sendiri
                                                            </button>
                                                        </div>
                                                        {isManualRuang && (
                                                            <input
                                                                type="text"
                                                                value={data.kelas_label}
                                                                onChange={e => setData('kelas_label', e.target.value)}
                                                                placeholder="Contoh: Ahmad Hassan"
                                                                className={`input-field ${errors.kelas_label ? 'input-error' : ''}`}
                                                            />
                                                        )}
                                                        {!isManualRuang && <select
                                                            value={pilihanRuang.some((item) => item.label === data.kelas_label) ? data.kelas_label : ''}
                                                            onChange={e => setData('kelas_label', e.target.value)}
                                                            className={`select-field ${errors.kelas_label ? 'input-error' : ''}`}
                                                        >
                                                            <option value="">Pilih ruang</option>
                                                            {pilihanRuang.map((item, i) => <option key={`${item.label}-${i}`} value={item.label}>{item.label}</option>)}
                                                        </select>}
                                                        {kelasLoading && <p className="form-hint">Memuat daftar ruang...</p>}
                                                        {!kelasLoading && !data.unit_sekolah_id && <p className="form-hint">Pilih unit dulu untuk melihat daftar ruang.</p>}
                                                        {!kelasLoading && data.unit_sekolah_id && kelasLoadFailed && <p className="form-hint">Daftar ruang tidak bisa dibuka. Tulis nama ruang sendiri.</p>}
                                                        {!kelasLoading && data.unit_sekolah_id && !kelasLoadFailed && pilihanRuang.length === 0 && <p className="form-hint">Belum ada ruang di daftar. Tulis nama ruang sendiri.</p>}
                                                    </div>
                                                ) : (
                                                    <input
                                                        type="text"
                                                        value={data.kelas_label}
                                                        onChange={e => setData('kelas_label', e.target.value)}
                                                        placeholder="Opsional"
                                                        className={`input-field ${errors.kelas_label ? 'input-error' : ''}`}
                                                    />
                                                )}
                                                {errors.kelas_label && <p className="form-error">{errors.kelas_label}</p>}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div>
                                    <h3 className="section-title text-text-primary border-b border-border pb-2 mb-4 mt-8">Waktu Pelaksanaan</h3>
                                    <div className="form-grid grid-cols-1 md:grid-cols-3 gap-6">
                                        <div className="md:col-span-3">
                                            <label className="form-label">Hari <span className="text-red-500">*</span></label>
                                            <div className="flex flex-wrap gap-2">
                                                {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'].map(h => {
                                                    const active = data.hari.includes(h);
                                                    return (
                                                        <button
                                                            key={h}
                                                            type="button"
                                                            onClick={() => setData('hari', active ? data.hari.filter(x => x !== h) : [...data.hari, h])}
                                                            className={`px-3 py-1.5 rounded-full border text-sm transition-all cursor-pointer ${active ? 'bg-primary text-white border-primary' : 'bg-surface border-border text-text-secondary hover:border-primary/50'}`}
                                                        >
                                                            {h}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <p className="form-hint mt-1">Pilih satu atau lebih hari untuk jadwal berulang mingguan.</p>
                                            {errors.hari && <p className="form-error">{errors.hari}</p>}
                                        </div>
                                        <div>
                                            <label className="form-label">Jam Mulai <span className="text-red-500">*</span></label>
                                            <input type="time" value={data.jam_mulai} onChange={e => setData('jam_mulai', e.target.value)} className="input-field" />
                                            {errors.jam_mulai && <p className="form-error">{errors.jam_mulai}</p>}
                                        </div>
                                        {data.jenis_jadwal !== 'piket' && (
                                            <div>
                                                <label className="form-label">Jumlah JP <span className="text-red-500">*</span></label>
                                                <select value={jumlahJp} onChange={e => setJumlahJp(Number(e.target.value))} className="select-field">
                                                    {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                                                        <option key={n} value={n}>{n} JP ({n * durasiJp} menit)</option>
                                                    ))}
                                                </select>
                                            </div>
                                        )}
                                        <div>
                                            <label className="form-label">Jam Selesai</label>
                                            <input type="time" value={data.jam_selesai} onChange={e => setData('jam_selesai', e.target.value)} className="input-field" />
                                            <p className="form-hint">{data.jenis_jadwal === 'piket' ? 'Ikut jam kantor unit, bisa diubah manual.' : 'Otomatis dari JP & Durasi JP unit. Manual jika perlu override.'}</p>
                                            {errors.jam_selesai && <p className="form-error">{errors.jam_selesai}</p>}
                                        </div>
                                        
                                        <div>
                                            <label className="form-label">Tahun Ajaran <span className="text-red-500">*</span></label>
                                            <input type="text" value={data.tahun_ajaran} onChange={e => setData('tahun_ajaran', e.target.value)} placeholder="Contoh: 2026/2027" className="input-field" />
                                            {errors.tahun_ajaran && <p className="form-error">{errors.tahun_ajaran}</p>}
                                        </div>
                                        <div>
                                            <label className="form-label">Semester <span className="text-red-500">*</span></label>
                                            <select value={data.semester} onChange={e => setData('semester', e.target.value)} className="select-field">
                                                <option value="1">1 (Ganjil)</option>
                                                <option value="2">2 (Genap)</option>
                                            </select>
                                            {errors.semester && <p className="form-error">{errors.semester}</p>}
                                        </div>
                                    </div>
                                </div>

                                <div className="mt-8 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-5">
                                    <Link href={route('jadwal.index')} className="inline-flex h-10 items-center rounded-lg border border-border bg-white px-4 text-sm font-bold text-text-secondary transition-colors hover:border-primary/30 hover:text-primary">Batal</Link>
                                    <Button type="submit" disabled={processing}>
                                        {processing ? 'Menyimpan...' : 'Simpan Jadwal'}
                                    </Button>
                                </div>
                            </form>
                    </Card>
            </div>
        </AdminShell>
    );
}
