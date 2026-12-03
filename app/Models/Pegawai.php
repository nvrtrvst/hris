<?php

namespace App\Models;

use App\Helpers\FileHelper;
use App\Observers\PegawaiObserver;
use Carbon\Carbon;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Database\Eloquent\Attributes\ObservedBy;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

#[ObservedBy([PegawaiObserver::class])]
class Pegawai extends Model
{
    use HasFactory, SoftDeletes;

    protected $table = 'pegawai';

    protected $fillable = [
        'user_id',
        'nik',
        'nuptk',
        'nuptk_lama',
        'nama_lengkap',
        'foto',
        'tempat_lahir',
        'tanggal_lahir',
        'jenis_kelamin',
        'agama',
        'status_pernikahan',
        'jumlah_tanggungan',
        'alamat',
        'no_hp',
        'whatsapp_consent_at',
        'whatsapp_consent_source',
        'whatsapp_consent_recorded_by',
        'no_hp_darurat',
        'email',
        'status_kepegawaian',
        'tmt_mengajar',
        'tanggal_akhir_kontrak',
        'atasan_langsung_id',
        'status_aktif',
        'alasan_nonaktif',
        'pendidikan_terakhir',
        'pendidikan_jurusan',
        'pendidikan_tahun_lulus',
        'pendidikan_asal_sekolah',
        'sk_nomor',
        'sk_tanggal',
        'no_rekening',
        'nama_bank',
        'npwp',
        'no_bpjs_kesehatan',
        'no_bpjs_ketenagakerjaan',
        'jatah_cuti_tahunan',
        'wajib_kantor',
        'use_primary_location',
        'created_by',
    ];

    // P2: sisa_cuti/cuti_terpakai, nik_masked, dan is_tetap TIDAK di-appends global.
    // nik_masked men-decrypt NIK dan is_tetap memuat statusRef per baris; append
    // eksplisit hanya di controller yang menampilkan field tersebut.
    protected $appends = ['foto_url'];

    /**
     * Muat data cuti + append accessor sisa_cuti/cuti_terpakai.
     * Panggil dari controller yang menampilkan sisa cuti di FE.
     *
     * @param  \Closure|null  $scope  Scope kolom/where utk pengajuanIzins
     *                                (mis. hanya kolom yg dipakai accessor).
     */
    public function loadCutiInfo(?\Closure $scope = null): static
    {
        $this->load(['pengajuanIzins' => $scope ?: fn ($q) => $q]);
        $this->append(['sisa_cuti', 'cuti_terpakai']);

        return $this;
    }

    /**
     * Field sensitif yang TIDAK boleh diserialize ke FE / API.
     * NIK plaintext diakses via endpoint khusus `pegawai.nik-asli`
     * dengan Gate `view_sensitive_data`.
     */
    protected $hidden = ['nik', 'nik_hash'];

    protected $casts = [
        'tanggal_lahir' => 'date',
        'tmt_mengajar' => 'date',
        'tanggal_akhir_kontrak' => 'date',
        'sk_tanggal' => 'date',
        'nik' => 'encrypted',
        'no_rekening' => 'encrypted',
        'nama_bank' => 'encrypted',
        'npwp' => 'encrypted',
        'no_bpjs_kesehatan' => 'encrypted',
        'no_bpjs_ketenagakerjaan' => 'encrypted',
        'wajib_kantor' => 'boolean',
        'use_primary_location' => 'boolean',
        'whatsapp_consent_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        // Sync nik_hash setiap NIK di-set / di-update.
        // Pakai saving hook (sebelum persist) agar hash selalu konsisten
        // dengan ciphertext di DB.
        //
        // ponytail: skip hash sync untuk existing-rows mass-loads (seeding &
        // refresh DB); Seeder pre-compute nik_hash + cipher via firstOrCreate
        // untuk bypass double-cast hook miss.
        static::saving(function (Pegawai $pegawai) {
            // Auto-sync wajib_kantor dari status_kepegawaian.
            // Guru tidak tetap / guru pemula → tidak wajib kantor; lainnya → wajib.
            $kode = $pegawai->getAttributes()['status_kepegawaian'] ?? $pegawai->status_kepegawaian;
            if ($kode) {
                // find() pakai PK id — kode harus dicari via kolom kode.
                $ref = StatusKepegawaian::where('kode', $kode)->first();
                $pegawai->wajib_kantor = ! ($ref && $ref->is_guru && ! $ref->is_tetap);
            }

            if (! $pegawai->isDirty('nik')) {
                return;
            }

            // Baca raw attribute (sebelum cast). Di saving hook:
            //   - setter Eloquent menyimpan plaintext asli di sini (bukan ciphertext)
            //   - cast `encrypted` baru jalan saat persist ke DB
            // jadi raw = input user, bisa digit-only legacy atau ciphertext Laravel.
            $raw = $pegawai->getAttributes()['nik'] ?? null;

            if (! is_string($raw) || $raw === '') {
                $pegawai->nik_hash = null;

                return;
            }

            $plaintext = null;

            // Branch A: plaintext digit-only (legacy seeders / mass-assign dari controller).
            if (preg_match('/^\d{8,}$/', $raw) === 1) {
                $plaintext = trim($raw);
            } elseif (str_starts_with($raw, 'eyJ')) {
                // Branch B: ciphertext Laravel (`{"iv":"..."}` base64). Decrypt normal.
                try {
                    $plaintext = trim(Crypt::decryptString($raw));
                } catch (\Throwable) {
                    // Gagal decrypt — skip sync; backfill command akan perbaiki.
                    return;
                }
            } else {
                // Bukan digit-only, bukan ciphertext — bentuk tak dikenal. Skip aman.
                return;
            }

            // Tetapkan hash + ciphertext dari plaintext hasil normalisasi.
            // Re-assign ciphertext agar konsisten walau cast sudah handle.
            $pegawai->nik = $plaintext !== ''
                ? Crypt::encryptString($plaintext)
                : null;
            $pegawai->nik_hash = self::nikHash($plaintext);
        });
    }

    /**
     * Normalisasi NIK untuk lookup equality: trim + SHA-256.
     * Satu-satunya sumber kebenaran — semua search/import/seed wajib pakai ini
     * agar tidak drift dengan saving hook di atas yang menulis nik_hash.
     */
    /**
     * NIK plaintext aman. DB bisa double-encrypted (saving hook + cast encrypted),
     * jadi decrypt pertama bisa menghasilkan ciphertext dalam (JWT-shaped) —
     * peel satu lapis ekstra. Read-only; dipakai endpoint nik-asli, form edit,
     * dan export. Jangan pernah menulis kembali ke DB dari sini.
     */
    public function getNikPlaintext(): ?string
    {
        $raw = $this->getRawOriginal('nik');
        if (! is_string($raw) || $raw === '') {
            return null;
        }

        try {
            $plain = Crypt::decryptString($raw);
        } catch (DecryptException) {
            return null;
        }

        if (is_string($plain) && preg_match('/^eyJ[A-Za-z0-9+\/=]+$/', $plain)) {
            try {
                $plain = Crypt::decryptString($plain);
            } catch (DecryptException) {
                return null;
            }
        }

        return $plain !== '' ? $plain : null;
    }

    public static function nikHash(string $nik): ?string
    {
        $plaintext = trim($nik);

        return $plaintext !== '' ? hash('sha256', $plaintext) : null;
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * Referensi status kepegawaian (Tier B — match by kode, bukan FK id).
     * Eager-load 'statusRef' di titik yang meng-serialize pegawai supaya
     * accessor is_tetap tidak memicu query per baris.
     */
    public function statusRef(): BelongsTo
    {
        return $this->belongsTo(StatusKepegawaian::class, 'status_kepegawaian', 'kode');
    }

    /**
     * Grup "tetap" (GTYS/PTY) — gate presensi pagi/sore + slide jadwal.
     * Baca flag dari tabel referensi, bukan nama status.
     */
    public function getIsTetapAttribute(): bool
    {
        return (bool) ($this->statusRef?->is_tetap);
    }

    /**
     * Nama hari kerja unit (Senin–Jumat, + Sabtu/Minggu bila unit beroperasi
     * di hari itu). Sumber tunggal aturan hari kerja — dipakai payroll,
     * FinalizeAlpa, absen.
     *
     * @return list<string>
     */
    public static function hariKerjaUnit(?UnitSekolah $unit): array
    {
        $hari = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];
        if ($unit && $unit->jam_kerja_sabtu_mulai) {
            $hari[] = 'Sabtu';
        }
        if ($unit && $unit->jam_kerja_minggu_mulai) {
            $hari[] = 'Minggu';
        }

        return $hari;
    }

    public function isPendidik(): bool
    {
        $this->loadMissing(['jabatans', 'mapels']);

        return $this->jabatans->contains(fn (Jabatan $jabatan) => (bool) $jabatan->is_guru)
            || $this->mapels->isNotEmpty();
    }

    public function modePresensiPada(Carbon|string|null $date = null): string
    {
        if (! $this->isPendidik()) {
            return UnitPresensiModeHistory::MODE_KANTOR;
        }

        return $this->unitUtama()?->modePresensiPada($date)
            ?? UnitPresensiModeHistory::MODE_KANTOR;
    }

    public function presensiHanyaJadwalPada(Carbon|string|null $date = null): bool
    {
        return $this->modePresensiPada($date) === UnitPresensiModeHistory::MODE_HANYA_JADWAL;
    }

    /**
     * @return list<string>
     */
    public function hariJadwalWajib(): array
    {
        $this->loadMissing('jadwals');

        return $this->jadwals
            ->filter(fn (Jadwal $jadwal) => in_array($jadwal->jenis_jadwal, ['mengajar', 'piket'], true))
            ->pluck('hari')
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Hari yang dihitung sebagai working day pada mode hanya-jadwal.
     * Piket punya laporan sendiri dan tidak masuk denominator gaji pokok.
     *
     * @return list<string>
     */
    public function hariJadwalMengajar(): array
    {
        $this->loadMissing('jadwals');

        return $this->jadwals
            ->filter(fn (Jadwal $jadwal) => $jadwal->jenis_jadwal === 'mengajar')
            ->pluck('hari')
            ->unique()
            ->values()
            ->all();
    }

    public function adaJadwalWajibPada(string $hari): bool
    {
        $this->loadMissing('jadwals');

        return $this->jadwals->contains(
            fn (Jadwal $jadwal) => $jadwal->hari === $hari
                && in_array($jadwal->jenis_jadwal, ['mengajar', 'piket', 'pengawas_ujian'], true)
        );
    }

    /**
     * Jadwal yang benar-benar berlaku pada satu tanggal.
     * Baris mengajar disembunyikan saat unit punya pekan ujian aktif;
     * baris pengawas hanya muncul di rentang periodenya.
     *
     * @return Collection<int, Jadwal>
     */
    public function jadwalsEfektifPada(Carbon|string $tanggal): Collection
    {
        return $this->jadwals()
            ->efektifPada($tanggal)
            ->orderBy('jam_mulai')
            ->get();
    }

    /** Unit utama pegawai (pivot is_primary menang, else baris pertama). */
    public function unitUtama(): ?UnitSekolah
    {
        return $this->units->sortByDesc('pivot.is_primary')->first() ?? $this->units->first();
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function atasanLangsung(): BelongsTo
    {
        return $this->belongsTo(Pegawai::class, 'atasan_langsung_id');
    }

    /**
     * Jabatan primer: struktural menang (hierarchy_level terkecil; null = 99).
     * Seri → unit primary dulu, lalu baris pertama. Asumsikan relasi `units`
     * sudah eager-load dengan pivot jabatan_id/is_primary.
     */
    public function jabatanPrimer(): ?Jabatan
    {
        $rows = $this->units
            ->map(fn ($u) => [
                'jabatan_id' => $u->pivot->jabatan_id ?? null,
                'primary' => ! empty($u->pivot->is_primary),
            ])
            ->filter(fn ($r) => $r['jabatan_id'])
            ->values();
        if ($rows->isEmpty()) {
            return null;
        }

        $levels = Jabatan::whereIn('id', $rows->pluck('jabatan_id')->unique()->all())
            ->pluck('hierarchy_level', 'id');

        $best = $rows->sortBy([
            fn ($r) => $levels->get($r['jabatan_id']) ?? 99,
            fn ($r) => $r['primary'] ? 0 : 1,
        ])->first();

        return Jabatan::find($best['jabatan_id']);
    }

    /**
     * Auto-assign atasan langsung berdasarkan jabatan & unit.
     * Hanya assign jika atasan_langsung_id masih NULL.
     * Race-safe: dibungkus transaction + lockForUpdate saat lookup atasan.
     */
    public function autoAssignAtasan(): void
    {
        if ($this->atasan_langsung_id !== null) {
            return;
        }

        \DB::transaction(function () {
            $this->refresh();

            $this->loadMissing('units');
            $jabatan = $this->jabatanPrimer();
            $primaryUnit = $this->units->first(fn ($u) => ! empty($u->pivot->is_primary))
                ?? $this->units->first();

            if (! $primaryUnit || ! $jabatan) {
                return;
            }

            $yayasanUnit = UnitSekolah::where('singkatan', 'YAYASAN')->first();
            $ketuaYayasan = $yayasanUnit
                ? $this->findJabatanPegawai($yayasanUnit->id, ['Ketua Yayasan', 'Kepala Yayasan'])
                : null;

            $unitId = $primaryUnit->id;
            $namaJabatan = $jabatan->nama;

            $atasan = match (true) {
                in_array($namaJabatan, ['Ketua Yayasan', 'Kepala Yayasan'], true) => null,
                $namaJabatan === 'Kepala Sekolah' => $ketuaYayasan,
                $jabatan->is_guru || in_array($namaJabatan, [
                    'Wakil Kepala Sekolah', 'Wakil Kepala Kurikulum',
                    'Wakil Kepala Kesiswaan', 'Wakil Kepala Sarpras',
                    'Kepala Program', 'Kepala Perpustakaan',
                    'Kepala Laboratorium', 'Kepala Tata Usaha',
                ], true) => $this->findJabatanPegawai($unitId, ['Kepala Sekolah']),
                default => $this->findJabatanPegawai($unitId, ['Kepala Tata Usaha'])
                    ?? $this->findJabatanPegawai($unitId, ['Kepala Sekolah'])
                    ?? $ketuaYayasan,
            };

            if ($atasan && (int) $atasan->id === (int) $this->id) {
                return;
            }

            if ($atasan) {
                $this->updateQuietly(['atasan_langsung_id' => $atasan->id]);
            }
        });
    }

    /**
     * Cari Pegawai di unit tertentu yang jabatannya termasuk daftar nama.
     * Lock baris Pegawai target untuk mencegah race saat concurrent
     * auto-assign dari request bersamaan.
     */
    private function findJabatanPegawai(int $unitId, array $jabatanNames): ?self
    {
        $pegawaiId = DB::table('pegawai_unit as pu')
            ->join('jabatan as j', 'j.id', '=', 'pu.jabatan_id')
            ->where('pu.unit_sekolah_id', $unitId)
            ->whereIn('j.nama', $jabatanNames)
            ->orderByDesc('pu.is_primary')
            ->orderBy('pu.id')
            ->value('pu.pegawai_id');

        if (! $pegawaiId) {
            return null;
        }

        return self::where('id', $pegawaiId)->lockForUpdate()->first();
    }

    public function bawahan(): HasMany
    {
        return $this->hasMany(Pegawai::class, 'atasan_langsung_id');
    }

    public function units(): BelongsToMany
    {
        return $this->belongsToMany(UnitSekolah::class, 'pegawai_unit')
            ->withPivot(['jabatan_id', 'is_primary'])
            ->withTimestamps();
    }

    public function jabatans(): BelongsToMany
    {
        return $this->belongsToMany(Jabatan::class, 'pegawai_unit')
            ->withPivot('unit_sekolah_id', 'is_primary')
            ->withTimestamps();
    }

    public function lokasis(): BelongsToMany
    {
        return $this->belongsToMany(UnitLokasi::class, 'pegawai_unit_lokasi')->withTimestamps();
    }

    public function komponenGaji(): BelongsToMany
    {
        return $this->belongsToMany(KomponenGaji::class, 'pegawai_komponen_gaji')
            ->withPivot('nominal')
            ->withTimestamps();
    }

    public function mapels(): BelongsToMany
    {
        return $this->belongsToMany(MataPelajaran::class, 'pegawai_mapel')
            ->withPivot('unit_sekolah_id')
            ->withTimestamps();
    }

    public function dokumen(): HasMany
    {
        return $this->hasMany(PegawaiDokumen::class);
    }

    public function pengajuanIzins()
    {
        return $this->hasMany(PengajuanIzin::class);
    }

    public function riwayat(): HasMany
    {
        return $this->hasMany(PegawaiRiwayat::class);
    }

    public function getCutiTerpakaiAttribute()
    {
        $year = (int) date('Y');
        $collection = $this->relationLoaded('pengajuanIzins')
            ? $this->pengajuanIzins
            : $this->pengajuanIzins()->get();

        return $collection
            ->where('jenis_izin', 'cuti')
            ->where('status', 'disetujui')
            ->filter(function ($izin) use ($year) {
                return Carbon::parse($izin->tanggal_mulai)->year === $year;
            })
            ->sum(function ($izin) {
                // Hitung hanya hari kerja (Senin–Jumat)
                $start = Carbon::parse($izin->tanggal_mulai);
                $end = Carbon::parse($izin->tanggal_selesai);
                $count = 0;
                $current = $start->copy();
                while ($current->lte($end)) {
                    if ($current->isWeekday()) {
                        $count++;
                    }
                    $current->addDay();
                }

                return $count;
            });
    }

    public function getSisaCutiAttribute()
    {
        $jatah = $this->jatah_cuti_tahunan ?? 12;

        return max(0, $jatah - $this->cuti_terpakai);
    }

    public function getFotoUrlAttribute(): ?string
    {
        return FileHelper::fotoUrl($this->foto);
    }

    /**
     * NIK tersensor: 4 awal + 8 bintang + 4 akhir.
     * Aman di-share ke FE (tidak bocor plaintext).
     * Jika NIK kosong atau < 8 char → tampilkan 16 bintang.
     */
    public function getNikMaskedAttribute(): string
    {
        $plain = (string) ($this->nik ?? '');

        if ($plain === '') {
            return str_repeat('*', 16);
        }

        $len = mb_strlen($plain);
        if ($len < 8) {
            return str_repeat('*', max(8, $len));
        }

        $prefix = mb_substr($plain, 0, 4);
        $suffix = mb_substr($plain, -4);

        return $prefix.str_repeat('*', 8).$suffix;
    }

    public function jadwals(): HasMany
    {
        return $this->hasMany(Jadwal::class, 'pegawai_id', 'id');
    }

    public function kelasBinaan(): HasMany
    {
        return $this->hasMany(PegawaiKelasBinaan::class, 'pegawai_id');
    }

    /**
     * Scope: batasi ke pegawai yang termasuk unit tertentu.
     * Pegawai TIDAK punya kolom unit_sekolah_id — relasi via pegawai_unit.
     */
    public function scopeForUnit($query, $unitId)
    {
        return $query->whereHas('units', fn ($q) => $q->where('unit_sekolah.id', $unitId));
    }

    /**
     * Scope: pendidik = punya minimal satu jabatan guru (is_guru = true)
     * ATAU mengajar minimal satu mata pelajaran. Wakil Kapros / Wk. Kurikulum
     * yang juga fungsional guru termasuk di sini (union Dapodik).
     */
    public function scopeGuru($query)
    {
        return $query->where(function ($q) {
            $q->whereHas('jabatans', fn ($sub) => $sub->where('is_guru', true))
                ->orWhereHas('mapels');
        });
    }

    /**
     * Scope: tenaga kependidikan = TIDAK punya jabatan guru DAN TIDAK mengajar.
     */
    public function scopeNonGuru($query)
    {
        return $query->whereDoesntHave('jabatans', fn ($q) => $q->where('is_guru', true))
            ->whereDoesntHave('mapels');
    }

    /**
     * Label jenis pegawai (Dapodik): 'Pendidik' jika punya jabatan guru ATAU
     * mengajar. Dipakai untuk kolom Jenis di laporan/export. Pastikan relasi
     * `jabatans` dan `mapels` sudah di-eager-load sebelum dipanggil dalam loop.
     */
    public function jenisPegawaiLabel(): string
    {
        $isPendidik = $this->jabatans->contains('is_guru', true)
            || (method_exists($this, 'mapels') && $this->relationLoaded('mapels') && $this->mapels->isNotEmpty());

        return $isPendidik ? 'Pendidik' : 'Tenaga Kependidikan';
    }

    /**
     * Cek apakah pegawai termasuk unit tertentu.
     */
    public function belongsToUnit($unitId): bool
    {
        return $this->units()->where('unit_sekolah.id', $unitId)->exists();
    }

    /**
     * Unit utama pegawai (pivot is_primary), fallback ke unit pertama.
     */
    public function primaryUnit(): ?UnitSekolah
    {
        return $this->units->first(fn ($u) => ! empty($u->pivot->is_primary))
            ?? $this->units()->first();
    }

    public function isDataComplete(): bool
    {
        $required = [
            'nik', 'nama_lengkap', 'tempat_lahir', 'tanggal_lahir',
            'jenis_kelamin', 'agama', 'status_pernikahan', 'jumlah_tanggungan',
            'alamat', 'no_hp', 'status_kepegawaian', 'tmt_mengajar',
            'pendidikan_terakhir',
            'nama_bank', 'no_rekening',
        ];

        foreach ($required as $field) {
            $value = $this->{$field};
            if ($value === null || $value === '' || $value === []) {
                return false;
            }
        }

        return true;
    }
}
