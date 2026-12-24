import { useState, useRef, useEffect, useMemo } from 'react';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';
import { checkGeofence } from '@/Utils/geo';
import { fmtDetik, batasHadir } from '@/Utils/waktuPresensi';
import { jenisLabel } from '@/Pages/Jadwal/Partials/jadwalMeta';
import { MAP_TILE_URL, MAP_ATTRIBUTION } from '@/Constants/AppConstants';
import { Head, Link, usePage } from '@inertiajs/react';
import MobileLayout from '@/Layouts/MobileLayout';
import { Card } from '@/Components/MobileUI';
import TetapPresensi from '@/Pages/Mobile/Partials/TetapPresensi';
import LemburModeSlot from '@/Pages/Mobile/Partials/LemburModeSlot';
import BuktiKegiatan from '@/Pages/Mobile/Partials/BuktiKegiatan';
import { useCamera } from '@/Hooks/useCamera';
import { useGeolocation } from '@/Hooks/useGeolocation';
import { useMotionSamples } from '@/Hooks/useMotionSamples';
import { Camera, RefreshCw, MapPin, CheckCircle, AlertCircle, Loader2, LocateFixed, ShieldCheck, ClipboardCheck, Lock, Clock } from 'lucide-react';

export default function Absen(props) {
    return <AbsenSession key={props.attestation_token} {...props} />;
}

function AbsenSession({ auth, pegawai, jadwals, presensiHariIni, attestation_token, officeAttendance = false, jamKerjaKegiatan = null, kuotaMinggu = null, izinHariIni = null, jamIzinPulangCepat = null, alasanLibur = null, uasKantor = false, piketGate = null, lemburWindow = null }) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState(null);
    const [errorAction, setErrorAction] = useState(null);
    const [successMessage, setSuccessMessage] = useState(null);
    const [isLembur, setIsLembur] = useState(false);
    const [isTugasLuarSelected, setIsTugasLuar] = useState(false);
    const [tujuan, setTujuan] = useState('');
    const [jadwalId, setJadwalId] = useState(null);
    const [currentTime, setCurrentTime] = useState('');
    const [posA, setPosA] = useState(null);
    const [posAwal, setPosAwal] = useState(null);

    const sedangIzin = Boolean(izinHariIni);
    const izinLabel = izinHariIni ? ({ izin: 'Izin', cuti: 'Cuti', sakit: 'Sakit' }[izinHariIni.jenis_izin] || 'Izin') : null;

    const renderIzinBlock = () => (
        <MobileLayout user={auth.user}>
            <Head title="Presensi" />
                {jamKerjaKegiatan?.nama && <div role="status" className="mb-4 rounded-xl bg-sky-50 p-4 text-sm text-sky-900"><strong>{jamKerjaKegiatan.nama}</strong><p>Jam kantor hari ini: {jamKerjaKegiatan.mulai?.slice(0, 5)}–{jamKerjaKegiatan.selesai?.slice(0, 5)}</p></div>}
            <div className="mb-5">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary">Presensi harian</p>
                <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">Verifikasi kehadiran</h1>
            </div>
            <div role="status" className="flex flex-col items-center gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-5 py-8 text-center">
                <ShieldCheck className="h-10 w-10 text-sky-500" />
                <p className="text-base font-bold text-sky-900">Presensi dinonaktifkan</p>
                <p className="max-w-xs text-sm leading-relaxed text-sky-800">
                    Anda sedang {izinLabel} hari ini ({format(new Date(izinHariIni.tanggal_mulai), 'd MMM', { locale: id })} – {format(new Date(izinHariIni.tanggal_selesai), 'd MMM', { locale: id })}).
                    Kehadiran otomatis tercatat sebagai {izinLabel.toLowerCase()}.
                </p>
            </div>
        </MobileLayout>
    );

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

    // Piket bukan sesi presensi: keluar dari selector/agenda, tugasnya lewat
    // checklist Laporan Piket. Daftar mentah tetap dipakai deteksi slot piket.
    const jadwalsPresensi = useMemo(() => (jadwals || []).filter((j) => j.jenis_jadwal !== 'piket'), [jadwals]);

    // Geofence target: semua assigned lokasi pegawai (sinkron dengan backend resolveGeofenceLocation).
    const selectedJadwal = jadwalsPresensi.find((j) => j.id === jadwalId);
    const geofenceLocations = useMemo(() => {
        const locs = [];
        if (pegawai?.use_primary_location) {
            const primary = pegawai?.units?.find((u) => u.pivot?.is_primary) ?? pegawai?.units?.[0];
            if (primary) locs.push({ nama: primary.nama, latitude: primary.latitude, longitude: primary.longitude, radius_meter: primary.radius_meter });
        }
        (pegawai?.lokasis ?? []).forEach((l) => locs.push({ nama: l.nama, latitude: l.latitude, longitude: l.longitude, radius_meter: l.radius_meter }));
        return locs;
    }, [pegawai]);

    const lemburRecord = (presensiHariIni || []).find((p) => p.is_lembur && p.jam_masuk);
    const lemburDone = Boolean(lemburRecord?.jam_keluar);
    const lemburOpen = Boolean(lemburRecord && !lemburDone);
    const lemburAktif = isLembur || lemburOpen;
    const presensiRegulerMasuk = (presensiHariIni || []).some((p) => !p.is_lembur && !p.is_tugas_luar && p.jam_masuk);
    const isTeaching = !lemburAktif && !officeAttendance && Boolean(jadwalId);
    const kantorRecord = officeAttendance
        ? (presensiHariIni || []).find((p) => !p.jadwal_id && !p.is_lembur)
        : null;
    const teachingRecord = isTeaching
        ? (presensiHariIni || []).find((p) => p.jadwal_id === jadwalId)
        : null;
    const teachingDone = Boolean(teachingRecord?.jam_keluar);
    const teachingOpen = Boolean(teachingRecord?.jam_masuk && !teachingRecord?.jam_keluar);
    const kantorDone = Boolean(kantorRecord?.jam_keluar);
    const kantorOpen = Boolean(kantorRecord?.jam_masuk && !kantorRecord?.jam_keluar);
    const tugasLuarRecord = (presensiHariIni || []).find((p) => p.is_tugas_luar && p.jam_masuk);
    const tugasLuarDone = Boolean(tugasLuarRecord?.jam_keluar);
    const tugasLuarOpen = Boolean(tugasLuarRecord && !tugasLuarDone);
    const isTugasLuar = isTugasLuarSelected || tugasLuarOpen;
    const piketBlocksExit = Boolean(!lemburAktif && !isTugasLuar && piketGate?.blokir
        && ((officeAttendance && kantorOpen) || (isTeaching && teachingOpen)));
    const noJadwalSelected = Boolean(!lemburAktif && !isTugasLuar && !officeAttendance
        && jadwalsPresensi.length > 0 && !jadwalId);
    const noScheduleAvailable = Boolean(!lemburAktif && !isTugasLuar && !officeAttendance
        && jadwalsPresensi.length === 0);
    const jadwalTerakhirSelesai = (jadwals || []).reduce((latest, jadwal) => {
        const selesai = String(jadwal.jam_selesai || '').slice(0, 8);
        return selesai && (!latest || selesai > latest) ? selesai : latest;
    }, null);
    const jadwalMasihBerlangsung = Boolean(jadwalTerakhirSelesai && currentTime && currentTime < jadwalTerakhirSelesai);
    const lemburAvailable = Boolean(lemburOpen || (!presensiRegulerMasuk && !lemburDone && !jadwalMasihBerlangsung && lemburWindow?.tersedia));
    const activityMode = lemburAktif ? 'lembur' : isTugasLuar ? 'tugas_luar' : officeAttendance ? 'kantor' : 'jadwal';

    // Kamera hanya muncul jika mode aktif belum lengkap
    // Setelah redirect: cek semua record hari ini — kalau SEMUA sudah lengkap, kamera off
    const allJadwalDone = (jadwalsPresensi.length > 0)
        ? jadwalsPresensi.every((j) => {
            const rec = (presensiHariIni || []).find((p) => p.jadwal_id === j.id);
            return rec?.jam_masuk && rec?.jam_keluar;
        })
        : false;
    // Generic check: semua presensi hari ini sudah lengkap (mode apapun)
    const allRecordsComplete = (presensiHariIni || []).length > 0
        && (presensiHariIni || []).every((p) => p.jam_masuk && p.jam_keluar);
    const presensiComplete = allRecordsComplete || allJadwalDone;

    const geofence = useMemo(() => {
        if (!currentPosition || geofenceLocations.length === 0) return null;
        let best = null;
        for (const loc of geofenceLocations) {
            const lat = parseFloat(loc.latitude);
            const lon = parseFloat(loc.longitude);
            if (isNaN(lat) || isNaN(lon)) continue;
            const radius = loc.radius_meter ?? 50;
            const { inside, distance } = checkGeofence(
                currentPosition.latitude,
                currentPosition.longitude,
                lat,
                lon,
                radius
            );
            const entry = {
                name: loc.nama_unit || loc.nama || 'Unit Sekolah',
                distance,
                radius,
                inside,
                unit: loc,
            };
            if (inside) return entry;
            if (!best || distance < best.distance) best = entry;
        }
        return best;
    }, [currentPosition, geofenceLocations]);
    const targetUnit = geofence?.unit ?? geofenceLocations[0] ?? null;

    const geoBlocked = geofence && !geofence.inside && !isTugasLuar;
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

    const { flash = {} } = usePage().props;

    useEffect(() => {
        const reloadRestoredPage = (event) => {
            if (event.persisted) window.location.reload();
        };
        window.addEventListener('pageshow', reloadRestoredPage);
        return () => window.removeEventListener('pageshow', reloadRestoredPage);
    }, []);

    const { motionSamples, samplesReady, collectMotionSamples } = useMotionSamples();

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
        if (sedangIzin) return;
        // Pegawai tetap (GTYS/PTY — flag is_tetap dari tabel referensi):
        // TetapPresensi sudah punya camera+geolocation sendiri (anti-spoof ringkas).
        // Skip double-stream — Android 10/Chrome 151 kehabisan MediaStream track saat dua hook jalan bareng.
        if (pegawai?.is_tetap) return;
        startCamera();
        getCurrentPosition();
        return () => {
            clearCamera();
            clearGeolocation();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (sedangIzin) return;
        const updateClock = () => setCurrentTime(new Date().toTimeString().slice(0, 8));
        updateClock();
        const clock = setInterval(updateClock, 15000);
        return () => clearInterval(clock);
    }, [sedangIzin]);

    useEffect(() => {
        if (showLive && videoRef.current && streamRef.current) {
            videoRef.current.srcObject = streamRef.current;
            videoRef.current.play().catch(() => { });
        }
    }, [showLive]);

    const pad = (n) => String(n).padStart(2, '0');

    const toggleLembur = () => {
        if (!lemburAvailable && !lemburOpen) return;
        setIsLembur(true);
        setIsTugasLuar(false);
        setJadwalId(null);
        startCamera();
        getCurrentPosition();
    };

    const toggleTugasLuar = () => {
        setIsTugasLuar(true);
        setIsLembur(false);
        setJadwalId(null);
        startCamera();
        getCurrentPosition();
    };

    const selectActivity = (mode) => {
        if (lemburOpen && mode !== 'lembur') return;
        if (tugasLuarOpen && mode !== 'tugas_luar') return;
        if (mode === 'lembur') return toggleLembur();
        if (mode === 'tugas_luar') return toggleTugasLuar();
        setIsLembur(false);
        setIsTugasLuar(false);
    };

    const selectJadwal = (id) => setJadwalId(id);

    // Trigger motion sampling saat foto diambil
    const handleCaptureWithMotion = () => {
        collectMotionSamples();
        capturePhoto();
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError(null);
        setErrorAction(null);
        setSuccessMessage(null);

        if (!capturedPhoto) {
            setError('Silakan ambil foto presensi terlebih dahulu.');
            return;
        }
        if (!geoReady) {
            setError('Lokasi unit presensi belum diatur. Hubungi admin.');
            return;
        }
        if (alasanLibur && !lemburAktif && !isTugasLuar) {
            setError(alasanLibur);
            return;
        }
        if (!lemburAktif && !isTugasLuar && !officeAttendance && jadwalsPresensi.length > 0 && !jadwalId) {
            setError('Silakan pilih jadwal presensi Anda.');
            return;
        }
        if (isTeaching && teachingRecord?.jam_masuk && teachingRecord?.jam_keluar) {
            setError('Anda sudah melakukan presensi lengkap untuk jadwal ini.');
            return;
        }
        if (!lemburAktif && !isTugasLuar && piketGate?.blokir && ((officeAttendance && kantorOpen) || (isTeaching && teachingOpen))) {
            setError(`Laporan piket belum terkirim${piketGate?.progress ? ` (${piketGate.progress})` : ''}. Selesaikan dan kirim di menu Piket dulu sebelum absen pulang.`);
            return;
        }
        if (!lemburAktif && officeAttendance && kantorRecord?.jam_keluar) {
            setError('Anda sudah melakukan presensi keluar.');
            return;
        }
        if (isTugasLuar && !tugasLuarOpen && !tujuan.trim()) {
            setError('Tujuan penugasan wajib diisi.');
            return;
        }
        if (!currentPosition && !lemburAktif && !isTugasLuar) {
            setError('Lokasi belum tersedia. Aktifkan izin lokasi dan GPS, lalu coba lagi.');
            return;
        }
        if (gpsAccuracyBlocked) {
            setError(currentPosition.accuracy <= 0
                ? 'Akurasi GPS 0 meter. Aktifkan lokasi perangkat lalu coba lagi di tempat terbuka.'
                : `Akurasi GPS ${Math.round(currentPosition.accuracy)} m masih rendah. Batas akurasi ${geofence.radius} m; coba lagi di tempat terbuka.`);
            return;
        }
        if (geoBlocked) {
            setError(
                `Anda di luar radius ${geofence.name} (${Math.round(geofence.distance)}m / batas ${geofence.radius}m). Tidak dapat presensi.`
            );
            return;
        }

        setIsSubmitting(true);
        const token = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
        const now = new Date().toISOString();
        const payload = {
            _token: token,
            foto: capturedPhoto,
            is_lembur: lemburAktif,
            is_tugas_luar: isTugasLuar,
            tujuan: isTugasLuar ? tujuan : null,
            keterangan: null,
            jadwal_id: lemburAktif || isTugasLuar ? null : jadwalId,
            tipe: isTeaching ? (teachingOpen ? 'keluar' : 'masuk') : lemburAktif ? (lemburOpen ? 'keluar' : 'masuk') : isTugasLuar ? (tugasLuarOpen ? 'keluar' : 'masuk') : (kantorOpen ? 'keluar' : 'masuk'),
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
            attestation_token: attestation_token || null,
        };
        try {
            const res = await fetch(route('presensi.absen.store'), {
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
                if (res.status === 419 || res.status === 401) {
                    throw { type: 'session_expired' };
                }
                const data = await res.json().catch(() => ({}));
                if (data.action === 'retake_photo') clearCamera();
                const errMap = {
                    413: 'Foto terlalu besar. Perkecil ukuran foto atau gunakan koneksi WiFi.',
                    429: 'Terlalu banyak permintaan. Tunggu beberapa saat, lalu coba lagi.',
                    500: 'Server error. Coba lagi nanti.',
                };
                let message = errMap[res.status] || data.message || 'Gagal mengirim presensi.';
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
            if (!contentType.includes('application/json') && !contentType.includes('text/json')) {
                const body = await res.text().catch(() => '');
                console.error('[Presensi] Response bukan JSON (200 OK), isi:', body.substring(0, 300));
                setError('Server merespon dengan halaman HTML. Coba refresh halaman. Jika masih error, hubungi admin.');
                return;
            }
            const data = await res.json();
            if (data.success) {
                let message = data.message || 'Presensi berhasil dikirim.';
                if (lemburAktif && payload.tipe === 'masuk') message += ' Lembur menunggu persetujuan admin.';
                if (data.jam_masuk) {
                    message += data.status === 'telat'
                        ? ` Masuk ${fmtDetik(data.jam_masuk)}${data.batas ? `, batas ${data.batas}` : ''}.`
                        : ` Masuk ${fmtDetik(data.jam_masuk)}.`;
                }
                setSuccessMessage(message);
                clearCamera();
                setJadwalId(null);
                setTimeout(() => {
                    if (typeof window !== 'undefined') window.location.assign(route('presensi.dashboard'));
                }, 2500);
            } else {
                setError(data.message || 'Gagal mengirim presensi.');
            }
        } catch (err) {
            if (err.type === 'session_expired') {
                clearCamera();
                setErrorAction('login');
                setError('Sesi habis. Silakan refresh halaman dan login ulang.');
            } else if (err.name === 'AbortError') {
                setError('Permintaan dibatalkan. Coba lagi.');
            } else if (err instanceof TypeError && err.message === 'Failed to fetch') {
                setError('Koneksi terputus. Periksa jaringan lalu coba lagi. Jika muncul pesan sudah absen, cek Riwayat Presensi.');
            } else {
                console.error('[Presensi] Error tak terduga:', err);
                setError('Tidak dapat terhubung ke server. Periksa jaringan atau coba lagi nanti.');
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    const now = new Date();
    const timeString = `${pad(now.getHours())}.${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const dateString = now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    const placeParts = [];
    if (geoInfo?.streetName) {
        placeParts.push(`Jl. ${geoInfo.streetName}${geoInfo.streetNumber ? ' No. ' + geoInfo.streetNumber : ''}`);
    }
    if (geoInfo?.locality) placeParts.push(geoInfo.locality);
    if (geoInfo?.city && geoInfo.city !== geoInfo.locality) placeParts.push(geoInfo.city);
    if (geoInfo?.principalSubdivision) placeParts.push(geoInfo.principalSubdivision);
    if (geoInfo?.postcode) placeParts.push(geoInfo.postcode);
    const placeString = geoInfoLoading
        ? 'Mendeteksi alamat\u2026'
        : placeParts.length
            ? placeParts.join(', ')
            : 'Lokasi belum tersedia';

    const mapTileUrl = currentPosition
        ? (() => {
            const zoom = 16;
            const tiles = 2 ** zoom;
            const x = Math.floor(((currentPosition.longitude + 180) / 360) * tiles);
            const latitude = (currentPosition.latitude * Math.PI) / 180;
            const y = Math.floor(((1 - Math.log(Math.tan(latitude) + 1 / Math.cos(latitude)) / Math.PI) / 2) * tiles);
            return MAP_TILE_URL.replace('{z}', String(zoom)).replace('{x}', String(x)).replace('{y}', String(y));
        })()
        : null;

    if (sedangIzin) {
        return renderIzinBlock();
    }

    if (pegawai.is_tetap) {
        return (
            <MobileLayout user={auth.user}>
                <Head title="Presensi" />
                {jamKerjaKegiatan?.nama && <div role="status" className="mb-4 rounded-xl bg-sky-50 p-4 text-sm text-sky-900"><strong>{jamKerjaKegiatan.nama}</strong><p>Jam kantor hari ini: {jamKerjaKegiatan.mulai?.slice(0, 5)}–{jamKerjaKegiatan.selesai?.slice(0, 5)}</p></div>}
                <div className="mb-5">
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary">Presensi harian</p>
                    <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">Verifikasi kehadiran</h1>
                    <p className="mt-1 text-sm font-semibold text-slate-900">Presensi untuk {pegawai.nama_lengkap}</p>
                    <p className="mt-1 text-sm leading-relaxed text-slate-600">Presensi pagi & sore, slide kehadiran per jadwal.</p>
                </div>
                <TetapPresensi
                    jamKerjaKegiatan={jamKerjaKegiatan}
                    pegawai={pegawai}
                    jadwals={jadwals}
                    presensiHariIni={presensiHariIni}
                    attestationToken={attestation_token}
                    jamIzinPulangCepat={jamIzinPulangCepat}
                    libur={Boolean(alasanLibur)}
                    uasKantor={uasKantor}
                    alasanLibur={alasanLibur}
                    piketGate={piketGate}
                    lemburWindow={lemburWindow}
                />
            </MobileLayout>
        );
    }

    return (
        <MobileLayout user={auth.user}>
            <Head title="Presensi" />
                {jamKerjaKegiatan?.nama && <div role="status" className="mb-4 rounded-xl bg-sky-50 p-4 text-sm text-sky-900"><strong>{jamKerjaKegiatan.nama}</strong><p>Jam kantor hari ini: {jamKerjaKegiatan.mulai?.slice(0, 5)}–{jamKerjaKegiatan.selesai?.slice(0, 5)}</p></div>}

            <div className="mb-5">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary">Presensi harian</p>
                <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">Verifikasi kehadiran</h1>
                <p className="mt-1 text-sm font-semibold text-slate-900">Presensi untuk {pegawai.nama_lengkap}</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">Pilih jenis presensi, cek lokasi, lalu ambil foto realtime.</p>
            </div>

            {flash.message && (
                <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">{flash.message}</div>
            )}
            {flash.error && (
                <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{flash.error}</div>
            )}

            {uasKantor ? (
                <div role="status" className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
                    <strong>Pekan UAS.</strong> Anda tidak mengawas hari ini. Presensi kantor tetap wajib.
                </div>
            ) : alasanLibur && (
                <div role="note" className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
                    <Lock className="mt-0.5 h-5 w-5 shrink-0" />
                    <span>{alasanLibur} Presensi kantor dinonaktifkan; lembur, penugasan, dan presensi sesuai jadwal tetap dapat digunakan.</span>
                </div>
            )}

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

            {!presensiComplete && (
                <section className="mb-4" aria-labelledby="activity-heading">
                    <div className="mb-2 flex items-center justify-between gap-2">
                        <h2 id="activity-heading" className="text-sm font-bold text-slate-800">Jenis presensi</h2>
                        {(lemburOpen || tugasLuarOpen) && <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600"><Lock className="h-3.5 w-3.5" />Sedang berlangsung</span>}
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white p-1.5" role="group" aria-label="Pilih jenis presensi">
                        {[
                            { id: officeAttendance ? 'kantor' : 'jadwal', label: officeAttendance ? 'Kantor' : 'Jadwal', disabled: !officeAttendance && jadwalsPresensi.length === 0 },
                            { id: 'tugas_luar', label: 'Tugas luar' },
                            ...(lemburAvailable ? [{ id: 'lembur', label: 'Lembur' }] : []),
                        ].map((option) => {
                            const selected = activityMode === option.id;
                            const locked = (lemburOpen && option.id !== 'lembur') || (tugasLuarOpen && option.id !== 'tugas_luar');
                            const tone = option.id === 'lembur' ? 'border-amber-500 bg-amber-50 text-amber-950' : option.id === 'tugas_luar' ? 'border-sky-500 bg-sky-50 text-sky-950' : 'border-primary bg-primary text-white';
                            return (
                                <button
                                    key={option.id}
                                    type="button"
                                    aria-pressed={selected}
                                    disabled={Boolean(option.disabled || locked)}
                                    onClick={() => selectActivity(option.id)}
                                    className={`min-h-11 rounded-xl border px-1.5 py-2 text-center text-xs font-bold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-45 ${selected ? `${tone} shadow-sm` : 'border-transparent bg-transparent text-slate-700 hover:bg-slate-50'}`}
                                >
                                    {option.label}
                                </button>
                            );
                        })}
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-700">
                        {activityMode === 'lembur'
                            ? 'Presensi lembur dicatat terpisah dan perlu persetujuan admin.'
                            : activityMode === 'tugas_luar'
                                ? 'Isi tujuan penugasan. Bukti kegiatan bisa diambil atau dipilih dari galeri.'
                                : officeAttendance
                                    ? 'Presensi kantor memakai lokasi unit utama.'
                                    : noScheduleAvailable
                                        ? 'Tidak ada jadwal presensi aktif hari ini. Hubungi admin jika jadwal seharusnya tersedia.'
                                    : 'Pilih jadwal yang akan dicatat.'}
                    </p>
                    {!presensiRegulerMasuk && !lemburAvailable && !lemburRecord && lemburWindow?.batas_akhir && (
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">
                            {lemburWindow?.batas_akhir
                                ? `Lembur tersedia setelah ${lemburWindow.batas_akhir}${lemburWindow.unit_terakhir ? ` (${lemburWindow.unit_terakhir})` : ''}.`
                                : (lemburWindow?.alasan || 'Jam kerja unit belum lengkap. Hubungi admin.')}
                        </p>
                    )}
                </section>
            )}

            {(activityMode === 'lembur' || lemburRecord) && (
                <LemburModeSlot
                    lemburWindow={lemburWindow}
                    record={lemburRecord}
                    active={isLembur}
                    onToggle={toggleLembur}
                    showToggle={false}
                    className="mb-4"
                />
            )}

            {isTugasLuar && (
                <div className="mb-4">
                    <label htmlFor="tujuan" className="mb-1.5 block text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Tujuan penugasan</label>
                    <input
                        id="tujuan"
                        type="text"
                        value={tujuan || tugasLuarRecord?.tujuan || ''}
                        onChange={(e) => setTujuan(e.target.value)}
                        placeholder="Contoh: Rapat dinas atau kegiatan sekolah"
                        readOnly={Boolean(tugasLuarRecord?.tujuan)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-900 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15 read-only:bg-slate-50"
                    />
                    {tugasLuarRecord && <p className="mt-1 text-xs text-slate-500">Presensi penugasan sudah dimulai. Isi bukti kegiatan di bawah.</p>}
                </div>
            )}

            <div className="mb-4 grid grid-cols-1 gap-2 min-[420px]:grid-cols-2" aria-label="Status verifikasi">
                <div className={`flex min-h-14 items-center gap-2.5 rounded-xl border px-3 py-2.5 ${geoReady && geofence.inside && !gpsAccuracyBlocked ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : geoBlocked || gpsAccuracyBlocked ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-slate-200 bg-white text-slate-600'}`}>
                    {loadingLocation ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" /> : <LocateFixed className="h-5 w-5 shrink-0" />}
                    <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider">GPS</p>
                        <p className="text-xs font-semibold leading-tight">
                            {geoReady
                                ? gpsAccuracyBlocked
                                    ? `Akurasi ${Math.round(currentPosition.accuracy)}m · batas ${geofence.radius}m`
                                : isTugasLuar && !geofence.inside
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
            {!lemburAktif && !isTugasLuar && !alasanLibur && jadwalsPresensi.length > 0 && (
                <section className="mb-4" aria-labelledby="jadwal-heading">
                    <div className="mb-2 flex items-center justify-between">
                        <h2 id="jadwal-heading" className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Jadwal hari ini</h2>
                        <span className="text-xs text-slate-500">{jadwalsPresensi.length} jadwal</span>
                    </div>
                    <div className="flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1">
                        {jadwalsPresensi.map((j) => (
                            <button
                                key={j.id}
                                type="button"
                                onClick={() => selectJadwal(j.id)}
                                aria-pressed={jadwalId === j.id}
                                className={`min-h-[76px] min-w-[172px] shrink-0 snap-start rounded-xl border p-3 text-left transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15 ${jadwalId === j.id ? 'border-primary bg-emerald-50 ring-1 ring-primary' : 'border-slate-200 bg-white'}`}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <p className="line-clamp-1 text-sm font-bold text-slate-900">{j.mata_pelajaran?.nama || jenisLabel(j.jenis_jadwal)}</p>
                                    {jadwalId === j.id && <CheckCircle className="h-4 w-4 shrink-0 text-primary" />}
                                </div>
                                <p className="mt-1 text-xs text-slate-500">{j.kelas_label || (j.hari || '')}</p>
                                <p className="mt-1 font-mono text-xs font-bold tabular-nums text-primary">{j.jam_mulai} - {j.jam_selesai}</p>
                                {batasHadir(j.jam_mulai, j.unit_sekolah?.toleransi_menit) && (
                                    <p className="mt-0.5 text-[10px] font-semibold text-slate-600">Batas hadir {batasHadir(j.jam_mulai, j.unit_sekolah?.toleransi_menit)}</p>
                                )}
                            </button>
                        ))}
                    </div>
                </section>
            )}

            {!lemburAktif && !isTugasLuar && (jadwals || []).some((j) => j.jenis_jadwal === 'piket') && (presensiHariIni || []).some((p) => p.jam_masuk) && (
                <Link href={route('presensi.piket.index')} className="mb-4 flex min-h-14 items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15">
                    <span>
                        <span className="block text-sm font-bold text-slate-900">Laporan Piket</span>
                        <span className="mt-0.5 block text-xs text-slate-500">Isi checklist tugas piket hari ini</span>
                    </span>
                    <ClipboardCheck className="h-5 w-5 text-primary" />
                </Link>
            )}

            {!lemburAktif && !isTugasLuar && (jadwals || []).some((j) => j.jenis_jadwal === 'piket') && !(presensiHariIni || []).some((p) => p.jam_masuk) && (
                <div className="mb-4 flex min-h-14 items-center justify-between rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3" role="note" aria-label="Laporan piket terkunci">
                    <span>
                        <span className="block text-sm font-bold text-slate-700">Laporan Piket terkunci</span>
                        <span className="mt-0.5 block text-xs text-slate-500">Selesaikan presensi masuk dulu untuk membuka</span>
                    </span>
                    <Lock className="h-5 w-5 text-slate-500" />
                </div>
            )}

            {!lemburAktif && !isTugasLuar && officeAttendance && (
                <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                    <p className="text-sm font-bold text-emerald-900">Kehadiran kantor</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-emerald-800">Tidak ada jadwal mengajar hari ini. Gunakan lokasi unit utama dan ikuti jam masuk kantor.</p>
                    {kuotaMinggu?.aktif && (
                        <div className="mt-3 border-t border-emerald-200 pt-3 text-sm text-emerald-900" role="status">
                        <p className="font-semibold">
                            {kuotaMinggu.kurang > 0
                                ? `Target minggu ini: ${kuotaMinggu.terpenuhi} dari ${kuotaMinggu.target} hari terpenuhi`
                                : `Target minggu ini sudah terpenuhi (${kuotaMinggu.terpenuhi} dari ${kuotaMinggu.target} hari)`}
                        </p>
                        <p className="mt-1 leading-relaxed">{kuotaMinggu.kurang > 0
                            ? `Masih perlu ${kuotaMinggu.kurang} hari. Hari kantor tambahan boleh dipilih pada hari kerja tanpa jadwal mengajar dalam minggu yang sama.`
                            : 'Tetap ikuti jadwal mengajar yang masih ada minggu ini.'}</p>
                        </div>
                    )}
                </div>
            )}

            {piketGate?.blokir && !lemburAktif && !isTugasLuar && (
                <div role="status" className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-semibold text-sky-800">
                    <div className="flex items-start gap-2">
                        <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>Laporan piket belum terkirim{piketGate?.progress ? ` (${piketGate.progress})` : ''}. Selesaikan dan kirim sebelum absen pulang.</span>
                    </div>
                    <Link href={route('presensi.piket.index')} className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-white px-3 font-bold text-sky-900 ring-1 ring-sky-200">Buka Laporan Piket</Link>
                </div>
            )}

            {/* Presensi selesai — ringkas hanya presensi kantor (masuk/pulang
                aktual). Baris JP mengajar (jam_keluar pre-fill jadwal) tidak
                ditampilkan di sini agar tak terbaca sebagai "sudah pulang". */}
            {presensiComplete && (
                <Card press={false} className="border-emerald-200 bg-emerald-50 p-4 text-center">
                    <CheckCircle className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
                    <p className="text-sm font-bold text-emerald-900">Presensi hari ini sudah lengkap</p>
                    {(() => {
                        const kantorRow = (presensiHariIni || []).find((p) => !p.jadwal_id && !p.is_lembur && !p.is_tugas_luar && p.jam_masuk);
                        return kantorRow ? (
                            <p className="mt-1 text-xs text-emerald-700">Masuk: {kantorRow.jam_masuk} · Keluar: {kantorRow.jam_keluar || 'belum pulang'}</p>
                        ) : null;
                    })()}
                </Card>
            )}

            {/* Camera */}
            {!presensiComplete && (
            <Card press={false} className="overflow-hidden border-slate-300 p-0">
                <div className={`relative w-full overflow-hidden ${capturedPhoto && !showLive ? 'bg-transparent' : 'bg-slate-950'} ${showLive ? 'aspect-[3/4]' : capturedPhoto ? '' : 'aspect-[4/5]'}`}>
                    {showLive ? (
                        <>
                            <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
                            <div className="pointer-events-none absolute inset-8 rounded-[42%] border border-white/35" />
                        </>
                    ) : capturedPhoto ? (
                        <>
                            <img src={capturedPhoto} alt="Pratinjau foto presensi" className="block w-full" />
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

                    {lemburAktif && !capturedPhoto && (
                        <span className="absolute right-3 top-3 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-amber-950">LEMBUR</span>
                    )}

                    {isTugasLuar && !capturedPhoto && (
                        <span className="absolute right-3 top-3 rounded-lg bg-sky-500 px-2.5 py-1.5 text-xs font-bold text-sky-950">PENUGASAN</span>
                    )}

                    {currentPosition && !capturedPhoto && (
                        <span className={`absolute right-3 ${lemburAktif || isTugasLuar ? 'top-12' : 'top-3'} rounded-lg bg-black/65 px-2.5 py-1.5 text-[10px] font-mono font-semibold text-white`}>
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
                                    onClick={handleCaptureWithMotion}
                    disabled={geoBlocked || gpsAccuracyBlocked || !currentPosition || !geoReady}
                                    aria-label="Ambil foto presensi"
                                    className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-white bg-transparent transition-transform active:scale-95 disabled:opacity-40 disabled:active:scale-100"
                                >
                                    <span className={`h-14 w-14 rounded-full ${lemburAktif ? 'bg-amber-500' : isTugasLuar ? 'bg-sky-500' : 'bg-emerald-500'}`} />
                                </button>
                            </div>
                            {showLive && !currentPosition && (
                                <p className="mb-3 text-center text-[10px] font-semibold text-white/80">Menunggu koordinat GPS sebelum foto dapat diambil...</p>
                            )}
                        </div>
                    )}
                </div>

                {showLive && currentPosition && (
                    <div className="relative h-48 overflow-hidden border-t border-slate-200 bg-slate-100">
                        {mapTileUrl && (
                            <img
                                src={mapTileUrl}
                                alt="Peta lokasi presensi"
                                width="512"
                                height="256"
                                loading="eager"
                                onError={(event) => { event.currentTarget.style.display = 'none'; }}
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
                                <p className="mt-1 text-xs font-semibold">{targetUnit?.nama || targetUnit?.nama_unit || 'Unit sekolah'}</p>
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
            )}

            {capturedPhoto && currentPosition && (
                <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                    <div className="relative h-48">
                        {mapTileUrl && (
                            <img
                                src={mapTileUrl}
                                alt="Peta lokasi presensi"
                                width="512"
                                height="256"
                                loading="lazy"
                                onError={(event) => { event.currentTarget.style.display = 'none'; }}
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
                                <p className="mt-1 text-xs font-semibold">{targetUnit?.nama || targetUnit?.nama_unit || 'Unit sekolah'}</p>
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

            {!presensiComplete && (
            <>
            {tugasLuarOpen && tugasLuarRecord && (
                <BuktiKegiatan
                    presensiId={tugasLuarRecord.id}
                    initialUrls={tugasLuarRecord.foto_kegiatan_urls || []}
                    currentPosition={currentPosition}
                    onCameraOpen={() => clearCamera()}
                    onCameraClose={() => startCamera()}
                />
            )}
            </>
            )}

            {!presensiComplete && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700" role="status">
                <p className="font-bold text-slate-900">Periksa sebelum kirim</p>
                <p className="mt-1">Jenis: {lemburAktif ? 'Lembur' : isTugasLuar ? 'Tugas luar' : selectedJadwal ? jenisLabel(selectedJadwal.jenis_jadwal) : 'Kantor'}{selectedJadwal ? ` · ${selectedJadwal.mata_pelajaran?.nama || selectedJadwal.kelas_label || selectedJadwal.hari} · ${selectedJadwal.jam_mulai}–${selectedJadwal.jam_selesai}` : ''}</p>
                <p>Lokasi: {geoReady ? `${Math.round(geofence.distance)} m dari ${geofence.name}` : 'Belum siap'} · Foto: {capturedPhoto ? 'Siap' : 'Belum diambil'}</p>
                {isTugasLuar && <p>Tujuan: {tujuan || tugasLuarRecord?.tujuan || 'Belum diisi'}</p>}
            </div>
            )}
            {!presensiComplete && !isSubmitting && (
                !currentPosition ? (
                    <p className="mt-2 text-center text-xs font-medium text-amber-800">Aktifkan GPS dan izin lokasi untuk lanjut.</p>
                ) : !geoReady ? (
                    <p className="mt-2 text-center text-xs font-medium text-amber-800">Lokasi unit presensi belum diatur. Hubungi admin.</p>
                ) : geoBlocked ? (
                    <p className="mt-2 text-center text-xs font-medium text-rose-700">Mendekat ke unit hingga masuk radius presensi.</p>
                ) : gpsAccuracyBlocked ? (
                    <p className="mt-2 text-center text-xs font-medium text-amber-800">Tunggu akurasi GPS membaik sebelum lanjut.</p>
                ) : noJadwalSelected ? (
                    <p className="mt-2 text-center text-xs font-medium text-amber-800">Pilih jadwal presensi sebelum lanjut.</p>
                ) : noScheduleAvailable ? (
                    <p className="mt-2 text-center text-xs font-medium text-amber-800">Tidak ada jadwal presensi aktif hari ini.</p>
                ) : isTugasLuar && !tugasLuarOpen && !tujuan.trim() ? (
                    <p className="mt-2 text-center text-xs font-medium text-amber-800">Isi tujuan penugasan sebelum lanjut.</p>
                ) : piketBlocksExit ? (
                    <p className="mt-2 text-center text-xs font-medium text-sky-800">Selesaikan laporan piket untuk absen pulang.</p>
                ) : !capturedPhoto ? (
                    <p className="mt-2 text-center text-xs font-medium text-slate-600">Ambil foto realtime sebelum kirim presensi.</p>
                ) : null
            )}
            {!presensiComplete && (
            <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting || !capturedPhoto || !currentPosition || !geoReady || geoBlocked || gpsAccuracyBlocked || noJadwalSelected || noScheduleAvailable || (isTugasLuar && !tugasLuarOpen && !tujuan.trim()) || (!lemburAktif && !isTugasLuar && !officeAttendance && !jadwals.length) || presensiComplete || piketBlocksExit}
                className={`mt-4 flex min-h-14 w-full items-center justify-center rounded-xl px-5 py-4 text-sm font-bold transition-transform active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 ${isTugasLuar ? 'bg-sky-500 text-sky-950' : lemburAktif ? 'bg-amber-500 text-amber-950' : 'bg-primary text-white'}`}
            >
                {isSubmitting ? <><Loader2 className="mr-2 h-5 w-5 animate-spin" />Memproses...</> : lemburAktif ? (lemburOpen ? 'Kirim presensi keluar lembur' : 'Kirim presensi masuk lembur') : isTugasLuar ? (tugasLuarOpen ? 'Kirim presensi keluar penugasan' : 'Kirim presensi masuk penugasan') : isTeaching ? (teachingOpen ? 'Konfirmasi presensi keluar' : 'Konfirmasi presensi masuk') : (kantorOpen ? 'Konfirmasi presensi keluar' : 'Konfirmasi presensi masuk')}
            </button>
            )}

            <canvas ref={canvasRef} className="hidden" />
        </MobileLayout>
    );
}

