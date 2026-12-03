export const GROUPS = ['Honor kerja', 'Tunjangan & pendapatan lain', 'Pendidikan & masa bakti', 'Transport', 'Potongan'];

export function componentGroup(detail) {
    if (detail.tipe === 'potongan') return 'Potongan';
    if (/^honor\s+(mengajar|kerja)(?:\s|\(|$)/i.test(detail.nama_komponen || '')) return 'Honor kerja';
    if (GROUPS.includes(detail.calculation?.group)) return detail.calculation.group;
    const component = detail.komponen_gaji || {};
    if (component.jenis === 'dinamis_jam_mengajar') return 'Honor kerja';
    if (['dinamis_pendidikan', 'dinamis_masa_bakti'].includes(component.jenis)) return 'Pendidikan & masa bakti';
    if (component.kode === 'transport_harian') return 'Transport';
    return 'Tunjangan & pendapatan lain';
}

export function payrollError(error, action = 'menyimpan perubahan') {
    const status = error.response?.status;
    if (!error.response) return `Belum berhasil ${action}. Koneksi terputus atau server tidak dapat dijangkau. Periksa koneksi, lalu coba lagi.`;
    if (status === 401 || status === 419) return `Sesi masuk sudah berakhir. Buka halaman masuk di tab lain, masuk kembali, lalu coba ${action}. Jangan tutup halaman ini jika ada perubahan yang belum disimpan.`;
    if (status === 403) return `Anda tidak memiliki izin untuk ${action}. Hubungi operator unit atau pengelola akses.`;
    if (status === 409) return 'Draft sudah berubah atau dikunci. Perubahan ini belum tersimpan. Periksa status payroll sebelum mencoba lagi.';
    if (status === 429) return 'Terlalu banyak permintaan dalam waktu singkat. Tunggu satu menit, lalu coba lagi. Perubahan yang belum tersimpan tetap ada pada halaman ini.';
    if (status >= 500) return `Sistem mengalami kendala saat ${action}. Jangan tutup halaman jika ada perubahan belum tersimpan. Coba lagi; jika berulang, hubungi pengelola.`;
    const validation = Object.values(error.response?.data?.errors || {}).flat().filter((value) => typeof value === 'string');
    if (validation.length) return validation.join(' ');
    if (status === 422 && typeof error.response?.data?.message === 'string') return error.response.data.message;
    return `Belum berhasil ${action}. Periksa data dan coba lagi. Jika berulang, hubungi pengelola.`;
}
