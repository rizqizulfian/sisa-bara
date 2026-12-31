# Sisa Bara

MVP game soulslike 3D di browser. Satu arena, satu boss (Penjaga Abu), fokusnya
di dodge roll yang enak dipakai. Semua karakter, suara, dan arena dibuat dari
kode, ga ada aset pihak ketiga selain Three.js (MIT). Dibangun dengan Vite dan TypeScript.

## Main

Online: https://rizqizulfian.github.io/sisa-bara/

Atau di laptop sendiri:

    npm install
    npm start

Buka http://127.0.0.1:5173. Halamannya ikut berubah begitu kode disimpan.

| Tombol | Aksi |
| --- | --- |
| WASD | gerak |
| Space / klik kanan | roll (tanpa arah = backstep) |
| J / klik kiri | serang (sampai 3 kali beruntun) |
| L | serangan berat |
| K (tahan) | tahan perisai; angkat pas sapuan mau kena = tangkis |
| Shift | lari |
| Q / Tab | lock-on |
| T | panel tuning roll |
| M | musik nyala/mati |
| Esc | jeda |
| R | ulang |

Gamepad juga bisa: B roll, RB/X serang, RT/Y berat, LB perisai/tangkis,
L3 lari, R3 lock-on.

## Apa yang bikin roll-nya enak

- Cepat di awal, pelan di akhir (`ease`).
- I-frame jelas, ditandai bayangan badan.
- Tombol yang kepencet kecepetan tetap diingat (input buffer).
- Recovery bisa dibatalkan ke roll atau serangan.
- Roll pas senjata mau kena = SEMPURNA: waktu melambat, stamina balik.
- Kena setelah roll = dikasih tahu "KECEPETAN" atau "TELAT".

Semua angkanya ada di `src/sim/tuning.ts`, dan bisa digeser langsung lewat
panel `T` selagi main. Di panel itu juga ada mode ringan kalau gamenya terasa berat.

## Serangan dan perisai

- Kombo tiga langkah. Arah gerak yang ditahan saat menyerang memilih tebasannya,
  dibanding arah hadap (saat lock-on: arah boss). Damage dan tempo tetap per langkah.

| Arah | Langkah 1 | Langkah 2 | Langkah 3 |
| --- | --- | --- | --- |
| diam | serong turun dari kanan | serong naik balik | putaran penuh ke kiri |
| kiri | datar ke kiri | serong turun dari kanan | putaran penuh ke kiri |
| kanan | datar ke kanan | serong turun dari kiri | putaran penuh ke kanan |
| maju | belah dari atas | naik tegak | tusukan |
| mundur | serong naik ke kiri | serong turun dari kiri | serong naik ke kiri |

- Serangan sesaat setelah roll atau backstep jadi tebasan naik yang menerjang.
- Serangan berat lambat, tapi cepat bikin boss goyah.
- Tangkisan cuma berlaku buat sapuan. Hantaman, lompatan, dan ledakan cuma bisa
  ditahan atau di-roll.
- Stamina habis saat lari: lepas Shift atau tunggu pulih sedikit.

## Struktur

- `src/sim/` aturan main dalam TypeScript, tanpa grafis, dites di GitHub Actions
- `src/render/` arena, karakter, efek. `post.ts` = jalur gambar (pantulan air, cahaya di kabut, motion blur, color grade), `light.ts` = bayangan lembut dan cahaya tembus kain, `particles.ts` = semua butiran
  (arenanya Balai Lonceng Tenggelam; tekstur dan langitnya dari noise di `surfaces.ts`)
- `src/music.ts` musik adaptif: tema judul, lagu boss, lapisan amarah
- `src/main.ts` loop, kamera, HUD

## Cek

Tiap push, GitHub Actions menjalankan cek tipe, `npm test`, dan build. Push ke
`main` yang lolos langsung tayang di situs online.

Tampilan (`src/render/`), suara, dan loop masih JavaScript, dipindah bertahap.
