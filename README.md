# Enes-Robotics 3D — Hassas Step & Servo Motor Kontrol Laboratuvarı

<div align="center">

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-r187-111111?logo=threedotjs&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Arduino](https://img.shields.io/badge/Arduino-Mega_2560-00979D?logo=arduino&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-2ea44f)
![Durum-Tamamlandı](https://img.shields.io/badge/Durum-Tamamland%C4%B1-2ea44f)

**Tarayıcıda çalışan, gerçek zamanlı 3D CNC ve robotik kol elektronik laboratuvarı**

[Depo](https://github.com/EnesBinMalik/enes-robotics-3d) • [Sorun Bildir](https://github.com/EnesBinMalik/enes-robotics-3d/issues) • [Lisans](#lisans)

</div>

Arduino Mega 2560 + CNC Shield v3 + üç adet A4988 step sürücü + NEMA 17 motorlar + MG996R servo tutucudan oluşan bir masaüstü robotik hücresini, tarayıcı içinde fizik tabanlı olarak simüle eden eğitim ve mühendislik laboratuvarı. Sahnedeki her bileşen Three.js ile prosedürel olarak modellenmiştir; sürücü akım limiti, mikro-adım çözünürlüğü, trapez hız profili, limit anahtarı homing dizisi, E-Stop kesmesi ve ACS712 akım ölçümü gerçek formüllerle hesaplanır.

## İçindekiler

- [Ekran Görüntüleri](#ekran-görüntüleri)
- [Öne Çıkan Özellikler](#öne-çıkan-özellikler)
- [Simülasyon Fiziği](#simülasyon-fiziği)
- [Donanım ve Pinout](#donanım-ve-pinout)
- [Mimari](#mimari)
- [Kurulum](#kurulum)
- [Kullanım](#kullanım)
- [Teknoloji Yığını](#teknoloji-yığını)
- [Lisans](#lisans)

## Ekran Görüntüleri

<p align="center">
  <img src="docs/ekran-1-laboratuvar-genel-bakis.png" alt="Enes-Robotics 3D laboratuvar genel bakış" width="900">
</p>

<p align="center"><em>Genel bakış: ESD tezgâh, 2 eksenli robotik kol, Arduino Mega + CNC Shield v3 üzerindeki A4988 sürücüler, 24 V PSU, çift kanallı osiloskop ve canlı OLED telemetri.</em></p>

<p align="center">
  <img src="docs/ekran-2-teknik-sema-raporu.png" alt="Teknik şema ve elektronik düğüm raporu" width="900">
</p>

<p align="center"><em>Teknik şema raporu: güç regülasyonu, A4988 <code>I_max = Vref / (8 × R_sense)</code> hesabı, eksen ayarları ve indirilebilir <code>.ino</code> / <code>.cpp</code> çıktıları.</em></p>

## Öne Çıkan Özellikler

### 3D laboratuvar sahnesi
- Prosedürel PBR malzemeler: ESD anti-statik mat, CNC Shield silkscreen dokusu, Arduino Mega kartı, PSU etiketi, alüminyum soğutucular, pirinç trimpotlar.
- 2 eksenli eklemli robotik kol: gövde (X) dönüşü, omuz (Y) açısı, dirsek ve MG996R servo kıskaç parmakları.
- Hedef kalibrasyon küpü, "Küp Taşı" otomatik taşıma dizisi ve kıskaç durum takibi.
- X-Ray tel demeti modu: STEP/DIR, servo PWM, 24 V güç ve I²C hatlarında animasyonlu sinyal/darbe akışı.
- Beş hazır kamera açısı: Genel Bakış, Robotik Kol, A4988 & PCB, Osiloskop & PSU, E-Stop & OLED.
- Raycast ile bileşen seçimi: tıklanan donanımın pin görevi ve datasheet notu açılır.

### Elektronik ve sürücü analizi
- Üç bağımsız A4988 sürücü (X, Y, Z yedek) için Vref, `R_sense = 0.10 Ω` ve hesaplanan `I_max` takibi.
- A4988 mikro-adım truth table: 1/1, 1/2, 1/4, 1/8, 1/16 (200–3200 adım/tur, 1.8°–0.1125°/adım).
- 100 µF 50 V VMOT-GND decoupling kondansatörünün bağlı/çıkarılabilir modellenmesi ve aşırı gerilim hatası.
- Termal model: sürücü sıcaklığı, 1.65 A üzeri aşırı ısınma uyarısı ve termal shutdown.
- Adım kaçırma (missed steps) sayacı; düşük Vref'te tork kaybı davranışı.
- ACS712 5 A Hall etkili akım sensörü: 2.5 V sıfır noktası, 185 mV/A, ADC ve gerilim telemetrisi.

### Hareket kontrolü
- Trapez hız profili (varsayılan 95 °/s tepe hız, 240 °/s² ivme) ve gerçek zamanlı adım frekansı.
- G-Code yorumlayıcı: `G0`, `G1`, `G28`, `M114`, `M17`, `M18/M84`, `M999`; X/Y/Z/F parametreleri.
- `G28` homing durum makinesi: X-Min (D10) → geri çekilme → Y-Min (D11) → park (X90°, Y45°).
- 2-DOF ters kinematik çözücü: `L1 = 145 mm`, `L2 = 135 mm`; uzanım, yükseklik ve azimut girdisinden eklem açıları.
- Üç kontrol modu: G-Code kuyruğu, analog joystick (A1/A2 + D13 buton) ve A0 potansiyometre hız ölçekleme.
- Donanım E-Stop (D12): sürücüleri `ENABLE = HIGH` ile devre dışı bırakır, tüm hareketi keser.

### Ölçüm, kod ve raporlama
- Çift kanallı dijital osiloskop: X/Y STEP ve DIR/servo PWM kanalları, frekans ve duty ölçümü.
- 0.96" SSD1306 I²C OLED (128×64): eksen açıları, Vref, akım ve durum etiketlerinin canlı canvas dokusu.
- Arduino C++ stüdyosu: pin tanımlı `enes_robotik_kol.ino`, tarayıcı içi derleme/doğrulama simülasyonu ve hata raporu.
- `StepperSolver.cpp` (C++23) referans çözücü: sürücü akım limiti, adım açısı ve trapez hareket düğümü.
- Tek tuşla teknik şema raporu üretimi ve `.txt` olarak indirme.
- Pinout & datasheet sekmesi: Arduino Mega 2560 pin eşlemesi ve bileşen görev notları.

## Simülasyon Fiziği

| Büyüklük | Bağıntı / Değer |
|---|---|
| A4988 akım limiti | `I_max = Vref / (8 × R_sense)`, `R_sense = 0.10 Ω` → `Vref 0.80 V ⇒ 1.00 A` |
| Vref aralığı | `0.15 V – 1.75 V` (trimpot ile ayarlanabilir) |
| Tam adım açısı | `1.8°` (NEMA 17, 200 adım/tur) |
| Mikro-adım açısı | `1.8° / µstep` → 1/16'da `0.1125°`, 3200 adım/tur |
| Adım frekansı | `f_step = v(°/s) × (200 × µstep) / 360` |
| Hareket profili | Trapez: ivmeli rampa → sabit hız → yavaşlama |
| Servo PWM | 50 Hz, `500 – 2500 µs` → `0° – 180°` |
| ACS712 | `V_out = 2.5 V + 0.185 V/A × I`, ADC 10-bit |
| Ters kinematik | Kosinüs teoremi ile omuz açısı; `L1 = 145 mm`, `L2 = 135 mm` |
| Termal uyarı | Sürücü sıcaklığı ve `I_max > 1.65 A` eşikleri |

## Donanım ve Pinout

| Arduino Mega pini | Bağlı bileşen | Görev |
|---|---|---|
| D2 / D5 / D8 | A4988 X (NEMA 17 gövde) | STEP / DIR / ENABLE (aktif LOW) |
| D3 / D6 / D8 | A4988 Y (NEMA 17 alt kol) | STEP / DIR / ENABLE |
| D9 (PWM 50 Hz) | MG996R metal dişli servo | 500–2500 µs, harici LM2596 5 V 3 A |
| D10 / D11 | X-Min / Y-Min limit anahtarları | `INPUT_PULLUP`, sınırda LOW |
| D12 | E-Stop mantar buton | Donanım kesmesi → `ENABLE = HIGH` |
| D20 / D21 (I²C) | SSD1306 OLED (0x3C) | 128×64 canlı telemetri |
| A0 / A1 / A2 / D13 | Potansiyometre + joystick | Hız ölçekleme, manuel eksen, kıskaç butonu |
| A3 | ACS712 5 A | 185 mV/A akım ölçümü |

Güç hattı: 24 V / 10 A endüstriyel PSU → CNC Shield VMOT (8–35 V), 100 µF 50 V decoupling; servo için ayrı LM2596 5 V 3 A besleme (Arduino 5 V pini riskli seçenek olarak modellenmiştir).

## Mimari

```
src/
├─ App.tsx                     # Laboratuvar kabuğu, sekmeler, HUD ve kontroller
├─ simulation/
│  ├─ circuitPhysics.ts        # Sürücü/eksen durumu, trapez hareket, homing, G-Code, IK
│  ├─ arduinoCode.ts           # .ino şablonu, C++23 StepperSolver, rapor üretici
│  └─ arduinoInterpreter.ts    # Tarayıcı içi Arduino derleme/doğrulama simülasyonu
├─ three/
│  ├─ robotics3DScene.ts       # Sahne, robotik kol, PCB, X-Ray tel demeti, raycast
│  └─ proceduralTextures.ts    # ESD mat, PCB silkscreen, OLED ve osiloskop canvas dokuları
└─ components/
   ├─ ArduinoIdePanel.tsx      # Kod editörü, seri monitör, derleme çıktısı
   └─ OscilloscopeCanvas.tsx   # STEP/DIR ve servo PWM osiloskop çizimi
```

## Kurulum

Gereksinim: Node.js 20+ ve npm.

```bash
npm install --legacy-peer-deps
npm run dev
```

Uygulama `http://localhost:3000` adresinde açılır. Üretim derlemesi:

```bash
npm run build
npm run preview
```

Tip kontrolü:

```bash
npm run lint
```

> Harici bir API anahtarı gerekmez. `.env.example` yalnızca AI Studio şablonundan kalan isteğe bağlı alanları içerir; simülasyon tamamen istemci tarafında çalışır.

## Kullanım

1. **Kontrol & Kinematik** — X/Y açı kaydırıcıları, servo, ters kinematik ve joystick/potansiyometre modları.
2. **A4988 Vref & Güç** — Vref trimpotları, mikro-adım, kondansatör ve ENABLE durumu, PSU gerilimi.
3. **Dijital Osiloskop** — X/Y STEP ve DIR/servo PWM dalga şekilleri, frekans ve duty.
4. **Arduino C++ & Seri** — `.ino` düzenleme, derleme simülasyonu, seri komut satırı.
5. **Pinout & Datasheet** — pin eşlemesi ve bileşen notları.
6. **X-Ray Akım** — kablo demetlerinde sinyal ve güç akışını görselleştirir.
7. **Teknik Rapor** — anlık durumdan şema raporu üretir, `.txt` indirir.

Kısayollar: `H` kontrol panelini açar/kapatır.

## Teknoloji Yığını

| Katman | Teknoloji |
|---|---|
| Arayüz | React 19, TypeScript, Tailwind CSS 4, lucide-react, motion |
| 3D | Three.js r187 (WebGL2, PBR, PMREM, OrbitControls) |
| Derleme | Vite 8, @vitejs/plugin-react |
| Simülasyon | Saf TypeScript fizik motoru (sıfır bağımlılık) |
| Donanım hedefi | Arduino Mega 2560 Rev3, CNC Shield v3, 3× A4988, NEMA 17, MG996R |

## Lisans

Bu proje **MIT Lisansı** ile sunulur. Ayrıntılar için [`LICENSE`](LICENSE) dosyasına bakın.

## Sahiplik ve Haklar

Telif Hakkı (c) 2026 Enes Öztürk. Tüm hakları saklıdır.
Bu depodaki tasarım, 3D sahne, simülasyon kodu ve dokümantasyon Enes Öztürk'e aittir.

---

Hazırlayan: **Enes Öztürk**
