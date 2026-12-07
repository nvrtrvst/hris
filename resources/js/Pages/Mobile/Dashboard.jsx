import { Head, Link, usePage } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';
import MobileLayout from '@/Layouts/MobileLayout';
import { fmtDetik } from '@/Utils/waktuPresensi';
import { realisasiInfo } from '@/Utils/pulangAwal';
import { Badge } from '@/Components/MobileUI';
import {
    ArrowRight,
    CalendarDays,
    CheckCircle2,
    ClipboardCheck,
    Clock3,
    Lock,
    LogIn,
    LogOut,
    MapPin,
} from 'lucide-react';

const statusTone = {
    hadir: 'emerald',
    telat: 'amber',
    izin: 'sky',
        cuti: 'sky',
    sakit: 'sky',
    alpa: 'rose',
};

const statusLabel = {
    hadir: 'Hadir',
    telat: 'Terlambat',
    izin: 'Izin',
    cuti: 'Cuti',
    sakit: 'Sakit',
    alpa: 'Alpa',
};

const izinLabel = {
    izin: 'Izin',
    cuti: 'Cuti',
    sakit: 'Sakit',
};

function time(value) {
    return value ? String(value).slice(0, 5) : '--:--';
}

function toMinutes(hms) {
    if (!hms) return 0;
    const p = String(hms).split(':');
    return parseInt(p[0], 10) * 60 + parseInt(p[1] || 0, 10);
}

export default function Dashboard({ auth, pegawai, presensi, izinHariIni = null, presensiSeminggu = [], jadwalsHariIni = [], alasanLibur = null, uasKantor = false, piketGate = null }) {
    const { flash = {} } = usePage().props;
    const [clockNow, setClockNow] = useState(() => new Date());
    useEffect(() => {
        const timer = window.setInterval(() => setClockNow(new Date()), 30_000);
        return () => window.clearInterval(timer);
    }, []);

    const today = format(clockNow, 'EEEE, d MMMM yyyy', { locale: id });
    const primaryUnit = pegawai?.units?.find((unit) => unit.pivot?.is_primary) ?? pegawai?.units?.[0];
    const displayName = pegawai?.nama_lengkap || auth?.user?.name || 'Pegawai';
    const firstName = displayName.split(' ')[0];
    const unitName = primaryUnit?.nama || primaryUnit?.nama_unit || null;
    const jadwals = Array.isArray(jadwalsHariIni) ? jadwalsHariIni : [];
    const sedangMengawas = jadwals.some((jadwal) => jadwal.jenis_jadwal === 'pengawas_ujian');
    const records = Array.isArray(presensiSeminggu) ? presensiSeminggu : Object.values(presensiSeminggu || {}).flat();
    const now = clockNow;
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const todayStr = format(now, 'yyyy-MM-dd');
    const todayRecords = records.filter((r) => (r.tanggal || '').startsWith(todayStr));
    const kantorRec = todayRecords.find((r) => r.tipe_presensi === 'kantor');
    const lemburRec = todayRecords.find((r) => r.is_lembur);
    const mengajarRecs = todayRecords.filter((r) => r.tipe_presensi === 'mengajar');
    const primary = kantorRec || lemburRec || mengajarRecs[0] || presensi || null;
    // Jam keluar hari itu: HANYA dari pulang aktual (baris kantor/lembur/
    // tugas luar). Baris mengajar di-pre-fill jam_keluar = jam_selesai jadwal
    // oleh server (MobileController:969-976) — bukan absen keluar, jadi tidak
    // boleh ditampilkan sebagai jam pulang hero. Tanpa pulang aktual = '--:--'.
    const keluarRec = todayRecords
        .filter((r) => r.tipe_presensi !== 'mengajar' && r.jam_keluar)
        .reduce(
            (max, r) => (!max || r.jam_keluar > max.jam_keluar ? r : max),
            null,
        );
    const pulangAwal = realisasiInfo(keluarRec, null);
    const isMengajar = !kantorRec && !lemburRec && mengajarRecs.length > 0;
    const mengajarStatus = mengajarRecs.some((r) => r.status === 'telat') ? 'telat'
        : mengajarRecs.some((r) => r.status === 'hadir') ? 'hadir'
        : null;
    const belumPulang = !isMengajar && primary?.jam_masuk && !primary?.jam_keluar;
    const currentStatus = isMengajar ? mengajarStatus : primary?.status;
    const statusForCard = izinHariIni ? izinHariIni.jenis_izin : currentStatus;
    const statusDisplay = izinHariIni
        ? (izinLabel[izinHariIni.jenis_izin] || 'Izin')
        : belumPulang ? 'Belum pulang' : currentStatus ? statusLabel[currentStatus] || currentStatus : 'Belum presensi';

    return (
        <MobileLayout user={auth.user}>
            <Head title="Beranda" />

            <section className="mb-5">
                <p className="text-xs font-semibold capitalize tracking-wide text-slate-500">{today}</p>
                <div className="mt-1 flex items-end justify-between gap-4">
                    <div className="min-w-0">
                        <h1 className="text-2xl font-bold leading-tight tracking-tight text-slate-950">Selamat datang, <span className="block truncate">{firstName}</span></h1>
                        <p className="mt-1 flex items-center gap-1.5 truncate text-sm text-slate-600">
                            <MapPin className="h-4 w-4 shrink-0 text-primary" />
                            {unitName || 'Belum ada unit ditugaskan'}
                        </p>
                    </div>
                    <span className="mb-1 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500 ring-4 ring-emerald-100" aria-label="Sistem aktif" />
                </div>
            </section>

            {flash.message && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">{flash.message}</div>}
            {flash.error && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{flash.error}</div>}

            {izinHariIni && (
                <div role="status" className="mb-4 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-semibold text-sky-800">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>Anda sedang {izinLabel[izinHariIni.jenis_izin] || 'izin'} hari ini ({format(new Date(izinHariIni.tanggal_mulai), 'd MMM', { locale: id })} – {format(new Date(izinHariIni.tanggal_selesai), 'd MMM', { locale: id })}). Presensi dinonaktifkan.</span>
                </div>
            )}

            <section aria-labelledby="today-status" className="overflow-hidden rounded-2xl bg-primary text-white shadow-[0_10px_28px_-18px_rgba(15,61,62,0.75)]">
                <div className="border-b border-white/10 px-5 py-4">
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-100">Status hari ini</p>
                            <h2 id="today-status" className="mt-1 text-xl font-bold text-white">{statusDisplay}</h2>
                        </div>
                        <Badge tone={izinHariIni ? (statusTone[statusForCard] || 'slate') : belumPulang ? 'amber' : statusTone[currentStatus] || 'slate'} icon={belumPulang ? Clock3 : statusForCard ? CheckCircle2 : Clock3} className={!statusForCard ? 'bg-white/10 text-white' : belumPulang ? 'bg-white/10 text-white' : ''}>
                            {izinHariIni ? (izinLabel[izinHariIni.jenis_izin] || 'Izin') : isMengajar ? (currentStatus ? statusLabel[currentStatus] || currentStatus : 'Belum masuk') : primary?.jam_keluar ? 'Selesai' : primary?.jam_masuk ? (belumPulang ? 'Belum pulang' : 'Sedang bekerja') : 'Belum masuk'}
                        </Badge>
                    </div>
                </div>

                <div className="grid grid-cols-2 divide-x divide-white/10">
                    <div className="flex flex-col justify-between px-5 py-4">
                        <div>
                            <p className="flex items-center gap-1.5 text-xs text-emerald-100"><LogIn className="h-4 w-4" /> Masuk</p>
                            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">{fmtDetik(primary?.jam_masuk, '--:--')}</p>
                        </div>
                        {primary?.jam_masuk && (
                            <div className="mt-4 flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/20 shadow-inner">
                                {primary.foto_masuk_url ? (
                                    <img src={primary.foto_masuk_url} alt="Foto Masuk" className="h-full w-full object-cover opacity-90" />
                                ) : (
                                    <span className="text-[10px] font-semibold text-white/70 text-center leading-tight px-1">
                                        {primary.foto_masuk_status === 'pending' ? 'Diproses' : 'Tak Ada Foto'}
                                    </span>
                                )}
                            </div>
                        )}
                    </div>
                    <div className="flex flex-col justify-between px-5 py-4">
                        <div>
                            <p className="flex items-center gap-1.5 text-xs text-emerald-100"><LogOut className="h-4 w-4" /> Keluar</p>
                            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">{fmtDetik(keluarRec?.jam_keluar, '--:--')}</p>
                            {pulangAwal?.ada && pulangAwal.awal && (
                                <p className={`mt-1 text-[11px] font-semibold ${pulangAwal.diizinkan ? 'text-emerald-200' : 'text-amber-200'}`}>
                                    {pulangAwal.menit} menit lebih awal{pulangAwal.diizinkan ? '' : ' · tanpa izin'}
                                </p>
                            )}
                        </div>
                        {keluarRec?.jam_keluar && (
                            <div className="mt-4 flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/20 shadow-inner">
                                {keluarRec.foto_keluar_url ? (
                                    <img src={keluarRec.foto_keluar_url} alt="Foto Keluar" className="h-full w-full object-cover opacity-90" />
                                ) : (
                                    <span className="text-[10px] font-semibold text-white/70 text-center leading-tight px-1">
                                        {keluarRec.foto_keluar_status === 'pending' ? 'Diproses' : 'Tak Ada Foto'}
                                    </span>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {izinHariIni ? (
                    <div className="mx-4 mb-4 flex min-h-12 cursor-not-allowed items-center justify-between rounded-xl bg-white/40 px-4 py-3 text-sm font-bold text-white/60">
                        Presensi dinonaktifkan
                        <Lock className="h-5 w-5" />
                    </div>
                ) : (
                    <Link
                        href={piketGate?.blokir && !isMengajar && primary?.jam_masuk && !primary?.jam_keluar ? route('presensi.piket.index') : route('presensi.absen')}
                        className="mx-4 mb-4 flex min-h-12 items-center justify-between rounded-xl bg-white px-4 py-3 text-sm font-bold text-primary transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/30"
                    >
                        {piketGate?.blokir && !isMengajar && primary?.jam_masuk && !primary?.jam_keluar
                            ? `Selesaikan laporan piket dulu${piketGate?.progress ? ` (${piketGate.progress})` : ''}`
                            : (alasanLibur ? 'Presensi libur: lembur/penugasan' : (!isMengajar && primary?.jam_masuk && !primary?.jam_keluar ? 'Lakukan presensi keluar' : 'Buka presensi'))}
                        <ArrowRight className="h-5 w-5" />
                    </Link>
                )}
            </section>

            <section aria-labelledby="today-jadwal" className="mt-5 overflow-hidden rounded-2xl bg-primary text-white shadow-[0_10px_28px_-18px_rgba(15,61,62,0.75)]">
                <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
                    <div className="flex items-center gap-2">
                        <CalendarDays className="h-5 w-5 text-emerald-200" />
                        <h2 id="today-jadwal" className="text-base font-bold text-white">{sedangMengawas ? 'Jadwal Mengawas Hari Ini' : 'Jadwal Mengajar Hari Ini'}</h2>
                    </div>
                    <Link href={route('presensi.jadwal')} className="text-xs font-semibold text-white/80 underline-offset-2 hover:underline">
                        Lihat semua
                    </Link>
                </div>
                {jadwals.length === 0 ? (
                    <div className="px-5 py-6 text-center">
                        <p className="text-sm font-semibold text-white/90">{uasKantor ? 'Presensi kantor wajib' : 'Tidak ada jadwal hari ini'}</p>
                        <p className="mt-1 text-xs text-white/70">{uasKantor ? 'Tidak mengawas hari ini; lakukan presensi reguler.' : `Tidak ada agenda presensi terjadwal, ${firstName}.`}</p>
                    </div>
                ) : (
                    <ol className="divide-y divide-white/10">
                        {jadwals.map((jadwal) => {
                            const lokasi = jadwal.unit_sekolah?.nama || jadwal.unit_sekolah?.nama_unit || unitName;
                            const todayStr = format(now, 'yyyy-MM-dd');
                            const menitMulai = toMinutes(jadwal.jam_mulai);
                            const menitSelesai = toMinutes(jadwal.jam_selesai);
                            const sudahLewat = menitSelesai <= nowMinutes;
                            const waktuMengawas = jadwal.jenis_jadwal === 'pengawas_ujian'
                                && nowMinutes >= menitMulai
                                && nowMinutes < menitSelesai;
                            const rec = records.find(r => r.jadwal_id === jadwal.id && (r.tanggal || '').startsWith(todayStr));
                            const sudahMasuk = Boolean(rec?.jam_masuk);
                            // Selesai hanya setelah jam mengajar HABIS (jam_selesai lewat),
                            // bukan saat presensi masuk — mis. jadwal 45 menit tetap
                            // berstatus "Mengajar" selama jamnya belum selesai.
                            const selesai = sudahMasuk && sudahLewat;
                            const sedangMengajar = sudahMasuk && !selesai;
                            const bolos = sudahLewat && !sudahMasuk;

                            return (
                                <li key={jadwal.id} className={`flex items-start gap-3 px-5 py-3.5 ${bolos ? 'opacity-80' : selesai ? 'opacity-70' : ''}`}>
                                    <div className="flex shrink-0 flex-col items-center justify-center rounded-xl bg-white/10 px-2 py-1.5 min-w-[52px]">
                                        <Clock3 className={`h-3.5 w-3.5 ${bolos ? 'text-rose-200' : sedangMengajar ? 'text-amber-200' : 'text-emerald-200'}`} />
                                        <span className="mt-0.5 font-mono text-xs font-bold tabular-nums text-white">{time(jadwal.jam_mulai)}</span>
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                            <p className={`truncate text-sm font-bold text-white ${bolos ? 'text-rose-100' : selesai ? 'line-through' : ''}`}>
                                                {jadwal.jenis_jadwal === 'pengawas_ujian' ? 'Mengawas' : jadwal.mata_pelajaran?.nama || 'Pelajaran'}
                                            </p>
                                            {jadwal.jenis_jadwal === 'pengawas_ujian' ? (
                                                <span role={waktuMengawas ? 'status' : undefined} className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${waktuMengawas ? 'bg-emerald-300/20 text-emerald-100' : 'bg-white/10 text-white/80'}`}>
                                                    {waktuMengawas && <span className="h-1.5 w-1.5 rounded-full bg-emerald-200" aria-hidden="true" />}
                                                    {waktuMengawas ? 'Sedang mengawas' : selesai ? 'Selesai' : bolos ? 'Tidak Hadir' : 'Mengawas'}
                                                </span>
                                            ) : sedangMengajar && (
                                                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-semibold text-amber-100">
                                                    <span className="h-1.5 w-1.5 rounded-full bg-amber-300" aria-hidden="true" />
                                                    Mengajar
                                                </span>
                                            )}
                                            {selesai && jadwal.jenis_jadwal !== 'pengawas_ujian' && (
                                                <span className="shrink-0 rounded-full bg-emerald-400/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-100">Selesai</span>
                                            )}
                                            {bolos && (
                                                <span className="shrink-0 rounded-full bg-rose-500/40 px-2 py-0.5 text-[10px] font-semibold text-rose-100">Tidak Hadir</span>
                                            )}
                                        </div>
                                        <p className="mt-0.5 text-xs text-white/80">
                                            {time(jadwal.jam_mulai)} - {time(jadwal.jam_selesai)}
                                            {jadwal.jenis_jadwal === 'pengawas_ujian'
                                                ? `Ruang ${jadwal.kelas_label || 'belum ditentukan'}`
                                                : jadwal.kelas_label || ''}
                                        </p>
                                        <p className="mt-1 flex items-center gap-1 truncate text-xs text-white/70">
                                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                                            {lokasi}
                                        </p>
                                    </div>
                                </li>
                            );
                        })}
                    </ol>
                )}
            </section>

            {jadwals.some((j) => j.jenis_jadwal === 'piket') && todayRecords.some((r) => r.jam_masuk) && (
                <Link href={route('presensi.piket.index')} className="mt-5 flex min-h-14 items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15">
                    <span>
                        <span className="block text-sm font-bold text-slate-900">Laporan Piket</span>
                        <span className="mt-0.5 block text-xs text-slate-500">Isi checklist tugas piket hari ini</span>
                    </span>
                    <ClipboardCheck className="h-5 w-5 text-primary" />
                </Link>
            )}
            {jadwals.some((j) => j.jenis_jadwal === 'piket') && !todayRecords.some((r) => r.jam_masuk) && (
                <Link href={route('presensi.absen')} className="mt-5 flex min-h-14 items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15">
                    <span>
                        <span className="block text-sm font-bold text-slate-900">Jadwal piket hari ini</span>
                        <span className="mt-0.5 block text-xs text-slate-600">Absen masuk untuk mulai mengisi laporan piket</span>
                    </span>
                    <ArrowRight className="h-5 w-5 text-primary" />
                </Link>
            )}

            <Link href={route('presensi.riwayat')} className="mt-5 flex min-h-14 items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15">
                <span>
                    <span className="block text-sm font-bold text-slate-900">Riwayat & statistik</span>
                    <span className="mt-0.5 block text-xs text-slate-500">Lihat kalender kehadiran bulanan</span>
                </span>
                <ArrowRight className="h-5 w-5 text-primary" />
            </Link>
        </MobileLayout>
    );
}
