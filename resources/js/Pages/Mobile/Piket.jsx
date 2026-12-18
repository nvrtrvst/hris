import { PiketEvidence } from '@/Components/PiketObservation';
import { useEffect, useRef, useState } from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';
import MobileLayout from '@/Layouts/MobileLayout';
import Modal from '@/Components/Modal';
import { Card, Badge, Empty } from '@/Components/MobileUI';
import useNowEveryMinute from '@/Utils/useNowEveryMinute';
import { labelKelas } from '@/Utils/kelas';
import {
    AlertTriangle,
    ArrowLeft,
    BookOpen,
    CheckCircle2,
    ClipboardCheck,
    Clock3,
    DoorOpen,
    Lock,
    Send,
    X,
} from 'lucide-react';

const ABSEN_STATUS_LABEL = {
    tidak_terlihat: 'Guru tidak terlihat',
    sakit: 'Sakit',
    izin: 'Izin',
    cuti: 'Cuti',
    alpa: 'Alpa',
    hadir: 'Hadir',
    lainnya: 'Lainnya',
};

// Endpoint JSON bisa membalas HTML saat sesi habis atau server error;
// jangan biarkan .json() melempar "Unexpected token '<'".
async function bacaJson(response, pesanGagal) {
    const tipe = response.headers.get('content-type') || '';
    if (!tipe.includes('application/json')) {
        throw new Error(pesanGagal);
    }

    const data = await response.json();
    if (!response.ok || !data.success) {
        throw new Error(data.message || pesanGagal);
    }

    return data;
}

const getPos = () =>
    new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error('GPS tidak tersedia di perangkat ini.'));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy ?? 0 }),
            () => reject(new Error('GPS tidak terdeteksi. Pastikan GPS aktif dan coba di tempat terbuka.')),
            { enableHighAccuracy: true, timeout: 15000 }
        );
    });

const inputCls = 'block min-w-0 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-base focus:border-emerald-500 focus:ring-emerald-500';
const labelCls = 'mb-1 block text-sm font-semibold text-slate-700';
const TASK_TARGETS = {
    gerbang: 'piket-gerbang',
    cek_absen: 'piket-cek-absen',
    absen_siswa: 'absen-siswa',
    kelas_kosong: 'piket-kelas-kosong',
    buku: 'piket-buku',
    insiden: 'piket-insiden',
};
const EMPTY_KK_FORM = {
    slot_jadwal_id: '',
    kelas: '',
    guru_pegawai_id: '',
    mapel_id: '',
    ada_amanat: false,
    jenis_amanat: 'tugas',
    detail_amanat: '',
    tersampaikan: false,
};

function SeksiHead({ icon: Icon, title, win, state }) {
    return (
        <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
                <Icon className="h-5 w-5 text-primary" />
                <h2 className="text-base font-bold text-slate-900">{title}</h2>
            </div>
            {state === 'done' ? (
                <Badge tone="emerald" icon={CheckCircle2}>Selesai</Badge>
            ) : state === 'open' ? (
                <Badge tone="sky">Bisa diisi</Badge>
            ) : (
                <Badge tone="slate" icon={Lock}>Dibuka {win[0]}</Badge>
            )}
        </div>
    );
}

const STATUS_SISWA = {
    hadir: { label: 'Hadir', short: 'H', cls: 'bg-emerald-700 text-white border-emerald-700' },
    telat: { label: 'Telat', short: 'T', cls: 'bg-amber-700 text-white border-amber-700' },
    izin: { label: 'Izin', short: 'I', cls: 'bg-sky-700 text-white border-sky-700' },
    sakit: { label: 'Sakit', short: 'S', cls: 'bg-slate-700 text-white border-slate-700' },
    alpa: { label: 'Alpa', short: 'A', cls: 'bg-rose-700 text-white border-rose-700' },
};
const URUT_STATUS = ['hadir', 'telat', 'izin', 'sakit', 'alpa'];
const STATUS_FULL = { hadir: 'Hadir', telat: 'Telat', izin: 'Izin', sakit: 'Sakit', alpa: 'Alpa' };


const ringkasStatus = (details = []) => {
    const hitung = details.reduce((acc, d) => ({ ...acc, [d.status]: (acc[d.status] ?? 0) + 1 }), {});

    return URUT_STATUS.filter((s) => hitung[s]).map((s) => `${STATUS_SISWA[s].short} ${hitung[s]}`).join(' · ');
};

function AbsenSiswaCard({ jadwalId, sesiTersimpan = [], doneItem, boleh, submitted, coverage = null, banner = false, onReload, tersedia = true }) {
    const [daftarKelas, setDaftarKelas] = useState([]);
    const [loadingKelas, setLoadingKelas] = useState(false);
    const [selected, setSelected] = useState(null);
    const [siswa, setSiswa] = useState([]);
    const [loadingSiswa, setLoadingSiswa] = useState(false);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState('');
    const [cariKelas, setCariKelas] = useState('');
    const [cariSiswa, setCariSiswa] = useState('');
    const [lastSaved, setLastSaved] = useState(null);
    const [konfirmasi, setKonfirmasi] = useState(null);
    const [dirty, setDirty] = useState(false);
    const reviewHeading = useRef(null);
    const [alasan, setAlasan] = useState('');
    const [sumberTersedia, setSumberTersedia] = useState(tersedia);
    const [sumberMasalah, setSumberMasalah] = useState('');

    useEffect(() => {
        if (konfirmasi) reviewHeading.current?.focus();
    }, [konfirmasi]);

    const muatKelas = (force = false) => {
        if (!tersedia || (!sumberTersedia && !force)) return;
        if (loadingKelas) return;
        if (! force && daftarKelas.length > 0) return;
        if (force) {
            setSumberTersedia(true);
            setSumberMasalah('');
        }
        setLoadingKelas(true);
        setErr('');
        fetch(`${route('presensi.jadwal.kelas')}?jadwal_id=${encodeURIComponent(jadwalId)}`)
            .then((r) => bacaJson(r, 'Gagal memuat daftar kelas. Coba lagi.'))
            .then((d) => {
                const rows = d.kelas || [];
                setDaftarKelas(rows);
                if (rows.length === 0) {
                    setSumberTersedia(false);
                    setSumberMasalah('Tidak ada kelas aktif pada sumber data. Hubungi admin untuk memeriksa integrasi kelas.');
                }
            })
            .catch(() => {
                setSumberTersedia(false);
                setSumberMasalah('Data kelas gagal dimuat. Coba lagi, atau hubungi admin jika masalah berulang.');
            })
            .finally(() => setLoadingKelas(false));
    };

    const pilihKelas = (c) => {
        setSelected(c);
        setSiswa([]);
        setLoadingSiswa(true);
        setErr('');
        const params = new URLSearchParams({
            jadwal_id: String(jadwalId),
            tingkat: String(c.grade ?? ''),
            kelas: c.name ?? '',
            jurusan: c.major_name ?? '',
            class_id: c.id ?? '',
        });
        const tersimpan = sesiTersimpan.find((s) => String(s.class_id) === String(c.id));
        setLastSaved(tersimpan ?? null);
        setKonfirmasi(null);
        setDirty(false);
        setAlasan('');
        setCariSiswa('');
        const sebelumnya = new Map((tersimpan?.details ?? []).map((d) => [d.nis, d]));

        fetch(`${route('presensi.jadwal.siswa')}?${params.toString()}`)
            .then((r) => bacaJson(r, 'Gagal memuat data siswa. Coba lagi.'))
            .then((d) => {
                const rows = d.siswa || [];
                if (rows.length === 0) {
                    setSelected(null);
                    setSumberTersedia(false);
                    setSumberMasalah('Daftar siswa kosong untuk kelas ini. Hubungi admin untuk memeriksa data kelas.');
                    return;
                }
                setSiswa(rows.map((s) => ({
                    nis: s.nis,
                    nama: s.nama,
                    status: sebelumnya.get(s.nis)?.status ?? 'hadir',
                    keterangan: sebelumnya.get(s.nis)?.keterangan ?? '',
                })));
            })
            .catch(() => {
                setSelected(null);
                setSumberTersedia(false);
                setSumberMasalah('Data siswa gagal dimuat. Coba lagi, atau hubungi admin jika masalah berulang.');
            })
            .finally(() => setLoadingSiswa(false));
    };

    const ubahStatus = (nis, status) => {
        setDirty(true);
        setSiswa((prev) => prev.map((s) => (s.nis === nis ? { ...s, status } : s)));
    };

    const ubahKeterangan = (nis, keterangan) => {
        setDirty(true);
        setSiswa((prev) => prev.map((s) => (s.nis === nis ? { ...s, keterangan } : s)));
    };

    const semuaHadir = () => {
        if (!siswa.some((s) => s.status !== 'hadir' || s.keterangan)) return;
        if (!window.confirm('Ubah semua status menjadi Hadir? Status dan keterangan yang sudah dipilih akan dihapus.')) return;
        setDirty(true);
        setSiswa((prev) => prev.map((s) => ({ ...s, status: 'hadir', keterangan: '' })));
    };

    const gantiKelas = () => {
        if (dirty && !window.confirm('Buang perubahan absen yang belum disimpan?')) return;
        setSelected(null);
        setSiswa([]);
        setErr('');
        setKonfirmasi(null);
        setDirty(false);
    };

    const hitung = () => siswa.reduce((acc, s) => {
        acc[s.status] = (acc[s.status] ?? 0) + 1;

        return acc;
    }, { hadir: 0, telat: 0, izin: 0, sakit: 0, alpa: 0 });
    const statusCounts = hitung();
    const siswaTampil = siswa.filter((s) => s.nama.toLowerCase().includes(cariSiswa.trim().toLowerCase()) || String(s.nis).includes(cariSiswa.trim()));

    const siapkanSimpan = () => {
        const tanpaAlasan = siswa.find((s) => ['izin', 'sakit'].includes(s.status) && !s.keterangan.trim());
        if (tanpaAlasan) {
            setErr(`Keterangan wajib untuk ${tanpaAlasan.nama} (${tanpaAlasan.status}).`);
            return;
        }

        if (lastSaved && alasan.trim().length < 5) {
            setErr('Isi alasan perubahan minimal 5 karakter.');
            return;
        }

        setErr('');
        setKonfirmasi({ counts: statusCounts, siswa, alasan: alasan.trim(), kelas: selected });
    };

    const kirim = async () => {
        if (!konfirmasi || saving) return;

        setErr('');
        setSaving(true);
        try {
            const pos = await getPos();
            const payload = {
                class_id: String(konfirmasi.kelas.id),
                class_label: labelKelas(konfirmasi.kelas),
                alasan: konfirmasi.alasan || null,
                siswa: konfirmasi.siswa,
                ...pos,
            };
            router.post(route('presensi.piket.absen-siswa'), payload, {
                preserveScroll: true,
                onSuccess: () => {
                    setSelected(null);
                    setSiswa([]);
                    setKonfirmasi(null);
                    setDirty(false);
                    setLastSaved(null);
                    setAlasan('');
                },
                onError: (errs) => setErr(Object.values(errs || {}).flat()[0] || 'Gagal menyimpan absen siswa.'),
                onFinish: () => setSaving(false),
            });
        } catch (e) {
            setErr(e.message);
            setSaving(false);
        }
    };

    const nihil = async () => {
        setErr('');
        setSaving(true);
        try {
            const pos = await getPos();
            router.post(route('presensi.piket.item'), { kode: 'absen_siswa', mode: 'nihil', ...pos }, {
                preserveScroll: true,
                onError: (errs) => setErr(Object.values(errs || {}).flat()[0] || 'Gagal menyimpan absen siswa.'),
                onFinish: () => setSaving(false),
            });
        } catch (e) {
            setErr(e.message);
            setSaving(false);
        }
    };

    return (
        <div id="absen-siswa" className="scroll-mt-24 border-t border-slate-100 pt-3" tabIndex={-1}>
            <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-slate-800">Absen siswa</p>
                {doneItem && <Badge tone="emerald" icon={CheckCircle2}>{doneItem.done_at?.substring(0, 5)}</Badge>}
            </div>

            {coverage?.assigned_count > 0 && (
                <p className="mt-1 text-xs font-semibold text-slate-600">
                    Kelas Anda {coverage.completed_count}/{coverage.assigned_count} selesai
                </p>
            )}
            {coverage?.missing?.length > 0 && (
                <p className="mt-0.5 break-words text-xs text-rose-700">
                    Belum: {coverage.missing.join(', ')}
                </p>
            )}

            {coverage?.assigned_count === 0 && !doneItem && sumberTersedia && (
                <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    Belum ada kelas yang ditugaskan untuk Anda. Hubungi admin jika ini tidak sesuai.
                </p>
            )}

            {banner && (
                <div role="status" aria-live="polite" className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                    <span className="min-w-0">Pembagian kelas diperbarui. Muat ulang tugas untuk melihat kelas terbaru.</span>
                    <button type="button" disabled={saving} onClick={() => {
                        if (!dirty || window.confirm('Buang perubahan absen yang belum disimpan dan muat ulang tugas?')) onReload();
                    }} className="min-h-11 shrink-0 rounded-lg bg-white px-2.5 font-bold text-primary ring-1 ring-sky-200 active:scale-95 disabled:opacity-50">
                        Muat ulang tugas
                    </button>
                </div>
            )}

            {!boleh && !doneItem && (
                <p className="mt-1 flex items-center gap-1 text-xs text-slate-600"><Clock3 className="h-3.5 w-3.5" /> Dibuka sejak pagi.</p>
            )}

            {sesiTersimpan.length > 0 && (
                <ul className="mt-2 space-y-1.5">
                    {sesiTersimpan.map((s) => (
                        <li key={s.class_id} className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="truncate font-bold">{s.class_label}</p>
                                    <p className="mt-0.5 text-emerald-700">Sudah diabsen {s.done_at} oleh {s.oleh || 'petugas'}</p>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                    <Badge tone="emerald" icon={CheckCircle2}>Tersimpan</Badge>
                                    {!submitted && (
                                        <button
                                            type="button"
                                            disabled={Boolean(selected) || saving}
                                            onClick={() => {
                                                muatKelas();
                                                setSelected({ id: s.class_id, name: s.class_label, grade: '', section: '' });
                                                setSiswa(s.details.map((d) => ({ nis: d.nis, nama: d.nama, status: d.status, keterangan: d.keterangan ?? '' })));
                                                setLastSaved(s);
                                                setErr('');
                                                setAlasan('');
                                                setKonfirmasi(null);
                                                setDirty(false);
                                            }}
                                            className="min-h-11 shrink-0 rounded-lg bg-white px-3 font-bold text-primary ring-1 ring-slate-200 active:scale-95 disabled:opacity-50"
                                        >
                                            Koreksi
                                        </button>
                                    )}
                                </div>
                            </div>
                            <p className="mt-1 text-slate-600">{ringkasStatus(s.details)}</p>
                        </li>
                    ))}
                </ul>
            )}

            {err && (
                        <div role="alert" className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                            <span className="min-w-0">{err}</span>
                            {!selected && <button type="button" onClick={() => muatKelas(true)} className="shrink-0 rounded-lg bg-white px-2 py-1 font-bold text-rose-700 ring-1 ring-rose-200">Coba lagi</button>}
                        </div>
                    )}

            {!submitted && boleh && !selected && sumberTersedia && coverage?.assigned_count !== 0 && (
                <div className="mt-2 space-y-2">
                    <button type="button" onClick={muatKelas} className="min-h-12 w-full rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-slate-200 active:scale-95">
                        {loadingKelas ? 'Memuat kelas...' : sesiTersimpan.length > 0 ? 'Absen kelas lain' : 'Pilih kelas'}
                    </button>
                    {daftarKelas.length > 0 && (
                        <input
                            value={cariKelas}
                            onChange={(e) => setCariKelas(e.target.value)}
                            placeholder="Cari kelas…"
                            className="input-field h-11 w-full text-xs"
                        />
                    )}
                    {daftarKelas.length > 0 && (
                        <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
                            {daftarKelas.filter((c) => labelKelas(c).toLowerCase().includes(cariKelas.trim().toLowerCase())).map((c) => (
                                <button key={c.id} type="button" onClick={() => pilihKelas(c)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-bold text-slate-700 active:scale-95">
                                    {labelKelas(c)}
                                    {c.major_name && <span className="mt-0.5 block text-xs font-normal text-slate-600">{c.major_name}</span>}
                                </button>
                            ))}
                        </div>
                    )}
                    {!doneItem && (
                        <button type="button" disabled={saving} onClick={nihil} className="min-h-11 w-full rounded-xl bg-white px-4 text-xs font-bold text-slate-600 ring-1 ring-slate-200 active:scale-95 disabled:opacity-50">
                            Tidak ada kelas hari ini (Nihil)
                        </button>
                    )}
                </div>
            )}

            {!submitted && boleh && !selected && !sumberTersedia && !doneItem && (
                <div className="mt-2 space-y-2">
                    <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm leading-relaxed text-amber-900">
                        {sumberMasalah || 'Data siswa belum tersedia.'}
                    </p>
                    {tersedia ? (
                        <button type="button" disabled={saving || loadingKelas} onClick={() => muatKelas(true)} className="min-h-11 w-full rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-slate-200 active:scale-95 disabled:opacity-50">
                            {loadingKelas ? 'Memuat ulang...' : 'Coba muat ulang kelas'}
                        </button>
                    ) : (
                        <p className="text-sm font-semibold text-slate-700">Hubungi admin untuk menghubungkan data siswa.</p>
                    )}
                </div>
            )}

            {!submitted && boleh && selected && (
                <div className="mt-2 space-y-2">
                    <fieldset aria-label="Status siswa" disabled={Boolean(konfirmasi) || saving} className={konfirmasi ? 'hidden' : 'min-w-0 space-y-2'}>
                    <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900">{labelKelas(selected)}</p>
                                <p className="mt-0.5 text-xs text-slate-600">Tandai status setiap siswa, lalu periksa ringkasan.</p>
                            </div>
                            <button type="button" onClick={gantiKelas} className="min-h-11 shrink-0 rounded-lg bg-white px-3 text-xs font-bold text-slate-600 ring-1 ring-slate-200 active:scale-95">Ganti kelas</button>
                        </div>
                        {lastSaved && (
                            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                                <p className="text-xs font-bold text-amber-900">Mode koreksi</p>
                                <p className="mt-0.5 text-xs text-amber-800">
                                    Kelas ini sudah diisi oleh {lastSaved.oleh || 'petugas'} pukul {lastSaved.done_at}. Data sebelumnya akan diganti.
                                </p>
                                <label htmlFor="alasan-koreksi" className="mt-2 block text-xs font-bold text-amber-900">
                                    Alasan perubahan <span className="text-rose-600">*</span>
                                </label>
                                <input
                                    id="alasan-koreksi"
                                    value={alasan}
                                    onChange={(e) => { setAlasan(e.target.value); setDirty(true); }}
                                    placeholder="Contoh: koreksi status setelah surat dokter"
                                    className="input-field mt-1 h-11 w-full text-xs"
                                    maxLength={255}
                                    aria-label="Alasan perubahan absen siswa"
                                />
                                <p className="mt-1 text-xs text-amber-700">Minimal 5 karakter.</p>
                            </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-slate-700">{siswa.length} siswa</p>
                            <button type="button" onClick={semuaHadir} className="min-h-11 rounded-lg bg-white px-3 text-xs font-bold text-primary ring-1 ring-slate-200 active:scale-95">Semua hadir</button>
                        </div>
                        <p className="mt-1 rounded-lg bg-slate-50 px-2.5 py-2 text-xs leading-relaxed text-slate-700">Hadir {statusCounts.hadir} · Telat {statusCounts.telat} · Izin {statusCounts.izin} · Sakit {statusCounts.sakit} · Alpa {statusCounts.alpa}</p>
                        <input
                            value={cariSiswa}
                            onChange={(e) => setCariSiswa(e.target.value)}
                            placeholder="Cari nama atau NIS…"
                            className="input-field h-11 w-full text-xs"
                        />
                    </div>

                    {loadingSiswa ? (
                        <p className="py-4 text-center text-xs text-slate-600">Memuat siswa...</p>
                    ) : siswa.length === 0 ? (
                        <p className="py-4 text-center text-xs text-slate-600">Tidak ada data siswa untuk kelas ini.</p>
                    ) : (
                        <ul className="max-h-[45dvh] space-y-1.5 overflow-y-auto pr-0.5">
                            {siswaTampil.map((s) => (
                                <li key={s.nis} className="rounded-xl bg-slate-50 px-3 py-2">
                                    <div className="min-w-0">
                                        <p className="break-words text-sm font-bold leading-snug text-slate-900">{s.nama}</p>
                                        <p className="break-words text-xs text-slate-700">NIS {s.nis}</p>
                                    </div>
                                    <div className="mt-2 grid grid-cols-3 gap-2 min-[400px]:grid-cols-5">
                                        {URUT_STATUS.map((st) => (
                                            <button
                                                key={st}
                                                type="button"
                                                aria-label={`${s.nama}: ${STATUS_SISWA[st].label}`}
                                                aria-pressed={s.status === st}
                                                onClick={() => ubahStatus(s.nis, st)}
                                                className={`min-h-11 w-full rounded-lg border px-0.5 text-[11px] font-bold leading-tight transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${s.status === st ? STATUS_SISWA[st].cls : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
                                            >
                                                {STATUS_SISWA[st].label}
                                            </button>
                                        ))}
                                    </div>
                                    {['izin', 'sakit'].includes(s.status) && (
                                        <input
                                            value={s.keterangan}
                                            onChange={(e) => ubahKeterangan(s.nis, e.target.value)}
                                            placeholder="Keterangan (wajib)"
                                            maxLength={255}
                                            aria-label={`Keterangan ${s.nama}`}
                                            className="mt-1.5 block w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-emerald-500 focus:ring-emerald-500"
                                        />
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                    {!loadingSiswa && siswa.length > 0 && siswaTampil.length === 0 && (
                        <p className="rounded-xl bg-slate-50 px-3 py-3 text-center text-sm text-slate-700">Nama atau NIS tidak ditemukan. Periksa kata pencarian.</p>
                    )}
                    </fieldset>

                    {konfirmasi ? (
                        <div className="rounded-xl border border-slate-200 bg-white p-3">
                            <h3 ref={reviewHeading} tabIndex={-1} className="scroll-mt-24 text-sm font-bold text-slate-800">Ringkasan {labelKelas(konfirmasi.kelas)}</h3>
                            <p className="mt-1 text-sm text-slate-600">
                                Hadir {konfirmasi.counts.hadir} · Telat {konfirmasi.counts.telat} · Izin {konfirmasi.counts.izin} · Sakit {konfirmasi.counts.sakit} · Alpa {konfirmasi.counts.alpa}
                            </p>
                            {konfirmasi.counts.alpa > 0 && <p className="mt-1 text-xs font-semibold text-rose-600">Ada {konfirmasi.counts.alpa} siswa alpa. Periksa kembali.</p>}
                            {lastSaved && (
                                <p className="mt-1 text-xs text-amber-800">Alasan koreksi: {konfirmasi.alasan}</p>
                            )}
                            <div className="mt-2 grid gap-2 min-[360px]:grid-cols-2">
                                <button type="button" disabled={saving} onClick={() => setKonfirmasi(null)} className="btn-secondary min-h-11">Periksa lagi</button>
                                <button type="button" disabled={saving} onClick={kirim} className="btn-primary min-h-11">
                                    {saving ? 'Menyimpan...' : (lastSaved ? 'Simpan koreksi' : 'Simpan')}
                                </button>
                            </div>
                        </div>
                    ) : (
                        <button type="button" disabled={saving || loadingSiswa || siswa.length === 0 || (lastSaved && alasan.trim().length < 5)} onClick={siapkanSimpan} className="min-h-12 w-full rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-primary/25 active:scale-95 disabled:opacity-50">
                            {lastSaved ? 'Periksa & simpan koreksi' : 'Periksa & simpan'}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}

function SiswaTerlambatCard({ slotId, lateStudents = [], submitted = false, doneAt = null, tersedia = true }) {
    const [open, setOpen] = useState(false);
    const [classes, setClasses] = useState([]);
    const [loadingKelas, setLoadingKelas] = useState(false);
    const [tingkat, setTingkat] = useState('');
    const [jurusan, setJurusan] = useState('');
    const [classId, setClassId] = useState('');
    const [students, setStudents] = useState([]);
    const [loadingSiswa, setLoadingSiswa] = useState(false);
    const [search, setSearch] = useState('');
    const [keterangan, setKeterangan] = useState('');
    const [selectedNis, setSelectedNis] = useState(new Set());
    const [savingBatch, setSavingBatch] = useState(false);
    const [deletingId, setDeletingId] = useState(null);
    const [err, setErr] = useState('');
    const [studentLoadFailed, setStudentLoadFailed] = useState(false);

    const grades = [...new Set(classes.map((c) => String(c.grade ?? '')).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const majors = [...new Set(classes
        .filter((c) => !tingkat || String(c.grade ?? '') === tingkat)
        .map((c) => String(c.major_name ?? ''))
        .filter(Boolean))]
        .sort();
    const classOptions = classes.filter((c) => (
        (!tingkat || String(c.grade ?? '') === tingkat)
        && (!jurusan || String(c.major_name ?? '') === jurusan)
    ));
    const selectedClass = classes.find((c) => String(c.id) === String(classId)) || null;
    const recorded = new Set(lateStudents.map((row) => String(row.nis)));
    const statusText = submitted
        ? 'Laporan terkirim'
        : doneAt
            ? `Sudah dicatat ${doneAt}`
            : lateStudents.length > 0
                ? 'Sudah dicatat'
                : 'Belum dicatat';
    const statusClass = submitted || doneAt || lateStudents.length > 0 ? 'text-emerald-700' : 'text-amber-700';
    const filtered = students.filter((row) => {
        const q = search.trim().toLowerCase();

        return q === '' || String(row.nama).toLowerCase().includes(q) || String(row.nis).includes(q);
    });

    const muatKelas = () => {
        if (!tersedia) return;
        if (loadingKelas) return;
        setLoadingKelas(true);
        setErr('');
        fetch(`${route('presensi.jadwal.kelas')}?jadwal_id=${encodeURIComponent(slotId)}`)
            .then((r) => bacaJson(r, 'Gagal memuat kelas. Coba lagi.'))
            .then((d) => {
                const rows = d.kelas || [];
                setClasses(rows);
                if (rows.length === 0) {
                    setErr('Belum ada kelas yang tersedia untuk jadwal piket ini. Hubungi admin jika kelas belum muncul.');
                    return;
                }
                if (rows.length === 1) {
                    setTingkat(String(rows[0].grade ?? ''));
                    setJurusan(String(rows[0].major_name ?? ''));
                }
            })
            .catch((error) => setErr(error.message === 'Failed to fetch' ? 'Koneksi terputus. Coba muat kelas lagi.' : error.message))
            .finally(() => setLoadingKelas(false));
    };

    const buka = () => {
        if (!tersedia) return;
        setErr('');
        setSearch('');
        setKeterangan('');
        setSelectedNis(new Set());
        setOpen(true);
        if (classes.length === 0) muatKelas();
    };

    const pilihKelas = (id) => {
        setErr('');
        setStudentLoadFailed(false);
        setClassId(id);
        setStudents([]);
        setSelectedNis(new Set());
        setSearch('');
        const c = classes.find((row) => String(row.id) === String(id));
        if (!c) return;

        setLoadingSiswa(true);
        const params = new URLSearchParams({
            jadwal_id: String(slotId),
            tingkat: String(c.grade ?? ''),
            kelas: c.name ?? '',
            jurusan: c.major_name ?? '',
            class_id: c.id ?? '',
        });

        fetch(`${route('presensi.jadwal.siswa')}?${params.toString()}`)
            .then((r) => bacaJson(r, 'Gagal memuat siswa. Coba lagi.'))
            .then((d) => {
                const rows = d.siswa || [];
                setStudents(rows);
            })
            .catch(() => {
                setStudentLoadFailed(true);
            })
            .finally(() => setLoadingSiswa(false));
    };

    const pilihSiswa = (row) => {
        const nis = String(row.nis);
        if (recorded.has(nis)) return;

        setSelectedNis((prev) => {
            const next = new Set(prev);
            if (next.has(nis)) {
                next.delete(nis);
            } else {
                next.add(nis);
            }

            return next;
        });
    };

    const simpanBatch = async () => {
        if (!selectedClass || selectedNis.size === 0) return;

        setSavingBatch(true);
        setErr('');
        try {
            const geo = await getPos();
            const rows = students
                .filter((row) => selectedNis.has(String(row.nis)))
                .map((row) => String(row.nis));

            router.post(route('presensi.piket.siswa-terlambat.batch'), {
                class_id: String(selectedClass.id),
                class_label: labelKelas(selectedClass),
                tingkat: String(selectedClass.grade ?? ''),
                kelas: selectedClass.name ?? '',
                jurusan: selectedClass.major_name ?? '',
                nis: rows,
                keterangan: keterangan || null,
                ...geo,
            }, {
                preserveScroll: true,
                onSuccess: () => {
                    setSelectedNis(new Set());
                    setSearch('');
                    setKeterangan('');
                    setErr('');
                    setOpen(false);
                },
                onError: (errs) => setErr(Object.values(errs || {}).flat()[0] || 'Gagal mencatat siswa terlambat.'),
                onFinish: () => setSavingBatch(false),
            });
        } catch (e) {
            setErr(e.message);
            setSavingBatch(false);
        }
    };

    const hapus = (row) => {
        setDeletingId(row.id);
        setErr('');
        router.delete(route('presensi.piket.siswa-terlambat.hapus', row.id), {
            preserveScroll: true,
            onError: (errs) => setErr(Object.values(errs || {}).flat()[0] || 'Gagal menghapus entry.'),
            onFinish: () => setDeletingId(null),
        });
    };

    const nihil = () => {
        setErr('');
        router.post(route('presensi.piket.siswa-terlambat.nihil'), {}, {
            preserveScroll: true,
            onError: (errs) => setErr(Object.values(errs || {}).flat()[0] || 'Gagal menyimpan status gerbang.'),
        });
    };

    return (
        <div className="border-t border-slate-100 pt-3">
            <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-slate-800">Siswa terlambat</p>
                <Badge tone={lateStudents.length > 0 ? 'amber' : 'slate'}>{lateStudents.length}</Badge>
            </div>
            <p className={`mt-1 text-xs font-semibold ${statusClass}`}>{statusText}</p>

            {lateStudents.length === 0 ? (
                <p className="mt-1 text-xs text-slate-600">{doneAt || submitted ? 'Tidak ada siswa terlambat.' : 'Belum ada siswa terlambat.'}</p>
            ) : (
                <ul className="mt-2 space-y-1.5">
                    {lateStudents.slice(0, 3).map((row) => (
                        <li key={row.id} className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                            <span className="min-w-0">
                                <span className="block truncate font-bold">{row.nama}</span>
                                <span className="block text-amber-800">{row.class_label} · {row.jam_terlambat}</span>
                            </span>
                            {!submitted && (
                                <button
                                    type="button"
                                    onClick={() => hapus(row)}
                                    disabled={deletingId === row.id}
                                    aria-label={`Hapus ${row.nama}`}
                                    className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            )}

            {lateStudents.length > 3 && (
                <button type="button" onClick={buka} className="mt-2 min-h-11 text-xs font-bold text-primary">
                    Lihat semua ({lateStudents.length})
                </button>
            )}

            {!submitted && (
                <div className="mt-2 space-y-2">
                    {tersedia ? (
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <button type="button" onClick={buka} className="btn-primary min-h-11 flex-1">
                                Tambah siswa terlambat
                            </button>
                            {lateStudents.length === 0 && !doneAt && (
                                <button type="button" onClick={nihil} className="btn-secondary min-h-11 flex-1">
                                    Tandai tidak ada siswa terlambat
                                </button>
                            )}
                        </div>
                    ) : (
                        <>
                            <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                                Pencatatan siswa terlambat butuh data siswa. Tandai &quot;tidak ada siswa terlambat&quot; bila tidak ada temuan.
                            </p>
                            {lateStudents.length === 0 && !doneAt && (
                                <button type="button" onClick={nihil} className="btn-secondary min-h-11 w-full">
                                    Tandai tidak ada siswa terlambat
                                </button>
                            )}
                        </>
                    )}
                </div>
            )}

            <Modal show={open} onClose={() => setOpen(false)} maxWidth="2xl" fitVisualViewport ariaLabel="Tambah siswa terlambat">
                <div className="min-h-0 overflow-y-auto overscroll-contain">
                    <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
                        <div>
                            <h3 className="text-base font-bold text-slate-800">Tambah siswa terlambat</h3>
                            <p className="mt-0.5 text-xs text-slate-600">Pilih kelas, lalu cari nama atau NIS.</p>
                        </div>
                        <button type="button" onClick={() => setOpen(false)} aria-label="Tutup" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100">
                            <X className="h-5 w-5" />
                        </button>
                    </div>

                    <div className="space-y-3 px-5 py-4">
                        {loadingKelas ? (
                            <p className="py-4 text-center text-sm text-slate-600">Memuat kelas...</p>
                        ) : classes.length === 0 ? (
                            <div className="space-y-2 py-4 text-center">
                                <p role="status" className="text-sm text-slate-600">{err || 'Data kelas belum tersedia.'}</p>
                                <button type="button" onClick={muatKelas} className="btn-secondary min-h-11">Coba lagi</button>
                            </div>
                        ) : (
                            <>
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <div>
                                        <label htmlFor="late-tingkat" className="form-label">Tingkat</label>
                                            <select id="late-tingkat" value={tingkat} disabled={loadingSiswa || savingBatch} onChange={(e) => { setTingkat(e.target.value); setJurusan(''); pilihKelas(''); }} className="select-field min-h-11 text-base">
                                            <option value="">Pilih tingkat</option>
                                            {grades.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
                                        </select>
                                    </div>
                                    {majors.length > 0 && (
                                        <div>
                                            <label htmlFor="late-jurusan" className="form-label">Jurusan</label>
                                            <select id="late-jurusan" value={jurusan} disabled={loadingSiswa || savingBatch} onChange={(e) => { setJurusan(e.target.value); pilihKelas(''); }} className="select-field min-h-11 text-base">
                                                <option value="">Semua jurusan</option>
                                                {majors.map((major) => <option key={major} value={major}>{major}</option>)}
                                            </select>
                                        </div>
                                    )}
                                    <div className={majors.length > 0 ? 'sm:col-span-2' : ''}>
                                        <label htmlFor="late-kelas" className="form-label">Kelas</label>
                                        <select id="late-kelas" value={classId} onChange={(e) => pilihKelas(e.target.value)} disabled={!tingkat || loadingSiswa || savingBatch} className="select-field min-h-11 text-base disabled:opacity-50">
                                            <option value="">Pilih kelas</option>
                                            {classOptions.map((c) => <option key={c.id} value={c.id}>{labelKelas(c)}</option>)}
                                        </select>
                                    </div>
                                </div>

                                {classId && (
                                    <div className="space-y-3">
                                        <div className="bg-white pb-2">
                                            <label htmlFor="late-cari" className="form-label">Cari siswa</label>
                                            <input
                                                id="late-cari"
                                                type="search"
                                                value={search}
                                                onChange={(e) => setSearch(e.target.value)}
                                                placeholder="Nama atau NIS"
                                                className="input-field min-h-11 w-full text-base sm:text-sm"
                                                enterKeyHint="search"
                                            />
                                        </div>

                                        <div>
                                            <label htmlFor="late-keterangan" className="form-label">Keterangan (opsional)</label>
                                            <input
                                                id="late-keterangan"
                                                value={keterangan}
                                                onChange={(e) => setKeterangan(e.target.value)}
                                                placeholder="cth. datang 07:20"
                                                maxLength={255}
                                                className="input-field min-h-11 w-full text-base sm:text-sm"
                                            />
                                        </div>

                                        {loadingSiswa ? (
                                            <p className="py-4 text-center text-sm text-slate-600">Memuat siswa...</p>
                                        ) : studentLoadFailed ? (
                                            <div className="space-y-2 text-center">
                                                <p role="alert" className="text-sm text-rose-700">Daftar siswa gagal dimuat.</p>
                                                <button type="button" onClick={() => pilihKelas(classId)} className="btn-secondary min-h-11">Coba lagi</button>
                                            </div>
                                        ) : filtered.length === 0 ? (
                                            <p className="py-4 text-center text-sm text-slate-600">
                                                {students.length === 0 ? 'Belum ada siswa di kelas ini.' : 'Nama atau NIS tidak ditemukan.'}
                                            </p>
                                        ) : (
                                            <ul className="space-y-1.5">
                                                {filtered.map((row) => {
                                                    const sudah = recorded.has(String(row.nis));
                                                    const dipilih = selectedNis.has(String(row.nis));
                                                    return (
                                                        <li key={row.nis}>
                                                            <button
                                                                type="button"
                                                                onClick={() => pilihSiswa(row)}
                                                                disabled={sudah || savingBatch}
                                                                aria-pressed={dipilih}
                                                                className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left disabled:cursor-default disabled:bg-slate-50 ${dipilih ? 'border-primary bg-primary/5' : 'border-slate-200 hover:bg-slate-50'}`}
                                                            >
                                                                <span className="min-w-0">
                                                                    <span className="block truncate text-sm font-bold text-slate-800">{row.nama}</span>
                                                                    <span className="block text-xs text-slate-600">NIS {row.nis}</span>
                                                                </span>
                                                                <span className={`shrink-0 text-xs font-bold ${sudah ? 'text-emerald-700' : dipilih ? 'text-primary' : 'text-slate-600'}`}>
                                                                    {sudah ? 'Tercatat' : dipilih ? 'Dipilih' : 'Pilih'}
                                                                </span>
                                                            </button>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        )}
                                    </div>
                                )}
                            </>
                        )}

                        {err && classes.length > 0 && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{err}</p>}
                    </div>

                    {classId && (
                        <div className="border-t border-border px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                            <div className="flex items-center justify-between gap-3">
                                <p className="text-xs font-semibold text-slate-600">{selectedNis.size} siswa dipilih</p>
                                <button type="button" onClick={simpanBatch} disabled={selectedNis.size === 0 || savingBatch} className="btn-primary min-h-11 px-4">
                                    {savingBatch ? 'Menyimpan...' : `Simpan${selectedNis.size ? ` (${selectedNis.size})` : ''}`}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </Modal>
        </div>
    );
}

function RoundCard({ round, hhmm, sending, onDone }) {
    const [alasan, setAlasan] = useState('');
    const selesai = Boolean(round.selesai_at);
    const belumDibuka = hhmm < round.jendela_mulai;
    const terlambat = hhmm > round.jendela_selesai;

    return (
        <div className="rounded-xl border border-slate-200 px-3 py-2">
            <div className="flex items-start justify-between gap-2">
                <div>
                    <p className="text-sm font-bold text-slate-800">Fase {round.putaran}{round.area ? ` · ${round.area}` : ''}</p>
                    <p className="text-xs text-slate-600">Jendela {round.jendela_mulai}–{round.jendela_selesai}</p>
                </div>
                <span className={`shrink-0 text-xs font-bold ${selesai ? 'text-emerald-700' : terlambat ? 'text-rose-600' : 'text-slate-600'}`}>
                    {selesai ? `Selesai ${round.selesai_at}` : belumDibuka ? 'Terkunci' : terlambat ? 'Lewat jendela' : 'Dibuka'}
                </span>
            </div>

            {!selesai && !belumDibuka && (
                <div className="mt-2 space-y-2">
                    {terlambat && (
                        <input
                            value={alasan}
                            onChange={(e) => setAlasan(e.target.value)}
                            placeholder="Alasan terlewat (wajib, min. 10 karakter)"
                            className="input-field h-11 w-full text-xs"
                        />
                    )}
                    <button
                        type="button"
                        disabled={sending || (terlambat && alasan.trim().length < 10)}
                        onClick={() => onDone(round.id, terlambat ? alasan : null)}
                        className="min-h-11 w-full rounded-xl bg-white text-sm font-bold text-primary ring-1 ring-primary/25 disabled:opacity-50"
                    >
                        Selesaikan fase
                    </button>
                </div>
            )}
        </div>
    );
}

function PosItem({ pos, log, submitted, sending, onSave }) {
    const [nihil, setNihil] = useState(false);
    const [jumlah, setJumlah] = useState('');
    const [catatan, setCatatan] = useState('');

    if (log?.done_at) {
        const bagian = [log.nihil ? 'Nihil' : null, log.jumlah != null ? `${log.jumlah} siswa` : null, log.catatan]
            .filter(Boolean)
            .join(' · ');

        return (
            <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <span className="font-bold">{pos.nama}</span>, tercatat {log.done_at}
                {bagian ? `: ${bagian}` : ''}
                {log.sumber === 'override' && <span className="ml-1 text-slate-600">(diisi admin)</span>}
            </div>
        );
    }

    if (submitted) {
        return <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">{pos.nama} · Belum tercatat</p>;
    }

    return (
        <div className="rounded-xl border border-slate-200 px-3 py-2">
            <p className="text-sm font-bold text-slate-800">
                {pos.nama}
                {pos.is_wajib && <span className="ml-1 text-xs font-semibold text-rose-600">wajib</span>}
            </p>
            <p className="text-xs text-slate-600">Jendela {pos.jam_mulai}–{pos.jam_selesai}</p>
            <label className="mt-2 flex items-center gap-2 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={nihil} onChange={(e) => setNihil(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary" />
                Nihil (tidak ada temuan)
            </label>
            <div className="mt-2 grid gap-2 min-[390px]:grid-cols-[6rem_minmax(0,1fr)]">
                <label className="text-sm font-medium text-slate-700">Jumlah
                    <input type="number" min="0" value={jumlah} onChange={(e) => setJumlah(e.target.value)} className="input-field mt-1 min-h-11 min-w-0" disabled={nihil} />
                </label>
                <label className="min-w-0 text-sm font-medium text-slate-700">Catatan (opsional)
                    <input type="text" value={catatan} onChange={(e) => setCatatan(e.target.value)} className="input-field mt-1 min-h-11 min-w-0" />
                </label>
                <button type="button" disabled={sending} onClick={() => onSave(pos.id, { nihil, jumlah: jumlah === '' ? null : Number(jumlah), catatan: catatan || null })} className="min-h-11 rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-primary/25 disabled:opacity-50 min-[390px]:col-span-2">
                    Catat
                </button>
            </div>
        </div>
    );
}

export default function Piket({ piket, pegawai = null, butuhMasuk = false, jadwalPiketHariIni = null, guruUnit = [], guruUnitAll = [], jadwalGuru = [], slotKosong = [], mapelUnit = [], absensiSiswa = [], siswaTersedia = true }) {
    const { auth, flash = {}, errors = {} } = usePage().props;
    const now = useNowEveryMinute();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const [sending, setSending] = useState(false);
    const [locErr, setLocErr] = useState(null);
    const [submitErr, setSubmitErr] = useState(null);
    const submitErrRef = useRef(null);
    const [terlambat, setTerlambat] = useState(0);
    const [absenForm, setAbsenForm] = useState({ guru_pegawai_id: '', nama_guru: '', slot_jadwal_id: '', status_absen: '', keterangan_absen: '' });
    const [absenManual, setAbsenManual] = useState(false);
    const [kkForm, setKkForm] = useState(() => ({ ...EMPTY_KK_FORM }));
    const [kkFormOpen, setKkFormOpen] = useState(false);
    const kkFormRef = useRef(null);
    const kkAddRef = useRef(null);
    const kkSlot = slotKosong.find((s) => String(s.jadwal_id) === String(kkForm.slot_jadwal_id));
    const kkManual = kkForm.slot_jadwal_id === 'manual' || slotKosong.length === 0;
    const [insidenForm, setInsidenForm] = useState({ jenis_insiden: '', tindakan: '' });
    const [assignmentVersion, setAssignmentVersion] = useState(piket?.assignment_version ?? 1);
    const [assignmentBanner, setAssignmentBanner] = useState(false);
    const submitErrMsg = submitErr || errors.laporan || errors.round;

    useEffect(() => {
        if (submitErrMsg && submitErrRef.current) {
            submitErrRef.current.scrollIntoView({ block: 'center' });
        }
    }, [submitErrMsg]);

    useEffect(() => {
        if (piket?.assignment_version) {
            setAssignmentVersion(piket.assignment_version);
            setAssignmentBanner(false);
        }
    }, [piket?.assignment_version]);

    useEffect(() => {
        if (!piket || piket.laporan?.status === 'submitted') return undefined;

        let cancelled = false;
        const check = async () => {
            if (document.visibilityState !== 'visible') return;
            try {
                const response = await fetch(route('presensi.piket.assignment-version'), {
                    headers: { Accept: 'application/json' },
                });
                if (!response.ok) return;
                const data = await response.json();
                if (!cancelled && Number(data.version) !== Number(assignmentVersion)) {
                    setAssignmentBanner(true);
                }
            } catch {
                // Abaikan gangguan jaringan; banner hanya untuk perubahan pembagian.
            }
        };

        const timer = window.setInterval(check, 5 * 60 * 1000);
        const onVisibility = () => {
            if (document.visibilityState === 'visible') check();
        };
        document.addEventListener('visibilitychange', onVisibility);

        return () => {
            cancelled = true;
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [piket, assignmentVersion]);

    const reloadTugas = () => {
        router.reload({
            only: ['piket', 'guruUnitAll', 'absensiSiswa'],
            preserveState: true,
            preserveScroll: true,
        });
    };

    if (!piket) {
        if (butuhMasuk) {
            return (
                <MobileLayout user={auth.user}>
                    <Head title="Piket" />
                    <Card>
                        <div className="flex items-start gap-3">
                            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                            <div>
                                <p className="text-base font-bold text-slate-900">Mulai dengan presensi masuk</p>
                                <p className="mt-1 text-sm leading-relaxed text-slate-700">Setelah presensi masuk tercatat, checklist piket hari ini akan terbuka.</p>
                                {jadwalPiketHariIni && (
                                    <div className="mt-3 rounded-xl bg-white px-3 py-2 text-sm text-slate-700 ring-1 ring-slate-200">
                                        <p className="font-mono font-bold tabular-nums text-slate-900">{jadwalPiketHariIni.jam_mulai}-{jadwalPiketHariIni.jam_selesai}</p>
                                        {(jadwalPiketHariIni.lokasi || jadwalPiketHariIni.unit) && (
                                            <p className="mt-0.5">{[jadwalPiketHariIni.lokasi, jadwalPiketHariIni.unit].filter(Boolean).join(' · ')}</p>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                        <Link href={route('presensi.absen')} className="mt-4 flex min-h-12 items-center justify-center rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white transition-transform active:scale-[0.99]">
                            Absen masuk
                        </Link>
                    </Card>
                </MobileLayout>
            );
        }
        return (
            <MobileLayout user={auth.user}>
                <Head title="Piket" />
                <Empty icon={ClipboardCheck} title="Tidak ada jadwal piket" subtitle="Halaman ini hanya untuk petugas piket hari ini." />
                <Link href={route('presensi.dashboard')} className="mt-4 inline-flex items-center text-sm font-semibold text-primary">
                    <ArrowLeft className="mr-1 h-4 w-4" /> Kembali ke beranda
                </Link>
            </MobileLayout>
        );
    }

    const { slot, windows, laporan, wajib, label } = piket;
    const v2 = Boolean(piket.v2);
    const area = piket.area;
    const team = piket.team ?? [];
    const posList = piket.pos ?? [];
    const posLogs = piket.pos_logs ?? {};
    const lateStudents = piket.late_students ?? [];
    const gatePos = posList.find((pos) => /gerbang/i.test(String(pos.nama ?? ''))) || null;
    const blockReason = piket.block_reason;
    const templates = piket.templates ?? [];
    const rounds = piket.rounds ?? [];
    const areaRounds = area ? rounds.filter((r) => r.area_id === area.id) : [];
    const roundDone = areaRounds.filter((r) => Boolean(r.selesai_at)).length;
    const roundTotal = areaRounds.length;
    const tplAktif = (kode) => !v2 || templates.some((t) => t.kode === kode);
    const items = laporan?.items ?? {};
    const kkEntries = items.kelas_kosong?.entries ?? [];
    const kkNihil = Boolean(items.kelas_kosong?.nihil);
    const done = (kode) => Boolean(items[kode]?.done_at);
    const doneCount = wajib.filter(done).length;
    const progressPercent = wajib.length > 0 ? Math.round((doneCount / wajib.length) * 100) : 0;
    const blockers = piket.blockers ?? {};
    const fallbackMissing = wajib
        .filter((kode) => !done(kode))
        .map((kode) => ({ kode, label: label[kode] ?? kode }));
    const missingItems = (blockers.items ?? []).length > 0 ? blockers.items : fallbackMissing;
    const missingAbsen = (blockers.absen_missing ?? []).length > 0
        ? blockers.absen_missing
        : (piket.absen_coverage?.missing ?? []);
    const pendingRounds = blockers.rounds ?? [];
    const pendingPos = blockers.pos ?? [];
    const hasBlockers = missingItems.length > 0 || missingAbsen.length > 0 || pendingRounds.length > 0 || pendingPos.length > 0;
    const linkForTask = (kode) => kode === 'gerbang' && v2
        ? (posList.length ? 'pos-gerbang' : null)
        : TASK_TARGETS[kode];
    const pendingTasks = [
        ...missingItems.map(({ kode, label }) => ({
            key: kode,
            label,
            target: linkForTask(kode),
        })),
        ...(missingAbsen.length ? [{ key: 'kelas', label: `Kelas belum diabsen: ${missingAbsen.join(', ')}`, target: tplAktif('absen_siswa') ? 'absen-siswa' : null }] : []),
        ...pendingRounds.map((round) => ({
            key: `fase-${round.id}`,
            label: `Fase ${round.putaran} · ${round.jendela_mulai}–${round.jendela_selesai}`,
            target: areaRounds.some((item) => item.id === round.id) ? `piket-fase-${round.id}` : null,
        })),
        ...pendingPos.map((nama) => {
            const pos = posList.find((item) => item.nama === nama);
            return {
                key: `pos-${nama}`,
                label: pos ? nama : `${nama} · koordinasikan dengan petugas pos atau admin`,
                target: pos ? `piket-pos-${pos.id}` : null,
            };
        }),
    ];
    const submitted = laporan?.status === 'submitted';
    const inWin = (w) => hhmm >= w[0] && hhmm <= w[1];
    // Jalur remedial: admin bisa membuka seksi Pagi di luar jendelanya.
    const pagiOpen = inWin(windows.pagi) || Boolean(laporan?.unlocked_at);
    const kbmMulai = hhmm >= windows.kbm[0];
    const submitAfter = piket.submit_after ?? windows.sore[0];
    const teachingWindows = piket.teaching_windows ?? [];
    const soreMulai = hhmm >= submitAfter;
    const submitLabel = !soreMulai
        ? `Kirim laporan pukul ${submitAfter}`
        : hasBlockers || blockReason
            ? 'Selesaikan tugas yang belum'
            : 'Kirim laporan piket';
    const errMsg = locErr
        || errors.geofence
        || errors.presensi
        || errors.conflict
        || errors.kode
        || errors.guru_pegawai_id
        || errors.keterangan_absen
        || errors.terlambat
        || Object.values(errors || {})[0];


    const kirim = async (payload, { geo = true, onSuccess } = {}) => {
        setLocErr(null);
        setSending(true);
        try {
            const pos = geo ? await getPos() : {};
            router.post(route('presensi.piket.item'), { ...payload, ...pos }, {
                preserveScroll: true,
                onSuccess,
                onError: (errs) => setLocErr(Object.values(errs || {}).flat()[0] || 'Gagal menyimpan piket.'),
                onFinish: () => setSending(false),
            });
        } catch (e) {
            setLocErr(e.message);
            setSending(false);
        }
    };

    const kirimPos = async (posId, payload) => {
        setLocErr(null);
        setSending(true);
        try {
            const geo = await getPos();
            router.post(route('presensi.piket.pos'), { pos_id: posId, ...payload, ...geo }, {
                preserveScroll: true,
                onError: (errs) => setLocErr(Object.values(errs || {}).flat()[0] || 'Gagal menyimpan piket.'),
                onFinish: () => setSending(false),
            });
        } catch (e) {
            setLocErr(e.message);
            setSending(false);
        }
    };

    const kirimRound = async (roundId, alasan) => {
        setLocErr(null);
        setSending(true);
        try {
            const geo = await getPos();
            router.post(route('presensi.piket.round', roundId), { alasan, ...geo }, {
                preserveScroll: true,
                onError: (errs) => setLocErr(Object.values(errs || {}).flat()[0] || 'Gagal menyimpan piket.'),
                onFinish: () => setSending(false),
            });
        } catch (e) {
            setLocErr(e.message);
            setSending(false);
        }
    };

    const submit = () => {
        setSubmitErr(null);
        setSending(true);
        router.post(route('presensi.piket.submit'), {}, {
            preserveScroll: true,
            onError: (errs) => setSubmitErr(Object.values(errs || {}).flat()[0] || 'Laporan gagal dikirim. Data yang sudah dicatat tetap tersimpan. Coba lagi.'),
            onFinish: () => setSending(false),
        });
    };

    const hapusEntry = (kode, index) => {
        if (!window.confirm('Hapus catatan ini?')) return;
        setSending(true);
        router.post(route('presensi.piket.hapus'), { kode, index }, { preserveScroll: true, onFinish: () => setSending(false) });
    };

    const openKkForm = () => {
        setLocErr(null);
        setKkForm({ ...EMPTY_KK_FORM });
        setKkFormOpen(true);
        requestAnimationFrame(() => kkFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    };

    const closeKkForm = () => {
        setLocErr(null);
        setKkForm({ ...EMPTY_KK_FORM });
        setKkFormOpen(false);
    };

    const finishKkSave = () => {
        setKkForm({ ...EMPTY_KK_FORM });
        setKkFormOpen(false);
        requestAnimationFrame(() => kkAddRef.current?.focus());
    };

    // Tombol ✕ kecil di tiap entry list (cek guru / kelas kosong / insiden);
    // sembunyi setelah laporan dikirim (server juga menolak).
    const HapusBtn = ({ kode, index }) => submitted ? null : (
        <button
            type="button"
            aria-label="Hapus catatan"
            disabled={sending}
            onClick={() => hapusEntry(kode, index)}
            className="ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/50 active:scale-95 disabled:opacity-50"
        >
            <X className="h-4 w-4" />
        </button>
    );

    return (
        <MobileLayout user={auth.user}>
            <Head title="Laporan Piket" />
            <div className="mx-auto w-full min-w-0 max-w-2xl pb-6 [&_button]:touch-manipulation [&_button]:select-none [&_input]:text-base [&_select]:text-base [&_textarea]:text-base">

            <div className="mb-5 px-1">
                <Link href={route('presensi.dashboard')} className="mb-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary transition-colors active:scale-95">
                    <ArrowLeft className="mr-1 h-4 w-4" /> Beranda
                </Link>
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 break-words">
                        <h1 className="text-2xl font-bold tracking-tight text-slate-950">Laporan piket</h1>
                        <p className="mt-0.5 text-sm text-slate-600">
                            {format(new Date(), 'EEEE, d MMMM yyyy', { locale: id })} ({slot.jam_mulai}-{slot.jam_selesai}){area ? ` · ${area.nama}` : ''}
                            {slot.unit ? ` ${slot.unit}` : ''}
                        </p>
                    </div>
                    <Link href={route('presensi.piket.riwayat')} className="inline-flex min-h-11 shrink-0 items-center rounded-xl bg-white px-3 text-sm font-bold text-primary ring-1 ring-slate-200 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20">
                        Riwayat
                    </Link>
                </div>
            </div>

            {flash.message && !submitted && <div role="status" className="mb-4 break-words rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">{flash.message}</div>}
            {errMsg && <div role="alert" className="mb-4 break-words rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{errMsg}</div>}

            <Card className="mb-4">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-sm font-bold text-slate-900">{doneCount} dari {wajib.length} tugas selesai</p>
                        {v2 && roundTotal > 0 && <p className="mt-0.5 text-xs font-medium text-slate-600">Fase {roundDone} dari {roundTotal} selesai</p>}
                    </div>
                    {submitted && <Badge tone="emerald" icon={CheckCircle2}>Terkirim</Badge>}
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Progres checklist piket" aria-valuemin={0} aria-valuemax={wajib.length} aria-valuenow={doneCount} aria-valuetext={`${doneCount} dari ${wajib.length} selesai`}>
                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progressPercent}%` }} />
                </div>
                {!submitted && hasBlockers && (
                    <a href="#tugas-belum-selesai" className="mt-3 flex min-h-11 items-center text-sm font-bold text-primary underline underline-offset-2">
                        Lihat tugas yang belum selesai
                    </a>
                )}
            </Card>

            {!submitted && (
                <nav aria-label="Lompat ke bagian tugas" className="mb-4 grid grid-cols-3 gap-2">
                    {[
                        ['piket-pagi', 'Pagi'],
                        ['piket-kbm', 'Jam belajar'],
                        ['kirim-laporan', 'Kirim'],
                    ].map(([target, text]) => (
                        <a key={target} href={`#${target}`} className="flex min-h-11 items-center justify-center rounded-xl bg-white px-2 text-sm font-bold text-primary ring-1 ring-slate-200 transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20">{text}</a>
                    ))}
                </nav>
            )}

            {v2 && team.length > 0 && (
                <Card className="mb-4">
                    <details>
                    <summary className="min-h-11 cursor-pointer py-3 text-sm font-bold text-slate-800">Tim piket · lihat anggota dan progres</summary>
                    <ul className="mt-2 space-y-1.5">
                        {team.map((t) => (
                            <li key={t.pegawai_id} className="flex items-start justify-between gap-3 text-sm leading-relaxed text-slate-700">
                                <span className="min-w-0">
                                    <span className={`font-semibold ${t.pegawai_id === pegawai?.id ? 'text-primary' : 'text-slate-800'}`}>{t.nama}</span>
                                    {t.area ? ` · ${t.area}` : ''}{t.peran === 'gerbang' ? ' · pos gerbang' : ''}
                                </span>
                                <span className="shrink-0 text-right text-xs font-medium tabular-nums text-slate-600">{t.submitted ? 'Terkirim' : `${t.selesai}/${t.wajib} tugas`}</span>
                            </li>
                        ))}
                    </ul>
                    </details>
                </Card>
            )}

            {v2 && posList.length > 0 && (
                <Card id="pos-gerbang" className="mb-4 scroll-mt-24 space-y-2">
                    <p className="text-sm font-bold text-slate-800">Pos & gerbang</p>
                    {posList.map((pos) => (
                        <div key={pos.id} id={`piket-pos-${pos.id}`} className="scroll-mt-24" tabIndex={-1}>
                            {pos.id === gatePos?.id
                                ? <SiswaTerlambatCard slotId={slot.id} lateStudents={lateStudents} submitted={submitted} doneAt={posLogs[pos.id]?.done_at || null} tersedia={siswaTersedia} />
                                : <PosItem pos={pos} log={posLogs[pos.id]} submitted={submitted} sending={sending} onSave={kirimPos} />}
                        </div>
                    ))}
                </Card>
            )}

            {submitted ? (
                <Card>
                    <div className="flex items-start gap-3">
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                        <div>
                            <p className="text-sm font-bold text-slate-800">Laporan terkirim dan terkunci.</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                                {piket.sesi?.status === 'complete'
                                    ? 'Sesi piket selesai. Terima kasih, tugas hari ini tercatat lengkap.'
                                    : 'Laporan Anda terkirim. Sesi masih menunggu petugas lain.'}
                            </p>
                        </div>
                    </div>
                </Card>
            ) : (
                <div className="space-y-4">
                    <section id="piket-pagi" aria-label="Tugas pagi" className="scroll-mt-24">
                        <SeksiHead icon={DoorOpen} title="Pagi" win={windows.pagi} state={done('gerbang') && done('cek_absen') && done('absen_siswa') ? 'done' : pagiOpen ? 'open' : 'locked'} />
                        {!inWin(windows.pagi) && pagiOpen && !submitted && (
                            <p className="mb-2 rounded-xl bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800">Admin membuka akses terlambat. Tugas Pagi bisa dilengkapi sampai laporan dikirim.</p>
                        )}
                        <Card className="space-y-4">
                            {!v2 && (
                                <div id="piket-gerbang" className="scroll-mt-24" tabIndex={-1}>
                                    <SiswaTerlambatCard slotId={slot.id} lateStudents={lateStudents} submitted={submitted} doneAt={items.gerbang?.done_at ? items.gerbang.done_at.substring(0, 5) : null} tersedia={siswaTersedia} />
                                </div>
                            )}

                            {tplAktif('cek_absen') && (
                            <div id="piket-cek-absen" className="scroll-mt-24 border-t border-slate-100 pt-3" tabIndex={-1}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-sm font-bold text-slate-800">Catatan keberadaan guru</p>
                                    {(items.cek_absen?.entries ?? []).length > 0 && (
                                        <Badge tone="slate">{(items.cek_absen?.entries ?? []).length} catatan</Badge>
                                    )}
                                </div>
                                <p className="mt-1 text-xs text-slate-600">Catat guru yang tidak terlihat. Jika alasannya belum diketahui, pilih “Guru tidak terlihat”.</p>
                                <p className="mt-1 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
                                    {!inWin(windows.pagi)
                                        ? `Cek pagi hanya dibuka pukul ${windows.pagi[0]}–${windows.pagi[1]}${hhmm > windows.pagi[1] ? '. Waktu cek pagi sudah lewat' : ''}. Catatan guru tetap bisa ditambahkan sampai laporan dikirim.`
                                        : 'Catatan guru bisa ditambahkan sampai laporan dikirim.'}
                                </p>
                                {!done('cek_absen') && (
                                    <button type="button" disabled={!pagiOpen || sending} onClick={() => kirim({ kode: 'cek_absen', mode: 'centang' })} className="mt-2 min-h-12 w-full rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-primary/25 active:scale-95 disabled:opacity-50">
                                        {sending ? '...' : 'Tandai cek pagi selesai'}
                                    </button>
                                )}
                                {!pagiOpen && !done('cek_absen') && hhmm > windows.pagi[1] && (
                                    <p className="mt-1 text-xs leading-relaxed text-amber-700">Perlu menandai cek pagi selesai? Minta admin membuka akses terlambat. Ini tidak menghalangi Anda menambahkan catatan guru.</p>
                                )}
                                {errMsg && (
                                    <p role="alert" className="mt-2 break-words rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                                        {errMsg}
                                    </p>
                                )}

                                {(items.cek_absen?.entries ?? []).length > 0 && (
                                    <div className="mt-3">
                                        <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Sudah dicatat</p>
                                        <ul className="mt-1.5 space-y-1.5">
                                            {(items.cek_absen.entries ?? []).map((e, i) => {

                                                return (
                                                    <li key={i} className="flex items-center justify-between gap-2 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2 text-xs text-slate-700">
                                                        <div className="min-w-0">
                                                            <span className="font-bold">{e.nama_guru}</span>
                                                            <span className="text-slate-600"> · {e.created_at?.substring(0, 5)}</span>
                                                            <span className="mt-0.5 block text-slate-600">
                                                                {e.status_absen ? `${ABSEN_STATUS_LABEL[e.status_absen] || e.status_absen} - ` : ''}{e.keterangan}
                                                            </span>

                                                            <PiketEvidence entry={e} />
                                                        </div>
                                                        <HapusBtn kode="cek_absen" index={i} />
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                )}

                                {!submitted && (
                                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                                        <p className="text-xs font-bold text-slate-800">Tambah catatan keberadaan guru</p>
                                        <p className="mt-0.5 text-xs text-slate-600">Pilih guru dan kondisi yang Anda lihat. Catatan ini tetap bisa ditambahkan setelah waktu cek pagi.</p>
                                        <div className="mt-2 grid grid-cols-1 gap-2">
                                            <select
                                                value={absenManual ? 'manual' : absenForm.guru_pegawai_id}
                                                onChange={(e) => {
                                                    const value = e.target.value;
                                                    if (value === 'manual') {
                                                        setAbsenManual(true);
                                                        setAbsenForm({ ...absenForm, guru_pegawai_id: '', nama_guru: '', slot_jadwal_id: '' });
                                                        return;
                                                    }
                                                    setAbsenManual(false);
                                                    setAbsenForm({ ...absenForm, guru_pegawai_id: value, nama_guru: '', slot_jadwal_id: '' });
                                                }}
                                                className={inputCls}
                                                aria-label="Guru berhalangan"
                                            >
                                                <option value="">Pilih guru</option>
                                                {guruUnitAll.map((g) => <option key={g.id} value={g.id}>{g.nama_lengkap}</option>)}
                                                <option value="manual">Guru tidak ada di daftar</option>
                                            </select>
                                            {absenManual && (
                                                <input value={absenForm.nama_guru} onChange={(e) => setAbsenForm({ ...absenForm, nama_guru: e.target.value })} placeholder="Nama guru (manual)" className={inputCls} maxLength={100} aria-label="Nama guru manual" />
                                            )}
                                            {!absenManual && absenForm.guru_pegawai_id && <label className={labelCls}>Jadwal yang diperiksa (opsional)
                                                <select value={absenForm.slot_jadwal_id || ''} onChange={e => setAbsenForm({ ...absenForm, slot_jadwal_id: e.target.value })} className={inputCls}>
                                                    <option value="">Keberadaan umum di unit</option>
                                                    {jadwalGuru.filter(j => String(j.pegawai_id) === String(absenForm.guru_pegawai_id)).map(j => <option key={j.id} value={j.id}>{j.kelas_label || 'Kelas belum diisi'} / {j.jam_mulai.slice(0, 5)}-{j.jam_selesai.slice(0, 5)}</option>)}
                                                </select>
                                            </label>}
                                            <select
                                                value={absenForm.status_absen}
                                                onChange={(e) => setAbsenForm({ ...absenForm, status_absen: e.target.value })}
                                                className={inputCls}
                                                aria-label="Status kehadiran guru"
                                            >
                                                <option value="">Apa yang Anda temukan?</option><option value="tidak_terlihat">Guru tidak terlihat</option>
                                                <option value="sakit">Sakit</option>
                                                <option value="izin">Izin</option>
                                                <option value="cuti">Cuti</option>
                                                <option value="alpa">Alpa</option>
                                                <option value="hadir">Hadir</option>
                                                <option value="lainnya">Lainnya</option>
                                            </select>
                                            <div className="flex gap-2">
                                                <input value={absenForm.keterangan_absen} onChange={(e) => setAbsenForm({ ...absenForm, keterangan_absen: e.target.value })} placeholder="Catatan wajib: lokasi dan yang Anda lihat" className={`${inputCls} min-w-0 flex-1`} maxLength={255} aria-label="Keterangan" />
                                                <button
                                                    type="button"
                                                    disabled={sending || !absenForm.keterangan_absen.trim() || !absenForm.status_absen || (!absenForm.guru_pegawai_id && !absenForm.nama_guru.trim())}
                                                    onClick={() => kirim({ kode: 'cek_absen', mode: 'tambah', ...absenForm })}
                                                    className="min-h-12 shrink-0 rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-slate-200 active:scale-95 disabled:opacity-50"
                                                >
                                                    Tambah catatan
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                            )}

                            {tplAktif('absen_siswa') && (
                            <AbsenSiswaCard
                                key={assignmentVersion}
                                jadwalId={slot.id}
                                sesiTersimpan={absensiSiswa}
                                doneItem={items.absen_siswa}
                                boleh={hhmm >= windows.pagi[0]}
                                submitted={submitted}
                                coverage={piket.v2 ? (piket.absen_coverage || null) : null}
                                banner={assignmentBanner}
                                onReload={reloadTugas}
                                tersedia={siswaTersedia}
                            />
                            )}
                        </Card>
                    </section>

                    <section id="piket-kbm" aria-label="Tugas jam belajar" className="scroll-mt-24">
                        <SeksiHead icon={BookOpen} title="Jam Belajar" win={windows.kbm} state={done('kelas_kosong') && done('buku') && done('insiden') ? 'done' : kbmMulai ? 'open' : 'locked'} />
                        <Card className="space-y-4">
                            {v2 && areaRounds.length > 0 && (
                                <div id="fase-area" className="scroll-mt-24 space-y-2 border-b border-slate-100 pb-3">
                                    <p className="text-sm font-bold text-slate-800">Putaran keliling area</p>
                                    {areaRounds.map((r) => (
                                        <div key={r.id} id={`piket-fase-${r.id}`} className="scroll-mt-24" tabIndex={-1}>
                                            <RoundCard round={r} hhmm={hhmm} sending={sending} onDone={kirimRound} />
                                        </div>
                                    ))}
                                </div>
                            )}
                            <div id="piket-kelas-kosong" className="scroll-mt-24" tabIndex={-1}>
                                <p className="text-sm font-bold text-slate-800">Isi kelas kosong</p>
                                {!submitted && kbmMulai && !kkNihil && kkEntries.length > 0 && !kkFormOpen && (
                                    <button
                                        ref={kkAddRef}
                                        type="button"
                                        disabled={sending}
                                        onClick={openKkForm}
                                        aria-expanded={false}
                                        aria-controls="kk-form"
                                        className="mt-2 min-h-11 w-full rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-primary/25 active:scale-95 disabled:opacity-50"
                                    >
                                        + Tambah kelas kosong lain
                                    </button>
                                )}
                                {!submitted && kbmMulai && !kkNihil && (kkEntries.length === 0 || kkFormOpen) && (
                                    <div id="kk-form" ref={kkFormRef} className="mt-2 space-y-2">
                                        {locErr && (
                                            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                                                {locErr}
                                            </p>
                                        )}
                                        <div>
                                            <label htmlFor="kk-slot" className={labelCls}>Kelas kosong</label>
                                            <select id="kk-slot" value={kkForm.slot_jadwal_id} onChange={(e) => setKkForm({ ...kkForm, slot_jadwal_id: e.target.value })} className={inputCls}>
                                                <option value="">Pilih dari jadwal hari ini</option>
                                                {slotKosong.length === 0 && <option value="" disabled>Tidak ada slot kosong, pakai input manual</option>}
                                                {slotKosong.map((s) => (
                                                    <option key={s.jadwal_id} value={s.jadwal_id}>
                                                        {s.kelas || 'Tanpa kelas'}{s.mapel ? `, ${s.mapel}` : ''} ({s.guru_nama}, {s.jam})
                                                    </option>
                                                ))}
                                                <option value="manual">Lainnya / input manual</option>
                                            </select>
                                        </div>
                                        {kkSlot && (
                                            <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                                                <span className="font-bold">{kkSlot.kelas || 'Tanpa kelas'}</span>
                                                {kkSlot.mapel ? `, ${kkSlot.mapel}` : ''} ({kkSlot.guru_nama})
                                            </div>
                                        )}
                                        {kkManual && (
                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                                <div>
                                                    <label htmlFor="kk-kelas" className={labelCls}>Kelas</label>
                                                    <input id="kk-kelas" value={kkForm.kelas} onChange={(e) => setKkForm({ ...kkForm, kelas: e.target.value })} placeholder="cth. VII-A" className={inputCls} maxLength={100} />
                                                </div>
                                                <div>
                                                    <label htmlFor="kk-mapel" className={labelCls}>Mapel</label>
                                                    <select id="kk-mapel" value={kkForm.mapel_id} onChange={(e) => setKkForm({ ...kkForm, mapel_id: e.target.value })} className={inputCls}>
                                                        <option value="">Pilih</option>
                                                        {mapelUnit.length === 0 && <option value="" disabled>Belum ada data mapel</option>}
                                                        {mapelUnit.map((m) => <option key={m.id} value={m.id}>{m.nama}</option>)}
                                                    </select>
                                                </div>
                                                <div>
                                                    <label htmlFor="kk-guru" className={labelCls}>Guru absen</label>
                                                    <select id="kk-guru" value={kkForm.guru_pegawai_id} onChange={(e) => setKkForm({ ...kkForm, guru_pegawai_id: e.target.value })} className={inputCls}>
                                                        <option value="">Pilih</option>
                                                        {guruUnit.length === 0 && <option value="" disabled>Belum ada guru lain di unit ini</option>}
                                                        {guruUnit.map((g) => <option key={g.id} value={g.id}>{g.nama_lengkap}</option>)}
                                                    </select>
                                                </div>
                                            </div>
                                        )}
                                        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                                            <input type="checkbox" checked={kkForm.ada_amanat} onChange={(e) => setKkForm({ ...kkForm, ada_amanat: e.target.checked })} className="h-5 w-5 rounded border-slate-300 text-primary focus:ring-primary/25" />
                                            Ada amanat dari guru
                                        </label>
                                        {kkForm.ada_amanat && (
                                            <div className="space-y-2 rounded-xl bg-slate-50 p-3">
                                                <div>
                                                    <label htmlFor="kk-jenis" className={labelCls}>Jenis amanat</label>
                                                    <select id="kk-jenis" value={kkForm.jenis_amanat} onChange={(e) => setKkForm({ ...kkForm, jenis_amanat: e.target.value })} className={inputCls}>
                                                        <option value="tugas">Beri tugas</option>
                                                        <option value="pelajari_halaman">Pelajari halaman</option>
                                                        <option value="lainnya">Lainnya</option>
                                                    </select>
                                                </div>
                                                <div>
                                                    <label htmlFor="kk-detail" className={labelCls}>Isi amanat</label>
                                                    <textarea id="kk-detail" rows="2" value={kkForm.detail_amanat} onChange={(e) => setKkForm({ ...kkForm, detail_amanat: e.target.value })} placeholder="cth. Kerjakan Latihan 3 hal. 45" className={inputCls} maxLength={1000} />
                                                </div>
                                                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                                                    <input type="checkbox" checked={kkForm.tersampaikan} onChange={(e) => setKkForm({ ...kkForm, tersampaikan: e.target.checked })} className="h-5 w-5 rounded border-slate-300 text-primary focus:ring-primary/25" />
                                                    Amanat tersampaikan ke kelas
                                                </label>
                                            </div>
                                        )}
                                        <div className="flex flex-wrap gap-2">
                                            <button type="button" disabled={sending || (!kkSlot && !(kkForm.kelas && kkForm.guru_pegawai_id))} onClick={() => { const { slot_jadwal_id: _drop, ...rest } = kkForm; kirim({ kode: 'kelas_kosong', mode: 'tambah', ...rest, ...(kkSlot ? { slot_jadwal_id: kkSlot.jadwal_id } : {}) }, { onSuccess: finishKkSave }); }} className="min-h-12 flex-1 rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-primary/25 active:scale-95 disabled:opacity-50">
                                                {sending ? '...' : kkEntries.length > 0 ? 'Catat kelas lain' : 'Catat kelas'}
                                            </button>
                                            {kkEntries.length === 0 && (
                                                <button type="button" disabled={sending} onClick={() => kirim({ kode: 'kelas_kosong', mode: 'nihil' }, { onSuccess: finishKkSave })} className="min-h-12 shrink-0 rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-slate-200 active:scale-95 disabled:opacity-50">
                                                    Nihil
                                                </button>
                                            )}
                                            {kkFormOpen && kkEntries.length > 0 && (
                                                <button type="button" disabled={sending} onClick={closeKkForm} className="min-h-12 shrink-0 rounded-xl bg-white px-4 text-sm font-bold text-slate-600 ring-1 ring-slate-200 active:scale-95 disabled:opacity-50">
                                                    Batal
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}
                                {!kbmMulai && !done('kelas_kosong') && <p className="mt-1 flex items-center gap-1 text-xs text-slate-600"><Clock3 className="h-3.5 w-3.5" /> Dibuka {windows.kbm[0]}.</p>}
                                {(items.kelas_kosong?.entries ?? []).length > 0 && (
                                    <ul className="mt-2 space-y-1.5">
                                        {(items.kelas_kosong.entries ?? []).map((e, i) => (
                                            <li key={i} className="flex items-start justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                                                <div className="min-w-0 break-words">
                                                    <span className="font-bold">{e.kelas}</span>{e.mapel ? `, ${e.mapel}` : ''} ({e.guru_nama})
                                                    {e.ada_amanat ? `: amanat ${e.jenis_amanat === 'tugas' ? 'tugas' : e.jenis_amanat === 'pelajari_halaman' ? 'pelajari halaman' : 'lainnya'}${e.tersampaikan ? ', tersampaikan' : ', belum tersampaikan'}` : ': tanpa amanat'}
                                                    <PiketEvidence entry={e} />
                                                </div>
                                                <HapusBtn kode="kelas_kosong" index={i} />
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                {items.kelas_kosong?.nihil && <p className="mt-1 text-xs font-semibold text-emerald-700">Nihil ({items.kelas_kosong.done_at?.substring(0, 5)}).</p>}
                            </div>

                            <div id="piket-buku" className="scroll-mt-24 border-t border-slate-100 pt-3" tabIndex={-1}>
                                <div className="flex items-center justify-between gap-3">
                                    <p className="text-sm font-bold text-slate-800">Buku piket terisi</p>
                                    {done('buku') ? <Badge tone="emerald" icon={CheckCircle2}>{items.buku.done_at?.substring(0, 5)}</Badge> : (
                                        <button type="button" disabled={!kbmMulai || sending} onClick={() => kirim({ kode: 'buku', mode: 'centang' })} className="min-h-12 rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-primary/25 active:scale-95 disabled:opacity-50">
                                            {sending ? '...' : 'Catat'}
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div id="piket-insiden" className="scroll-mt-24 border-t border-slate-100 pt-3" tabIndex={-1}>
                                <p className="text-sm font-bold text-slate-800">Insiden</p>
                                {!done('insiden') && kbmMulai && (
                                    <div className="mt-2 space-y-2">
                                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                            <div>
                                                <label htmlFor="ins-jenis" className={labelCls}>Jenis</label>
                                                <input id="ins-jenis" value={insidenForm.jenis_insiden} onChange={(e) => setInsidenForm({ ...insidenForm, jenis_insiden: e.target.value })} placeholder="cth. Sakit" className={inputCls} maxLength={100} />
                                            </div>
                                            <div>
                                                <label htmlFor="ins-tindakan" className={labelCls}>Tindakan</label>
                                                <input id="ins-tindakan" value={insidenForm.tindakan} onChange={(e) => setInsidenForm({ ...insidenForm, tindakan: e.target.value })} placeholder="cth. Antar ke UKS" className={inputCls} maxLength={1000} />
                                            </div>
                                        </div>
                                        <div className="flex gap-2">
                                            <button type="button" disabled={sending} onClick={() => kirim({ kode: 'insiden', mode: 'tambah', ...insidenForm })} className="min-h-12 flex-1 rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-primary/25 active:scale-95 disabled:opacity-50">
                                                {sending ? '...' : 'Catat insiden'}
                                            </button>
                                            <button type="button" disabled={sending} onClick={() => kirim({ kode: 'insiden', mode: 'nihil' })} className="min-h-12 shrink-0 rounded-xl bg-white px-4 text-sm font-bold text-primary ring-1 ring-slate-200 active:scale-95 disabled:opacity-50">
                                                Nihil
                                            </button>
                                        </div>
                                    </div>
                                )}
                                {(items.insiden?.entries ?? []).length > 0 && (
                                    <ul className="mt-2 space-y-1.5">
                                        {(items.insiden.entries ?? []).map((e, i) => (
                                            <li key={i} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                                                <span className="min-w-0"><span className="font-bold">{e.jenis}</span> ({e.created_at?.substring(0, 5)}): {e.tindakan}</span>
                                                <HapusBtn kode="insiden" index={i} />
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                {items.insiden?.nihil && <p className="mt-1 text-xs font-semibold text-emerald-700">Nihil ({items.insiden.done_at?.substring(0, 5)}).</p>}
                            </div>
                        </Card>
                    </section>

                    <section id="kirim-laporan" aria-label="Kirim laporan" className="scroll-mt-24 scroll-mb-24">
                        <SeksiHead icon={Send} title="Sore" win={[submitAfter, windows.sore[1]]} state={soreMulai ? 'open' : 'locked'} />
                        {submitErrMsg && (
                            <div ref={submitErrRef} role="alert" aria-live="assertive" className="mb-2 break-words rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold leading-snug text-rose-700">
                                {submitErrMsg}
                            </div>
                        )}
                        {blockReason && !hasBlockers && !submitErrMsg && <p className="mb-2 break-words rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{blockReason}</p>}
                        {hasBlockers && (
                            <section id="tugas-belum-selesai" tabIndex={-1} className="mb-3 scroll-mt-24 rounded-xl border border-slate-200 bg-white p-3">
                                <h3 className="text-sm font-bold text-slate-900">Tugas yang belum selesai</h3>
                                <ul className="mt-1 divide-y divide-slate-100 text-sm">
                                    {pendingTasks.map((task) => (
                                        <li key={task.key} className="break-words">
                                            {task.target
                                                ? <a href={`#${task.target}`} className="flex min-h-11 items-center py-2 font-semibold text-primary underline underline-offset-2">{task.label}</a>
                                                : <p className="py-2 text-slate-700">{task.label}</p>}
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        )}
                        <button type="button" disabled={!soreMulai || sending || hasBlockers || Boolean(blockReason)} onClick={submit} className="min-h-14 w-full rounded-xl bg-primary px-4 py-4 text-sm font-bold text-white transition-transform active:scale-[0.99] disabled:opacity-50">
                            {sending ? 'Mengirim...' : submitLabel}
                        </button>
                        {!soreMulai && <p className="mt-1 flex items-center gap-1 text-xs text-slate-600"><Clock3 className="h-3.5 w-3.5" /> Pengiriman dibuka {submitAfter}.</p>}
                    </section>
                </div>
            )}
            </div>
        </MobileLayout>
    );
}
