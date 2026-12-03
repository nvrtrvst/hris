const number = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });

export default function TeachingCalculation({ sessions = [] }) {
    if (!sessions.length) return <span>Tidak ada jadwal mengajar</span>;
    const planned = sessions.reduce((sum, slot) => sum + slot.planned_jp, 0);
    const attended = sessions.reduce((sum, slot) => sum + slot.hadir_jp, 0);
    const duration = sessions.reduce((sum, slot) => sum + slot.masuk_jp, 0);
    return <div className="min-w-56 py-2">
        <p>Hadir {number(attended)} dari {number(planned)} JP</p>
        <details className="mt-2 whitespace-normal">
            <summary className="cursor-pointer font-semibold text-primary">Lihat cara menghitung</summary>
            <p className="mt-2">Waktu mengajar setelah pengurangan keterlambatan: {number(duration)} JP.</p>
            <p className="my-2">1 JP = {sessions[0].durasi_jp} menit. Durasi dihitung dari presensi masuk sampai jadwal selesai, dibatasi durasi jadwal. Detik ikut dihitung.</p>
            {sessions.map((slot) => <div key={slot.jadwal_id} className="space-y-1 border-t border-border py-2">
                <p className="font-semibold">{slot.label}: {slot.jadwal_mulai}–{slot.jadwal_selesai}</p>
                <p>Presensi mengajar: {slot.presensi_masuk || 'Tidak tercatat'}; status sumber: {slot.status_sumber || 'Tidak ada presensi'}.</p>
                <p>Durasi diperhitungkan: {number(slot.masuk_min)} menit ÷ {slot.durasi_jp} = {number(slot.masuk_jp)} JP.</p>
                {slot.perlu_periksa && <p className="font-semibold text-warning">Perlu diperiksa: status hadir tidak sesuai waktu presensi masuk.</p>}
            </div>)}
        </details>
    </div>;
}
