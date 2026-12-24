import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Link } from '@inertiajs/react';
import { checkGeofence } from '@/Utils/geo';
import { menitKeJam } from '@/Utils/waktuPresensi';
import { MAP_TILE_URL, MAP_ATTRIBUTION } from '@/Constants/AppConstants';
import { Card, Empty } from '@/Components/MobileUI';
import SlideToConfirm from '@/Components/SlideToConfirm';
import { useCamera } from '@/Hooks/useCamera';
import BuktiKegiatan from '@/Pages/Mobile/Partials/BuktiKegiatan';
import LemburModeSlot from '@/Pages/Mobile/Partials/LemburModeSlot';
import { useGeolocation } from '@/Hooks/useGeolocation';
import { useMotionSamples } from '@/Hooks/useMotionSamples';
import { Camera, RefreshCw, MapPin, CheckCircle, AlertCircle, Loader2, LocateFixed, ShieldCheck, Clock, ClipboardCheck, Lock } from 'lucide-react';

const LIBUR = 'libur';
const FOTO_PAGI = 'foto_pagi';
const SLIDE_JADWAL = 'slide_jadwal';
const FOTO_SORE = 'foto_sore';
const SELESAI = 'selesai';

// Slide jadwal hanya dalam rentang [sesi_start, sesi_end + grace] —
// harus sinkron dengan PresensiMessages::SLIDE_GRACE_MINUTES di backend.
const SLIDE_GRACE_MINUTES = 15;

// Sesi mengajar: batas gap antar JP dalam satu sesi (menit).
// harus sinkron dengan PresensiMessages::GAP_SESI_MENIT di backend.
const GAP_SESI_MENIT = 60;

/** Konversi HH:MM:SS / HH:MM ke menit dari midnight. */
const toMin = (hms) => {
    if (!hms) return 0;
    const [h, m] = String(hms).split(':');
    return (+h) * 60 + (+m);
};

/**
 * Batas bawah pulang mengajar (menit). Izin pulang cepat boleh mengizinkan lebih
 * awal, tapi tidak pernah memperketat aturan normal (sesiEnd - pulang_sebelum_menit).
 */
const batasPulangMenit = (g, jamIzin) => {
    const normal = toMin(g.jamSelesaiLast) - (g.unit_sekolah?.pulang_sebelum_menit ?? 20);
    return jamIzin ? Math.min(toMin(jamIzin), normal) : normal;
};

/**
 * Kelompokkan jadwal berurutan dengan mata pelajaran sama (gap ≤ 60 menit).
 * Syarat satu grup: pegawai_mapel_id SAMA + kelas_label SAMA + gap ≤ GAP_SESI_MENIT.
 * Jadwal beda mapel/kelas atau gap > 60 menit → grup baru.
 */
function groupConsecutiveJadwals(jadwals) {
    if (!jadwals?.length) return [];
    const sorted = [...jadwals].sort((a, b) => (a.jam_mulai ?? '').localeCompare(b.jam_mulai ?? ''));
    const groups = [];
    let cur = null;
    for (const j of sorted) {
        const sameClass = j.kelas_label === cur?.kelas_label;
        const gap = cur ? toMin(j.jam_mulai) - toMin(cur.jamSelesaiLast) : 0;
        const bisaDigabung = j.jenis_jadwal === 'mengajar' && cur?.jenis_jadwal === 'mengajar';
        if (cur && bisaDigabung && sameClass && j.pegawai_mapel_id === cur.pegMapelId && gap >= 0 && gap <= GAP_SESI_MENIT) {
            cur.allIds.push(j.id);
            cur.jadwals.push(j);
            cur.jamSelesaiLast = j.jam_selesai;
        } else {
            if (cur) groups.push(cur);
            cur = {
                id: j.id,
                pegMapelId: j.pegawai_mapel_id,
                jenis_jadwal: j.jenis_jadwal,
                allIds: [j.id],
                jadwals: [j],
                mata_pelajaran: j.mata_pelajaran,
                kelas_label: j.kelas_label,
                unit_sekolah: j.unit_sekolah,
                jam_mulai: j.jam_mulai,
                jamSelesaiLast: j.jam_selesai,
            };
        }
    }
    if (cur) groups.push(cur);
    return groups;
}

const pad = (n) => String(n).padStart(2, '0');

export default function TetapPresensi({ jamKerjaKegiatan = null, pegawai, jadwals, presensiHariIni, attestationToken = null, jamIzinPulangCepat = null, libur = false, alasanLibur = null, uasKantor = false, piketGate = null, lemburWindow = null }) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState(null);
    const [errorAction, setErrorAction] = useState(null);
    const [successMessage, setSuccessMessage] = useState(null);
    const [currentTime, setCurrentTime] = useState('');
    const [posA, setPosA] = useState(null);
    const [posAwal, setPosAwal] = useState(null);
    // JP auto-cover (1-slide-to-cover) tidak punya jam_masuk — cukup ada row
    // presensi mengajar di jadwal itu untuk dianggap sudah di-slide.
    const [slidIds, setSlidIds] = useState(() => new Set(
        presensiHariIni.filter((p) => p.jadwal_id && !p.is_lembur).map((p) => p.jadwal_id)
    ));
    // Slide pulang mencatat jam_keluar di row JP TERAKHIR grup — satu row
    // ber-artifak-nya cukup untuk menandai seluruh grup closed.
    const [closedIds, setClosedIds] = useState(() => new Set(
        presensiHariIni.filter((p) => p.jadwal_id && !p.is_lembur && p.jam_keluar).map((p) => p.jadwal_id)
    ));
    const [slideLoading, setSlideLoading] = useState(null);
    const [isTugasLuar, setIsTugasLuar] = useState(false);
    const [isLembur, setIsLembur] = useState(false);
    const [tujuan, setTujuan] = useState('');
    const tujuanRef = useRef(null);
    const [tujuanKosong, setTujuanKosong] = useState(false);

    const errorRef = useRef(null);

    const errorActionLabel = {
        retake_photo: 'Ambil Foto Ulang',
        go_to_history: 'Cek Riwayat Presensi',
        set_clock: 'Mengerti',
        login: 'Login Ulang',
    }[errorAction];

    const handleErrorAction = () => {
        if (errorAction === 'retake_photo') {
            window.location.reload();
        } else if (errorAction === 'go_to_history') {
            window.location.assign(route('presensi.riwayat'));
        } else if (errorAction === 'login') {
            window.location.assign(route('presensi.login'));
        } else {
            setError(null);
            setErrorAction(null);
        }
    };

    const {
        loadingLocation,
        geoStatus,
        currentPosition,
        geoInfo,
        geoInfoLoading,
        locationError: geoLocationError,
        getCurrentPosition,
        clearGeolocation,
    } = useGeolocation();

    const pagiRecord = useMemo(() => presensiHariIni.find((p) => p.jadwal_id === null && !p.is_lembur), [presensiHariIni]);
    const now = new Date();
    const jamSekarang = now.getHours() * 60 + now.getMinutes();
    const primaryUnit = pegawai?.units?.find((u) => u.pivot?.is_primary) ?? pegawai?.units?.[0] ?? null;
    const jamPulangEfektif = jamKerjaKegiatan?.selesai || primaryUnit?.jam_pulang_kantor;
    const jamSore = jamPulangEfektif ? toMin(jamPulangEfektif) : 960;

    // Piket bukan sesi mengajar: keluar dari agenda slide, tugasnya lewat
    // checklist Laporan Piket (sudah presensi masuk + GPS per centang).
    const slideJadwals = useMemo(() => (jadwals || []).filter((j) => j.jenis_jadwal !== 'piket'), [jadwals]);
    const agendaMengawas = slideJadwals.some((jadwal) => jadwal.jenis_jadwal === 'pengawas_ujian');
    const piketJadwals = useMemo(() => (jadwals || []).filter((j) => j.jenis_jadwal === 'piket'), [jadwals]);
    const sudahMasuk = useMemo(() => (presensiHariIni || []).some((p) => p.jam_masuk), [presensiHariIni]);

    // Kelompokkan jadwal berurutan dengan mapel sama (gap ≤ 60 menit).
    const groupedJadwals = useMemo(() => groupConsecutiveJadwals(slideJadwals), [slideJadwals]);

    // Helper: semua jadwal dalam grup sudah di-slide (jam_masuk tercatat).
    const isGroupSlid = useCallback((g) => g.allIds.every((id) => slidIds.has(id)), [slidIds]);
    // Helper: grup closed bila MINIMAL satu row punya jam_keluar — jam_keluar
    // hanya tercatat di row JP terakhir (slide pulang).
    const isGroupClosed = useCallback((g) => g.allIds.some((id) => closedIds.has(id)), [closedIds]);

    // Grup "aktif" = SUDAH di-slide ATAU masih dalam jendela waktu slide.
    const activeGroups = useMemo(() => groupedJadwals.filter((g) => {
        if (isGroupSlid(g)) return true;
        const mulai = toMin(g.jam_mulai);
        const selesai = toMin(g.jamSelesaiLast) || (mulai + 60);
        const grace = g.unit_sekolah?.toleransi_slide_menit ?? SLIDE_GRACE_MINUTES;
        return mulai <= jamSekarang && jamSekarang <= selesai + grace;
    }), [groupedJadwals, isGroupSlid, jamSekarang]);
    const unslidActiveGroups = activeGroups.filter((g) => !isGroupSlid(g));
    const masihBisaSlide = unslidActiveGroups.length > 0;

    // Ada grup yang SEDANG berlangsung (mulai <= sekarang < selesai) —
    // di-slide bukan berarti selesai; foto sore menunggu jam mengajar habis.
    const adaBerlangsung = useMemo(() => groupedJadwals.some((g) => {
        const mulai = toMin(g.jam_mulai);
        const selesai = toMin(g.jamSelesaiLast) || (mulai + 60);
        return mulai <= jamSekarang && jamSekarang < selesai;
    }), [groupedJadwals, jamSekarang]);

    // Semua grup hari ini "beres": di-slide & jam selesainya sudah lewat, ATAU
    // sudah lewat batas slide (terlambat — tidak bisa di-slide lagi).
    const semuaBeres = useMemo(() => groupedJadwals.length > 0 && groupedJadwals.every((g) => {
        const selesai = toMin(g.jamSelesaiLast) || (toMin(g.jam_mulai) + 60);
        if (isGroupSlid(g)) return jamSekarang >= selesai;
        const grace = g.unit_sekolah?.toleransi_slide_menit ?? SLIDE_GRACE_MINUTES;
        return jamSekarang > selesai + grace;
    }), [groupedJadwals, isGroupSlid, jamSekarang]);

    // Untuk peringatan tugas luar: ada jam mengajar berjalan/hari ini yang
    // belum lengkap di-slide.
    const adaGrupAktifBelumSlide = masihBisaSlide || (adaBerlangsung && !semuaBeres);

    // Generic check: semua presensi hari ini sudah lengkap
    const allRecordsComplete = presensiHariIni.length > 0
        && presensiHariIni.every((p) => p.jam_masuk && p.jam_keluar);

    const phase = useMemo(() => {
        if (allRecordsComplete) return SELESAI;
        // Hari yang berubah jadi libur di tengah jalan (libur disisipkan admin atau
        // jam kerja Minggu dikosongkan) tidak boleh mengunci pegawai yang sudah
        // absen pagi — biarkan fase sore berjalan agar record tidak menggantung.
        if (libur && !pagiRecord) return LIBUR;
        if (!pagiRecord) return FOTO_PAGI;
        if (pagiRecord.jam_keluar) return SELESAI;
        // Izin pulang cepat disetujui = hak pulang lebih awal: tombol foto sore
        // (absen pulang kantor) terbuka sejak jam yang diminta walau JP belum beres.
        // JP yang belum di-slide tetap kosong (alpa) - ralat lewat Koreksi admin.
        if (jamIzinPulangCepat && jamSekarang >= toMin(jamIzinPulangCepat)) return FOTO_SORE;
        // Foto sore hanya setelah semua jadwal selesai DAN lewat jam pulang kantor.
        if (semuaBeres && jamSekarang >= jamSore) return FOTO_SORE;
        // Tanpa jadwal sama sekali: foto sore tetap tersedia setelah jam sore tiba.
        if (slideJadwals.length === 0 && jamSekarang >= jamSore) return FOTO_SORE;

        return SLIDE_JADWAL;
    }, [allRecordsComplete, pagiRecord, semuaBeres, slideJadwals.length, jamSekarang, libur, jamIzinPulangCepat]);

    const tugasLuarOpen = useMemo(() => presensiHariIni.some((p) => p.is_tugas_luar && p.jam_masuk && !p.jam_keluar), [presensiHariIni]);
    const tugasLuarRecord = useMemo(() => presensiHariIni.find((p) => p.is_tugas_luar && p.jam_masuk), [presensiHariIni]);
    const tugasLuarDone = useMemo(() => presensiHariIni.some((p) => p.is_tugas_luar && p.jam_masuk && p.jam_keluar), [presensiHariIni]);
    const isDinasLuarFlow = tugasLuarOpen || (isTugasLuar && !tugasLuarRecord);
    // Lembur pegawai tetap: buka kapan pun (termasuk hari libur/weekend) —
    // backend mengecualikannya dari guard hari, radius tetap dicek.
    const lemburRecord = useMemo(() => presensiHariIni.find((p) => p.is_lembur && p.jam_masuk), [presensiHariIni]);
    const lemburOpen = useMemo(() => Boolean(lemburRecord && !lemburRecord.jam_keluar), [lemburRecord]);
    const lemburAktif = isLembur || lemburOpen;
    const presensiRegulerMasuk = useMemo(
        () => presensiHariIni.some((p) => !p.is_lembur && !p.is_tugas_luar && p.jam_masuk),
        [presensiHariIni]
    );
    const jadwalTerakhirSelesai = useMemo(
        () => Math.max(0, ...(jadwals || []).map((j) => toMin(j.jam_selesai))),
        [jadwals]
    );
    const jadwalMasihBerlangsung = jadwalTerakhirSelesai > jamSekarang;
    const lemburAvailable = lemburOpen || (
        !lemburRecord && !presensiRegulerMasuk && !jadwalMasihBerlangsung && Boolean(lemburWindow?.tersedia)
    );
    // Blokir absen pulang reguler selama laporan piket belum terkirim (backend
    // memvalidasi ulang). Tugas luar & lembur tetap bebas.
    const piketBlokir = Boolean(piketGate?.blokir) && !isDinasLuarFlow && !lemburAktif;

    // Multi-lokasi: cek semua assigned lokasi pegawai (sinkron backend resolveGeofenceLocation).
    const geofenceLocations = useMemo(() => {
        const locs = [];
        if (pegawai?.use_primary_location) {
            const primary = pegawai?.units?.find((u) => u.pivot?.is_primary) ?? pegawai?.units?.[0];
            if (primary) locs.push({ nama: primary.nama, latitude: primary.latitude, longitude: primary.longitude, radius_meter: primary.radius_meter });
        }
        (pegawai?.lokasis ?? []).forEach((l) => locs.push({ nama: l.nama, latitude: l.latitude, longitude: l.longitude, radius_meter: l.radius_meter }));
        return locs;
    }, [pegawai]);

    const geofence = useMemo(() => {
        if (!currentPosition || geofenceLocations.length === 0) return null;
        let best = null;
        for (const loc of geofenceLocations) {
            const lat = parseFloat(loc.latitude);
            const lon = parseFloat(loc.longitude);
            if (isNaN(lat) || isNaN(lon)) continue;
            const radius = loc.radius_meter ?? 50;
            const { inside, distance } = checkGeofence(currentPosition.latitude, currentPosition.longitude, lat, lon, radius);
            const entry = { name: loc.nama || 'Unit Sekolah', distance, radius, inside, unit: loc };
            if (inside) return entry;
            if (!best || distance < best.distance) best = entry;
        }
        return best;
    }, [currentPosition, geofenceLocations]);

    const geoBlocked = isTugasLuar ? false : (geofence && !geofence.inside);
    const gpsAccuracyBlocked = Boolean(currentPosition && geofence
        && (currentPosition.accuracy <= 0 || currentPosition.accuracy > geofence.radius));
    const geoReady = geofence !== null;

    const camera = useCamera({
        canCapture: Boolean(currentPosition && geoReady && (geofence?.inside || isTugasLuar) && !gpsAccuracyBlocked),
        currentPosition,
        onWillCapture: (pos) => setPosA(pos),
    });

    const {
        videoRef,
        canvasRef,
        streamRef,
        showLive,
        capturedPhoto,
        cameraError,
        isCapturing,
        startCamera,
        capturePhoto,
        retakePhoto,
        clearCamera,
    } = camera;

    // Tampilkan error gabungan (kamera / GPS) di fallback upload.
    const locationError = cameraError || geoLocationError;

    useEffect(() => {
        if (error) {
            errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }, [error]);

    const { motionSamples, collectMotionSamples } = useMotionSamples();

    // Capture posisi awal (first GPS fix) untuk trajectory 3-titik
    useEffect(() => {
        if (currentPosition && !posAwal) {
            setPosAwal({
                latitude: currentPosition.latitude,
                longitude: currentPosition.longitude,
                accuracy: currentPosition.accuracy,
                captured_at: new Date().toISOString(),
            });
        }
    }, [currentPosition, posAwal]);

    useEffect(() => {
        setCurrentTime(new Date().toLocaleTimeString('id-ID', { hour12: false }));
        const clock = setInterval(() => {
            setCurrentTime(new Date().toLocaleTimeString('id-ID', { hour12: false }));
        }, 1000);
        getCurrentPosition();

        if (phase === FOTO_PAGI || phase === FOTO_SORE || isTugasLuar || lemburAktif) {
            startCamera();
        }

        return () => {
            clearInterval(clock);
            clearCamera();
            clearGeolocation();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase, isTugasLuar, lemburAktif]);

    useEffect(() => {
        if (showLive && videoRef.current && streamRef.current) {
            videoRef.current.srcObject = streamRef.current;
            videoRef.current.play().catch(() => { });
        }
    }, [showLive]);

    const handleSubmitFoto = useCallback(async (tipe) => {
        setError(null);
        setErrorAction(null);
        setSuccessMessage(null);

        if (!capturedPhoto) { setError('Silakan ambil foto terlebih dahulu.'); return; }
        if (!currentPosition) { setError('Lokasi belum tersedia. Aktifkan izin lokasi dan GPS, lalu coba lagi.'); return; }
        if (!geoReady) { setError('Lokasi unit presensi belum diatur. Hubungi admin.'); return; }
        if (gpsAccuracyBlocked) {
            setError(currentPosition.accuracy <= 0
                ? 'Akurasi GPS 0 meter. Aktifkan lokasi perangkat lalu coba lagi di tempat terbuka.'
                : `Akurasi GPS ${Math.round(currentPosition.accuracy)} m masih rendah. Batas akurasi ${geofence.radius} m; coba lagi di tempat terbuka.`);
            return;
        }
        if (isDinasLuarFlow && !tugasLuarRecord && !tujuan.trim()) {
            setTujuanKosong(true);
            setError('Tujuan penugasan wajib diisi.');
            // Scroll otomatis ke kolom wajib yang kosong + langsung fokus.
            tujuanRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setTimeout(() => tujuanRef.current?.focus({ preventScroll: true }), 350);
            return;
        }
        setTujuanKosong(false);
        if (!lemburAktif && !isTugasLuar && geoBlocked) { setError(`Anda di luar radius ${geofence.name} (${Math.round(geofence.distance)}m / batas ${geofence.radius}m).`); return; }

        setIsSubmitting(true);
        const now = new Date().toISOString();
        const payload = {
            _token: document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
            foto: capturedPhoto,
            tipe,
            is_tugas_luar: !lemburAktif && isDinasLuarFlow,
            is_lembur: lemburAktif,
            tujuan: (!lemburAktif && isDinasLuarFlow) ? (tugasLuarRecord?.tujuan || tujuan) : null,
            keterangan: null,
            latitude: currentPosition?.latitude ?? null,
            longitude: currentPosition?.longitude ?? null,
            accuracy: currentPosition?.accuracy ?? null,
            mock_suspect: currentPosition?.accuracy === 0,
            captured_at: now,
            pos_a_lat: posA?.latitude ?? null,
            pos_a_lng: posA?.longitude ?? null,
            pos_a_accuracy: posA?.accuracy ?? null,
            pos_a_captured_at: posA?.captured_at ?? null,
            pos_awal_lat: posAwal?.latitude ?? null,
            pos_awal_lng: posAwal?.longitude ?? null,
            pos_awal_accuracy: posAwal?.accuracy ?? null,
            pos_awal_captured_at: posAwal?.captured_at ?? null,
            motion_samples: motionSamples ? JSON.stringify(motionSamples) : null,
            attestation_token: attestationToken,
        };

        try {
            const res = await fetch(route('presensi.absen.tetap'), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify(payload),
            });

            if (!res.ok) {
                if (res.status === 419 || res.status === 401) throw { type: 'session_expired' };
                const data = await res.json().catch(() => ({}));
                if (data.action === 'retake_photo') clearCamera();
                const errMap = { 413: 'Foto terlalu besar.', 429: 'Terlalu banyak permintaan. Tunggu.', 500: 'Server error.' };
                let message = errMap[res.status] || data.message || 'Gagal.';
                if (res.status === 422 && data.errors) {
                    const first = Object.values(data.errors)[0];
                    if (Array.isArray(first) && first.length) message = first[0];
                    if (data.errors.lembur) setIsLembur(false);
                    if (data.errors.conflict && /sudah melakukan absen masuk|sudah melakukan absen keluar/i.test(message)) {
                        message = `${message} Periksa Riwayat Presensi untuk memastikan catatan tersimpan.`;
                        setErrorAction('go_to_history');
                    }
                }
                if (!data.errors?.conflict) setErrorAction(data.action || null);
                setError(message);
                return;
            }

            const contentType = res.headers.get('content-type') || '';
            if (!contentType.includes('application/json')) {
                setError('Server merespon halaman HTML. Refresh halaman.');
                return;
            }

            const data = await res.json();
            if (data.success) {
                const confirmation = data.message || `${tipe === 'masuk' ? 'Foto pagi' : 'Foto sore'} berhasil.`;
                setSuccessMessage(lemburAktif && tipe === 'masuk' ? `${confirmation} Lembur menunggu persetujuan admin.` : confirmation);
                clearCamera();
                if (tipe === 'keluar' && !lemburAktif) {
                    setTimeout(() => { if (typeof window !== 'undefined') window.location.assign(route('presensi.dashboard')); }, 2500);
                } else {
                    setTimeout(() => { if (typeof window !== 'undefined') window.location.reload(); }, 2500);
                }
            } else {
                setError(data.message || 'Gagal.');
            }
        } catch (err) {
            if (err.type === 'session_expired') {
                clearCamera();
                setErrorAction('login');
                setError('Sesi habis. Refresh dan login ulang.');
            }
            else if (err.name === 'AbortError') setError('Permintaan dibatalkan.');
            else if (err instanceof TypeError && err.message === 'Failed to fetch') setError('Koneksi terputus. Periksa jaringan lalu coba lagi. Jika muncul pesan sudah absen, cek Riwayat Presensi.');
            else { console.error('[TetapPresensi]', err); setError('Tidak dapat terhubung ke server.'); }
        } finally {
            setIsSubmitting(false);
        }
    }, [capturedPhoto, currentPosition, geoBlocked, gpsAccuracyBlocked, geoReady, geofence, posA, posAwal, motionSamples, lemburAktif, isDinasLuarFlow, tugasLuarRecord, attestationToken, clearCamera, isTugasLuar, tujuan]);

    // Slide grup: backend mencatat seluruh grup (1-slide-to-cover) dalam 1 request —
    // response berisi cover_count/covered_jadwal_ids untuk sinkron UI.
    const handleSlideGroup = useCallback(async (group, tipe = 'masuk') => {
        setSlideLoading(group.id);
        setError(null);
        setErrorAction(null);
        setSuccessMessage(null);

        if (!currentPosition) {
            setSlideLoading(null);
            setError('Lokasi belum tersedia. Pastikan GPS aktif.');
            return;
        }

        // Optimis: tandai SEMUA jadwal dalam grup sekaligus.
        if (tipe === 'keluar') {
            setClosedIds((prev) => { const next = new Set(prev); group.allIds.forEach((id) => next.add(id)); return next; });
        } else {
            setSlidIds((prev) => { const next = new Set(prev); group.allIds.forEach((id) => next.add(id)); return next; });
        }

        const token = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';

        // Kirim ke jadwal pertama grup — backend cover sisanya otomatis.
        const jadwalId = group.allIds[0];
        let data = null;
        try {
            const res = await fetch(route('presensi.absen.slide'), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-CSRF-TOKEN': token,
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({
                    _token: token,
                    jadwal_id: jadwalId,
                    tipe,
                    latitude: currentPosition.latitude,
                    longitude: currentPosition.longitude,
                    accuracy: currentPosition.accuracy,
                    mock_suspect: currentPosition.accuracy === 0,
                }),
            });

            if (res.status === 419) throw { type: 'session_expired' };

            const contentType = res.headers.get('content-type') || '';
            if (!contentType.includes('application/json')) throw { type: 'bad_response' };

            const data = await res.json();
            if (!res.ok || !data.success) {
                const msg = (data.errors && Object.values(data.errors)[0]?.[0]) || data.message || 'Gagal slide jadwal.';
                throw { type: 'slide_failed', message: msg };
            }
        } catch (err) {
            // Rollback SEMUA jadwal dalam grup — partial state tidak diperbolehkan.
            if (tipe === 'keluar') {
                setClosedIds((prev) => { const next = new Set(prev); group.allIds.forEach((id) => next.delete(id)); return next; });
            } else {
                setSlidIds((prev) => { const next = new Set(prev); group.allIds.forEach((id) => next.delete(id)); return next; });
            }

            if (err.type === 'session_expired') setError('Sesi habis. Refresh dan login ulang.');
            else if (err.type === 'bad_response') setError('Server merespon halaman HTML. Refresh halaman.');
            else setError(err.message || 'Gagal terhubung ke server.');
            setSlideLoading(null);
            return;
        }

        // Sinkron: tampilkan semua jadwal grup sebagai tercatat.
        const coveredIds = data?.covered_jadwal_ids?.length ? data.covered_jadwal_ids : [];
        const allCoveredIds = [jadwalId, ...coveredIds];
        if (tipe === 'keluar') {
            setClosedIds((prev) => { const next = new Set(prev); allCoveredIds.forEach((id) => next.add(id)); return next; });
        } else {
            setSlidIds((prev) => { const next = new Set(prev); allCoveredIds.forEach((id) => next.add(id)); return next; });
        }

        const count = allCoveredIds.length;
        let slideMsg = tipe === 'keluar'
            ? 'Presensi pulang tercatat.'
            : (count > 1 ? `Kehadiran tercatat (${count} jam).` : 'Kehadiran tercatat.');
        if (tipe === 'masuk' && data?.jam_masuk) {
            slideMsg += data.status === 'telat'
                ? ` Masuk ${data.jam_masuk}${data.batas ? `, batas ${data.batas}` : ''}.`
                : ` Masuk ${data.jam_masuk}.`;
        }
        setSuccessMessage(slideMsg);
        setTimeout(() => setSuccessMessage(null), 2000);
        setSlideLoading(null);
        setTapLoading(null);
    }, [currentPosition]);

    const timeString = `${pad(now.getHours())}.${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const dateString = now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    const placeParts = [];
    if (geoInfo?.streetName) placeParts.push(`Jl. ${geoInfo.streetName}${geoInfo.streetNumber ? ' No. ' + geoInfo.streetNumber : ''}`);
    if (geoInfo?.locality) placeParts.push(geoInfo.locality);
    if (geoInfo?.city && geoInfo.city !== geoInfo.locality) placeParts.push(geoInfo.city);
    if (geoInfo?.principalSubdivision) placeParts.push(geoInfo.principalSubdivision);
    if (geoInfo?.postcode) placeParts.push(geoInfo.postcode);
    const placeString = geoInfoLoading ? 'Mendeteksi alamat\u2026' : placeParts.length ? placeParts.join(', ') : 'Lokasi belum tersedia';

    const mapTileUrl = currentPosition ? (() => {
        const zoom = 16, tiles = 2 ** zoom;
        const x = Math.floor(((currentPosition.longitude + 180) / 360) * tiles);
        const latitude = (currentPosition.latitude * Math.PI) / 180;
        const y = Math.floor(((1 - Math.log(Math.tan(latitude) + 1 / Math.cos(latitude)) / Math.PI) / 2) * tiles);
        return MAP_TILE_URL.replace('{z}', String(zoom)).replace('{x}', String(x)).replace('{y}', String(y));
    })() : null;

    const faseLabel = libur && phase === LIBUR ? 'Hari Libur' : phase === FOTO_PAGI ? 'Foto Pagi' : phase === SLIDE_JADWAL ? 'Slide Jadwal' : phase === FOTO_SORE ? 'Foto Sore' : 'Selesai';

    return (
        <>
            {successMessage && (
                <div role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
                    <CheckCircle className="h-5 w-5" /> {successMessage}
                </div>
            )}
            {error && (
                <div ref={errorRef} role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                    <div className="min-w-0">
                        <p className="break-words">{error}</p>
                        {errorActionLabel && (
                            <button type="button" onClick={handleErrorAction} className="mt-2 min-h-11 rounded-lg bg-white px-3 text-xs font-bold text-rose-700 ring-1 ring-rose-200">
                                {errorActionLabel}
                            </button>
                        )}
                    </div>
                </div>
            )}

            <div className="mb-4">
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                    <Clock className="h-5 w-5 shrink-0 text-emerald-600" />
                    <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Fase</p>
                        <p className="text-sm font-bold text-emerald-900">{faseLabel}</p>
                    </div>
                </div>
            </div>

            {phase === FOTO_SORE && jamIzinPulangCepat && (
                <div role="status" className="mb-4 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-semibold text-sky-800">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>Izin pulang cepat pukul {String(jamIzinPulangCepat).slice(0, 5)}. Absen pulang sekarang bila Anda sudah pulang — JP yang belum di-slide tidak dihitung hadir.</span>
                </div>
            )}

            {phase === FOTO_SORE && piketBlokir && (
                <div role="status" className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-semibold text-sky-800">
                    <div className="flex items-start gap-2">
                        <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>Selesaikan laporan piket{piketGate?.progress ? ` (${piketGate.progress})` : ''} sebelum absen pulang.</span>
                    </div>
                    <Link href={route('presensi.piket.index')} className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-white px-3 font-bold text-sky-900 ring-1 ring-sky-300">Buka Laporan Piket</Link>
                </div>
            )}

            {uasKantor ? (
                <div role="status" className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
                    <strong>Pekan UAS.</strong> Anda tidak mengawas hari ini. Presensi harian tetap wajib.
                </div>
            ) : libur && (
                <div role="note" className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                    <span>{alasanLibur || 'Hari ini unit tidak beroperasi.'} Presensi kantor dinonaktifkan; mode penugasan dan lembur tetap dapat digunakan.</span>
                </div>
            )}

            {!tugasLuarRecord && (
                <section className="mb-4" aria-labelledby="fixed-activity-heading">
                    <h2 id="fixed-activity-heading" className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Jenis presensi</h2>
                    <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2" role="group" aria-label="Pilih jenis presensi">
                        {[
                            { id: 'harian', label: 'Jadwal harian' },
                            { id: 'tugas_luar', label: 'Tugas luar' },
                            ...(lemburAvailable ? [{ id: 'lembur', label: 'Lembur' }] : []),
                        ].map((option) => {
                            const selected = option.id === 'lembur' ? lemburAktif : option.id === 'tugas_luar' ? isDinasLuarFlow : !isDinasLuarFlow && !lemburAktif;
                            const locked = (lemburOpen && option.id !== 'lembur') || (tugasLuarOpen && option.id !== 'tugas_luar');
                            return (
                                <button
                                    key={option.id}
                                    type="button"
                                    aria-pressed={selected}
                                    disabled={locked}
                                    onClick={() => {
                                        if (option.id === 'lembur') {
                                            setIsLembur(true);
                                            setIsTugasLuar(false);
                                        } else if (option.id === 'tugas_luar') {
                                            setIsTugasLuar(true);
                                            setIsLembur(false);
                                        } else {
                                            setIsTugasLuar(false);
                                            setIsLembur(false);
                                        }
                                    }}
                                    className={`min-h-14 rounded-xl border px-3 py-3 text-left text-sm font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50 ${option.id === 'lembur' ? 'min-[420px]:col-span-2' : ''} ${selected ? option.id === 'lembur' ? 'border-amber-500 bg-amber-50 text-amber-950 ring-1 ring-amber-500' : option.id === 'tugas_luar' ? 'border-sky-500 bg-sky-50 text-sky-950 ring-1 ring-sky-500' : 'border-primary bg-emerald-50 text-primary ring-1 ring-primary' : 'border-slate-200 bg-white text-slate-700'}`}
                                >
                                    {option.label}
                                </button>
                            );
                        })}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">
                        {lemburAktif
                            ? 'Lembur dicatat terpisah dari kehadiran harian.'
                            : isDinasLuarFlow
                                ? 'Isi tujuan penugasan. Bukti kegiatan bisa diambil atau dipilih dari galeri.'
                                : 'Jadwal mengajar, slide kehadiran, dan foto pulang mengikuti fase hari ini.'}
                    </p>
                </section>
            )}

            {tugasLuarRecord && (
                <Card press={false} className="mb-4 flex items-center justify-between py-3.5">
                    <div>
                        <p className="text-sm font-bold text-slate-900">{tugasLuarDone ? 'Penugasan selesai' : 'Penugasan berlangsung'}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{tugasLuarDone ? 'Presensi penugasan sudah lengkap.' : 'Selesaikan presensi keluar dan lampirkan bukti kegiatan bila perlu.'}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${tugasLuarDone ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-700'}`}>
                        {tugasLuarDone ? 'Selesai' : 'Aktif'}
                    </span>
                </Card>
            )}

            {(lemburAktif || lemburRecord) && !tugasLuarRecord && (
                <LemburModeSlot
                    lemburWindow={lemburWindow}
                    record={lemburRecord}
                    active={isLembur}
                    showToggle={false}
                    className="mb-4"
                />
            )}

            {isTugasLuar && !tugasLuarRecord && adaGrupAktifBelumSlide && (
                <div role="status" className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                        Penugasan aktif di tengah jam mengajar. Setelah disetujui, JP yang overlap akan dicatat hadir otomatis. Jika masih pending, JP belum ter-cover.
                    </span>
                </div>
            )}

            {lemburAktif && adaGrupAktifBelumSlide && (
                <div role="status" className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                        Lembur aktif di tengah jam mengajar. JP yang belum di-slide tidak akan tercatat hadir — slide dulu jadwalnya sebelum lembur.
                    </span>
                </div>
            )}

            {tugasLuarRecord ? (
                <div className="mb-4">
                    <label className="mb-1.5 block text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Tujuan penugasan</label>
                    <input
                        type="text"
                        value={tugasLuarRecord.tujuan || tujuan}
                        readOnly
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700"
                    />
                </div>
            ) : (
                isTugasLuar && (
                    <div className="mb-4">
                        <label htmlFor="tujuan" className="mb-1.5 block text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
                            Tujuan penugasan <span className="text-rose-500" aria-hidden="true">*</span>
                            <span className="sr-only">(wajib diisi)</span>
                        </label>
                        <input
                            id="tujuan"
                            ref={tujuanRef}
                            type="text"
                            value={tujuan}
                            onChange={(e) => { setTujuan(e.target.value); setTujuanKosong(false); }}
                            aria-required="true"
                            aria-invalid={tujuanKosong}
                            placeholder="Contoh: Rapat dinas di Dinas Pendidikan"
                            className={`w-full rounded-xl border bg-white px-4 py-3 text-sm font-semibold text-slate-900 focus-visible:outline-none focus-visible:ring-4 ${tujuanKosong ? 'border-rose-400 focus-visible:ring-rose-200' : 'border-slate-300 focus-visible:ring-sky-200'}`}
                        />
                        {tujuanKosong && (
                            <p className="mt-1.5 text-xs font-semibold text-rose-600">Tujuan wajib diisi sebelum mengirim presensi.</p>
                        )}
                    </div>
                )
            )}

            {tugasLuarOpen && tugasLuarRecord && (
                <BuktiKegiatan
                    presensiId={tugasLuarRecord.id}
                    initialUrls={tugasLuarRecord.foto_kegiatan_urls || []}
                    currentPosition={currentPosition}
                />
            )}

            {/* Jadwal section - always visible (hanya yg sudah waktunya) */}
            {slideJadwals.length > 0 && (
                <section aria-labelledby="jadwal-heading" className="mb-4">
                    <div className="mb-2 flex items-center justify-between">
                        <h2 id="jadwal-heading" className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Agenda Hari Ini</h2>
                        <span className="text-xs text-slate-500">{activeGroups.filter(isGroupSlid).length} dari {activeGroups.length} {agendaMengawas ? 'presensi tercatat' : 'sudah di-slide'}</span>
                    </div>
                    {phase === SLIDE_JADWAL && adaBerlangsung && !masihBisaSlide && (
                        <div className="mb-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800">
                            {agendaMengawas
                                ? 'Presensi mengawas sudah tercatat. Presensi keluar tersedia setelah jadwal mengawas selesai.'
                                : 'Semua jadwal mengajar sudah terpenuhi. Presensi Foto pulang tersedia setelah jam mengajar selesai.'}
                        </div>
                    )}
                    <div className="space-y-2">
                        {activeGroups.map((g) => {
                            const done = isGroupSlid(g);
                            const closed = isGroupClosed(g);
                            const timeLabel = g.jam_mulai?.slice(0, 5) + (g.jamSelesaiLast ? '–' + g.jamSelesaiLast.slice(0, 5) : '');
                            const count = g.allIds.length;
                            return (
                                <div key={g.id} className={`rounded-xl border p-3 ${done ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
                                    <div className="mb-2 flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-slate-900">
                                                {g.mata_pelajaran?.nama || (g.jenis_jadwal === 'pengawas_ujian' ? 'Pengawas UAS' : 'Jadwal')}
                                            </p>
                                            <p className="mt-0.5 text-xs text-slate-500">
                                                {g.jenis_jadwal === 'pengawas_ujian' ? `Ruang ${g.kelas_label || 'belum ditentukan'}` : g.kelas_label || ''}
                                                {count > 1 && <span className="ml-1 font-semibold text-primary">· {count} jam berturut</span>}
                                            </p>
                                        </div>
                                        <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-primary">{timeLabel}</span>
                                    </div>
                                    {!done && phase === SLIDE_JADWAL ? (
                                        <>
                                            <SlideToConfirm
                                                onConfirm={() => handleSlideGroup(g)}
                                                disabled={slideLoading !== null || !geofence?.inside}
                                                confirmed={false}
                                                label={g.jenis_jadwal === 'pengawas_ujian'
                                                    ? `Presensi masuk mengawas${count > 1 ? ` (${count} jam)` : ''}`
                                                    : `Slide ${g.mata_pelajaran?.nama || 'jadwal'}${count > 1 ? ` (${count} jam)` : ''}`}
                                            />
                                            {!geofence?.inside && (
                                                <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-rose-600">
                                                    <MapPin className="h-3 w-3 shrink-0" />
                                                    {!currentPosition ? 'Tunggu GPS aktif…' : 'Di luar radius unit, geser tidak aktif'}
                                                </p>
                                            )}
                                        </>
                                    ) : done && !closed ? (
                                        g.unit_sekolah?.wajib_pulang_mengajar ? (
                                            (jamSekarang >= batasPulangMenit(g, jamIzinPulangCepat)) ? (
                                                <>
                                                    <SlideToConfirm
                                                        onConfirm={() => handleSlideGroup(g, 'keluar')}
                                                        disabled={slideLoading !== null || !geofence?.inside || piketBlokir}
                                                        confirmed={false}
                                                        label={g.jenis_jadwal === 'pengawas_ujian' ? 'Selesai Mengawas' : 'Selesai Mengajar'}
                                                    />
                                                    {piketBlokir && (
                                                        <p className="mt-1.5 text-[11px] font-semibold text-sky-700">
                                                            Selesaikan & kirim laporan piket dulu{piketGate?.progress ? ` (${piketGate.progress})` : ''}.
                                                        </p>
                                                    )}
                                                    {!geofence?.inside && (
                                                        <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-rose-600">
                                                            <MapPin className="h-3 w-3 shrink-0" />
                                                            {!currentPosition ? 'Tunggu GPS aktif…' : 'Di luar radius unit, geser tidak aktif'}
                                                        </p>
                                                    )}
                                                </>
                                            ) : (
                                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold text-emerald-700">
                                                    <CheckCircle className="h-4 w-4" /> {g.jenis_jadwal === 'pengawas_ujian' ? 'Presensi mengawas tercatat' : 'Presensi mengajar tercatat'}
                                                    {count > 1 && <span className="text-emerald-500">({count} jam)</span>}
                                                    <span className="text-slate-600">· tombol pulang {menitKeJam(batasPulangMenit(g, jamIzinPulangCepat))}</span>
                                                </div>
                                            )
                                        ) : (
                                            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                                                <CheckCircle className="h-4 w-4" /> {g.jenis_jadwal === 'pengawas_ujian' ? 'Presensi mengawas tercatat' : 'Presensi mengajar tercatat'}
                                                {count > 1 && <span className="text-emerald-500">({count} jam)</span>}
                                            </div>
                                        )
                                    ) : done && closed ? (
                                        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                                            <CheckCircle className="h-4 w-4" /> {g.jenis_jadwal === 'pengawas_ujian' ? 'Presensi mengawas lengkap' : 'Presensi mengajar lengkap'}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-slate-600">{g.jenis_jadwal === 'pengawas_ujian' ? 'Presensi mengawas tersedia saat jadwal dimulai.' : 'Slide masuk tersedia saat jam mengajar.'}</p>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </section>
            )}

            {(phase === FOTO_PAGI || phase === FOTO_SORE || isTugasLuar || lemburAktif) && (
                <>
                    <div className="mb-4 grid grid-cols-1 gap-2 min-[420px]:grid-cols-2" aria-label="Status verifikasi">
                        <div className={`flex min-h-14 items-center gap-2.5 rounded-xl border px-3 py-2.5 ${geoReady && geofence.inside && !gpsAccuracyBlocked ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : geoBlocked || gpsAccuracyBlocked ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-slate-200 bg-white text-slate-600'}`}>
                            {loadingLocation ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" /> : <LocateFixed className="h-5 w-5 shrink-0" />}
                            <div className="min-w-0">
                                <p className="text-[10px] font-bold uppercase tracking-wider">{phase === FOTO_PAGI ? 'GPS PAGI' : 'GPS SORE'}</p>
                                <p className="text-xs font-semibold leading-tight">
                                    {geoReady
                                        ? gpsAccuracyBlocked
                                            ? `Akurasi ${Math.round(currentPosition.accuracy)}m · batas ${geofence.radius}m`
                                            : isDinasLuarFlow && !geofence.inside
                                                ? `Di luar unit · ${Math.round(geofence.distance)}m`
                                                : `${geofence.inside ? 'Dalam radius' : 'Di luar radius'} · ${Math.round(geofence.distance)}m / ${geofence.radius}m`
                                        : currentPosition ? 'Lokasi unit belum diatur' : geoStatus === 'error' ? 'Lokasi tidak tersedia' : 'Mendeteksi lokasi...'}
                                </p>
                            </div>
                        </div>
                        <div className={`flex min-h-14 items-center gap-2.5 rounded-xl border px-3 py-2.5 ${capturedPhoto ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-600'}`}>
                            <ShieldCheck className="h-5 w-5 shrink-0" />
                            <div>
                                <p className="text-[10px] font-bold uppercase tracking-wider">Bukti foto</p>
                                <p className="text-xs font-semibold">{capturedPhoto ? 'Siap dikirim' : 'Belum diambil'}</p>
                            </div>
                        </div>
                    </div>

                    {geoStatus === 'error' && !currentPosition && (
                        <div role="status" className="-mt-2 mb-4 flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                            <span>Aktifkan izin lokasi dan GPS perangkat, lalu coba lagi.</span>
                            <button type="button" onClick={getCurrentPosition} className="min-h-11 shrink-0 rounded-lg bg-white px-3 font-bold text-amber-900 ring-1 ring-amber-300">Coba lagi</button>
                        </div>
                    )}
                    {currentPosition && !geoReady && (
                        <p role="status" className="-mt-2 mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-900">
                            Lokasi unit presensi belum diatur. Hubungi admin.
                        </p>
                    )}
                    {geoBlocked && geofence && (
                        <p role="status" className="-mt-2 mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800">
                            Mendekat ke {geofence.name} hingga jarak maksimal {geofence.radius} m. GPS akan diperbarui otomatis.
                        </p>
                    )}
                    {gpsAccuracyBlocked && !geoBlocked && (
                        <p role="status" className="-mt-2 mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-900">
                            Akurasi GPS belum cukup. Tunggu sebentar atau pindah ke tempat terbuka.
                        </p>
                    )}

                    {/* Camera */}
                    <Card press={false} className="overflow-hidden border-slate-300 p-0">
                        <div className={`relative w-full overflow-hidden ${capturedPhoto && !showLive ? 'bg-transparent' : 'bg-slate-950'} ${showLive ? 'aspect-[3/4]' : capturedPhoto ? '' : 'aspect-[4/5]'}`}>
                            {showLive ? (
                                <>
                                    <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
                                    <div className="pointer-events-none absolute inset-8 rounded-[42%] border border-white/35" />
                                </>
                            ) : capturedPhoto ? (
                                <>
                                    <img src={capturedPhoto} alt="Pratinjau foto" className="block w-full" />
                                    {currentPosition && (
                                        <span className="absolute right-2 top-2 rounded-lg bg-black/65 px-2.5 py-1.5 font-mono text-[10px] font-bold tabular-nums text-white">
                                            {currentPosition.latitude.toFixed(5)}, {currentPosition.longitude.toFixed(5)}
                                        </span>
                                    )}
                                </>
                            ) : (
                                <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-950 px-6 text-center text-slate-300">
                                    <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200">
                                        <Camera className="h-6 w-6" />
                                    </div>
                                    <p className="text-sm font-medium">{locationError || 'Kamera tidak dapat diakses'}</p>
                                    <p className="text-xs text-slate-600">Aktifkan kamera untuk presensi realtime.</p>
                                </div>
                            )}

                            {!capturedPhoto && (
                                <span className="absolute left-3 top-3 rounded-lg bg-black/65 px-2.5 py-1.5 font-mono text-xs font-bold tabular-nums text-white">{currentTime}</span>
                            )}

                            {phase === FOTO_SORE && !capturedPhoto && (
                                <span className="absolute right-3 top-3 rounded-lg bg-blue-500 px-2.5 py-1.5 text-xs font-bold text-white">FOTO SORE</span>
                            )}

                            {currentPosition && !capturedPhoto && (
                                <span className={`absolute right-3 ${phase === FOTO_SORE ? 'top-12' : 'top-3'} rounded-lg bg-black/65 px-2.5 py-1.5 text-[10px] font-mono font-semibold text-white`}>
                                    {currentPosition.latitude.toFixed(5)}, {currentPosition.longitude.toFixed(5)}
                                </span>
                            )}

                            {!capturedPhoto && (
                                <div className="absolute inset-x-0 bottom-0 flex h-[50%] flex-col justify-end bg-gradient-to-t from-black/90 via-black/40 to-transparent">
                                    {showLive && (
                                        <div className="absolute bottom-4 left-4 right-1/2 pr-3">
                                            <p className="font-mono text-lg font-bold leading-tight tabular-nums text-white">{timeString}</p>
                                            <p className="text-[11px] font-semibold text-white/90">{dateString}</p>
                                            <p className="mt-1 flex items-start gap-1 text-[10px] leading-tight text-white/80">
                                                <MapPin className="mt-0.5 h-3 w-3 flex-shrink-0 text-emerald-300" />
                                                <span className="line-clamp-2">{placeString}</span>
                                            </p>
                                        </div>
                                    )}
                                    <div className="mb-4 flex justify-center">
                                        <button
                                            type="button"
                                            onClick={() => { collectMotionSamples(); capturePhoto(); }}
                                            disabled={isCapturing || geoBlocked || gpsAccuracyBlocked || !currentPosition || !geoReady}
                                            aria-label={`Ambil foto ${phase === FOTO_PAGI ? 'pagi' : 'sore'}`}
                                            className={`flex h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-white bg-transparent transition-transform active:scale-95 disabled:opacity-40 disabled:active:scale-100`}
                                        >
                                            <span className="h-14 w-14 rounded-full bg-emerald-500" />
                                        </button>
                                    </div>
                                    {showLive && !currentPosition && (
                                        <p className="mb-3 text-center text-[10px] font-semibold text-white/80">Menunggu koordinat GPS...</p>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Map */}
                        {showLive && currentPosition && (
                            <div className="relative h-48 overflow-hidden border-t border-slate-200 bg-slate-100">
                                {mapTileUrl && (
                                    <img
                                        src={mapTileUrl} alt="Peta lokasi" width="512" height="256" loading="eager"
                                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                        className="absolute inset-0 h-full w-full object-cover opacity-50"
                                    />
                                )}
                                <div className="absolute inset-0 bg-white/30" />
                                <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center">
                                    <span className="absolute h-12 w-12 rounded-full bg-emerald-400/25" />
                                    <MapPin className="relative h-8 w-8 fill-primary text-white drop-shadow-lg" />
                                </div>
                                <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-3">
                                    <div className="rounded-lg bg-white/90 px-3 py-2 text-slate-900 shadow-sm backdrop-blur-sm">
                                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">Lokasi presensi</p>
                                        <p className="mt-1 text-xs font-semibold">{geofence?.name || geofenceLocations[0]?.nama || primaryUnit?.nama || 'Unit'}</p>
                                        <p className="mt-1 font-mono text-[10px] tabular-nums text-slate-500">{currentPosition.latitude.toFixed(6)}, {currentPosition.longitude.toFixed(6)}</p>
                                    </div>
                                    <div className={`rounded-lg px-2.5 py-2 text-[10px] font-bold ${geoReady && geofence.inside ? 'bg-emerald-400 text-emerald-950' : 'bg-rose-400 text-rose-950'}`}>
                                        {geoReady && geofence.inside ? 'Dalam radius' : `${Math.round(geofence.distance)}m dari ${geofence.name}`}
                                    </div>
                                </div>
                                <span className="absolute right-2 top-2 rounded bg-white/70 px-1.5 py-1 text-[8px] font-semibold text-slate-500" dangerouslySetInnerHTML={{ __html: MAP_ATTRIBUTION }}></span>
                            </div>
                        )}
                    </Card>

                    {capturedPhoto && currentPosition && (
                        <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                            <div className="relative h-48">
                                {mapTileUrl && (
                                    <img
                                        src={mapTileUrl} alt="Peta lokasi" width="512" height="256" loading="lazy"
                                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                        className="absolute inset-0 h-full w-full object-cover opacity-60"
                                    />
                                )}
                                <div className="absolute inset-0 bg-white/20" />
                                <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center">
                                    <span className="absolute h-14 w-14 rounded-full bg-emerald-400/25" />
                                    <MapPin className="relative h-8 w-8 fill-primary text-white drop-shadow-lg" />
                                </div>
                                <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-3">
                                    <div className="rounded-lg bg-white/90 px-3 py-2 text-slate-900 shadow-sm backdrop-blur-sm">
                                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">Lokasi presensi</p>
                                        <p className="mt-1 text-xs font-semibold">{geofence?.name || geofenceLocations[0]?.nama || primaryUnit?.nama || 'Unit'}</p>
                                        <p className="mt-1 font-mono text-[10px] tabular-nums text-slate-500">{currentPosition.latitude.toFixed(6)}, {currentPosition.longitude.toFixed(6)}</p>
                                    </div>
                                    <div className={`rounded-lg px-2.5 py-2 text-[10px] font-bold ${geoReady && geofence.inside ? 'bg-emerald-400 text-emerald-950' : 'bg-rose-400 text-rose-950'}`}>
                                        {geoReady && geofence.inside ? 'Dalam radius' : `${Math.round(geofence.distance)}m dari ${geofence.name}`}
                                    </div>
                                </div>
                                <span className="absolute right-2 top-2 rounded bg-white/70 px-1.5 py-1 text-[8px] font-semibold text-slate-500" dangerouslySetInnerHTML={{ __html: MAP_ATTRIBUTION }}></span>
                            </div>

                            {posA && (
                                <div className="border-t border-slate-200 bg-slate-50 px-4 py-3">
                                    <div className="flex items-center justify-between gap-4">
                                        <div className="min-w-0">
                                            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">Posisi A (saat foto)</p>
                                            <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-700">{posA.latitude.toFixed(6)}, {posA.longitude.toFixed(6)}</p>
                                            <p className="text-[10px] text-slate-600">Akurasi {posA.accuracy?.toFixed(0)}m</p>
                                        </div>
                                        <div className="shrink-0 text-right">
                                            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">Posisi B (submit)</p>
                                            <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-700">{currentPosition.latitude.toFixed(6)}, {currentPosition.longitude.toFixed(6)}</p>
                                            <p className="text-[10px] text-slate-600">Akurasi {currentPosition.accuracy?.toFixed(0)}m</p>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {capturedPhoto && (
                        <div className="mt-3 flex justify-center">
                            <button
                                type="button"
                                onClick={retakePhoto}
                                className="flex min-h-12 items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-900 shadow-sm transition-transform active:scale-95"
                            >
                                <RefreshCw className="h-4 w-4" /> Ambil Ulang
                            </button>
                        </div>
                    )}

            <button
                type="button"
                onClick={() => handleSubmitFoto(lemburAktif ? (lemburOpen ? 'keluar' : 'masuk') : isDinasLuarFlow ? (tugasLuarOpen ? 'keluar' : 'masuk') : (phase === FOTO_PAGI ? 'masuk' : 'keluar'))}
                disabled={isSubmitting || !capturedPhoto || !currentPosition || !geoReady || gpsAccuracyBlocked || (lemburAktif ? !geofence?.inside : (!geofence?.inside && !isDinasLuarFlow)) || (isDinasLuarFlow && !lemburAktif && !tugasLuarRecord && !tujuan.trim()) || (allRecordsComplete && !lemburAktif) || (piketBlokir && phase === FOTO_SORE)}
                className={`mt-4 flex min-h-14 w-full items-center justify-center rounded-xl px-5 py-4 text-sm font-bold text-white transition-transform active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 ${lemburAktif ? 'bg-amber-500' : isDinasLuarFlow ? 'bg-sky-500' : 'bg-primary'}`}
            >
                {isSubmitting ? <><Loader2 className="mr-2 h-5 w-5 animate-spin" />Memproses...</> : lemburAktif ? `Kirim presensi ${lemburOpen ? 'keluar lembur' : 'masuk lembur'}` : isDinasLuarFlow ? (tugasLuarOpen ? 'Kirim presensi keluar penugasan' : 'Kirim presensi masuk penugasan') : `Kirim ${phase === FOTO_PAGI ? 'foto pagi' : 'foto sore'}`}
                    </button>
                </>
            )}

            {!libur && activeGroups.length === 0 && slideJadwals.length > 0 && phase !== SELESAI && (
                <Empty icon={Clock} title="Tidak ada jadwal yang bisa di-slide" subtitle={semuaBeres ? 'Semua jadwal sudah berakhir. Lanjut ke foto sore.' : 'Jadwal aktif akan muncul setelah jam mengajar tiba.'} />
            )}
            {!libur && slideJadwals.length === 0 && phase !== SELESAI && (
                <Empty icon={Clock} title="Tidak ada jadwal mengajar hari ini" subtitle={piketJadwals.length > 0 ? 'Lanjut ke foto sore. Tugas piket lewat checklist di bawah.' : 'Jika tidak ada jadwal, lanjut ke foto sore.'} />
            )}

            {piketJadwals.length > 0 && sudahMasuk && (
                <Link href={route('presensi.piket.index')} className="mb-4 flex min-h-14 items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15">
                    <span>
                        <span className="block text-sm font-bold text-slate-900">Laporan Piket{piketJadwals.length > 1 ? ` (${piketJadwals.length} slot)` : ''}</span>
                        <span className="mt-0.5 block text-xs text-slate-500">
                            {piketJadwals.map((j) => `${String(j.jam_mulai || '').substring(0, 5)}-${String(j.jam_selesai || '').substring(0, 5)}`).join(', ')} · isi checklist tugas piket
                        </span>
                    </span>
                    <ClipboardCheck className="h-5 w-5 shrink-0 text-primary" />
                </Link>
            )}
            {piketJadwals.length > 0 && !sudahMasuk && (
                <div className="mb-4 flex min-h-14 items-center justify-between rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3" role="note" aria-label="Laporan piket terkunci">
                    <span>
                        <span className="block text-sm font-bold text-slate-700">Laporan Piket terkunci</span>
                        <span className="mt-0.5 block text-xs text-slate-500">Selesaikan presensi masuk dulu untuk membuka</span>
                    </span>
                    <Lock className="h-5 w-5 shrink-0 text-slate-500" />
                </div>
            )}

            {phase === SELESAI && !lemburAktif && (
                <div className="flex flex-col items-center py-12 text-center">
                    <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600">
                        <CheckCircle className="h-8 w-8" />
                    </div>
                    <h2 className="text-lg font-bold text-slate-900">Presensi hari ini selesai</h2>
                    <p className="mt-1 text-sm text-slate-500">{tugasLuarDone ? 'Presensi penugasan tercatat lengkap.' : 'Foto pagi, slide jadwal, dan foto sore sudah lengkap.'}</p>
                </div>
            )}

            <canvas ref={canvasRef} className="hidden" />
        </>
    );
}
