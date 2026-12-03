<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('education_levels', function (Blueprint $table) {
            $table->id();
            $table->string('kode', 20)->unique();
            $table->string('nama', 100);
            $table->unsignedSmallInteger('poin')->nullable();
            $table->unsignedSmallInteger('urutan')->default(0);
            $table->timestamps();
        });

        Schema::create('unit_education_rates', function (Blueprint $table) {
            $table->id();
            $table->foreignId('unit_sekolah_id')->constrained('unit_sekolah')->cascadeOnDelete();
            $table->decimal('tarif_per_poin', 15, 2);
            $table->date('berlaku_mulai');
            $table->timestamps();
            $table->unique(['unit_sekolah_id', 'berlaku_mulai'], 'unit_education_rate_effective_unique');
            $table->index(['unit_sekolah_id', 'berlaku_mulai'], 'unit_education_rate_lookup_idx');
        });

        $now = now();
        DB::table('education_levels')->insert([
            ['kode' => 'SD', 'nama' => 'SD/Sederajat', 'poin' => null, 'urutan' => 1, 'created_at' => $now, 'updated_at' => $now],
            ['kode' => 'SMP', 'nama' => 'SMP/Sederajat', 'poin' => null, 'urutan' => 2, 'created_at' => $now, 'updated_at' => $now],
            ['kode' => 'SMA_SMK', 'nama' => 'SMA/SMK', 'poin' => 7, 'urutan' => 3, 'created_at' => $now, 'updated_at' => $now],
            ['kode' => 'D1', 'nama' => 'D1', 'poin' => null, 'urutan' => 4, 'created_at' => $now, 'updated_at' => $now],
            ['kode' => 'D2', 'nama' => 'D2', 'poin' => null, 'urutan' => 5, 'created_at' => $now, 'updated_at' => $now],
            ['kode' => 'D3', 'nama' => 'D3', 'poin' => 11, 'urutan' => 6, 'created_at' => $now, 'updated_at' => $now],
            ['kode' => 'D4', 'nama' => 'D4', 'poin' => null, 'urutan' => 7, 'created_at' => $now, 'updated_at' => $now],
            ['kode' => 'S1', 'nama' => 'S1', 'poin' => 13, 'urutan' => 8, 'created_at' => $now, 'updated_at' => $now],
            ['kode' => 'S2', 'nama' => 'S2', 'poin' => 16, 'urutan' => 9, 'created_at' => $now, 'updated_at' => $now],
            ['kode' => 'S3', 'nama' => 'S3', 'poin' => null, 'urutan' => 10, 'created_at' => $now, 'updated_at' => $now],
        ]);

        // Retire legacy lookup component. New payroll calculations use unit rates.
        DB::table('komponen_gaji')->where('kode', 'tunjangan_pendidikan')->update([
            'jenis' => 'dinamis_pendidikan',
            'payroll_reference_type_id' => null,
            'unit_sekolah_id' => null,
            'applies_to_status_kepegawaian' => null,
            'tampil_di_matrix' => false,
            'updated_at' => $now,
        ]);
    }

    public function down(): void
    {
        $educationReferenceTypeId = DB::table('payroll_reference_types')->where('kode', 'pendidikan')->value('id');
        $rollbackAttributes = $educationReferenceTypeId
            ? ['jenis' => 'lookup_reference', 'payroll_reference_type_id' => $educationReferenceTypeId, 'tampil_di_matrix' => true]
            : ['is_active' => false, 'payroll_reference_type_id' => null];
        DB::table('komponen_gaji')->where('kode', 'tunjangan_pendidikan')->update($rollbackAttributes + ['updated_at' => now()]);

        Schema::dropIfExists('unit_education_rates');
        Schema::dropIfExists('education_levels');
    }
};
