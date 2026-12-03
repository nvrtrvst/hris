<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pegawai', function (Blueprint $table) {
            $table->timestamp('whatsapp_consent_at')->nullable();
            $table->string('whatsapp_consent_source')->nullable();
            $table->foreignId('whatsapp_consent_recorded_by')->nullable()->constrained('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('pegawai', function (Blueprint $table) {
            $table->dropConstrainedForeignId('whatsapp_consent_recorded_by');
            $table->dropColumn(['whatsapp_consent_at', 'whatsapp_consent_source']);
        });
    }
};
