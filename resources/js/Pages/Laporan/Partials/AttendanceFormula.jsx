const number = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });

export default function AttendanceFormula({ person }) {
    const { rumus } = person;
    return <details className="mt-1 text-xs">
        <summary className="cursor-pointer font-semibold text-primary">Lihat rumus</summary>
        <div className="min-w-56 space-y-2 py-2">
            <p>{number(rumus.hari_berbobot)} hari berbobot ÷ {person.hari_kerja} hari kerja × 100 = {person.persen}%.</p>
            <p>Hadir tepat waktu dan terlambat masing-masing bernilai 1 hari. Sakit dengan persyaratan lengkap: {number(rumus.bobot.sakit_surat)}; sakit belum lengkap: {number(rumus.bobot.sakit_tanpa_surat)}; izin: {number(rumus.bobot.izin)}; cuti: {number(rumus.bobot.cuti)} hari.</p>
            <p>Hari kerja mengikuti aturan unit. Hasil dibulatkan ke persen terdekat, maksimal 100%. Jika hari kerja 0, hasil 0%.</p>
        </div>
    </details>;
}
