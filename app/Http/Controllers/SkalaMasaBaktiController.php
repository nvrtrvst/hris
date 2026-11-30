<?php

namespace App\Http\Controllers;

use App\Models\SkalaMasaBakti;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SkalaMasaBaktiController extends Controller
{
    public function index()
    {
        $skalas = SkalaMasaBakti::orderBy('masa_kerja_tahun', 'asc')->get();

        return inertia('Payroll/SkalaMasaBakti', ['skalas' => $skalas]);
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'masa_kerja_tahun' => 'required|integer|min:0|max:100|unique:skala_masa_baktis,masa_kerja_tahun',
            'nominal_gaji' => 'required|numeric|min:0|max:9999999999999',
        ]);

        SkalaMasaBakti::create($validated);

        return redirect()->back()->with('message', 'Skala masa bakti berhasil ditambah.');
    }

    public function update(Request $request, SkalaMasaBakti $skalaMasaBakti)
    {
        $validated = $request->validate([
            'masa_kerja_tahun' => [
                'required',
                'integer',
                'min:0',
                'max:100',
                Rule::unique('skala_masa_baktis', 'masa_kerja_tahun')->ignore($skalaMasaBakti->id),
            ],
            'nominal_gaji' => 'required|numeric|min:0|max:9999999999999',
        ]);

        $skalaMasaBakti->update($validated);

        return redirect()->back()->with('message', 'Tingkat masa bakti berhasil diperbarui.');
    }

    public function destroy($id)
    {
        SkalaMasaBakti::destroy($id);

        return redirect()->back()->with('message', 'Skala masa bakti dihapus.');
    }
}
