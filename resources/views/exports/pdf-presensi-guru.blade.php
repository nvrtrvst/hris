<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<title>Presensi Pegawai - {{ $pegawai['nama'] }}</title>
<style>
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #111827; font-family: DejaVu Sans, Arial, sans-serif; font-size: 8px; }
    .kop { text-align: center; border-bottom: 2px solid #374151; padding-bottom: 5px; }
    .kop-table { width: 100%; border-collapse: collapse; }
    .kop-table td { border: 0; padding: 0; vertical-align: middle; }
    .kop-logo-cell { width: 58px; }
    .kop-logo { width: 52px; height: 52px; }
    .kop-text-cell { text-align: left; }
    .kop-name { font-size: 13px; font-weight: 800; line-height: 1.2; }
    .kop-unit { font-size: 11px; font-weight: 800; line-height: 1.2; }
    .kop-contact { margin-top: 3px; color: #6b7280; font-size: 7.5px; }
    .title { margin: 8px 0 1px; text-align: center; font-size: 13px; font-weight: 800; text-transform: uppercase; }
    .meta { text-align: center; font-size: 9px; font-weight: 700; }
    .person { margin: 8px 0 5px; font-size: 9px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th, td { border: 1px solid #374151; padding: 3px 2px; text-align: center; vertical-align: middle; }
    th { background: #e5e7eb; font-size: 7px; font-weight: 800; line-height: 1.15; }
    td { height: 22px; font-size: 7.5px; }
    .no { width: 22px; }
    .date { width: 55px; }
    .day { width: 52px; }
    .time { width: 48px; }
    .late { width: 62px; font-size: 6.5px; }
    .jp { width: 20px; }
    .total { width: 40px; }
    .status { width: 24px; }
    .percent { width: 34px; }
    .mark { font-size: 11px; font-weight: normal; }
    .muted { color: #6b7280; }
    .summary-row td { background: #f3f4f6; font-weight: 800; }
    .b-col { border: 0; border-right: 1px solid #374151; border-bottom: 1px solid #374151; font-weight: 800; vertical-align: middle; }
    .b-head { border: 0; border-top: 1px solid #374151; border-right: 1px solid #374151; }
    .m-col { text-align: center; vertical-align: middle; font-weight: 800; }
    .signature-table { width: 100%; border-collapse: collapse; margin-top: 18px; }
    .signature-table td { width: 25%; border: 0; padding: 0 12px; text-align: center; vertical-align: top; font-size: 8px; }
    .signature-table .role { font-weight: 800; text-transform: uppercase; }
    .signature-table .space { height: 30px; }
    .signature-table .name { border-top: 1px solid #374151; padding-top: 2px; margin-top: 30px; }
    .note { margin-top: 6px; color: #6b7280; font-size: 7px; }
</style>
</head>
<body>
    <div class="kop">
        <table class="kop-table">
            <tr>
                @if(!empty($unit['logo_path']))
                    <td class="kop-logo-cell">
                        <img class="kop-logo" src="{{ $unit['logo_path'] }}" alt="Logo">
                    </td>
                @endif
                <td class="kop-text-cell">
                    <div class="kop-name">YAYASAN NUURUL MUTTAQIN</div>
                    <div class="kop-unit">{{ strtoupper($unit['nama']) }}</div>
                </td>
            </tr>
        </table>
        <div class="kop-contact">
            @if($unit['alamat']){{ $unit['alamat'] }}@endif
            @if($unit['telepon']) &nbsp;|&nbsp; Telp: {{ $unit['telepon'] }}@endif
            @if($unit['web']) &nbsp;|&nbsp; Web: {{ $unit['web'] }}@endif
        </div>
    </div>

    <div class="title">Presensi Pegawai</div>
    <div class="meta">
        Tahun Pelajaran {{ $tahun_ajaran }} &nbsp;|&nbsp;
        Semester {{ $semester }} &nbsp;|&nbsp;
        Periode {{ $periode_label }}
    </div>

    <div class="person">NAMA : {{ $pegawai['nama'] }}</div>

    <table>
        <thead>
            <tr>
                <th class="no" rowspan="2">NO</th>
                <th class="date" rowspan="2">TANGGAL</th>
                <th class="day" rowspan="2">HARI</th>
                <th class="time" rowspan="2">JAM DATANG</th>
                <th class="late" rowspan="2">TERLAMBAT<br>(MENIT)</th>
                <th colspan="{{ $slot_count }}">MENGAJAR JAM KE (AKTUAL)</th>
                <th class="total" rowspan="2">JUMLAH JP PER HARI</th>
                <th colspan="5">KETERANGAN</th>
                <th class="time" rowspan="2">JAM PULANG</th>
                <th colspan="3">PERSENTASE</th>
            </tr>
            <tr>
                @for($jp = 1; $jp <= $slot_count; $jp++)
                    <th class="jp">{{ $jp }}</th>
                @endfor
                <th class="status">S</th>
                <th class="status">I</th>
                <th class="status">TK</th>
                <th class="status">TUGAS PIKET</th>
                <th class="status">TL</th>
                <th class="percent">PH</th>
                <th class="percent">M</th>
                <th class="percent b-head">B</th>
            </tr>
        </thead>
        <tbody>
            @php
                $no = 1;
            @endphp

            @forelse($weeks as $week)
                @foreach($week['rows'] as $row)
                    <tr>
                        <td>{{ $no++ }}</td>
                        <td>{{ $row['tanggal'] }}</td>
                        <td>{{ $row['hari'] }}</td>
                        <td>{{ $row['jam_datang'] ?? '-' }}</td>
                        <td class="late">
                            @if(($row['terlambat_mulai_kerja']['late_minutes'] ?? 0) > 0)
                                Kerja {{ $row['terlambat_mulai_kerja']['late_minutes'] }}
                            @endif
                            @if(($row['terlambat_pelajaran_pertama']['late_minutes'] ?? 0) > 0)
                                @if(($row['terlambat_mulai_kerja']['late_minutes'] ?? 0) > 0)<br>@endif
                                Pelajaran {{ $row['terlambat_pelajaran_pertama']['late_minutes'] }}
                            @endif
                            @if(($row['terlambat_mulai_kerja']['late_minutes'] ?? 0) === 0 && ($row['terlambat_pelajaran_pertama']['late_minutes'] ?? 0) === 0)-@endif
                        </td>
                        @for($jp = 1; $jp <= $slot_count; $jp++)
                            <td class="mark">@if(isset($row['slots'][$jp]))&#10003;@endif</td>
                        @endfor
                        <td>{{ $row['jumlah_jp'] }}</td>
                        <td>@if($row['s'])&#10003;@endif</td>
                        <td>@if($row['i'])&#10003;@endif</td>
                        <td>@if($row['tk'])&#10003;@endif</td>
                        <td>
                            @if($row['tugas'])
                                TUGAS{{ $row['tugas_sumber'] === 'operator' ? '*' : '' }}{{ $row['tugas_tersampaikan'] ? '' : '!' }}
                            @endif
                        </td>
                        <td>{{ $row['tugas_luar'] ? 'TL' : '' }}</td>
                        <td>{{ $row['jam_pulang'] ?? '-' }}</td>
                        <td>{{ $row['ph'] !== null ? $row['ph'].'%' : '-' }}</td>
                        @if($loop->first)
                            <td class="m-col" rowspan="{{ count($week['rows']) }}">{{ $week['m'] !== null ? $week['m'].'%' : '-' }}</td>
                        @endif
                        <td class="b-col"></td>
                    </tr>
                @endforeach

                <tr class="summary-row">
                    <td colspan="5">KEHADIRAN / MINGGU</td>
                    <td colspan="{{ $slot_count }}">
                        {{ $week['actual_jp'] }} / {{ $week['scheduled_jp'] }} JP
                        @if(($week['target'] ?? 0) > 0)
                            · Kuota {{ $week['terpenuhi'] ?? 0 }}/{{ $week['target'] }} hari{{ ($week['kurang'] ?? 0) > 0 ? ' · kurang '.$week['kurang'] : '' }}
                        @endif
                    </td>
                    <td>{{ $week['actual_jp'] }}</td>
                    <td colspan="5"></td>
                    <td></td>
                    <td></td>
                    <td></td>
                    <td class="b-col">{{ $loop->last ? ($summary['b'] ?? '-') : '' }}</td>
                </tr>
            @empty
                <tr>
                    <td colspan="{{ $slot_count + 15 }}" class="muted">Tidak ada hari kerja pada periode ini.</td>
                </tr>
            @endforelse
        </tbody>
    </table>

    <div class="note">
        Nomor JP dimulai lagi dari 1 setiap hari. Ceklis mengisi semua JP dalam jadwal yang tercatat; satu jadwal dapat mencakup beberapa JP.
        PH = persentase kehadiran harian berbobot unit. M = persentase kehadiran mingguan.
        B = persentase kehadiran bulanan. Angka terlambat menunjukkan menit lewat setelah toleransi terpisah untuk mulai kerja dan pelajaran pertama; tidak mengurangi PH atau JP. TK = tidak ada keterangan.
        TUGAS = amanat/tugas dari piket; tanda ! berarti belum tersampaikan; tanda * berarti override operator. TL = penugasan resmi.
    </div>

    <table class="signature-table">
        <tr>
            <td>
                <div class="role">KEPALA SEKOLAH</div>
                <div class="space"></div>
                <div class="name">{{ $officials['kepala'] ?? '' }}</div>
            </td>
            <td>
                <div class="role">KEPALA TU</div>
                <div class="space"></div>
                <div class="name">{{ $officials['kepala_tu'] ?? '' }}</div>
            </td>
            <td>
                <div class="role">KEPEGAWAIAN</div>
                <div class="space"></div>
                <div class="name">{{ $officials['kepegawaian'] ?? '' }}</div>
            </td>
            <td>
                <div class="role">PEGAWAI YANG BERSANGKUTAN</div>
                <div class="space"></div>
                <div class="name">{{ $officials['guru'] }}</div>
            </td>
        </tr>
    </table>
</body>
</html>
