import test from 'node:test';
import assert from 'node:assert/strict';
import { componentGroup, payrollError } from '../../resources/js/Pages/Payroll/Run/worksheetPresentation.js';

test('deductions never appear as income even if stored group is income', () => {
    assert.equal(componentGroup({ tipe: 'potongan', calculation: { group: 'Honor kerja' } }), 'Potongan');
});
test('legacy teaching, education and transport can be grouped without inventing a formula', () => {
    assert.equal(componentGroup({ nama_komponen: 'Honor Mengajar', calculation: { group: 'Tunjangan & pendapatan lain', formula: 'Nominal yang ditetapkan' } }), 'Honor kerja');
    assert.equal(componentGroup({ komponen_gaji: { jenis: 'dinamis_jam_mengajar' } }), 'Honor kerja');
    assert.equal(componentGroup({ komponen_gaji: { jenis: 'dinamis_pendidikan' } }), 'Pendidikan & masa bakti');
    assert.equal(componentGroup({ komponen_gaji: { kode: 'transport_harian' } }), 'Transport');
});
test('expired login tells users to preserve unsaved changes', () => {
    assert.match(payrollError({ response: { status: 419 } }), /Jangan tutup halaman/);
});
test('validation messages are readable and flattened', () => {
    assert.equal(payrollError({ response: { status: 422, data: { errors: { nominal: ['Nominal tidak boleh negatif.'] } } } }), 'Nominal tidak boleh negatif.');
});
test('server errors never expose database messages', () => {
    const message = payrollError({ response: { status: 500, data: { message: 'SQLSTATE secret' } } });
    assert.doesNotMatch(message, /SQLSTATE|secret/);
    assert.match(message, /hubungi pengelola/);
});
test('rate limiting and offline errors have next steps', () => {
    assert.match(payrollError({ response: { status: 429 } }), /Tunggu satu menit/);
    assert.match(payrollError({}), /Periksa koneksi/);
});
