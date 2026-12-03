import { componentGroup } from './worksheetPresentation.js';

const decimal = (cents) => `${cents < 0n ? '-' : ''}${(cents < 0n ? -cents : cents) / 100n}.${String((cents < 0n ? -cents : cents) % 100n).padStart(2, '0')}`;
const sum = (details) => decimal(details.reduce((value, detail) => {
    const [whole, fraction = ''] = String(detail.nominal || 0).split('.');
    return value + BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
}, 0n));
const amount = (value) => Number(value) === 0 ? '—' : Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const number = (value) => value === null || value === undefined ? 'Belum tercatat' : Number(value).toLocaleString('id-ID', { maximumFractionDigits: 4 });

export function activeMatrixRows(rows) {
    return rows.map((row) => {
        const buckets = Object.fromEntries(['honor', 'position', 'operational', 'educationExtra', 'homeroom', 'points', 'transport', 'other', 'deduction'].map((name) => [name, []]));
        row.details.forEach((detail) => {
            const group = componentGroup(detail);
            const name = detail.nama_komponen || '';
            let bucket = 'other';
            if (detail.tipe === 'potongan') bucket = 'deduction';
            else if (group === 'Honor kerja') bucket = 'honor';
            else if (group === 'Transport') bucket = 'transport';
            else if (group === 'Pendidikan & masa bakti') bucket = 'points';
            else if (detail.komponen_gaji?.jenis === 'dinamis_jabatan' || /tunjangan\s+jabatan/i.test(name)) bucket = 'position';
            else if (/operasional|beban\s+kerja/i.test(name)) bucket = 'operational';
            else if (/wali\s+kelas/i.test(name)) bucket = 'homeroom';
            else if (/pendidikan/i.test(name)) bucket = 'educationExtra';
            buckets[bucket].push(detail);
        });
        const amounts = Object.fromEntries(Object.entries(buckets).map(([name, details]) => [name, sum(details)]));
        const singleHonor = buckets.honor.length === 1 ? buckets.honor[0].calculation : null;
        const honorInput = singleHonor?.inputs;
        const singleTransport = buckets.transport.length === 1 ? buckets.transport[0].calculation?.inputs : null;
        const educationInput = buckets.points.length === 1 ? buckets.points[0].calculation?.inputs : null;
        const honorExists = buckets.honor.length > 0;
        const fixedHonor = singleHonor?.formula === 'Nominal yang ditetapkan';
        const income = sum(row.details.filter((detail) => detail.tipe === 'pendapatan'));
        const net = decimal(BigInt(income.replace('.', '')) - BigInt(amounts.deduction.replace('.', '')));
        const cells = [
            honorInput?.quantity !== undefined ? `${number(honorInput.quantity)} ${honorInput.quantity_unit || 'JP'}` : fixedHonor ? 'Nominal tetap' : honorExists ? 'Belum tercatat' : '—',
            honorInput?.rate !== undefined ? amount(honorInput.rate) : honorExists && !fixedHonor ? 'Belum tercatat' : '—',
            !honorExists || fixedHonor ? '—' : honorInput?.quantity_unit === 'JP/bulan' ? 'Tercermin di JP' : 'Belum tercatat', amount(amounts.honor),
            amount(amounts.position), amount(amounts.operational), amount(amounts.educationExtra), amount(amounts.homeroom),
            buckets.points.length ? number(educationInput?.education_points) : '—',
            buckets.points.length ? number(educationInput?.tenure_points) : '—',
            educationInput?.point_rate !== undefined ? amount(educationInput.point_rate) : buckets.points.length ? 'Belum tercatat' : '—',
            amount(amounts.points), singleTransport ? number(singleTransport.days) : buckets.transport.length ? 'Belum tercatat' : 'Belum tersimpan',
            singleTransport ? amount(singleTransport.rate) : buckets.transport.length ? 'Belum tercatat' : 'Belum tersimpan',
            singleTransport ? Number(amounts.transport).toLocaleString('id-ID') : amount(amounts.transport), amount(amounts.deduction),
        ];
        return {
            id: row.id, pegawai_id: row.pegawai_id, scheme: row.employee_group || 'unknown', raw: row,
            job: row.pegawai?.jabatans?.map((job) => job.nama).join(', ') || 'Jabatan belum diisi', category: row.pegawai?.status_kepegawaian || '',
            displayCells: cells, otherAmount: amounts.other, matrixAmounts: amounts,
            snapshot: { employee_name: row.pegawai?.nama_lengkap || 'Nama belum tersedia', result: { income, deduction: amounts.deduction, net } },
        };
    });
}
