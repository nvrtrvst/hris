<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pegawai_messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('created_by')->constrained('users');
            $table->string('subject')->nullable();
            $table->text('body');
            $table->boolean('send_email');
            $table->boolean('send_whatsapp');
            $table->json('attachments')->nullable();
            $table->timestamps();
        });

        Schema::create('pegawai_message_deliveries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('pegawai_message_id')->constrained()->cascadeOnDelete();
            $table->foreignId('pegawai_id')->constrained('pegawai');
            $table->string('channel', 20);
            $table->string('destination');
            $table->string('status', 20)->default('pending');
            $table->string('provider_id')->nullable();
            $table->json('provider_ids')->nullable();
            $table->unsignedTinyInteger('attempts')->default(0);
            $table->text('error')->nullable();
            $table->timestamp('sent_at')->nullable();
            $table->timestamps();
            $table->unique(['pegawai_message_id', 'pegawai_id', 'channel'], 'message_delivery_unique');
            $table->index(['status', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pegawai_message_deliveries');
        Schema::dropIfExists('pegawai_messages');
    }
};
