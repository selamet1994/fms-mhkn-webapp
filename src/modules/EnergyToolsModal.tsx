import React, { useMemo, useState } from 'react';

interface EnergyToolsModalProps {
  open: boolean;
  loggedIn: boolean;
  onClose: () => void;
}

type ToolTab = 'ike' | 'plts' | 'karbon';

interface IkeStandard {
  label: string;
  sangatEfisien: number;
  efisien: number;
  cukupEfisien: number;
  agakBoros: number;
  boros: number;
  acNote: string;
}

const IKE_STANDARDS: Record<string, IkeStandard> = {
  rumah_sakit: {
    label: 'Rumah Sakit',
    sangatEfisien: 240,
    efisien: 380,
    cukupEfisien: 420,
    agakBoros: 480,
    boros: 550,
    acNote: 'RS Ber-AC 24 jam · Target Efisien 380 kWh/m²/thn (SNI 6196:2011 & ASEAN-USAID)',
  },
  kantor: {
    label: 'Kantor',
    sangatEfisien: 95,
    efisien: 145,
    cukupEfisien: 175,
    agakBoros: 230,
    boros: 285,
    acNote: 'Tabel Resmi Permen ESDM 13/2012 (Ber-AC): 7,92–23,75 kWh/m²/bln (95–285/thn)',
  },
  mall: {
    label: 'Pusat Belanja / Mall',
    sangatEfisien: 250,
    efisien: 330,
    cukupEfisien: 400,
    agakBoros: 450,
    boros: 500,
    acNote: 'Pusat Belanja Ber-AC · Target Efisien 330 kWh/m²/thn (SNI 6196:2011 & ASEAN-USAID)',
  },
  apartemen: {
    label: 'Apartemen',
    sangatEfisien: 200,
    efisien: 300,
    cukupEfisien: 350,
    agakBoros: 400,
    boros: 450,
    acNote: 'Apartemen Ber-AC · Target Efisien 300 kWh/m²/thn (SNI 6196:2011 & ASEAN-USAID)',
  },
  hotel: {
    label: 'Hotel',
    sangatEfisien: 200,
    efisien: 300,
    cukupEfisien: 350,
    agakBoros: 400,
    boros: 450,
    acNote: 'Hotel Ber-AC · Target Efisien 300 kWh/m²/thn (SNI 6196:2011 & ASEAN-USAID)',
  },
  sekolah: {
    label: 'Sekolah / Kampus',
    sangatEfisien: 120,
    efisien: 195,
    cukupEfisien: 235,
    agakBoros: 280,
    boros: 330,
    acNote: 'Gedung Pendidikan Ber-AC · Acuan 195–235 kWh/m²/thn (Pedoman Konservasi ESDM)',
  },
};

const PSH_CITIES: Array<{ id: string; label: string; psh: number }> = [
  { id: 'jakarta', label: 'Jakarta - 4.8h Peak Sun Hours', psh: 4.8 },
  { id: 'surabaya', label: 'Surabaya - 5.2h Peak Sun Hours', psh: 5.2 },
  { id: 'medan', label: 'Medan - 4.6h Peak Sun Hours', psh: 4.6 },
  { id: 'makassar', label: 'Makassar - 5.0h Peak Sun Hours', psh: 5.0 },
  { id: 'bandung', label: 'Bandung - 4.5h Peak Sun Hours', psh: 4.5 },
  { id: 'bali', label: 'Bali - 5.1h Peak Sun Hours', psh: 5.1 },
  { id: 'semarang', label: 'Semarang - 4.9h Peak Sun Hours', psh: 4.9 },
  { id: 'yogyakarta', label: 'Yogyakarta - 4.7h Peak Sun Hours', psh: 4.7 },
];

const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const REFRIGERANT_GWP: Record<string, { label: string; gwp: number }> = {
  R32: { label: 'R32 (GWP 675)', gwp: 675 },
  R134a: { label: 'R134a (GWP 1.430)', gwp: 1430 },
  R410A: { label: 'R410A (GWP 2.088)', gwp: 2088 },
  R407C: { label: 'R407C (GWP 1.774)', gwp: 1774 },
};

function fmtRp(n: number): string {
  return `Rp ${Math.round(n).toLocaleString('id-ID')}`;
}

function fmtNum(n: number, frac = 1): string {
  return n.toLocaleString('id-ID', { maximumFractionDigits: frac });
}

function downloadWordReport(title: string, filename: string, bodyHtml: string): void {
  const html = `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${title}</title><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]--><style>@page WordSection1{size:21.0cm 29.7cm;margin:1.5cm;}div.WordSection1{page:WordSection1;}body{font-family:Calibri,Arial,sans-serif;font-size:10pt;color:#0f172a;line-height:1.4;}h1{font-size:14pt;margin:0 0 4px;color:#065f46;}h2{font-size:11.5pt;margin:12px 0 6px;color:#0f172a;}p{margin:0 0 8px;color:#475569;}table{width:100%;border-collapse:collapse;margin:8px 0;}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;}th{background:#f1f5f9;font-weight:bold;}</style></head><body><div class="WordSection1"><h1>${title}</h1><p>Mayapada Hospital Kuningan — Sistem Pelaporan Terpadu FMS MHKN · Tanggal: ${new Date().toLocaleDateString('id-ID')}</p>${bodyHtml}</div></body></html>`;
  const blob = new Blob(['\ufeff' + html], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const EnergyToolsModal: React.FC<EnergyToolsModalProps> = ({ open, loggedIn, onClose }) => {
  const [tab, setTab] = useState<ToolTab>('ike');

  // --- Tab 1: IKE GEDUNG (SNI) ---
  const [buildingType, setBuildingType] = useState<string>('rumah_sakit');
  const [areaM2, setAreaM2] = useState<string>('12000');
  const [ikePeriodMode, setIkePeriodMode] = useState<'monthly' | 'annual' | 'twelve'>('monthly');
  const [selectedMonthIdx, setSelectedMonthIdx] = useState<number>(() => new Date().getMonth());
  const [singleMonthKwh, setSingleMonthKwh] = useState<string>('250000');
  const [monthlyKwh, setMonthlyKwh] = useState<string[]>(Array(12).fill('250000'));
  const [annualKwh, setAnnualKwh] = useState<string>('3000000');
  const [ikeTarif, setIkeTarif] = useState<string>('1444.7');

  // --- Tab 2: ROI PLTS ATAP ---
  const [cityId, setCityId] = useState<string>('jakarta');
  const [plnBillRp, setPlnBillRp] = useState<string>('20000000');
  const [pltsTarif, setPltsTarif] = useState<string>('1444.7');
  const [roofAreaM2, setRoofAreaM2] = useState<string>('400');

  // --- Tab 3: EMISI KARBON (PROPER) ---
  const [solarLiter, setSolarLiter] = useState<string>('500');
  const [bensinLiter, setBensinLiter] = useState<string>('100');
  const [lpgKg, setLpgKg] = useState<string>('50');
  const [plnKwh, setPlnKwh] = useState<string>('250000');
  const [refType, setRefType] = useState<string>('R32');
  const [refKg, setRefKg] = useState<string>('2');

  // === IKE Calculation ===
  const ikeCalc = useMemo(() => {
    const std = IKE_STANDARDS[buildingType] || IKE_STANDARDS.rumah_sakit;
    const luas = Math.max(0, Number(areaM2.replace(',', '.')) || 0);
    const isMonthlyMode = ikePeriodMode === 'monthly';
    const monthKwhVal = Math.max(0, Number(singleMonthKwh.replace(',', '.')) || 0);
    const totalKwh = isMonthlyMode
      ? monthKwhVal * 12
      : ikePeriodMode === 'twelve'
        ? monthlyKwh.reduce((acc, v) => acc + Math.max(0, Number(v.replace(',', '.')) || 0), 0)
        : Math.max(0, Number(annualKwh.replace(',', '.')) || 0);
    const displayKwh = isMonthlyMode ? monthKwhVal : totalKwh;
    const tarif = Math.max(0, Number(ikeTarif.replace(',', '.')) || 1444.7);
    const ikeYear = luas > 0 ? totalKwh / luas : 0;
    const ikeMonth = ikeYear / 12;

    const stdMonth = {
      sangatEfisien: std.sangatEfisien / 12,
      efisien: std.efisien / 12,
      cukupEfisien: std.cukupEfisien / 12,
      agakBoros: std.agakBoros / 12,
      boros: std.boros / 12,
    };

    let kategori = 'Sangat Efisien';
    let color = '#059669';
    let bg = 'rgba(5,150,105,0.12)';
    let properNote = 'Sangat siap untuk kandidat PROPER Hijau / Emas KLHK.';
    if (ikeYear > std.boros) {
      kategori = 'Sangat Boros';
      color = '#991b1b';
      bg = 'rgba(153,27,27,0.14)';
      properNote = 'Kritis! Wajib audit energi rinci & perbaikan sistem HVAC/Chiller segera (PP 33/2023 & Permen ESDM 8/2025).';
    } else if (ikeYear > std.agakBoros) {
      kategori = 'Boros';
      color = '#dc2626';
      bg = 'rgba(220,38,38,0.12)';
      properNote = 'Perlu audit energi menyeluruh & program konservasi segera (PP 33/2023).';
    } else if (ikeYear > std.cukupEfisien) {
      kategori = 'Agak Boros';
      color = '#ea580c';
      bg = 'rgba(234,88,12,0.12)';
      properNote = 'Disarankan optimasi Chiller/AHU & jadwal operasi untuk efisiensi.';
    } else if (ikeYear > std.efisien) {
      kategori = 'Cukup Efisien';
      color = '#d97706';
      bg = 'rgba(217,119,6,0.12)';
      properNote = 'Memenuhi batas cukup efisien, masih ada ruang penghematan 10–15%.';
    } else if (ikeYear > std.sangatEfisien) {
      kategori = 'Efisien';
      color = '#0284c7';
      bg = 'rgba(2,132,199,0.12)';
      properNote = 'Baik! Memenuhi kriteria Efisien SNI 6196:2011 / Permen ESDM 13/2012 & PROPER Biru/Hijau.';
    }

    const annualCostRp = totalKwh * tarif;
    const monthlyCostRp = annualCostRp / 12;
    const targetKwhYear = luas * std.efisien;
    const savingKwhYear = Math.max(0, totalKwh - targetKwhYear);
    const savingRpYear = savingKwhYear * tarif;
    const savingKwhMonth = savingKwhYear / 12;
    const savingRpMonth = savingRpYear / 12;
    const toeYear = totalKwh / 11630;
    const wajibManajemenEnergi = toeYear >= 500;
    const gaugePct = Math.max(4, Math.min(100, (ikeYear / (std.boros * 1.15)) * 100));

    return {
      std,
      stdMonth,
      isMonthlyMode,
      monthLabel: MONTHS_ID[selectedMonthIdx] || 'Bulan Ini',
      luas,
      totalKwh,
      displayKwh,
      tarif,
      ikeYear,
      ikeMonth,
      kategori,
      color,
      bg,
      properNote,
      annualCostRp,
      monthlyCostRp,
      savingKwh: savingKwhYear,
      savingRp: savingRpYear,
      savingKwhMonth,
      savingRpMonth,
      toeYear,
      wajibManajemenEnergi,
      gaugePct,
    };
  }, [buildingType, areaM2, ikePeriodMode, selectedMonthIdx, singleMonthKwh, monthlyKwh, annualKwh, ikeTarif]);

  // === PLTS ROI Calculation ===
  const pltsCalc = useMemo(() => {
    const city = PSH_CITIES.find((c) => c.id === cityId) || PSH_CITIES[0];
    const bill = Math.max(0, Number(plnBillRp.replace(',', '.')) || 0);
    const tarif = Math.max(100, Number(pltsTarif.replace(',', '.')) || 1444.7);
    const luas = Math.max(0, Number(roofAreaM2.replace(',', '.')) || 0);
    const kwhMonth = bill / tarif;
    const maxKwpAtap = luas * 0.15;
    const kebutuhanKwp = (kwhMonth * 12) / (city.psh * 365 * 0.8);
    const rekomendasiKwp = Math.max(0, Math.min(maxKwpAtap, kebutuhanKwp));
    const annualProdKwh = rekomendasiKwp * city.psh * 365 * 0.8;
    const annualSavingRp = annualProdKwh * tarif;
    const monthlySavingRp = annualSavingRp / 12;
    // Typical commercial turnkey CAPEX ~ Rp 13.5 jt / kWp
    const capexRp = rekomendasiKwp * 13_500_000;
    const paybackYears = annualSavingRp > 0 ? capexRp / annualSavingRp : 0;
    const co2TonYear = (annualProdKwh * 0.794) / 1000;
    const cashflow25Yr = annualSavingRp * 25 * 0.92 - capexRp; // accounting ~0.6%/yr degradation

    return {
      city,
      kwhMonth,
      maxKwpAtap,
      kebutuhanKwp,
      rekomendasiKwp,
      annualProdKwh,
      annualSavingRp,
      monthlySavingRp,
      capexRp,
      paybackYears,
      co2TonYear,
      cashflow25Yr,
    };
  }, [cityId, plnBillRp, pltsTarif, roofAreaM2]);

  // === Emisi Karbon (Scope 1 + 2 & NEK) ===
  const karbonCalc = useMemo(() => {
    const solar = Math.max(0, Number(solarLiter.replace(',', '.')) || 0);
    const bensin = Math.max(0, Number(bensinLiter.replace(',', '.')) || 0);
    const lpg = Math.max(0, Number(lpgKg.replace(',', '.')) || 0);
    const pln = Math.max(0, Number(plnKwh.replace(',', '.')) || 0);
    const refVal = Math.max(0, Number(refKg.replace(',', '.')) || 0);
    const refMeta = REFRIGERANT_GWP[refType] || REFRIGERANT_GWP.R32;

    const eSolar = solar * 2.68;
    const eBensin = bensin * 2.31;
    const eLpg = lpg * 2.98;
    const eRef = refVal * refMeta.gwp;
    const scope1Kg = eSolar + eBensin + eLpg + eRef;
    const scope2Kg = pln * 0.794;
    const totalKg = scope1Kg + scope2Kg;
    const totalTon = totalKg / 1000;
    // Nilai Ekonomi Karbon / Pajak Karbon UU HPP Rp 30.000 / tCO2e
    const nekRp = totalTon * 30_000;
    const treesNeeded = Math.ceil(totalKg / 21.77); // ~21.77 kg CO2/tree/year

    const breakdown = [
      { label: 'Listrik PLN (Scope 2)', kg: scope2Kg, color: '#0284c7' },
      { label: `Refrigerant ${refType} (Scope 1)`, kg: eRef, color: '#7c3aed' },
      { label: 'Solar / Diesel (Scope 1)', kg: eSolar, color: '#d97706' },
      { label: 'Bensin (Scope 1)', kg: eBensin, color: '#ea580c' },
      { label: 'LPG (Scope 1)', kg: eLpg, color: '#059669' },
    ].sort((a, b) => b.kg - a.kg);

    return {
      scope1Kg,
      scope2Kg,
      totalKg,
      totalTon,
      nekRp,
      treesNeeded,
      breakdown,
      refMeta,
    };
  }, [solarLiter, bensinLiter, lpgKg, plnKwh, refType, refKg]);

  const handlePullWebappKwh = () => {
    try {
      const raw = localStorage.getItem('fms_quick_snapshot_v1');
      if (!raw) return;
      const snap = JSON.parse(raw) as { kwhLogs?: Array<{ pemakaian?: number; selisih?: number }> };
      const logs = Array.isArray(snap?.kwhLogs) ? snap.kwhLogs : [];
      const sum = logs.reduce((acc, r) => acc + (Number(r.pemakaian ?? r.selisih ?? 0) || 0), 0);
      if (sum > 0) {
        if (ikePeriodMode === 'monthly') {
          setSingleMonthKwh(String(Math.round(sum)));
        } else {
          setIkePeriodMode('annual');
          setAnnualKwh(String(Math.round(sum * 12)));
        }
      }
    } catch {
      // ignore
    }
  };

  const handleExportWord = () => {
    if (tab === 'ike') {
      const periodeTxt = ikeCalc.isMonthlyMode
        ? `Bulanan (${ikeCalc.monthLabel} ${new Date().getFullYear()})`
        : ikePeriodMode === 'twelve'
          ? 'Tahunan (Rincian 12 Bulan)'
          : 'Tahunan';
      downloadWordReport(
        `LAPORAN AUDIT IKE GEDUNG ${ikeCalc.isMonthlyMode ? 'BULANAN' : 'TAHUNAN'} (SNI / PERMEN ESDM 13/2012 & PP 33/2023)`,
        `Audit_IKE_${ikeCalc.isMonthlyMode ? `Bulan_${ikeCalc.monthLabel}` : 'Tahunan'}_${new Date().toISOString().slice(0, 10)}.doc`,
        `<table>
          <tr><th width="42%">Periode Perhitungan</th><td><strong>${periodeTxt}</strong></td></tr>
          <tr><th>Jenis Gedung (SNI)</th><td>${ikeCalc.std.label}</td></tr>
          <tr><th>Luas Bangunan</th><td>${fmtNum(ikeCalc.luas, 0)} m²</td></tr>
          ${ikeCalc.isMonthlyMode ? `<tr><th>Konsumsi Listrik Bulan ${ikeCalc.monthLabel}</th><td>${fmtNum(ikeCalc.displayKwh, 0)} kWh/bulan</td></tr>` : ''}
          <tr><th>${ikeCalc.isMonthlyMode ? 'Proyeksi Konsumsi Tahunan (×12)' : 'Total Konsumsi Listrik Tahunan'}</th><td>${fmtNum(ikeCalc.totalKwh, 0)} kWh/tahun (${fmtNum(ikeCalc.toeYear, 1)} TOE/tahun)</td></tr>
          <tr><th>Nilai IKE Bulanan</th><td><strong>${fmtNum(ikeCalc.ikeMonth, 2)} kWh/m²/bulan</strong> (Batas Efisien: ≤ ${fmtNum(ikeCalc.stdMonth.efisien, 1)})</td></tr>
          <tr><th>${ikeCalc.isMonthlyMode ? 'Proyeksi IKE Tahunan' : 'Nilai IKE Tahunan'}</th><td><strong>${fmtNum(ikeCalc.ikeYear, 2)} kWh/m²/tahun</strong> (Batas Efisien: ≤ ${ikeCalc.std.efisien})</td></tr>
          <tr><th>Kategori Efisiensi (SNI 6196:2011 / Permen ESDM 13/2012)</th><td><strong>${ikeCalc.kategori}</strong></td></tr>
          <tr><th>Acuan Standar Gedung</th><td>${ikeCalc.std.acNote}</td></tr>
          <tr><th>Rumus Perhitungan</th><td>IKE = Total kWh ÷ Luas Bangunan (m²) · Konversi: 1 TOE = 11.630 kWh</td></tr>
          <tr><th>Estimasi Biaya Listrik</th><td>${fmtRp(ikeCalc.monthlyCostRp)}/bulan (${fmtRp(ikeCalc.annualCostRp)}/tahun)</td></tr>
          <tr><th>Potensi Penghematan ke Batas Efisien</th><td>${fmtRp(ikeCalc.savingRpMonth)}/bulan (${fmtRp(ikeCalc.savingRp)}/tahun)</td></tr>
          <tr><th>Status PP 33/2023 &amp; Permen ESDM 8/2025 (≥ 500 TOE/thn)</th><td>${ikeCalc.wajibManajemenEnergi ? 'WAJIB Manajemen Energi, Audit Berkala & Lapor POME (maks. 30 Juni)' : 'Di bawah ambang wajib 500 TOE/thn (Disarankan sukarela)'}</td></tr>
          <tr><th>Catatan PROPER KLHK</th><td>${ikeCalc.properNote}</td></tr>
        </table>`
      );
    } else if (tab === 'plts') {
      downloadWordReport(
        'ANALISIS ROI PLTS ATAP — FMS MHKN',
        `Analisis_ROI_PLTS_${new Date().toISOString().slice(0, 10)}.doc`,
        `<table>
          <tr><th width="42%">Lokasi / Peak Sun Hours</th><td>${pltsCalc.city.label}</td></tr>
          <tr><th>Estimasi Pemakaian PLN</th><td>${fmtNum(pltsCalc.kwhMonth, 0)} kWh/bulan</td></tr>
          <tr><th>Rekomendasi Kapasitas PLTS</th><td><strong>${fmtNum(pltsCalc.rekomendasiKwp, 2)} kWp</strong></td></tr>
          <tr><th>Estimasi Produksi Tahunan</th><td>${fmtNum(pltsCalc.annualProdKwh, 0)} kWh/tahun</td></tr>
          <tr><th>Penghematan Listrik</th><td>${fmtRp(pltsCalc.monthlySavingRp)}/bulan (${fmtRp(pltsCalc.annualSavingRp)}/tahun)</td></tr>
          <tr><th>Estimasi Investasi (CAPEX)</th><td>${fmtRp(pltsCalc.capexRp)}</td></tr>
          <tr><th>Payback Period</th><td><strong>${fmtNum(pltsCalc.paybackYears, 1)} tahun</strong></td></tr>
          <tr><th>Penurunan Emisi CO₂</th><td>${fmtNum(pltsCalc.co2TonYear, 2)} ton CO₂e/tahun</td></tr>
          <tr><th>Estimasi Net Cashflow 25 Tahun</th><td>${fmtRp(pltsCalc.cashflow25Yr)}</td></tr>
        </table>`
      );
    } else {
      downloadWordReport(
        'LAPORAN EMISI KARBON (SCOPE 1 + 2 & NEK PROPER KLHK)',
        `Laporan_Emisi_Karbon_${new Date().toISOString().slice(0, 10)}.doc`,
        `<table>
          <tr><th width="42%">Emisi Scope 1 (BBM + LPG + Refrigerant)</th><td>${fmtNum(karbonCalc.scope1Kg, 1)} kgCO₂e (${fmtNum(karbonCalc.scope1Kg / 1000, 3)} tonCO₂e)</td></tr>
          <tr><th>Emisi Scope 2 (Listrik PLN)</th><td>${fmtNum(karbonCalc.scope2Kg, 1)} kgCO₂e (${fmtNum(karbonCalc.scope2Kg / 1000, 3)} tonCO₂e)</td></tr>
          <tr><th>Total Jejak Karbon</th><td><strong>${fmtNum(karbonCalc.totalKg, 1)} kgCO₂e (${fmtNum(karbonCalc.totalTon, 3)} tonCO₂e)</strong></td></tr>
          <tr><th>Estimasi Nilai Ekonomi Karbon (NEK Rp 30.000/ton)</th><td>${fmtRp(karbonCalc.nekRp)}</td></tr>
          <tr><th>Setara Serapan Pohon Dewasa</th><td>± ${karbonCalc.treesNeeded.toLocaleString('id-ID')} pohon/tahun</td></tr>
        </table>`
      );
    }
  };

  const handleShareWa = () => {
    let text = '';
    if (tab === 'ike') {
      text = ikeCalc.isMonthlyMode
        ? `*AUDIT IKE GEDUNG BULANAN (${ikeCalc.monthLabel}) — FMS MHKN*\n• Jenis Gedung: ${ikeCalc.std.label}\n• Luas: ${fmtNum(ikeCalc.luas, 0)} m²\n• Pemakaian ${ikeCalc.monthLabel}: ${fmtNum(ikeCalc.displayKwh, 0)} kWh\n• *IKE Bulanan: ${fmtNum(ikeCalc.ikeMonth, 2)} kWh/m²/bulan*\n• Proyeksi Tahunan: ${fmtNum(ikeCalc.ikeYear, 2)} kWh/m²/tahun\n• *Kategori: ${ikeCalc.kategori}*\n• Est. Biaya ${ikeCalc.monthLabel}: ${fmtRp(ikeCalc.monthlyCostRp)}\n• Potensi Hemat: ${fmtRp(ikeCalc.savingRpMonth)}/bulan`
        : `*AUDIT IKE GEDUNG TAHUNAN (SNI) — FMS MHKN*\n• Jenis Gedung: ${ikeCalc.std.label}\n• Luas: ${fmtNum(ikeCalc.luas, 0)} m²\n• Total kWh/thn: ${fmtNum(ikeCalc.totalKwh, 0)} kWh (${fmtNum(ikeCalc.toeYear, 1)} TOE)\n• *IKE: ${fmtNum(ikeCalc.ikeYear, 2)} kWh/m²/tahun* (${fmtNum(ikeCalc.ikeMonth, 2)}/bln)\n• *Kategori: ${ikeCalc.kategori}*\n• Est. Biaya/thn: ${fmtRp(ikeCalc.annualCostRp)}\n• Potensi Hemat: ${fmtRp(ikeCalc.savingRp)}/thn`;
    } else if (tab === 'plts') {
      text = `*ANALISIS ROI PLTS ATAP — FMS MHKN*\n• Lokasi: ${pltsCalc.city.label}\n• Rekomendasi: *${fmtNum(pltsCalc.rekomendasiKwp, 2)} kWp*\n• Produksi: ${fmtNum(pltsCalc.annualProdKwh, 0)} kWh/thn\n• Hemat: ${fmtRp(pltsCalc.annualSavingRp)}/thn\n• Payback: *${fmtNum(pltsCalc.paybackYears, 1)} tahun*\n• CO₂ Avoided: ${fmtNum(pltsCalc.co2TonYear, 2)} ton/thn`;
    } else {
      text = `*EMISI KARBON (PROPER) — FMS MHKN*\n• Scope 1: ${fmtNum(karbonCalc.scope1Kg, 1)} kgCO₂e\n• Scope 2 (PLN): ${fmtNum(karbonCalc.scope2Kg, 1)} kgCO₂e\n• *Total: ${fmtNum(karbonCalc.totalTon, 3)} tonCO₂e*\n• Est. NEK: ${fmtRp(karbonCalc.nekRp)}\n• Setara: ± ${karbonCalc.treesNeeded.toLocaleString('id-ID')} pohon`;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  if (!open) return null;

  return (
    <div
      className="fms-ops-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Tools Efisiensi Energi — IKE Gedung SNI, ROI PLTS & Emisi Karbon"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fms-ops-modal" style={{ maxWidth: 1020, width: '96vw' }}>
        {/* Header */}
        <div className="fms-ops-header">
          <div>
            <h2>⚡ FMS MHKN ENERGY TOOLS — Audit IKE Gedung (SNI)</h2>
            <p>
              Kalkulator Gratis &amp; Tanpa Batas · Sesuai <strong>Permen ESDM No. 13/2012</strong>,{' '}
              <strong>PP 33/2023</strong> &amp; <strong>PROPER KLHK</strong>
            </p>
          </div>
          <button type="button" className="fms-ops-close" onClick={onClose} aria-label="Tutup">
            ✕
          </button>
        </div>

        {/* 3 Tool Tabs (matching reference layout) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 8,
            marginBottom: 14,
          }}
        >
          {(
            [
              {
                id: 'ike' as ToolTab,
                icon: '🏢',
                title: 'IKE GEDUNG',
                badge: 'SNI',
                sub: 'Audit intensitas energi · Permen ESDM 13/2012',
              },
              {
                id: 'plts' as ToolTab,
                icon: '☀️',
                title: 'ROI PLTS ATAP',
                badge: 'SOLAR',
                sub: 'Hitung kapasitas kWp, hemat & payback',
              },
              {
                id: 'karbon' as ToolTab,
                icon: '🌿',
                title: 'EMISI KARBON',
                badge: 'PROPER',
                sub: 'Scope 1+2, Refrigerant & NEK KLHK',
              },
            ]
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 12,
                  border: active ? '1.5px solid #059669' : '1px solid rgba(148,163,184,0.32)',
                  background: active ? '#0f172a' : 'rgba(148,163,184,0.08)',
                  color: active ? '#f8fafc' : 'inherit',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>{t.icon}</span>
                  <strong style={{ fontSize: 12.5 }}>{t.title}</strong>
                  <span
                    style={{
                      fontSize: 9.5,
                      fontWeight: 800,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: active ? '#10b981' : 'rgba(16,185,129,0.16)',
                      color: active ? '#022c22' : '#059669',
                    }}
                  >
                    {t.badge}
                  </span>
                </div>
                <div style={{ fontSize: 11, opacity: active ? 0.8 : 0.7, marginTop: 3 }}>{t.sub}</div>
              </button>
            );
          })}
        </div>

        {/* === TAB 1: IKE GEDUNG (SNI) === */}
        {tab === 'ike' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
            {/* Input Column */}
            <div
              style={{
                border: '1px solid rgba(148,163,184,0.28)',
                borderRadius: 14,
                padding: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <strong style={{ fontSize: 13.5 }}>🏢 Input Audit IKE Gedung</strong>

              <div>
                <label className="fms-setup-label" htmlFor="ike-type">
                  JENIS GEDUNG (SNI)
                </label>
                <select
                  id="ike-type"
                  className="fms-setup-input"
                  value={buildingType}
                  onChange={(e) => setBuildingType(e.target.value)}
                  style={{ marginBottom: 0 }}
                >
                  {Object.entries(IKE_STANDARDS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <div style={{ fontSize: 10.5, opacity: 0.72, marginTop: 3 }}>{ikeCalc.std.acNote}</div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label className="fms-setup-label" htmlFor="ike-luas">
                    LUAS BANGUNAN (M²)
                  </label>
                  <input
                    id="ike-luas"
                    type="number"
                    min="1"
                    className="fms-setup-input"
                    value={areaM2}
                    onChange={(e) => setAreaM2(e.target.value)}
                    style={{ marginBottom: 0 }}
                  />
                </div>
                <div>
                  <label className="fms-setup-label" htmlFor="ike-tarif">
                    TARIF LISTRIK (RP/KWH)
                  </label>
                  <input
                    id="ike-tarif"
                    type="number"
                    step="0.1"
                    className="fms-setup-input"
                    value={ikeTarif}
                    onChange={(e) => setIkeTarif(e.target.value)}
                    style={{ marginBottom: 0 }}
                  />
                </div>
              </div>

              {/* Mode Periode: Bulanan / Tahunan / 12 Bulan */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span className="fms-setup-label" style={{ marginBottom: 0 }}>
                    PERIODE HITUNG
                  </span>
                  {loggedIn && (
                    <button
                      type="button"
                      className="fms-btn-secondary"
                      onClick={handlePullWebappKwh}
                      style={{ padding: '2px 8px', fontSize: 10.5 }}
                      title="Tarik total pemakaian kWh dari catatan webapp"
                    >
                      Tarik kWh Webapp
                    </button>
                  )}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                  {(
                    [
                      { id: 'monthly', label: 'Bulanan' },
                      { id: 'annual', label: 'Tahunan' },
                      { id: 'twelve', label: '12 Bulan' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={ikePeriodMode === m.id ? 'fms-btn-primary' : 'fms-btn-secondary'}
                      onClick={() => setIkePeriodMode(m.id)}
                      style={{ padding: '6px 8px', fontSize: 11.5 }}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {ikePeriodMode === 'monthly' ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.6fr', gap: 8 }}>
                  <div>
                    <label className="fms-setup-label" htmlFor="ike-month-sel">
                      BULAN
                    </label>
                    <select
                      id="ike-month-sel"
                      className="fms-setup-input"
                      value={selectedMonthIdx}
                      onChange={(e) => setSelectedMonthIdx(Number(e.target.value))}
                      style={{ marginBottom: 0 }}
                    >
                      {MONTHS_ID.map((m, idx) => (
                        <option key={m} value={idx}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="fms-setup-label" htmlFor="ike-kwh-month">
                      TOTAL KWH BULAN {ikeCalc.monthLabel.toUpperCase()}
                    </label>
                    <input
                      id="ike-kwh-month"
                      type="number"
                      min="0"
                      className="fms-setup-input"
                      value={singleMonthKwh}
                      onChange={(e) => setSingleMonthKwh(e.target.value)}
                      style={{ marginBottom: 0 }}
                    />
                  </div>
                </div>
              ) : ikePeriodMode === 'twelve' ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                  {MONTHS_ID.map((m, idx) => (
                    <div key={m}>
                      <label style={{ fontSize: 10, fontWeight: 700, opacity: 0.75 }}>{m}</label>
                      <input
                        type="number"
                        min="0"
                        className="fms-setup-input"
                        value={monthlyKwh[idx]}
                        onChange={(e) => {
                          const next = monthlyKwh.slice();
                          next[idx] = e.target.value;
                          setMonthlyKwh(next);
                        }}
                        style={{ marginBottom: 0, padding: '5px 7px', fontSize: 11.5 }}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div>
                  <label className="fms-setup-label" htmlFor="ike-kwh">
                    TOTAL KWH TAHUNAN
                  </label>
                  <input
                    id="ike-kwh"
                    type="number"
                    min="0"
                    className="fms-setup-input"
                    value={annualKwh}
                    onChange={(e) => setAnnualKwh(e.target.value)}
                    style={{ marginBottom: 0 }}
                  />
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                {loggedIn && (
                  <button type="button" className="fms-word-btn" onClick={handleExportWord}>
                    📄 Download Laporan Word
                  </button>
                )}
                <button type="button" className="fms-btn-primary" onClick={handleShareWa}>
                  Kirim Ringkasan WA
                </button>
              </div>
            </div>

            {/* Result Column */}
            <div
              style={{
                border: '1px solid rgba(148,163,184,0.28)',
                borderRadius: 14,
                padding: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 11, opacity: 0.7, fontWeight: 700 }}>
                    {ikeCalc.isMonthlyMode
                      ? `IKE BULAN ${ikeCalc.monthLabel.toUpperCase()} (PER BULAN)`
                      : 'INTENSITAS KONSUMSI ENERGI (IKE TAHUNAN)'}
                  </div>
                  <div style={{ fontSize: 28, fontWeight: 900, fontFamily: 'monospace', color: ikeCalc.color }}>
                    {ikeCalc.isMonthlyMode ? fmtNum(ikeCalc.ikeMonth, 2) : fmtNum(ikeCalc.ikeYear, 2)}{' '}
                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                      {ikeCalc.isMonthlyMode ? 'kWh/m²/bulan' : 'kWh/m²/tahun'}
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, opacity: 0.75 }}>
                    {ikeCalc.isMonthlyMode ? (
                      <>
                        Proyeksi tahunan (×12): <strong>{fmtNum(ikeCalc.ikeYear, 2)} kWh/m²/tahun</strong>
                      </>
                    ) : (
                      <>
                        Rata-rata bulanan: <strong>{fmtNum(ikeCalc.ikeMonth, 2)} kWh/m²/bulan</strong>
                      </>
                    )}
                  </div>
                </div>
                <span
                  style={{
                    padding: '6px 12px',
                    borderRadius: 999,
                    fontSize: 12.5,
                    fontWeight: 800,
                    background: ikeCalc.bg,
                    color: ikeCalc.color,
                    border: `1px solid ${ikeCalc.color}44`,
                  }}
                >
                  {ikeCalc.kategori.toUpperCase()}
                </span>
              </div>

              {/* Visual SNI Scale Bar */}
              <div>
                <div
                  style={{
                    height: 10,
                    borderRadius: 999,
                    background: 'linear-gradient(90deg, #059669 0%, #0284c7 35%, #d97706 62%, #ea580c 80%, #dc2626 100%)',
                    position: 'relative',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      top: -3,
                      left: `calc(${ikeCalc.gaugePct}% - 7px)`,
                      width: 14,
                      height: 16,
                      borderRadius: 4,
                      background: '#0f172a',
                      border: '2px solid #ffffff',
                      boxShadow: '0 1px 4px rgba(0,0,0,0.35)',
                    }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, opacity: 0.72, marginTop: 4, gap: 4 }}>
                  {ikeCalc.isMonthlyMode ? (
                    <>
                      <span>S.Efisien (≤{fmtNum(ikeCalc.stdMonth.sangatEfisien, 2)})</span>
                      <span>Efisien (≤{fmtNum(ikeCalc.stdMonth.efisien, 2)})</span>
                      <span>Cukup (≤{fmtNum(ikeCalc.stdMonth.cukupEfisien, 2)})</span>
                      <span>Boros (≤{fmtNum(ikeCalc.stdMonth.boros, 2)})</span>
                      <span>S.Boros (&gt;{fmtNum(ikeCalc.stdMonth.boros, 2)})</span>
                    </>
                  ) : (
                    <>
                      <span>S.Efisien (≤{ikeCalc.std.sangatEfisien})</span>
                      <span>Efisien (≤{ikeCalc.std.efisien})</span>
                      <span>Cukup (≤{ikeCalc.std.cukupEfisien})</span>
                      <span>Boros (≤{ikeCalc.std.boros})</span>
                      <span>S.Boros (&gt;{ikeCalc.std.boros})</span>
                    </>
                  )}
                </div>
              </div>

              <div className="fms-ops-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">
                    {ikeCalc.isMonthlyMode ? `Est. Biaya Bulan ${ikeCalc.monthLabel}` : 'Est. Biaya Listrik / Tahun'}
                  </span>
                  <strong>{fmtRp(ikeCalc.isMonthlyMode ? ikeCalc.monthlyCostRp : ikeCalc.annualCostRp)}</strong>
                  <small>
                    {ikeCalc.isMonthlyMode
                      ? `${fmtNum(ikeCalc.displayKwh, 0)} kWh/bln · Est. ${fmtRp(ikeCalc.annualCostRp)}/thn`
                      : `${fmtNum(ikeCalc.totalKwh, 0)} kWh/thn · ${fmtRp(ikeCalc.monthlyCostRp)}/bln`}
                  </small>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">
                    {ikeCalc.isMonthlyMode ? 'Potensi Hemat / Bulan' : 'Potensi Hemat / Tahun'}
                  </span>
                  <strong style={{ color: ikeCalc.savingRp > 0 ? '#059669' : 'inherit' }}>
                    {ikeCalc.savingRp > 0
                      ? fmtRp(ikeCalc.isMonthlyMode ? ikeCalc.savingRpMonth : ikeCalc.savingRp)
                      : 'Sudah Efisien ✓'}
                  </strong>
                  <small>
                    {ikeCalc.savingKwh > 0
                      ? ikeCalc.isMonthlyMode
                        ? `Hemat ${fmtNum(ikeCalc.savingKwhMonth, 0)} kWh/bln (${fmtRp(ikeCalc.savingRp)}/thn)`
                        : `Hemat ${fmtNum(ikeCalc.savingKwh, 0)} kWh/thn`
                      : ikeCalc.isMonthlyMode
                        ? `Target ≤ ${fmtNum(ikeCalc.stdMonth.efisien, 2)} kWh/m²/bln`
                        : `Target ≤ ${ikeCalc.std.efisien} kWh/m²/thn`}
                  </small>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">PP 33/2023 &amp; Permen ESDM 8/2025</span>
                  <strong style={{ color: ikeCalc.wajibManajemenEnergi ? '#d97706' : '#059669' }}>
                    {fmtNum(ikeCalc.toeYear, 1)} TOE/thn
                  </strong>
                  <small>
                    {ikeCalc.wajibManajemenEnergi
                      ? '≥ 500 TOE: Wajib Manajer, Audit & Lapor POME'
                      : '< 500 TOE: Di bawah ambang wajib gedung'}
                  </small>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Kesiapan PROPER KLHK</span>
                  <strong style={{ color: ikeCalc.color }}>{ikeCalc.kategori}</strong>
                  <small>{ikeCalc.properNote}</small>
                </div>
              </div>

              <div
                style={{
                  fontSize: 10.5,
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'rgba(148,163,184,0.09)',
                  border: '1px solid rgba(148,163,184,0.22)',
                  lineHeight: 1.45,
                }}
              >
                <strong>📐 Rumus &amp; Standar Aktif ({ikeCalc.std.label}):</strong>{' '}
                <code>IKE = Total kWh ÷ Luas (m²)</code> · <code>1 TOE = 11.630 kWh</code>
                <div style={{ opacity: 0.82, marginTop: 2 }}>
                  Ambang ({ikeCalc.isMonthlyMode ? 'kWh/m²/bln' : 'kWh/m²/thn'}): Sangat Efisien ≤{' '}
                  {ikeCalc.isMonthlyMode ? fmtNum(ikeCalc.stdMonth.sangatEfisien, 2) : ikeCalc.std.sangatEfisien} ·
                  Efisien ≤ {ikeCalc.isMonthlyMode ? fmtNum(ikeCalc.stdMonth.efisien, 2) : ikeCalc.std.efisien} · Cukup ≤{' '}
                  {ikeCalc.isMonthlyMode ? fmtNum(ikeCalc.stdMonth.cukupEfisien, 2) : ikeCalc.std.cukupEfisien} · Agak
                  Boros ≤ {ikeCalc.isMonthlyMode ? fmtNum(ikeCalc.stdMonth.agakBoros, 2) : ikeCalc.std.agakBoros} · Boros
                  ≤ {ikeCalc.isMonthlyMode ? fmtNum(ikeCalc.stdMonth.boros, 2) : ikeCalc.std.boros} · Sangat Boros &gt;{' '}
                  {ikeCalc.isMonthlyMode ? fmtNum(ikeCalc.stdMonth.boros, 2) : ikeCalc.std.boros}
                </div>
              </div>

              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'rgba(148,163,184,0.09)',
                  fontSize: 11.5,
                  lineHeight: 1.5,
                }}
              >
                <strong>Rekomendasi Konservasi Energi Gedung:</strong>
                <br />• Optimalkan setpoint Chiller (CHWS 6,5–7,5 °C) &amp; bersihkan kondensor rutin.
                <br />• Gunakan VSD pada pompa CHWP/CWP &amp; AHU, serta jadwal otomatis FCU area non-24 jam.
                <br />• Audit beban puncak via PM2200 &amp; pertahankan Faktor Daya (PF) ≥ 0,90.
              </div>
            </div>
          </div>
        )}

        {/* === TAB 2: ROI PLTS ATAP === */}
        {tab === 'plts' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
            <div
              style={{
                border: '1px solid rgba(148,163,184,0.28)',
                borderRadius: 14,
                padding: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <strong style={{ fontSize: 13.5 }}>☀️ Input ROI PLTS Atap</strong>

              <div>
                <label className="fms-setup-label" htmlFor="plts-city">
                  KOTA / LOKASI PSH
                </label>
                <select
                  id="plts-city"
                  className="fms-setup-input"
                  value={cityId}
                  onChange={(e) => setCityId(e.target.value)}
                  style={{ marginBottom: 0 }}
                >
                  {PSH_CITIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <div style={{ fontSize: 10.5, opacity: 0.72, marginTop: 3 }}>
                  PSH = {pltsCalc.city.psh} jam · Iradiasi {Math.round(pltsCalc.city.psh * 1000)} Wh/m²/hari
                </div>
              </div>

              <div>
                <label className="fms-setup-label" htmlFor="plts-bill">
                  TAGIHAN PLN BULANAN (RP)
                </label>
                <input
                  id="plts-bill"
                  type="number"
                  min="0"
                  className="fms-setup-input"
                  value={plnBillRp}
                  onChange={(e) => setPlnBillRp(e.target.value)}
                  style={{ marginBottom: 0 }}
                />
                <div style={{ fontSize: 10.5, opacity: 0.72, marginTop: 3 }}>
                  ≈ {fmtNum(pltsCalc.kwhMonth, 0)} kWh/bulan
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label className="fms-setup-label" htmlFor="plts-tarif">
                    TARIF RP/KWH
                  </label>
                  <input
                    id="plts-tarif"
                    type="number"
                    step="0.1"
                    className="fms-setup-input"
                    value={pltsTarif}
                    onChange={(e) => setPltsTarif(e.target.value)}
                    style={{ marginBottom: 0 }}
                  />
                </div>
                <div>
                  <label className="fms-setup-label" htmlFor="plts-luas">
                    LUAS ATAP (M²)
                  </label>
                  <input
                    id="plts-luas"
                    type="number"
                    min="0"
                    className="fms-setup-input"
                    value={roofAreaM2}
                    onChange={(e) => setRoofAreaM2(e.target.value)}
                    style={{ marginBottom: 0 }}
                  />
                </div>
              </div>

              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: '1px dashed rgba(148,163,184,0.45)',
                  fontFamily: 'monospace',
                  fontSize: 11,
                  lineHeight: 1.5,
                  opacity: 0.85,
                }}
              >
                <strong>Rumus:</strong>
                <br />
                maxKwpAtap = Luas × 0.15 ({fmtNum(pltsCalc.maxKwpAtap, 1)} kWp)
                <br />
                kebutuhan = (kWh×12)/(PSH×365×0.8) ({fmtNum(pltsCalc.kebutuhanKwp, 1)} kWp)
                <br />
                rekomendasi = min(atap, kebutuhan)
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {loggedIn && (
                  <button type="button" className="fms-word-btn" onClick={handleExportWord}>
                    📄 Download Laporan Word
                  </button>
                )}
                <button type="button" className="fms-btn-primary" onClick={handleShareWa}>
                  Kirim ke WA
                </button>
              </div>
            </div>

            <div
              style={{
                border: '1px solid rgba(148,163,184,0.28)',
                borderRadius: 14,
                padding: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div>
                <div style={{ fontSize: 11, opacity: 0.7, fontWeight: 700 }}>REKOMENDASI KAPASITAS PLTS ATAP</div>
                <div style={{ fontSize: 28, fontWeight: 900, fontFamily: 'monospace', color: '#059669' }}>
                  {fmtNum(pltsCalc.rekomendasiKwp, 2)} <span style={{ fontSize: 13 }}>kWp</span>
                </div>
              </div>

              <div className="fms-ops-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Produksi Tahunan</span>
                  <strong>{fmtNum(pltsCalc.annualProdKwh, 0)} kWh</strong>
                  <small>Performance Ratio 80%</small>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Penghematan / Tahun</span>
                  <strong style={{ color: '#059669' }}>{fmtRp(pltsCalc.annualSavingRp)}</strong>
                  <small>{fmtRp(pltsCalc.monthlySavingRp)} / bulan</small>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Estimasi Investasi</span>
                  <strong>{fmtRp(pltsCalc.capexRp)}</strong>
                  <small>Acuan ± Rp 13,5 jt / kWp</small>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Payback Period</span>
                  <strong style={{ color: '#0284c7' }}>{fmtNum(pltsCalc.paybackYears, 1)} Tahun</strong>
                  <small>Umur panel ± 25 tahun</small>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">CO₂ Avoided</span>
                  <strong>{fmtNum(pltsCalc.co2TonYear, 2)} ton/thn</strong>
                  <small>Faktor grid 0,794 kgCO₂/kWh</small>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Net Cashflow 25 Thn</span>
                  <strong style={{ color: '#059669' }}>{fmtRp(pltsCalc.cashflow25Yr)}</strong>
                  <small>Setelah dikurangi investasi</small>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* === TAB 3: EMISI KARBON (PROPER) === */}
        {tab === 'karbon' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
            <div
              style={{
                border: '1px solid rgba(148,163,184,0.28)',
                borderRadius: 14,
                padding: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 9,
              }}
            >
              <strong style={{ fontSize: 13.5 }}>🌿 Input Emisi Karbon (Scope 1 + 2)</strong>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label className="fms-setup-label" htmlFor="c-solar">
                    SOLAR / DIESEL (LITER) · 2.68
                  </label>
                  <input
                    id="c-solar"
                    type="number"
                    min="0"
                    className="fms-setup-input"
                    value={solarLiter}
                    onChange={(e) => setSolarLiter(e.target.value)}
                    style={{ marginBottom: 0 }}
                  />
                </div>
                <div>
                  <label className="fms-setup-label" htmlFor="c-bensin">
                    BENSIN (LITER) · 2.31
                  </label>
                  <input
                    id="c-bensin"
                    type="number"
                    min="0"
                    className="fms-setup-input"
                    value={bensinLiter}
                    onChange={(e) => setBensinLiter(e.target.value)}
                    style={{ marginBottom: 0 }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label className="fms-setup-label" htmlFor="c-lpg">
                    LPG (KG) · 2.98
                  </label>
                  <input
                    id="c-lpg"
                    type="number"
                    min="0"
                    className="fms-setup-input"
                    value={lpgKg}
                    onChange={(e) => setLpgKg(e.target.value)}
                    style={{ marginBottom: 0 }}
                  />
                </div>
                <div>
                  <label className="fms-setup-label" htmlFor="c-pln">
                    LISTRIK PLN (KWH) · 0.794
                  </label>
                  <input
                    id="c-pln"
                    type="number"
                    min="0"
                    className="fms-setup-input"
                    value={plnKwh}
                    onChange={(e) => setPlnKwh(e.target.value)}
                    style={{ marginBottom: 0 }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label className="fms-setup-label" htmlFor="c-reftype">
                    JENIS REFRIGERANT
                  </label>
                  <select
                    id="c-reftype"
                    className="fms-setup-input"
                    value={refType}
                    onChange={(e) => setRefType(e.target.value)}
                    style={{ marginBottom: 0 }}
                  >
                    {Object.entries(REFRIGERANT_GWP).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="fms-setup-label" htmlFor="c-refkg">
                    KEBOCORAN / ISI ULANG (KG)
                  </label>
                  <input
                    id="c-refkg"
                    type="number"
                    min="0"
                    step="0.1"
                    className="fms-setup-input"
                    value={refKg}
                    onChange={(e) => setRefKg(e.target.value)}
                    style={{ marginBottom: 0 }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                {loggedIn && (
                  <button type="button" className="fms-word-btn" onClick={handleExportWord}>
                    📄 Download Laporan Word
                  </button>
                )}
                <button type="button" className="fms-btn-primary" onClick={handleShareWa}>
                  Kirim ke WA
                </button>
              </div>
            </div>

            <div
              style={{
                border: '1px solid rgba(148,163,184,0.28)',
                borderRadius: 14,
                padding: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div>
                <div style={{ fontSize: 11, opacity: 0.7, fontWeight: 700 }}>TOTAL JEJAK KARBON (SCOPE 1 + 2)</div>
                <div style={{ fontSize: 28, fontWeight: 900, fontFamily: 'monospace', color: '#059669' }}>
                  {fmtNum(karbonCalc.totalTon, 2)} <span style={{ fontSize: 13 }}>ton CO₂e</span>
                </div>
                <div style={{ fontSize: 11.5, opacity: 0.75 }}>
                  ({fmtNum(karbonCalc.totalKg, 0)} kg CO₂e)
                </div>
              </div>

              <div className="fms-ops-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Scope 1 (Langsung)</span>
                  <strong>{fmtNum(karbonCalc.scope1Kg / 1000, 2)} ton</strong>
                  <small>BBM, LPG &amp; Refrigerant</small>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Scope 2 (Listrik PLN)</span>
                  <strong>{fmtNum(karbonCalc.scope2Kg / 1000, 2)} ton</strong>
                  <small>Faktor 0,794 kgCO₂/kWh</small>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Est. Nilai Ekonomi Karbon</span>
                  <strong>{fmtRp(karbonCalc.nekRp)}</strong>
                  <small>Acuan Rp 30.000 / tonCO₂e</small>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Setara Serapan Pohon</span>
                  <strong>± {karbonCalc.treesNeeded.toLocaleString('id-ID')} Pohon</strong>
                  <small>Untuk kompensasi 1 tahun</small>
                </div>
              </div>

              {/* Breakdown bars */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700 }}>Komposisi Sumber Emisi:</div>
                {karbonCalc.breakdown.map((b) => {
                  const pct = karbonCalc.totalKg > 0 ? Math.round((b.kg / karbonCalc.totalKg) * 100) : 0;
                  return (
                    <div key={b.label} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span>{b.label}</span>
                        <strong style={{ fontFamily: 'monospace' }}>
                          {fmtNum(b.kg / 1000, 2)} ton ({pct}%)
                        </strong>
                      </div>
                      <div style={{ height: 6, borderRadius: 999, background: 'rgba(148,163,184,0.2)', overflow: 'hidden' }}>
                        <div style={{ width: `${Math.max(pct, b.kg > 0 ? 3 : 0)}%`, height: '100%', background: b.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
