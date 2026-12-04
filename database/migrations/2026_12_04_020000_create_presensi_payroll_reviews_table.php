<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('presensi_payroll_reviews', function (Blueprint $table) {
            $table->id();
            $table->foreignId('unit_sekolah_id')->constrained('unit_sekolah')->cascadeOnDelete();
            $table->foreignId('pegawai_id')->constrained('pegawai')->cascadeOnDelete();
            $table->string('periode_bulan', 7);
            $table->json('persentase_harian')->nullable();
            $table->json('persentase_mingguan')->nullable();
            $table->decimal('persentase_bulanan', 5, 2)->nullable();
            $table->string('status', 20)->default('draft');
            $table->text('catatan_sumber')->nullable();
            $table->foreignId('disetujui_oleh')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('disetujui_pada')->nullable();
            $table->json('riwayat_perubahan')->nullable();
            $table->timestamps();
            $table->unique(['unit_sekolah_id', 'pegawai_id', 'periode_bulan'], 'presensi_payroll_review_unique');
            $table->index(['unit_sekolah_id', 'periode_bulan', 'status'], 'presensi_payroll_review_period_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('presensi_payroll_reviews');
    }
};
