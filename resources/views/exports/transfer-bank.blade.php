<table>
    <thead>
        <tr><th colspan="6">{{ $kop['organization'] }}</th></tr>
        @if(!empty($kop['unit_name']))<tr><th colspan="6">{{ $kop['unit_name'] }}</th></tr>@endif
        <tr><th colspan="6">DAFTAR TRANSFER GAJI — PERIODE {{ $periode }}</th></tr>
        @if(!empty($kop['contact_line']))<tr><th colspan="6">{{ $kop['contact_line'] }}</th></tr>@endif
        <tr><th colspan="6"></th></tr>
        <tr>
            <th>No</th>
            <th>Nama Pegawai</th>
            <th>Unit</th>
            <th>Bank</th>
            <th>No. Rekening</th>
            <th>Gaji Bersih</th>
        </tr>
    </thead>
    <tbody>
        @foreach ($data as $i => $row)
        <tr>
            <td>{{ $i + 1 }}</td>
            <td>{{ $row['nama'] }}</td>
            <td>{{ $row['unit'] }}</td>
            <td>{{ $row['bank'] }}</td>
            <td>{{ $row['no_rekening'] }}</td>
            <td>{{ $row['nominal'] }}</td>
        </tr>
        @endforeach
    </tbody>
</table>
