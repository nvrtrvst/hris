<style>
    .letterhead { width: 100%; table-layout: fixed; border-collapse: collapse; border-bottom: 2px solid #0f3d3e; margin: 0 0 9px; }
    .letterhead td { border: 0; padding: 0; vertical-align: middle; text-align: left; }
    .letterhead-logo { width: 78px; padding: 0 12px 5px 0 !important; }
    .letterhead-logo img { width: auto; max-width: 62px; max-height: 58px; }
    .letterhead-content { text-align: left !important; padding: 0 0 5px !important; }
    .letterhead-org { color: #0f3d3e; font-size: 13px; font-weight: 800; letter-spacing: .25px; line-height: 1.2; text-transform: uppercase; }
    .letterhead-unit { color: #0f3d3e; font-size: 11px; font-weight: 700; margin-top: 2px; text-transform: uppercase; }
    .letterhead-address, .letterhead-contact { color: #374151; font-size: 8.5px; line-height: 1.35; margin-top: 3px; }
</style>
<table class="letterhead">
    <tr>
        @if(!empty($logoPath))
            <td class="letterhead-logo"><img src="{{ $logoPath }}" alt="Logo"></td>
        @endif
        <td class="letterhead-content">
            <div class="letterhead-org">{{ $kop['organization'] ?? $kop['name'] ?? '' }}</div>
            @if(!empty($kop['unit_name']))<div class="letterhead-unit">{{ $kop['unit_name'] }}</div>@endif
            @php
                $contactLines = collect([
                    !empty($kop['phone']) ? 'Telepon: '.$kop['phone'] : null,
                    !empty($kop['email']) ? 'Email: '.$kop['email'] : null,
                    !empty($kop['website']) ? 'Web: '.$kop['website'] : null,
                ])->filter();
            @endphp
            @if(!empty($kop['address']))
                <div class="letterhead-address">{{ $kop['address'] }}</div>
            @endif
            @if($contactLines->isNotEmpty())
                <div class="letterhead-contact">{{ $contactLines->implode(' | ') }}</div>
            @endif
        </td>
    </tr>
</table>
