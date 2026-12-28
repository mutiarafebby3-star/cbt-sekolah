# CBT UJIAN SEKOLAH
1. Pasang Node.js 22.13 atau lebih baru, lalu: `node server.js` (nama sekolah: variabel SEKOLAH).
2. Buka http://localhost:3000/pengawas. Login admin / admin123, segera ganti di menu Pengawas.
3. Urutan isi data: Kelas, Siswa, Mapel, Soal, Jadwal (termasuk token).
4. Siswa di Wi-Fi yang sama membuka http://IP-KOMPUTER:3000/murid
- Untuk internet, pasang di VPS dengan HTTPS (mis. Caddy) dan tambahkan flag Secure pada cookie.
- Cadangkan file cbt.db, cbt.db-wal, cbt.db-shm (salin saat server mati).
