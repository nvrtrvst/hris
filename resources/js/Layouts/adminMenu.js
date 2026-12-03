export function buildAdminMenu(auth) {
    const permissions = auth.permissions || [];

    const bottomNavItems = [];
    if (permissions.includes('view_dashboard')) {
        bottomNavItems.push({
            name: 'Dashboard',
            href: route('dashboard'),
            active: () => Boolean(route().current('dashboard*')),
            icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
        });
    }
    if (permissions.includes('view_presensi')) {
        bottomNavItems.push({
            name: 'Presensi',
            href: route('presensi.index'),
            active: () => Boolean(route().current('presensi.*') || route().current('lembur.*') || route().current('absen-siswa.*')),
            icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
        });
    }
    if (permissions.includes('view_jadwal')) {
        bottomNavItems.push({
            name: 'Jadwal',
            href: route('jadwal.index'),
            active: () => Boolean(route().current('jadwal.*')),
            icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z',
        });
    }
    if (permissions.includes('view_dashboard') || permissions.includes('view_payroll') || auth.is_payroll_operator) {
        bottomNavItems.push({
            name: 'Laporan',
            href: route('laporan.index'),
            active: () => Boolean(route().current('laporan.*')),
            icon: 'M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
        });
    }

    const menuGroups = [];

    const layananPribadi = [];
    if (!permissions.includes('view_dashboard')) layananPribadi.push({ name: 'Beranda Pribadi', href: route('dashboard'), icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' });
    if (!permissions.includes('view_jadwal')) layananPribadi.push({ name: 'Jadwal Pribadi', href: route('jadwal.index'), icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' });
    if (!permissions.includes('view_presensi')) layananPribadi.push({ name: 'Presensi Pribadi', href: route('presensi.index'), icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z' });
    if (!permissions.includes('view_payroll')) layananPribadi.push({ name: 'Slip Gaji Pribadi', href: route('penggajian.index'), icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z' });
    if (layananPribadi.length > 0) menuGroups.push({ title: 'Layanan Pribadi', items: layananPribadi });

    const ringkasan = [];
    if (permissions.includes('view_dashboard')) ringkasan.push({ name: 'Dashboard', href: route('dashboard'), icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' });
    if (permissions.includes('view_dokumen')) ringkasan.push({ name: 'Dokumen', href: route('dokumen.index'), icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.293.707l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' });
    if (permissions.includes('view_all_units')) ringkasan.push({ name: 'Perbandingan Unit', href: route('dashboard.perbandingan-unit'), icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z' });
    if (permissions.includes('view_dashboard') || permissions.includes('manage_master_data') || permissions.includes('manage_reminders')) ringkasan.push({ name: 'Pengumuman', href: route('pengumuman.index'), icon: 'M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z' });
    if (permissions.includes('send_pegawai_messages')) ringkasan.push({ name: 'Pesan Pegawai', href: route('pegawai-messages.index'), icon: 'M3 8l9 6 9-6M5 5h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2z' });

    const kepegawaian = [];
    if (permissions.includes('view_pegawai')) kepegawaian.push({ name: 'Data Pegawai', href: route('pegawai.index'), icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z' });
    if (permissions.includes('view_jadwal')) kepegawaian.push({ name: 'Jadwal Mengajar', href: route('jadwal.index'), icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' });
    if (permissions.includes('view_presensi')) kepegawaian.push({ name: 'Presensi Harian', href: route('presensi.index'), icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z' });
    if (permissions.includes('view_presensi')) kepegawaian.push({ name: 'Data Lembur', href: route('lembur.index'), icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z' });
    if (permissions.includes('view_kpi') || permissions.includes('view_kpi_self')) kepegawaian.push({ name: 'KPI Pegawai', href: route('kpi.index'), icon: 'M4 19V5m0 14h16M8 15V9m4 6V5m4 10v-4' });
    if (permissions.includes('view_izin') || auth.is_approver) kepegawaian.push({ name: 'Izin & Cuti', href: route('pengajuan-izin.index'), icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.293.707l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' });
    if (permissions.includes('view_izin') || auth.is_approver || permissions.includes('koreksi_presensi')) kepegawaian.push({ name: 'Koreksi Presensi', href: route('koreksi-presensi.index'), icon: 'M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z' });
    if (permissions.includes('view_izin') || auth.is_approver) kepegawaian.push({ name: 'Izin Pulang Cepat', href: route('pulang-cepat.index'), icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z' });

    const piket = [];
    if (permissions.includes('view_presensi')) piket.push({ name: 'Monitoring Piket', href: route('piket.index'), icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3' });

    const siswa = [];
    if (permissions.includes('view_presensi')) siswa.push({ name: 'Rekap Absen Siswa', href: route('absen-siswa.index'), icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4' });

    const payroll = [];
    if (permissions.includes('manage_payroll')) payroll.push({ name: 'Pengaturan Gaji', href: route('komponen-gaji.index'), active: () => Boolean(route().current('komponen-gaji.*') || route().current('skala-masa-bakti.*') || route().current('reference-types.*') || route().current('education-reference.*')), icon: 'M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4' });
    if (permissions.includes('manage_payroll')) payroll.push({ name: 'Referensi Pendidikan', href: route('education-reference.index'), icon: 'M12 3v18m9-9H3m3-6h12M6 18h12' });
    if (permissions.includes('view_payroll') || auth.is_payroll_operator) payroll.push({ name: 'Run Payroll', href: route('penggajian.run'), icon: 'M13 10V3L4 14h7v7l9-11h-7z' });
    if (permissions.includes('view_payroll') || auth.is_payroll_operator) payroll.push({ name: 'Riwayat Payroll', href: route('penggajian.index'), icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z' });

    const laporan = [];
    if (permissions.includes('view_payroll') || auth.is_payroll_operator || permissions.includes('view_dashboard')) laporan.push({ name: 'Pusat Laporan', href: route('laporan.index'), exact: true, icon: 'M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' });
    if (permissions.includes('view_presensi')) laporan.push({ name: 'Laporan Presensi Pegawai', href: route('laporan.presensi-guru'), icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4' });
    if (permissions.includes('view_presensi')) laporan.push({ name: 'Laporan Pengawasan', href: route('laporan.pengawasan'), icon: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z' });
    if (permissions.includes('view_presensi') || permissions.includes('view_piket')) laporan.push({ name: 'Laporan Piket', href: route('laporan.piket'), icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4' });
    if (permissions.includes('view_absen_siswa')) laporan.push({ name: 'Laporan Absen Siswa', href: route('laporan.absen-siswa'), icon: 'M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' });
    if (permissions.includes('view_piket') || permissions.includes('view_presensi') || permissions.includes('view_absen_siswa')) laporan.push({ name: 'Laporan Keterlambatan Siswa', href: route('laporan.keterlambatan-siswa'), icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z' });
    if (permissions.includes('view_laporan_kcd')) laporan.push({ name: 'Laporan KCD', href: route('laporan.kcd'), icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01' });

    const pengaturan = [];
    if (permissions.includes('manage_users')) pengaturan.push({ name: 'Manajemen User', href: route('users.index'), icon: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z' });
    if (permissions.includes('manage_users')) pengaturan.push({ name: 'Manajemen Role', href: route('roles.index'), icon: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z' });
    if (permissions.includes('manage_master_data')) pengaturan.push({ name: 'Unit Sekolah', href: route('unit-sekolah.index'), icon: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4' });
    if (permissions.includes('manage_master_data')) pengaturan.push({ name: 'Mata Pelajaran', href: route('mata-pelajaran.index'), icon: 'M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253' });
    if (permissions.includes('manage_master_data')) pengaturan.push({ name: 'Jabatan', href: route('jabatan.index'), icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z' });
    if (permissions.includes('manage_jadwal')) pengaturan.push({ name: 'Pekan UAS', href: route('pekan-ujian.index'), icon: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z' });
    if (permissions.includes('manage_master_data')) pengaturan.push({ name: 'Hari Libur', href: route('hari-libur.index'), icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' });
    if (permissions.includes('manage_master_data')) pengaturan.push({ name: 'Wali Kelas', href: route('wali-kelas.index'), icon: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z' });
    if (permissions.includes('manage_master_data')) pengaturan.push({ name: 'Aturan Persetujuan', href: route('approval-policies.index'), icon: 'M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4' });
    if (permissions.includes('manage_master_data')) pengaturan.push({ name: 'Pengaturan Piket', href: route('piket.settings.index'), icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z' });
    if (permissions.includes('manage_master_data')) pengaturan.push({ name: 'Reminder', href: route('reminders.index'), icon: 'M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9' });
    if (permissions.includes('manage_master_data')) pengaturan.push({ name: 'Backup DB', href: route('backup.index'), icon: 'M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4' });

    const jadwalNames = new Set(['Jadwal Mengajar', 'Presensi Harian', 'Koreksi Presensi', 'Data Lembur']);
    const jadwalKehadiran = [
        ...kepegawaian.filter((item) => item.name === 'Jadwal Mengajar'),
        ...pengaturan.filter((item) => item.name === 'Pekan UAS'),
        ...kepegawaian.filter((item) => jadwalNames.has(item.name) && item.name !== 'Jadwal Mengajar'),
    ];
    const siswaPiket = [...piket, ...siswa, ...pengaturan.filter((item) => item.name === 'Pengaturan Piket')];
    const kepegawaianUtama = kepegawaian.filter((item) => !jadwalNames.has(item.name));
    const pengaturanSistem = pengaturan.filter((item) => !['Pekan UAS', 'Pengaturan Piket'].includes(item.name));

    for (const [title, items] of [
        ['Beranda', ringkasan],
        ['Kepegawaian', kepegawaianUtama],
        ['Jadwal & Kehadiran', jadwalKehadiran],
        ['Siswa & Piket', siswaPiket],
        ['Penggajian', payroll],
        ['Laporan', laporan],
        ['Pengaturan Sistem', pengaturanSistem],
    ]) {
        if (items.length > 0) menuGroups.push({ title, items });
    }

    const pegawaiComplete = auth.pegawai_complete !== false;
    const displayGroups = pegawaiComplete ? menuGroups : [{
        title: 'Data Diri',
        items: [{ name: 'Lengkapi Data', href: route('lengkapi-data'), icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.293.707l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' }]
    }];

    return { displayGroups, bottomNavItems };
}
