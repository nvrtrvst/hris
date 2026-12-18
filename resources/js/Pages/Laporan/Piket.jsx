import { PiketReview } from '@/Components/PiketObservation';
import React, { useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import AdminShell from '@/Layouts/AdminShell';
import { Button, Card, Input, Label, PageHeader, Select } from '@/Components/AdminUI';
import Modal from '@/Components/Modal';
import { Download, Printer, X } from 'lucide-react';

const STATUS_BADGE = {
    submitted: 'bg-emerald-50 text-emerald-700',
    draft: 'bg-amber-50 text-amber-700',
};

const SESSION_LABEL = {
    open: 'Sesi berjalan',
    incomplete: 'Sesi belum lengkap',
    complete: 'Sesi selesai',
};
const FILTER_CONTROL = 'min-h-11 min-w-0 max-w-full text-base sm:text-sm';

const IZIN_BADGE = {
    pending: 'bg-amber-50 text-amber-700',
    disetujui: 'bg-emerald-50 text-emerald-700',
    ditolak: 'bg-rose-50 text-rose-700',
};

const IZIN_LABEL = {
    pending: 'Izin pending',
    disetujui: 'Izin disetujui',
    ditolak: 'Izin ditolak',
};

const ABSEN_STATUS_LABEL = {
    tidak_terlihat: 'Guru tidak terlihat',
    sakit: 'Sakit',
    izin: 'Izin',
    cuti: 'Cuti',
    alpa: 'Alpa',
    hadir: 'Hadir',
    lainnya: 'Lainnya',
};

const KET_BADGE = {
    alpa_piket: 'bg-rose-50 text-rose-700',
    terlambat_lapor: 'bg-slate-100 text-slate-700',
};

const KET_LABEL = {
    alpa_piket: 'Alpa piket',
    terlambat_lapor: 'Terlambat lapor',
};

const EMPTY_IZIN = {
    jenis_izin: 'izin',
    tanggal_mulai: '',
    tanggal_selesai: '',
    alasan: '',
    bukti_foto: null,
    bukti_nama: '',
    dengan_surat_dokter: false,
};

const qualityText = (lap) => {
    if ((lap.pos_belum?.length ?? 0) > 0) return 'Pos belum';
    if ((lap.rounds ?? []).some((r) => !r.selesai_at)) return 'Fase belum selesai';
    if (lap.perlu_cek > 0) return 'Perlu cek';

    return '-';
};

function IzinBadge({ izin }) {
    if (!izin) return null;

    return (
        <Link
            href={route('pengajuan-izin.index')}
            className={`inline-flex min-h-11 items-center rounded-full px-3 text-xs font-bold ${IZIN_BADGE[izin.status] || 'bg-slate-100 text-slate-700'}`}
        >
            {IZIN_LABEL[izin.status] || 'Pengajuan izin'}
        </Link>
    );
}

function LaporanMobileCard({ lap, canUnlock, onOpen, onUnlock }) {
    const progress = lap.progress ?? {};

    return (
        <div className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
                    <p className="font-mono text-sm font-bold text-text-primary">{lap.tanggal}</p>
                    <p className="text-sm font-semibold text-text-primary">{lap.pegawai?.nama_lengkap || '-'}</p>
                    <p className="text-xs text-text-secondary">{lap.unit || '-'}{lap.area ? ` / ${lap.area}` : ''}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className={`inline-flex rounded-full px-2 py-1 text-xs font-bold ${STATUS_BADGE[lap.status] || STATUS_BADGE.draft}`}>
                        {lap.status === 'submitted' ? 'Terkirim' : 'Belum lengkap'}
                    </span>
                    {lap.status !== 'submitted' && lap.unlocked_at && <span className="text-xs font-bold text-sky-700">Jalur telat dibuka</span>}
                </div>
            </div>

            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-secondary">
                <span>Item {progress.item_done ?? lap.done}/{progress.item_total ?? lap.total}</span>
                <span>Pos {progress.pos_done ?? 0}/{progress.pos_total ?? 0}</span>
                <span>Fase {progress.round_done ?? 0}/{progress.round_total ?? 0}</span>
                {qualityText(lap) !== '-' && <span>{qualityText(lap)}</span>}
            </div>

            <div className="mt-3 flex flex-col gap-2">
                <button
                    type="button"
                    onClick={() => onOpen(lap)}
                    aria-label={`Lihat detail laporan ${lap.pegawai?.nama_lengkap || ''}, ${lap.tanggal}`}
                    className="btn-secondary min-h-11 w-full"
                >
                    Lihat detail
                </button>
                {canUnlock && lap.status !== 'submitted' && !lap.unlocked_at && (
                    <button
                        type="button"
                        onClick={() => onUnlock(lap)}
                        className="min-h-11 w-full rounded-lg bg-white px-3 text-sm font-bold text-amber-700 ring-1 ring-amber-200 hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40"
                    >
                        Buka jalur telat
                    </button>
                )}
            </div>

        </div>
    );
}

function EntryValidasi({ lapId, entry, idx, kode = 'kelas_kosong' }) {
    return <PiketReview lapId={lapId} entry={entry} index={idx} kode={kode} />;
}

function LegacyDetail({ lap, label }) {
    const items = lap.items || {};
    const gerbang = items.gerbang;
    const cek = items.cek_absen;
    const kk = items.kelas_kosong;
    const buku = items.buku;
    const insiden = items.insiden;

    return (
        <div className="space-y-3 text-sm">
            {gerbang?.done_at && (
                <p><span className="font-bold">{label.gerbang}:</span> {gerbang.done_at.substring(0, 5)} ({gerbang.terlambat_count ?? 0} terlambat)</p>
            )}
            {cek && (
                <div>
                    <p className="font-bold">{label.cek_absen}{cek.done_at ? ` (${cek.done_at.substring(0, 5)})` : ''}:</p>
                    {(cek.entries ?? []).length > 0 ? (
                        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-text-secondary">
                            {cek.entries.map((e, i) => {
                                const konflik = !e.verified_at && (e.konflik_presensi?.perlu_cek || e.validasi === 'perlu_cek');
                                const catatan = e.konflik_presensi?.catatan || e.validasi_catatan;

                                return (
                                    <li key={i}>
                                        {e.nama_guru} ({e.created_at?.substring(0, 5)}): {e.status_absen ? `${ABSEN_STATUS_LABEL[e.status_absen] || e.status_absen} - ` : ''}{e.keterangan}
                                        {konflik && <span className="ml-1 font-bold text-amber-700">Perlu dicek</span>}
                                        <PiketReview lapId={lap.id} entry={e} index={i} />
                                    </li>
                                );
                            })}
                        </ul>
                    ) : <p className="text-text-secondary">Cek awal tercatat.</p>}
                </div>
            )}
            {kk && (
                <div>
                    <p className="font-bold">{label.kelas_kosong}:</p>
                    {kk.nihil ? <p className="text-text-secondary">Nihil.</p> : (
                        <ul className="mt-1 space-y-1.5">
                            {(kk.entries ?? []).map((e, i) => (
                                <li key={i} className="rounded-lg bg-surface px-2.5 py-2 ring-1 ring-border">
                                    <p><span className="font-bold">{e.kelas}</span>{e.mapel ? `, ${e.mapel}` : ''} ({e.guru_nama})</p>
                                    {e.ada_amanat && <p className="mt-0.5 text-text-secondary">Amanat: {e.detail_amanat}{e.tersampaikan ? ' (tersampaikan)' : ' (belum tersampaikan)'}</p>}
                                    <div className="mt-1.5"><EntryValidasi lapId={lap.id} entry={e} idx={i} /></div>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
            {buku?.done_at && <p><span className="font-bold">{label.buku}:</span> {buku.done_at.substring(0, 5)}</p>}
            {insiden && (
                <div>
                    <p className="font-bold">{label.insiden}:</p>
                    {insiden.nihil ? <p className="text-text-secondary">Nihil.</p> : (
                        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-text-secondary">
                            {(insiden.entries ?? []).map((e, i) => (
                                <li key={i}>
                                    <p>{e.jenis} ({e.created_at?.substring(0, 5)}): {e.tindakan}</p>
                                    <div className="mt-1.5"><EntryValidasi lapId={lap.id} entry={e} idx={i} kode="insiden" /></div>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
}

function LaporanDetail({ lap, label, canConvert = false, onConvert = () => {} }) {
    if (lap.legacy) {
        return (
            <div className="space-y-3 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">Arsip laporan lama</p>
                <LegacyDetail lap={lap} label={label} />
            </div>
        );
    }

    const progress = lap.progress ?? {};
    const items = lap.items || {};
    const kk = items.kelas_kosong;
    const cek = items.cek_absen;
    const buku = items.buku;
    const insiden = items.insiden;
    const adaCatatanLain = kk || buku?.done_at || insiden;

    return (
        <div className="space-y-4 p-4 text-sm sm:p-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-slate-50 px-4 py-3 text-xs text-text-secondary">
                <span className="font-bold text-text-primary">{lap.sesi?.jam || '-'}</span>
                <span>{SESSION_LABEL[lap.sesi?.status] ?? 'Status sesi tidak tersedia'}</span>
                {lap.area && <span>{lap.area}</span>}
                {lap.peran && <span className="uppercase">{lap.peran}</span>}
                {lap.sesi?.petugas?.length > 0 && (
                    <span>Petugas: {lap.sesi.petugas.map((t) => `${t.nama}${t.area ? ` (${t.area})` : ''}`).join(' · ')}</span>
                )}
            </div>

            {cek && (
                <section className="overflow-hidden rounded-xl border border-border bg-white">
                    <header className="flex flex-wrap items-start justify-between gap-2 border-b border-border px-4 py-3">
                        <div>
                            <h4 className="font-bold text-text-primary">Catatan keberadaan guru</h4>
                            <p className="mt-0.5 text-xs text-text-secondary">Catatan petugas piket dan hasil pemeriksaan admin.</p>
                        </div>
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{(cek.entries ?? []).length} catatan</span>
                    </header>
                    {(cek.entries ?? []).length > 0 ? (
                        <ul className="divide-y divide-border">
                            {cek.entries.map((e, i) => {
                                const konflik = !e.verified_at && (e.konflik_presensi?.perlu_cek || e.validasi === 'perlu_cek');

                                return (
                                    <li key={i} className="p-4">
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className="font-bold text-text-primary">{e.nama_guru}</p>
                                                <p className="mt-0.5 text-xs text-text-secondary">Dicatat pukul {e.created_at?.substring(0, 5) || '-'}</p>
                                            </div>
                                            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${konflik || e.verified === 'klarifikasi' ? 'bg-amber-50 text-amber-800' : e.verified === 'tolak' ? 'bg-rose-50 text-rose-800' : e.verified === 'setujui' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
                                                {konflik ? 'Perlu diperiksa' : e.verified === 'setujui' ? 'Sesuai' : e.verified === 'tolak' ? 'Tidak sesuai' : e.verified === 'klarifikasi' ? 'Perlu klarifikasi' : e.verified_at ? 'Sudah diperiksa' : 'Belum diperiksa'}
                                            </span>
                                        </div>
                                        <p className="mt-2 font-medium text-text-primary">{e.status_absen ? ABSEN_STATUS_LABEL[e.status_absen] || e.status_absen : 'Catatan'}</p>
                                        <p className="mt-0.5 whitespace-pre-wrap break-words text-text-secondary">{e.keterangan || 'Tidak ada keterangan tambahan.'}</p>
                                        <PiketReview lapId={lap.id} entry={e} index={i} />
                                        <div className="mt-2 flex flex-wrap items-center gap-2">
                                            {e.pengajuan_izin ? (
                                                <IzinBadge izin={e.pengajuan_izin} />
                                            ) : canConvert && !konflik && !['tolak', 'klarifikasi'].includes(e.verified) && lap.status === 'submitted' && e.guru_pegawai_id ? (
                                                <button type="button" onClick={() => onConvert(lap, i, e)} className="btn-secondary min-h-11 px-3 text-xs">Buat pengajuan izin</button>
                                            ) : !e.guru_pegawai_id ? (
                                                <span className="text-xs text-text-secondary">Nama belum terhubung ke data pegawai.</span>
                                            ) : null}
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <p className="px-4 py-4 text-sm text-text-secondary">{cek.done_at ? 'Cek pagi selesai. Tidak ada guru yang dicatat.' : 'Belum ada catatan keberadaan guru.'}</p>
                    )}
                    {cek.done_at && <p className="border-t border-border px-4 py-2 text-xs text-text-secondary">Cek pagi selesai pukul {cek.done_at.substring(0, 5)}.</p>}
                </section>
            )}

            {lap.pos?.length > 0 && (
                <section className="rounded-xl border border-border bg-white p-4">
                    <h4 className="font-bold text-text-primary">Pos piket</h4>
                    <ul className="mt-2 divide-y divide-border">
                        {lap.pos.map((pos) => (
                            <li key={pos.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0">
                                <span className="font-semibold text-text-primary">{pos.nama}</span>
                                {pos.is_wajib && <span className="text-xs font-bold uppercase text-rose-600">wajib</span>}
                                <span className="text-text-secondary">
                                    {pos.tercatat
                                        ? `tercatat ${pos.done_at}${pos.nihil ? ' · nihil' : ''}${pos.jumlah != null ? ` · ${pos.jumlah} siswa` : ''}${pos.catatan ? ` · ${pos.catatan}` : ''}`
                                        : 'belum tercatat'}
                                </span>
                                {pos.sumber === 'override' && <span className="text-xs font-semibold uppercase text-sky-700">override {pos.override_by || ''}</span>}
                                {pos.sumber === 'nonaktif' && <span className="text-xs font-semibold uppercase text-amber-700">dinonaktifkan</span>}
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {lap.rounds?.length > 0 && (
                <section className="rounded-xl border border-border bg-white p-4">
                    <h4 className="font-bold text-text-primary">Putaran pemeriksaan</h4>
                    <ul className="mt-2 divide-y divide-border">
                        {lap.rounds.map((r) => (
                            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                                <span className="font-semibold text-text-primary">Putaran {r.putaran}</span>
                                {r.area && <span className="text-text-secondary">{r.area}</span>}
                                <span className="text-xs text-text-secondary">{r.jendela_mulai}–{r.jendela_selesai}</span>
                                <span className={r.selesai_at ? 'text-emerald-700' : 'text-rose-600'}>
                                    {r.selesai_at ? `Selesai pukul ${r.selesai_at}${r.status === 'terlambat' ? ' (terlambat)' : ''}` : 'Belum selesai'}
                                </span>
                                {r.alasan && <span className="text-xs text-text-secondary">· {r.alasan}</span>}
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {adaCatatanLain && (
            <section className="rounded-xl border border-border bg-white p-4">
                <h4 className="font-bold text-text-primary">Catatan tugas lain</h4>
                <div className="mt-1.5 space-y-2">
                    {kk && (
                        <div>
                            <p className="font-semibold text-text-primary">{label.kelas_kosong || 'Kelas tidak terpantau'}</p>
                            {kk.nihil ? <p className="text-xs text-text-secondary">Nihil.</p> : (
                                <ul className="mt-1 space-y-1.5">
                                    {(kk.entries ?? []).map((e, i) => (
                                        <li key={i} className="rounded-lg bg-surface px-2.5 py-2 ring-1 ring-border">
                                            <p><span className="font-bold">{e.kelas}</span>{e.mapel ? `, ${e.mapel}` : ''} ({e.guru_nama})</p>
                                            {e.ada_amanat && <p className="mt-0.5 text-text-secondary">Amanat: {e.detail_amanat}{e.tersampaikan ? ' (tersampaikan)' : ' (belum tersampaikan)'}</p>}
                                            <div className="mt-1.5"><EntryValidasi lapId={lap.id} entry={e} idx={i} /></div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}
                    {buku?.done_at && <p className="font-semibold text-text-primary">{label.buku}: <span className="font-normal text-text-secondary">{buku.done_at.substring(0, 5)}</span></p>}
                    {insiden && (
                        <div>
                            <p className="font-semibold text-text-primary">{label.insiden}</p>
                            {insiden.nihil ? <p className="text-xs text-text-secondary">Nihil.</p> : (
                                <ul className="mt-0.5 list-disc pl-5 text-text-secondary">
                                    {(insiden.entries ?? []).map((e, i) => (
                                        <li key={i}>
                                            <p>{e.jenis} ({e.created_at?.substring(0, 5)}): {e.tindakan}</p>
                                            <div className="mt-1.5"><EntryValidasi lapId={lap.id} entry={e} idx={i} kode="insiden" /></div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}
                </div>
            </section>
            )}

            {lap.absen?.length > 0 && (
                <section className="rounded-xl border border-border bg-white p-4">
                    <h4 className="font-bold text-text-primary">Kehadiran siswa per kelas</h4>
                    <ul className="mt-2 divide-y divide-border">
                        {lap.absen.map((a) => (
                            <li key={a.class_label} className="py-2 first:pt-0 last:pb-0">
                                <p className="font-semibold text-text-primary">{a.class_label}</p>
                                <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                                    Hadir {a.counts.hadir} · terlambat {a.counts.telat} · izin {a.counts.izin} · sakit {a.counts.sakit} · alpa {a.counts.alpa} · total {a.total} siswa
                                </p>
                                {a.non_hadir.length > 0 && (
                                    <p className="mt-0.5 text-xs text-text-secondary">
                                        Non-hadir: {a.non_hadir.map((d) => `${d.nama} (${d.status})`).join(', ')}
                                    </p>
                                )}
                            </li>
                        ))}
                    </ul>
                    <Link href={route('laporan.absen-siswa', { mode: 'daily', tanggal: lap.tanggal, unit_id: lap.unit_id })} className="mt-2 inline-flex min-h-11 items-center text-xs font-bold text-primary underline underline-offset-2">
                        Lihat rekap absen
                    </Link>
                </section>
            )}

            <div className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-text-secondary">
                <p>{lap.submitted_at ? `Laporan dikirim ${lap.submitted_at}.` : 'Laporan belum dikirim.'}</p>
                <p className="mt-1">Progres: {progress.item_done ?? 0}/{progress.item_total ?? 0} tugas · {progress.pos_done ?? 0}/{progress.pos_total ?? 0} pos · {progress.round_done ?? 0}/{progress.round_total ?? 0} putaran.</p>
                {lap.block_reason && <p className="mt-1 font-semibold text-rose-700">Yang belum selesai: {lap.block_reason}</p>}
            </div>
        </div>
    );
}

export default function Piket({ auth, filters, units = [], areas = [], laporan = [], belum = [], ketidakhadiran = { rows: [], alpa: 0, terlambat: 0 }, label = {}, errors = {} }) {
    const [form, setForm] = useState({
        start_date: filters.start_date,
        end_date: filters.end_date,
        unit_sekolah_id: filters.unit_sekolah_id || '',
        status: filters.status || 'semua',
        area_id: filters.area_id || '',
        kualitas: filters.kualitas || 'semua',
    });
    const [detailId, setDetailId] = useState(null);
    const [unlockingId, setUnlockingId] = useState(null);
    const [konfirmasi, setKonfirmasi] = useState(null);
    const [unlockError, setUnlockError] = useState('');
    const [izinEntry, setIzinEntry] = useState(null);
    const [izinForm, setIzinForm] = useState(EMPTY_IZIN);
    const [izinError, setIzinError] = useState('');
    const [izinSending, setIzinSending] = useState(false);

    const canConvert = auth?.permissions?.includes('create_izin_from_piket');
    const canUnlock = (lap) => auth?.permissions?.includes('view_presensi') && (
        auth.permissions.includes('manage_master_data') || Number(auth.user?.unit_sekolah_id) === Number(lap.unit_id)
    );
    const detailLap = laporan.find((lap) => lap.id === detailId) ?? null;
    const areaOptions = areas.filter((area) => !form.unit_sekolah_id || String(area.unit_sekolah_id) === String(form.unit_sekolah_id));

    const openIzin = (lap, index, entry) => {
        setIzinError('');
        setIzinForm({
            ...EMPTY_IZIN,
            tanggal_mulai: lap.tanggal,
            tanggal_selesai: lap.tanggal,
            alasan: entry.keterangan ? `Dari laporan piket: ${entry.keterangan}` : '',
        });
        setIzinEntry({ lap, index, entry });
    };

    const closeIzin = () => {
        if (izinSending) return;
        setIzinEntry(null);
        setIzinError('');
        setIzinForm(EMPTY_IZIN);
    };

    const ubahBukti = (event) => {
        const file = event.target.files?.[0];
        if (! file) return;

        if (file.size > 5 * 1024 * 1024) {
            setIzinError('Ukuran bukti maksimal 5 MB.');
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            setIzinForm((prev) => ({ ...prev, bukti_foto: reader.result, bukti_nama: file.name }));
            setIzinError('');
        };
        reader.readAsDataURL(file);
    };

    const simpanIzin = (event) => {
        event.preventDefault();
        if (! izinEntry) return;

        if (izinForm.alasan.trim().length < 10) {
            setIzinError('Alasan minimal 10 karakter.');
            return;
        }
        if (izinForm.jenis_izin === 'sakit' && ! izinForm.bukti_foto) {
            setIzinError('Bukti surat dokter wajib diunggah untuk sakit.');
            return;
        }

        setIzinError('');
        setIzinSending(true);
        router.post(route('laporan-piket.buat-izin', izinEntry.lap.id), {
            entry_index: izinEntry.index,
            jenis_izin: izinForm.jenis_izin,
            tanggal_mulai: izinForm.tanggal_mulai,
            tanggal_selesai: izinForm.tanggal_selesai,
            alasan: izinForm.alasan,
            bukti_foto: izinForm.bukti_foto,
            dengan_surat_dokter: izinForm.dengan_surat_dokter,
        }, {
            preserveScroll: true,
            onSuccess: () => {
                setIzinEntry(null);
                setIzinForm(EMPTY_IZIN);
            },
            onError: (errors) => setIzinError(Object.values(errors || {}).flat()[0] || 'Gagal membuat pengajuan izin.'),
            onFinish: () => setIzinSending(false),
        });
    };

    const bukaJalur = (lap) => {
        setUnlockError('');
        setUnlockingId(lap.id);
        router.post(route('laporan.piket.unlock', lap.id), {}, {
            preserveScroll: true,
            onSuccess: () => setKonfirmasi(null),
            onError: (errors) => setUnlockError(errors.laporan || 'Jalur telat gagal dibuka. Coba lagi.'),
            onFinish: () => setUnlockingId(null),
        });
    };

    const konfirmasiBukaJalur = (lap) => {
        setUnlockError('');
        setKonfirmasi(lap);
    };

    const tampilkan = (e) => {
        e.preventDefault();
        const params = { start_date: form.start_date, end_date: form.end_date, status: form.status, kualitas: form.kualitas };
        if (form.unit_sekolah_id) params.unit_sekolah_id = form.unit_sekolah_id;
        if (form.area_id) params.area_id = form.area_id;
        const target = form.status === 'belum'
            ? 'piket-belum-melapor'
            : ['alpa_piket', 'terlambat_lapor'].includes(form.status) ? 'piket-ketidakhadiran' : 'piket-laporan-masuk';
        router.get(route('laporan.piket'), params, {
            onSuccess: () => requestAnimationFrame(() => {
                if (!window.matchMedia('(max-width: 1023px)').matches) return;
                const heading = document.getElementById(target) || document.getElementById('piket-laporan-masuk');
                heading?.focus({ preventScroll: true });
                heading?.scrollIntoView({ block: 'start' });
            }),
        });
    };

    const paramsExport = () => {
        const params = { start_date: form.start_date, end_date: form.end_date };
        if (form.unit_sekolah_id) params.unit_sekolah_id = form.unit_sekolah_id;
        if (form.area_id) params.area_id = form.area_id;
        if (['alpa_piket', 'terlambat_lapor'].includes(form.status)) params.status = form.status;

        return params;
    };

    const ket = ketidakhadiran ?? { rows: [], alpa: 0, terlambat: 0 };
    const tampilKetidakhadiran = ket.rows.length > 0 || ['alpa_piket', 'terlambat_lapor'].includes(form.status);

    return (
        <AdminShell user={auth.user} header={<h2 className="page-title">Laporan Piket</h2>}>
            <Head title="Laporan Piket" />

            <div className="mx-auto w-full max-w-6xl space-y-5">
                <PageHeader
                    eyebrow="Laporan"
                    title="Laporan Piket"
                    description="Pantau laporan piket, kualitas pengisian, dan ketidakhadiran petugas."
                />

                <Card className="p-4 sm:p-5">
                    <form onSubmit={tampilkan}>
                        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-4">
                            <div className="min-w-0">
                                <Label htmlFor="f-start">Dari tanggal</Label>
                                <Input id="f-start" type="date" className={FILTER_CONTROL} value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} required />
                            </div>
                            <div className="min-w-0">
                                <Label htmlFor="f-end">Sampai tanggal</Label>
                                <Input id="f-end" type="date" className={FILTER_CONTROL} min={form.start_date || undefined} value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} required />
                            </div>
                            {units.length > 1 && (
                                <div>
                                    <Label htmlFor="f-unit">Unit</Label>
                                    <Select id="f-unit" className={FILTER_CONTROL} value={form.unit_sekolah_id} onChange={(e) => setForm({ ...form, unit_sekolah_id: e.target.value, area_id: '' })}>
                                        <option value="">Semua unit</option>
                                        {units.map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}
                                    </Select>
                                </div>
                            )}
                            <div>
                                <Label htmlFor="f-status">Status</Label>
                                <Select id="f-status" className={FILTER_CONTROL} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                                    <option value="semua">Semua</option>
                                    <option value="draft">Belum lengkap</option>
                                    <option value="submitted">Terkirim</option>
                                    <option value="perlu_cek">Perlu cek</option>
                                    <option value="belum">Belum melapor</option>
                                    <option value="alpa_piket">Hadir tapi tidak piket</option>
                                    <option value="terlambat_lapor">Terlambat lapor</option>
                                </Select>
                            </div>
                            {areaOptions.length > 0 && (
                                <div>
                                    <Label htmlFor="f-area">Area</Label>
                                    <Select id="f-area" className={FILTER_CONTROL} value={form.area_id} onChange={(e) => setForm({ ...form, area_id: e.target.value })}>
                                        <option value="">Semua area</option>
                                        {areaOptions.map((a) => <option key={a.id} value={a.id}>{a.nama}</option>)}
                                    </Select>
                                </div>
                            )}
                            <div>
                                <Label htmlFor="f-kualitas">Kualitas</Label>
                                <Select id="f-kualitas" className={FILTER_CONTROL} value={form.kualitas} onChange={(e) => setForm({ ...form, kualitas: e.target.value })}>
                                    <option value="semua">Semua</option>
                                    <option value="pos_belum">Pos belum</option>
                                    <option value="fase_terlewat">Fase belum selesai</option>
                                    <option value="perlu_cek">Perlu cek</option>
                                </Select>
                            </div>
                            <div className="flex items-end">
                                <Button type="submit" className="min-h-11 w-full">Tampilkan</Button>
                            </div>
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-text-secondary">Maksimal 31 hari per tampilan.</p>
                        {(errors.start_date || errors.end_date || errors.periode) && <p role="alert" className="mt-2 text-sm text-rose-700">{errors.start_date || errors.end_date || errors.periode}</p>}
                        <div className="mt-3 flex flex-wrap items-center gap-2 sm:justify-end">
                            <span className="w-full text-xs font-semibold text-text-secondary sm:w-auto">Ekspor ketidakhadiran</span>
                            <a href={route('laporan.piket.alpa.excel', paramsExport())} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-bold text-text-secondary transition-colors hover:border-primary/30 hover:text-primary sm:flex-none">
                                <Download className="h-3.5 w-3.5" /> Export Excel
                            </a>
                            <a href={route('laporan.piket.alpa.pdf', paramsExport())} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-bold text-text-secondary transition-colors hover:border-primary/30 hover:text-primary sm:flex-none">
                                <Printer className="h-3.5 w-3.5" /> Export PDF
                            </a>
                        </div>
                    </form>
                </Card>

                    {(() => {


                        const perlu = laporan.filter((lap) => (lap.pos_belum?.length ?? 0) > 0 || (lap.rounds ?? []).some((r) => !r.selesai_at) || lap.perlu_cek > 0);


                        if (perlu.length === 0) return null;



                        return (


                            <div className="page-card p-4">


                                <h3 className="text-sm font-extrabold uppercase tracking-wide text-primary">Perlu perhatian ({perlu.length})</h3>


                                <ul className="mt-2 divide-y divide-border/60">


                                    {perlu.map((lap) => (


                                        <li key={lap.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">


                                            <span className="min-w-0">


                                                <b>{lap.tanggal}</b> · {lap.pegawai?.nama_lengkap} · {lap.unit}{lap.area ? ` / ${lap.area}` : ''}


                                                <span className="ml-2 text-text-secondary">


                                                    {(lap.pos_belum?.length ?? 0) > 0 && `Pos belum: ${lap.pos_belum.join(', ')} `}


                                                    {(lap.rounds ?? []).some((r) => !r.selesai_at) && 'Fase belum selesai '}


                                                    {lap.perlu_cek > 0 && 'Perlu cek'}


                                                </span>


                                            </span>


                                            <button type="button" onClick={() => setDetailId(lap.id)} className="btn-secondary min-h-11 shrink-0 px-3 text-xs">Lihat detail</button>


                                        </li>


                                    ))}


                                </ul>


                            </div>


                        );


                    })()}



                    <div className="page-card card-table">
                        <div className="px-5 py-4 border-b border-border">
                            <h3 id="piket-laporan-masuk" tabIndex={-1} className="section-title scroll-mt-20">Laporan masuk ({laporan.length})</h3>
                            {laporan.length > 0 && (
                                <p className="mt-0.5 text-xs font-semibold text-text-secondary">
                                    Terkirim {laporan.filter((lap) => lap.status === 'submitted').length}
                                    {' · '}Belum lengkap {laporan.filter((lap) => lap.status !== 'submitted').length}
                                    {laporan.some((lap) => lap.perlu_cek > 0) && <span className="text-danger">{' · '}Perlu cek {laporan.filter((lap) => lap.perlu_cek > 0).length}</span>}
                                </p>
                            )}
                        </div>
                        {laporan.length === 0 ? (
                            <p className="px-5 py-6 text-sm text-text-secondary">Tidak ada laporan pada periode ini. Ubah filter atau periode.</p>
                        ) : (
                            <>
                                <div className="divide-y divide-border lg:hidden">
                                    {laporan.map((lap) => (
                                        <LaporanMobileCard
                                            key={lap.id}
                                            lap={lap}
                                            onOpen={(selectedLap) => setDetailId(selectedLap.id)}
                                            canUnlock={canUnlock(lap)}
                                            onUnlock={konfirmasiBukaJalur}
                                        />
                                    ))}
                                </div>
                                <div className="hidden table-wrap lg:block">
                                <table className="table-base">
                                    <thead>
                                        <tr>
                                            <th>Tanggal</th>
                                            <th>Petugas</th>
                                            <th>Unit</th>
                                            <th>Item</th>

                                            <th>Pos</th>

                                            <th>Fase</th>

                                            <th>Status</th>

                                            <th>Kualitas</th>
                                            <th></th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {laporan.map((lap) => (
                                            <React.Fragment key={lap.id}>
                                                <tr>
                                                    <td className="whitespace-nowrap font-mono">{lap.tanggal}</td>
                                                    <td className="font-semibold">{lap.pegawai?.nama_lengkap || '-'}</td>
                                                    <td>{lap.unit || '-'}</td>
                                                    <td className="whitespace-nowrap tabular-nums">{lap.progress?.item_done ?? lap.done}/{lap.progress?.item_total ?? lap.total}</td>

                                                    <td className="whitespace-nowrap tabular-nums">{lap.progress ? `${lap.progress.pos_done}/${lap.progress.pos_total}` : '-'}</td>

                                                    <td className="whitespace-nowrap tabular-nums">{lap.progress ? `${lap.progress.round_done}/${lap.progress.round_total}` : '-'}</td>
                                                    <td>
                                                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold ${STATUS_BADGE[lap.status] || STATUS_BADGE.draft}`}>
                                                            {lap.status === 'submitted' ? 'Terkirim' : 'Belum lengkap'}
                                                        </span>
                                                        {lap.unlocked_at && <span className="ml-1 inline-flex rounded-full bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-700">Telat dibuka</span>}
                                                    </td>
                                                    <td className="text-xs text-text-secondary">

                                                        {(lap.pos_belum?.length ?? 0) > 0 ? 'Pos belum' : (lap.rounds ?? []).some((r) => !r.selesai_at) ? 'Fase lewat' : lap.perlu_cek > 0 ? 'Perlu cek' : '-'}

                                                    </td>
                                                    <td>
                                                        <div className="flex items-center gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => setDetailId(lap.id)}
                                                                aria-label={`Lihat detail laporan ${lap.pegawai?.nama_lengkap || ''}, ${lap.tanggal}`}
                                                                className="min-h-11 inline-flex items-center gap-1 rounded-lg px-2 text-xs font-bold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                                                            >
                                                                Lihat detail
                                                            </button>
                                                            {lap.status !== 'submitted' && canUnlock(lap) && !lap.unlocked_at && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => konfirmasiBukaJalur(lap)}
                                                                    disabled={unlockingId === lap.id}
                                                                    aria-label={`Buka jalur telat laporan piket ${lap.pegawai?.nama_lengkap || lap.tanggal}`}
                                                                    className="rounded-lg bg-white px-2 py-1 text-xs font-bold text-amber-700 ring-1 ring-amber-200 hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 disabled:opacity-50"
                                                                >
                                                                    {unlockingId === lap.id ? '...' : 'Buka jalur telat'}
                                                                </button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            </React.Fragment>
                                        ))}
                                    </tbody>
                                </table>
                                </div>
                            </>
                        )}
                    </div>

                    {belum.length > 0 && (
                        <div className="page-card card-table">
                            <div className="px-5 py-4 border-b border-border">
                                <h3 id="piket-belum-melapor" tabIndex={-1} className="section-title scroll-mt-20">Belum melapor ({belum.length})</h3>
                            </div>
                            <div className="divide-y divide-border lg:hidden">
                                {belum.map((b, i) => (
                                    <div key={`${b.tanggal}-${b.pegawai?.id}-${i}`} className="p-4">
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <p className="font-mono text-sm font-bold text-text-primary">{b.tanggal}</p>
                                                <p className="text-sm font-semibold text-text-primary [overflow-wrap:anywhere]">{b.pegawai?.nama_lengkap || '-'}</p>
                                                <p className="text-xs text-text-secondary [overflow-wrap:anywhere]">{b.unit || '-'}</p>
                                            </div>
                                            <p className="shrink-0 font-mono text-xs font-bold text-text-secondary">{b.jam}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="hidden table-wrap lg:block">
                                <table className="table-base">
                                    <thead>
                                        <tr>
                                            <th>Tanggal</th>
                                            <th>Petugas</th>
                                            <th>Unit</th>
                                            <th>Jam Piket</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {belum.map((b, i) => (
                                            <tr key={`${b.tanggal}-${b.pegawai?.id}-${i}`}>
                                                <td className="whitespace-nowrap font-mono">{b.tanggal}</td>
                                                <td className="font-semibold">{b.pegawai?.nama_lengkap || '-'}</td>
                                                <td>{b.unit || '-'}</td>
                                                <td className="whitespace-nowrap font-mono">{b.jam}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {tampilKetidakhadiran && (
                        <div className="page-card card-table">
                            <div className="px-5 py-4 border-b border-border">
                                <h3 id="piket-ketidakhadiran" tabIndex={-1} className="section-title scroll-mt-20">Ketidakhadiran piket ({ket.rows.length})</h3>
                                <p className="mt-1 text-xs text-text-secondary">
                                    Alpa piket {ket.alpa} &middot; Terlambat lapor {ket.terlambat}. Alpa = presensi hadir/telat tanpa laporan terkirim setelah jam piket selesai.
                                    Terlambat lapor = laporan terkirim setelah jam piket selesai (informasi).
                                </p>
                            </div>
                            {ket.rows.length === 0 ? (
                                <p className="px-5 py-6 text-sm text-text-secondary">
                                    Tidak ada catatan ketidakhadiran piket pada periode dan unit ini. Ubah periode/unit, atau cek{' '}
                                    <Link href={route('piket.index')} className="font-bold text-primary underline-offset-2 hover:underline">Monitor Piket</Link>{' '}
                                    untuk sesi hari ini.
                                </p>
                            ) : (
                                <>
                                    <div className="divide-y divide-border lg:hidden">
                                        {ket.rows.map((row, i) => (
                                            <div key={`${row.tanggal}-${row.pegawai?.id}-${row.jam}-${i}`} className="p-4">
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <p className="font-mono text-sm font-bold text-text-primary">{row.tanggal}</p>
                                                        <p className="text-sm font-semibold text-text-primary [overflow-wrap:anywhere]">{row.pegawai?.nama_lengkap || '-'}</p>
                                                        <p className="text-xs text-text-secondary [overflow-wrap:anywhere]">{row.unit || '-'} &middot; {row.area || row.peran || '-'}</p>
                                                    </div>
                                                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${KET_BADGE[row.kategori] || KET_BADGE.alpa_piket}`}>
                                                        {KET_LABEL[row.kategori] || row.kategori}
                                                    </span>
                                                </div>
                                                <p className="mt-1 text-xs text-text-secondary">
                                                    Piket {row.jam} &middot; Presensi {row.presensi_status} {row.presensi_jam}
                                                    {row.kategori === 'terlambat_lapor' ? ` \u00b7 kirim ${row.submitted_at || '-'}` : row.status_laporan === 'draft' ? ' \u00b7 laporan belum dikirim' : ' \u00b7 tidak ada laporan'}
                                                </p>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="hidden table-wrap lg:block">
                                        <table className="table-base">
                                            <thead>
                                                <tr>
                                                    <th scope="col">Tanggal</th>
                                                    <th scope="col">Pegawai</th>
                                                    <th scope="col">Unit</th>
                                                    <th scope="col">Jam Piket</th>
                                                    <th scope="col">Area</th>
                                                    <th scope="col">Presensi</th>
                                                    <th scope="col">Status</th>
                                                    <th scope="col">Keterangan</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {ket.rows.map((row, i) => (
                                                    <tr key={`${row.tanggal}-${row.pegawai?.id}-${row.jam}-${i}`}>
                                                        <td className="whitespace-nowrap font-mono">{row.tanggal}</td>
                                                        <td className="font-semibold">{row.pegawai?.nama_lengkap || '-'}</td>
                                                        <td>{row.unit || '-'}</td>
                                                        <td className="whitespace-nowrap font-mono">{row.jam}</td>
                                                        <td>{row.area || row.peran || '-'}</td>
                                                        <td className="whitespace-nowrap">{row.presensi_status} {row.presensi_jam}</td>
                                                        <td>
                                                            <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${KET_BADGE[row.kategori] || KET_BADGE.alpa_piket}`}>
                                                                {KET_LABEL[row.kategori] || row.kategori}
                                                            </span>
                                                        </td>
                                                        <td>
                                                            {row.kategori === 'terlambat_lapor'
                                                                ? `Kirim ${row.submitted_at || '-'}`
                                                                : row.status_laporan === 'draft' ? 'Laporan belum dikirim' : 'Tidak ada laporan'}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </>
                            )}
                        </div>
                    )}

            </div>

            <Modal
                show={detailLap !== null || izinEntry !== null}
                onClose={izinEntry ? closeIzin : () => setDetailId(null)}
                maxWidth={izinEntry ? '2xl' : '4xl'}
                scrollable
                fitVisualViewport
                closeable={!izinEntry || !izinSending}
                ariaLabel={izinEntry ? 'Buat pengajuan izin' : 'Rincian laporan piket'}
            >
                {detailLap && !izinEntry && (
                    <div className="flex h-full min-h-0 flex-col group-data-[compact-viewport=true]/viewport:h-auto group-data-[compact-viewport=true]/viewport:shrink-0">
                        <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
                            <div className="min-w-0">
                                <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">Rincian laporan piket</p>
                                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <h2 className="min-w-0 text-base font-bold leading-tight text-text-primary [overflow-wrap:anywhere] sm:text-lg">{detailLap.pegawai?.nama_lengkap || 'Petugas piket'}</h2>
                                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_BADGE[detailLap.status] || STATUS_BADGE.draft}`}>
                                        {detailLap.status === 'submitted' ? 'Terkirim' : 'Belum lengkap'}
                                    </span>
                                    {detailLap.status !== 'submitted' && detailLap.unlocked_at && <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-700">Jalur telat dibuka</span>}
                                </div>
                                <p className="mt-1 break-words text-sm text-text-secondary">{detailLap.tanggal} · {detailLap.unit || 'Unit tidak diketahui'}{detailLap.area ? ` · ${detailLap.area}` : ''}</p>
                            </div>
                            <button type="button" onClick={() => setDetailId(null)} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30" aria-label="Tutup rincian laporan">
                                <X className="h-5 w-5" />
                            </button>
                        </header>
                        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-wrap:anywhere] group-data-[compact-viewport=true]/viewport:flex-none group-data-[compact-viewport=true]/viewport:overflow-visible">
                            <LaporanDetail lap={detailLap} label={label} canConvert={canConvert} onConvert={openIzin} />
                        </div>
                        <footer className="flex shrink-0 flex-col gap-2 border-t border-border px-4 py-2 sm:flex-row sm:justify-between sm:px-6 sm:py-3">
                            <Link href={route('piket.index', { tanggal: detailLap.tanggal })} className="btn-secondary inline-flex min-h-11 items-center justify-center">
                                Buka monitoring piket
                            </Link>
                            <button type="button" onClick={() => setDetailId(null)} className="btn-primary hidden min-h-11 sm:inline-flex">Tutup detail</button>
                        </footer>
                    </div>
                )}
                {izinEntry && (
                    <form onSubmit={simpanIzin} className="flex h-full min-h-0 flex-col group-data-[compact-viewport=true]/viewport:h-auto group-data-[compact-viewport=true]/viewport:shrink-0">
                        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
                            <div className="min-w-0">
                                <h3 className="text-base font-bold text-text-primary">Buat pengajuan izin</h3>
                                <p className="mt-0.5 break-words text-sm text-text-secondary">
                                    {izinEntry.entry.nama_guru} - {izinEntry.lap.tanggal}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={closeIzin}
                                disabled={izinSending}
                                aria-label="Tutup form pengajuan izin"
                                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:opacity-50"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 [overflow-wrap:anywhere] sm:px-5 group-data-[compact-viewport=true]/viewport:flex-none group-data-[compact-viewport=true]/viewport:overflow-visible">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div className="sm:col-span-2">
                                    <label htmlFor="izin-jenis" className="form-label">Jenis izin</label>
                                    <select
                                        id="izin-jenis"
                                        value={izinForm.jenis_izin}
                                        onChange={(e) => setIzinForm({ ...izinForm, jenis_izin: e.target.value })}
                                        className="select-field min-h-11 text-base"
                                    >
                                        <option value="izin">Izin</option>
                                        <option value="sakit">Sakit</option>
                                        <option value="cuti">Cuti</option>
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="izin-mulai" className="form-label">Tanggal mulai</label>
                                    <input
                                        id="izin-mulai"
                                        type="date"
                                        value={izinForm.tanggal_mulai}
                                        onChange={(e) => setIzinForm({ ...izinForm, tanggal_mulai: e.target.value })}
                                        className="input-field min-h-11 text-base"
                                        required
                                    />
                                </div>
                                <div>
                                    <label htmlFor="izin-selesai" className="form-label">Tanggal selesai</label>
                                    <input
                                        id="izin-selesai"
                                        type="date"
                                        value={izinForm.tanggal_selesai}
                                        onChange={(e) => setIzinForm({ ...izinForm, tanggal_selesai: e.target.value })}
                                        className="input-field min-h-11 text-base"
                                        required
                                    />
                                </div>
                            </div>

                            <div>
                                <label htmlFor="izin-alasan" className="form-label">Alasan</label>
                                <textarea
                                    id="izin-alasan"
                                    rows={3}
                                    value={izinForm.alasan}
                                    onChange={(e) => setIzinForm({ ...izinForm, alasan: e.target.value })}
                                    className="input-field min-h-24 text-base"
                                    maxLength={500}
                                    required
                                />
                            </div>

                            <div>
                                <label htmlFor="izin-bukti" className="form-label">
                                    Bukti surat {izinForm.jenis_izin === 'sakit' ? '(wajib)' : '(opsional)'}
                                </label>
                                <input
                                    id="izin-bukti"
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    onChange={ubahBukti}
                                    className="block min-h-11 w-full rounded-lg border border-border bg-surface p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary/10 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-primary"
                                />
                                {izinForm.bukti_nama && <p className="mt-1 break-all text-xs text-text-secondary">{izinForm.bukti_nama}</p>}
                                {izinForm.bukti_foto && (
                                    <img
                                        src={izinForm.bukti_foto}
                                        alt="Pratinjau bukti surat"
                                        className="mt-2 max-h-48 w-full rounded-lg object-contain ring-1 ring-border"
                                    />
                                )}
                            </div>

                            {izinForm.jenis_izin === 'sakit' && (
                                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-text-primary">
                                    <input
                                        type="checkbox"
                                        checked={izinForm.dengan_surat_dokter}
                                        onChange={(e) => setIzinForm({ ...izinForm, dengan_surat_dokter: e.target.checked })}
                                        className="h-5 w-5 rounded border-border text-primary focus:ring-primary"
                                    />
                                    Surat dokter sudah diterima
                                </label>
                            )}

                            {izinError && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{izinError}</p>}
                        </div>

                        <div className="flex shrink-0 flex-col gap-2 border-t border-border px-4 py-2 sm:flex-row sm:justify-end sm:px-5 sm:py-4">
                            <button type="button" onClick={closeIzin} disabled={izinSending} className="btn-secondary hidden min-h-11 sm:inline-flex">
                                Batal
                            </button>
                            <button type="submit" disabled={izinSending} className="btn-primary min-h-11 w-full sm:w-auto">
                                {izinSending ? 'Menyimpan...' : 'Simpan pengajuan'}
                            </button>
                        </div>
                    </form>
                )}
            </Modal>

            <Modal show={konfirmasi !== null} onClose={() => setKonfirmasi(null)} maxWidth="lg" closeable={unlockingId === null} ariaLabel="Konfirmasi buka jalur telat">
                {konfirmasi && (
                    <div className="min-h-0 overflow-y-auto p-4 [overflow-wrap:anywhere] sm:p-6">
                        <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning-light px-4 py-3">
                            <div>
                                <p className="font-bold text-text-primary">Buka jalur telat?</p>
                                <p className="mt-1 text-sm text-text-secondary">
                                    Laporan piket <strong>{konfirmasi.pegawai?.nama_lengkap || '-'}</strong> tanggal <strong>{konfirmasi.tanggal}</strong> akan menerima item seksi Pagi meski jendela pagi sudah lewat.
                                </p>
                            </div>
                        </div>
                        {unlockError && <p role="alert" className="mt-3 text-sm text-rose-700">{unlockError}</p>}
                        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                            <button type="button" disabled={unlockingId !== null} onClick={() => setKonfirmasi(null)} className="btn-secondary min-h-11">Batal</button>
                            <button type="button" disabled={unlockingId !== null} onClick={() => bukaJalur(konfirmasi)} className="btn-primary min-h-11 px-2 disabled:opacity-50">
                                {unlockingId === konfirmasi.id ? 'Membuka…' : 'Buka jalur telat'}
                            </button>
                        </div>
                    </div>
                )}
            </Modal>
        </AdminShell>
    );
}
