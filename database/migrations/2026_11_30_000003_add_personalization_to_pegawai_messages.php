<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pegawai_messages', function (Blueprint $table) {
            $table->text('signature')->nullable();
        });

        Schema::table('pegawai_message_deliveries', function (Blueprint $table) {
            $table->foreignId('unit_sekolah_id')->nullable()->after('pegawai_id')
                ->constrained('unit_sekolah')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('pegawai_message_deliveries', function (Blueprint $table) {
            $table->dropConstrainedForeignId('unit_sekolah_id');
        });

        Schema::table('pegawai_messages', function (Blueprint $table) {
            $table->dropColumn('signature');
        });
    }
};
