import test from 'node:test';
import assert from 'node:assert/strict';
import { activeMatrixRows } from '../../resources/js/Pages/Payroll/Run/activeMatrixRows.js';

const row = (details) => ({ id: 1, pegawai_id: 9, employee_group: 'guru', pegawai: { nama_lengkap: 'Ahmad', jabatans: [{ nama: 'Guru' }] }, details });

test('active matrix keeps all income and deductions in totals', () => {
    const [matrix] = activeMatrixRows([row([
        { tipe: 'pendapatan', nama_komponen: 'Gaji Pokok', nominal: '1000000.00' },
        { tipe: 'pendapatan', nama_komponen: 'Honor Mengajar', nominal: '350000.00', komponen_gaji: { jenis: 'dinamis_jam_mengajar' }, calculation: { formula: 'JP dibayar bulan ini × tarif/JP', amount: 350000, inputs: { quantity: 10, quantity_unit: 'JP/bulan', rate: 35000 } } },
        { tipe: 'pendapatan', nama_komponen: 'Transport Harian', nominal: '60000.00', komponen_gaji: { kode: 'transport_harian' }, calculation: { inputs: { days: 20, rate: 3000 } } },
        { tipe: 'potongan', nama_komponen: 'Potongan', nominal: '25000.00' },
    ])]);

    assert.equal(matrix.matrixAmounts.honor, '350000.00');
    assert.equal(matrix.matrixAmounts.transport, '60000.00');
    assert.equal(matrix.otherAmount, '1000000.00');
    assert.equal(matrix.snapshot.result.income, '1410000.00');
    assert.equal(matrix.snapshot.result.net, '1385000.00');
    assert.equal(matrix.displayCells[0], '10 JP/bulan');
    assert.equal(matrix.displayCells[2], 'Tercermin di JP');
    assert.equal(matrix.displayCells[12], '20');
});

test('legacy draft shows missing calculation facts instead of guessed zeros', () => {
    const [matrix] = activeMatrixRows([row([
        { tipe: 'pendapatan', nama_komponen: 'Honor Mengajar', nominal: '125000.00', komponen_gaji: { jenis: 'dinamis_jam_mengajar' } },
        { tipe: 'pendapatan', nama_komponen: 'Tunjangan Pendidikan', nominal: '455000.00', komponen_gaji: { jenis: 'dinamis_pendidikan' } },
    ])]);

    assert.equal(matrix.displayCells[0], 'Belum tercatat');
    assert.equal(matrix.displayCells[1], 'Belum tercatat');
    assert.equal(matrix.displayCells[8], 'Belum tercatat');
    assert.equal(matrix.displayCells[10], 'Belum tercatat');
    assert.equal(matrix.snapshot.result.income, '580000.00');
});

test('manual fixed honor is not presented as workload or attendance percentage', () => {
    const [matrix] = activeMatrixRows([row([
        { tipe: 'pendapatan', nama_komponen: 'Honor Mengajar', nominal: '200000.00', calculation: { formula: 'Nominal yang ditetapkan' } },
    ])]);

    assert.equal(matrix.displayCells[0], 'Nominal tetap');
    assert.equal(matrix.displayCells[2], '—');
});

test('configured transport with zero qualifying days shows zero and its rate', () => {
    const [matrix] = activeMatrixRows([row([
        { tipe: 'pendapatan', nama_komponen: 'Transport (0 × Rp 25.000)', nominal: '0.00', komponen_gaji: { kode: 'transport_harian' }, calculation: { inputs: { days: 0, rate: 25000 } } },
    ])]);

    assert.equal(matrix.displayCells[12], '0');
    assert.equal(matrix.displayCells[13], '25.000');
    assert.equal(matrix.displayCells[14], '0');
});

test('draft without a transport detail is not presented as a measured zero', () => {
    const [matrix] = activeMatrixRows([row([])]);

    assert.equal(matrix.displayCells[12], 'Belum tersimpan');
    assert.equal(matrix.displayCells[13], 'Belum tersimpan');
    assert.equal(matrix.displayCells[14], '—');
});
