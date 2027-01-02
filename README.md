# Sisa Bara

MVP game soulslike 3D di browser. Satu arena, satu boss (Penjaga Abu), fokusnya
di dodge roll yang enak dipakai. Ada juga duel dua pemain di satu layar. Semua karakter, suara, dan arena dibuat dari
kode, ga ada aset pihak ketiga selain Three.js (MIT). Dibangun dengan Vite dan TypeScript.

## Main

Online: https://rizqizulfian.github.io/sisa-bara/

Atau di laptop sendiri:

    npm install
    npm start

Buka http://127.0.0.1:5173. Halamannya ikut berubah begitu kode disimpan.

Tombol lawan boss:

| Tombol | Aksi |
| --- | --- |
| WASD | gerak |
| Space / klik kanan | roll (tanpa arah = backstep) |
| J / klik kiri | serang (sampai 3 kali beruntun) |
| L | serangan berat |
| K (tahan) | tahan perisai; angkat pas sapuan mau kena = tangkis |
| C / V / B | skill 1 / 2 / ultimate, khusus Raja Berkuda |
| Shift | lari |
| Q / Tab | lock-on |
| T | panel tuning roll |
| M | musik nyala/mati |
| Esc | jeda |
| R | ulang |

Gamepad juga bisa: B roll, RB/X serang, RT/Y berat, LB perisai/tangkis,
L3 lari, R3 lock-on.

## Duel 2 pemain

Pilih "Duel 2 pemain" di layar judul. Berdua di satu layar; selalu lock-on ke lawan.

| Aksi | Player 1 | Player 2 |
| --- | --- | --- |
| gerak | WASD | panah |
| roll | Space | I (atau numpad 0) |
| serang | F | K (atau numpad 1) |
| serangan berat | G | L (atau numpad 2) |
| perisai / tangkis | H | J (atau numpad 3) |
| lari | Shift kiri | Shift kanan |

Satu gamepad dipegang Player 2, dua gamepad satu-satu. Banyak keyboard cuma bisa
membaca beberapa tombol sekaligus, jadi gamepad lebih enak.

- Tebasan ringan bisa ditangkis, yang ditangkis terbuka sebentar. Serangan berat ga bisa.
- Kena beruntun bisa diputus dengan roll; setelah tiga kali, kebal sampai berdiri lagi.
- Nyawa dan angka khusus duel ada di `DUEL` di `src/sim/tuning.ts`.

### Raja Berkuda

Karakter kedua, dipilih di layar judul (lawan boss) atau sebelum duel. Lebih cepat dan jangkauannya lebih
jauh, tapi badannya lebih besar. Roll-nya jadi lompatan kuda.

| Skill | Player 1 dan lawan boss | Player 2 | Gamepad | Efek | Jeda |
| --- | --- | --- | --- | --- | --- |
| Tebasan Api | C | U | LT | semburan api di depan | 6 s |
| Duel Kehormatan | V | O | A | lawan dikurung di lingkaran api 7 detik | 16 s |
| Pasukan Tengkorak | B | P | Back | lingkaran, api, dan lima tengkorak sekaligus | 40 s |

Skill bisa di-roll atau ditahan perisai, ga bisa ditangkis. Tengkorak roboh
sekali tebas.

Lawan boss: Tebasan Api bikin dia cepat goyah. Selama terkurung di lingkaran api,
boss ga bisa menjauh dan keseimbangannya ga pulih. Pasukan tengkorak ikut
menggerogoti boss, tapi serangan boss menghancurkan yang kena. Angkanya ada di `RIDER` di `src/sim/tuning.ts`.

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

- `src/sim/` aturan main, tanpa grafis, dites di GitHub Actions
  (`fighter.ts` = gerak si Pengembara, `world.ts` = lawan boss, `duel.ts` = dua pemain, `skills.ts` = skill Raja Berkuda)
- `src/render/` arena, karakter, efek. `post.ts` = jalur gambar (pantulan air, cahaya di kabut, motion blur, color grade), `light.ts` = bayangan lembut dan cahaya tembus kain, `particles.ts` = semua butiran
  (arenanya Balai Lonceng Tenggelam; tekstur dan langitnya dari noise di `surfaces.ts`).
  Raja Berkuda: `rider-model.ts` = bentuk, `rider.ts` = pose dan gerak, `tube.ts` = badan lentur, `skills.ts` = efek skill, `fire.ts` = api berlapis, `skeletons.ts` = pasukan tengkorak
- `src/music.ts` musik adaptif: tema judul, lagu boss, lapisan amarah
- `src/main.ts` loop, kamera, HUD

## Cek

Tiap push, GitHub Actions menjalankan cek tipe, `npm test`, dan build. Push ke
`main` yang lolos langsung tayang di situs online.

Semua kode di `src/` TypeScript mode strict.
