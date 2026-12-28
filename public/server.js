// CBT UJIAN SEKOLAH - tanpa dependensi. Jalankan: node server.js (Node >= 22.13)
const http=require('http'),fs=require('fs'),crypto=require('crypto'),{DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync(__dirname+'/cbt.db'),SEKOLAH=process.env.SEKOLAH||'SMPIT Bina Adzkia';
db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS pengguna(id INTEGER PRIMARY KEY,username TEXT UNIQUE NOT NULL,pass TEXT,role TEXT,nama TEXT,sesi TEXT);
CREATE TABLE IF NOT EXISTS pengawas(user_id INTEGER PRIMARY KEY REFERENCES pengguna ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS kelas(id INTEGER PRIMARY KEY,nama TEXT,jurusan TEXT);
CREATE TABLE IF NOT EXISTS siswa(user_id INTEGER PRIMARY KEY REFERENCES pengguna ON DELETE CASCADE,kelas_id INTEGER REFERENCES kelas);
CREATE TABLE IF NOT EXISTS mapel(id INTEGER PRIMARY KEY,nama TEXT);
CREATE TABLE IF NOT EXISTS jadwal(id INTEGER PRIMARY KEY,mapel_id INTEGER REFERENCES mapel,kelas_id INTEGER REFERENCES kelas,mulai INTEGER,selesai INTEGER,durasi INTEGER,jumlah INTEGER,tampil INTEGER,petunjuk TEXT);
CREATE TABLE IF NOT EXISTS token(jadwal_id INTEGER PRIMARY KEY REFERENCES jadwal ON DELETE CASCADE,kode TEXT);
CREATE TABLE IF NOT EXISTS soal(id INTEGER PRIMARY KEY,mapel_id INTEGER REFERENCES mapel,jenis TEXT,teks TEXT,gambar TEXT,bobot REAL);
CREATE TABLE IF NOT EXISTS pilihan(soal_id INTEGER REFERENCES soal ON DELETE CASCADE,label TEXT,teks TEXT,benar INTEGER,PRIMARY KEY(soal_id,label));
CREATE TABLE IF NOT EXISTS hasil(id INTEGER PRIMARY KEY,jadwal_id INTEGER REFERENCES jadwal,user_id INTEGER REFERENCES pengguna,mulai INTEGER,batas INTEGER,selesai INTEGER,nilai REAL,urutan TEXT,UNIQUE(jadwal_id,user_id));
CREATE TABLE IF NOT EXISTS jawaban(hasil_id INTEGER REFERENCES hasil ON DELETE CASCADE,soal_id INTEGER REFERENCES soal,isi TEXT,ragu INTEGER,skor REAL,PRIMARY KEY(hasil_id,soal_id));
CREATE TABLE IF NOT EXISTS aktivitas(id INTEGER PRIMARY KEY,user_id INTEGER,ket TEXT,waktu INTEGER);`);
try{db.exec('ALTER TABLE hasil ADD COLUMN kunci INTEGER DEFAULT 0')}catch(e){}
try{db.exec('ALTER TABLE siswa ADD COLUMN sandi TEXT')}catch(e){}
const q=(s,...a)=>db.prepare(s).all(...a),g=(s,...a)=>db.prepare(s).get(...a),r=(s,...a)=>db.prepare(s).run(...a);
const hash=(p,s=crypto.randomBytes(16).toString('hex'))=>s+':'+crypto.scryptSync(p,s,32).toString('hex');
const cek=(p,h)=>crypto.timingSafeEqual(Buffer.from(hash(p,h.split(':')[0])),Buffer.from(h));
const fail=(m,c=400)=>{throw Object.assign(new Error(m),{c})};
const log=(u,k)=>r('INSERT INTO aktivitas(user_id,ket,waktu)VALUES(?,?,?)',u,k,Date.now());
function akun(b,role){const nama=String(b.nama||'').trim(),un=String(b.username||'').trim();if(!nama||!un)fail('Nama dan username wajib');
 if((!b.id||b.password)&&String(b.password||'').length<6)fail('Password minimal 6 karakter');
 let id=+b.id;if(id){if(!g('SELECT 1 FROM pengguna WHERE id=? AND role=?',id,role))fail('Akun tidak ditemukan');r('UPDATE pengguna SET nama=?,username=? WHERE id=?',nama,un,id);if(b.password)r('UPDATE pengguna SET pass=?,sesi=NULL WHERE id=?',hash(b.password),id)}
 else{id=Number(r('INSERT INTO pengguna(username,pass,role,nama)VALUES(?,?,?,?)',un,hash(b.password),role,nama).lastInsertRowid);if(role==='pengawas')r('INSERT INTO pengawas VALUES(?)',id)}return id}
if(!g('SELECT 1 FROM pengawas'))akun({nama:'Administrator',username:'admin',password:'admin123'},'pengawas');
function upsert(t,cols,b){for(const c of['jurusan','petunjuk'])b[c]=String(b[c]??'').trim()||'-';const v=cols.map(c=>b[c]??null);if(v.some(x=>x===''||x===null))fail('Lengkapi semua isian');
 if(+b.id){r(`UPDATE ${t} SET ${cols.map(c=>c+'=?')} WHERE id=?`,...v,+b.id);return +b.id}
 return Number(r(`INSERT INTO ${t}(${cols})VALUES(${cols.map(()=>'?')})`,...v).lastInsertRowid)}
const E={
 kelas:{list:()=>q('SELECT * FROM kelas'),save:b=>upsert('kelas',['nama','jurusan'],b),del:'DELETE FROM kelas WHERE id=?'},
 mapel:{list:()=>q('SELECT * FROM mapel'),save:b=>upsert('mapel',['nama'],b),del:'DELETE FROM mapel WHERE id=?'},
 siswa:{list:()=>q('SELECT p.id,nama,username,sandi password,kelas_id FROM pengguna p JOIN siswa ON user_id=p.id ORDER BY nama'),del:"DELETE FROM pengguna WHERE id=? AND role='siswa'",
  save:b=>{if(!g('SELECT 1 FROM kelas WHERE id=?',+b.kelas_id))fail('Pilih kelas');const id=akun(b,'siswa');r('INSERT INTO siswa(user_id,kelas_id,sandi)VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET kelas_id=excluded.kelas_id,sandi=coalesce(excluded.sandi,sandi)',id,+b.kelas_id,b.password||null)}},
 pengawas:{list:()=>q("SELECT id,nama,username FROM pengguna WHERE role='pengawas'"),save:b=>akun(b,'pengawas'),del:"DELETE FROM pengguna WHERE id=? AND role='pengawas' AND (SELECT count(*) FROM pengawas)>1"},
 jadwal:{list:()=>q('SELECT j.*,kode FROM jadwal j JOIN token ON jadwal_id=j.id'),del:'DELETE FROM jadwal WHERE id=?',
  save:b=>{if(!b.kode)fail('Token wajib');const id=upsert('jadwal',['mapel_id','kelas_id','mulai','selesai','durasi','jumlah','tampil','petunjuk'],b);r('INSERT OR REPLACE INTO token VALUES(?,?)',id,String(b.kode).toUpperCase())}},
 soal:{list:()=>q('SELECT * FROM soal').map(s=>{for(const p of q('SELECT * FROM pilihan WHERE soal_id=?',s.id)){s[p.label]=p.teks;if(p.benar)s.kunci=p.label}return s}),del:'DELETE FROM soal WHERE id=?',
  save:b=>{if(+b.id&&g('SELECT 1 FROM jawaban WHERE soal_id=?',+b.id))fail('Soal sudah dijawab, tidak bisa diubah');
   if(b.gambar&&!/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(b.gambar))fail('Gambar tidak valid');b.gambar=b.gambar||'-';
   if(b.jenis==='pg'&&!b[b.kunci])fail('Isi pilihan yang menjadi kunci');const id=upsert('soal',['mapel_id','jenis','teks','gambar','bobot'],b);r('DELETE FROM pilihan WHERE soal_id=?',id);
   if(b.jenis==='pg')for(const l of 'ABCDE')if(b[l])r('INSERT INTO pilihan VALUES(?,?,?,?)',id,l,b[l],+(l===b.kunci))}}};
function hitung(h){const ids=JSON.parse(h.urutan);let dapat=0,total=0;for(const id of ids){const s=g('SELECT * FROM soal WHERE id=?',id),j=g('SELECT * FROM jawaban WHERE hasil_id=? AND soal_id=?',h.id,id);total+=s.bobot;if(!j)continue;
 if(s.jenis==='pg'){if(g('SELECT 1 FROM pilihan WHERE soal_id=? AND label=? AND benar=1',id,j.isi))dapat+=s.bobot}else dapat+=Math.min(j.skor||0,s.bobot)}return Math.round(dapat/total*10000)/100}
function akhiri(h,ket){r('UPDATE hasil SET selesai=?,nilai=? WHERE id=? AND selesai IS NULL',Math.min(Date.now(),h.batas),hitung(h),h.id);log(h.user_id,ket)}
const sapu=()=>q('SELECT * FROM hasil WHERE selesai IS NULL AND batas<?',Date.now()-15000).forEach(h=>akhiri(h,'Waktu habis, otomatis dikumpulkan'));setInterval(sapu,5000);
function rekap(){sapu();return q(`SELECT h.id,j.id jadwal,s.user_id,p.nama,p.username,k.nama kelas,m.nama mapel,h.mulai,h.selesai,h.nilai,CASE WHEN h.id IS NULL THEN 'Belum mulai' WHEN h.selesai IS NULL AND h.kunci=1 THEN 'Terkunci' WHEN h.selesai IS NULL THEN 'Sedang ujian' ELSE 'Selesai' END status
 FROM jadwal j JOIN siswa s ON s.kelas_id=j.kelas_id JOIN pengguna p ON p.id=s.user_id JOIN kelas k ON k.id=j.kelas_id JOIN mapel m ON m.id=j.mapel_id LEFT JOIN hasil h ON h.jadwal_id=j.id AND h.user_id=s.user_id ORDER BY j.mulai DESC,p.nama`)}
const gagal={};
function api(m,path,b,u,res){
 if(path==='/api/login'){const k=String(b.username).trim().toLowerCase(),f=gagal[k]||{n:0,t:0};if(f.n>=5&&Date.now()-f.t<60000)fail('Terlalu banyak percobaan, tunggu 1 menit',429);
  const p=g('SELECT * FROM pengguna WHERE username=? COLLATE NOCASE AND role=?',k,String(b.role));if(!p||!cek(String(b.password),p.pass)){gagal[k]={n:f.n+1,t:Date.now()};fail('Username atau password salah',401)}delete gagal[k];
  if(p.sesi&&g('SELECT 1 FROM hasil WHERE user_id=? AND selesai IS NULL',p.id)){log(p.id,'Login ganda ditolak');fail('Akun sedang dipakai ujian. Minta pengawas menekan Reset login.',403)}
  const t=crypto.randomBytes(24).toString('hex');r('UPDATE pengguna SET sesi=? WHERE id=?',t,p.id);log(p.id,'Login');res.setHeader('Set-Cookie',`sesi_${p.role}=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`);return{role:p.role}}
 if(path==='/api/info')return{sekolah:SEKOLAH,user:u&&{nama:u.nama,username:u.username,role:u.role,kelas:g('SELECT nama,jurusan FROM kelas JOIN siswa ON kelas_id=kelas.id WHERE user_id=?',u.id)},now:Date.now()};
 if(!u)fail('Silakan login',401);
 if(path==='/api/logout'){r('UPDATE pengguna SET sesi=NULL WHERE id=?',u.id);return{}}
 const [,,area,a,id]=path.split('/');
 if(area==='admin'){if(u.role!=='pengawas')fail('Ditolak',403);
  if(a==='rekap')return rekap();
  if(a==='log')return q('SELECT a.waktu,p.nama,a.ket FROM aktivitas a JOIN pengguna p ON p.id=user_id ORDER BY a.id DESC LIMIT 200');
  if(a==='reset'){r('UPDATE pengguna SET sesi=NULL WHERE id=?',+b.user_id);log(+b.user_id,'Login direset pengawas');return{}}
  if(a==='normal'){const h=g('SELECT * FROM hasil WHERE id=?',+b.hasil)||fail('Tidak ada');r('UPDATE hasil SET kunci=0 WHERE id=?',h.id);log(h.user_id,'Akun dinormalkan pengawas');return{}}
  if(a==='impor'){const kl=+b.kelas_id;if(!g('SELECT 1 FROM kelas WHERE id=?',kl))fail('Pilih kelas');
   const nama=String(b.daftar||'').split('\n').map(x=>x.split('\t').map(c=>c.trim()).find(c=>c&&!/^\d+[.)]?$/.test(c))).filter(Boolean);if(!nama.length||nama.length>200)fail('Isi 1 sampai 200 nama');
   const abc='abcdefghjkmnpqrstuvwxyz23456789';db.exec('BEGIN');try{const out=nama.map(n=>{const d=n.toLowerCase().replace(/[^a-z ]/g,'').trim().split(' ')[0]||'siswa';let un;do un=d+crypto.randomInt(100,1000);while(g('SELECT 1 FROM pengguna WHERE username=?',un));
    const pw=Array.from({length:6},()=>abc[crypto.randomInt(abc.length)]).join('');r('INSERT INTO siswa(user_id,kelas_id,sandi)VALUES(?,?,?)',akun({nama:n,username:un,password:pw},'siswa'),kl,pw);return{nama:n,username:un,password:pw}});db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}
  if(a==='esai'){if(m==='POST'){const h=g('SELECT * FROM hasil WHERE id=? AND selesai IS NOT NULL',+b.hasil);if(!h)fail('Ujian belum selesai');r('UPDATE jawaban SET skor=max(0,?) WHERE hasil_id=? AND soal_id=?',+b.skor||0,h.id,+b.soal);r('UPDATE hasil SET nilai=? WHERE id=?',hitung(h),h.id);return{}}
   return q("SELECT soal_id soal,teks,isi,skor,bobot FROM jawaban JOIN soal s ON s.id=soal_id WHERE hasil_id=? AND jenis='esai'",+id)}
  const e=Object.hasOwn(E,a)?E[a]:fail('Tidak ada',404);if(m==='GET')return e.list();
  if(m==='DELETE'){if(!r(e.del,+id).changes)fail('Tidak bisa dihapus');return{}}e.save(b);return{}}
 if(u.role!=='siswa')fail('Ditolak',403);sapu();
 const kelas=g('SELECT kelas_id k FROM siswa WHERE user_id=?',u.id).k;
 if(a==='jadwal')return q('SELECT j.id,m.nama mapel,j.mulai,j.selesai,durasi,petunjuk,h.selesai dikumpul,h.id hasil,CASE WHEN tampil=1 AND h.selesai IS NOT NULL THEN nilai END nilai FROM jadwal j JOIN mapel m ON m.id=mapel_id LEFT JOIN hasil h ON h.jadwal_id=j.id AND h.user_id=? WHERE j.kelas_id=?',u.id,kelas);
 if(a==='token'){const k=String(b.token||'').trim().toUpperCase(),l=q('SELECT j.*,h.selesai dikumpul FROM jadwal j JOIN token t ON t.jadwal_id=j.id LEFT JOIN hasil h ON h.jadwal_id=j.id AND h.user_id=? WHERE kelas_id=? AND upper(trim(kode))=?',u.id,kelas,k),n=Date.now();
  if(!l.length)fail('Token tidak cocok dengan jadwal kelas Anda');const j=l.find(x=>!x.dikumpul&&n>=x.mulai&&n<=x.selesai);if(j)return{id:j.id};
  fail(l[0].dikumpul?'Ujian ini sudah Anda kumpulkan':n<l[0].mulai?'Jadwal ujian belum dibuka':'Jadwal ujian sudah berakhir')}
 if(a==='mulai'){const j=g('SELECT j.*,kode FROM jadwal j JOIN token ON jadwal_id=j.id WHERE j.id=? AND kelas_id=?',+b.id,kelas),n=Date.now();if(!j||n<j.mulai||n>j.selesai)fail('Jadwal belum aktif atau sudah berakhir');
  let h=g('SELECT * FROM hasil WHERE jadwal_id=? AND user_id=?',j.id,u.id);if(h?.selesai)fail('Ujian sudah dikumpulkan');
  const lama=!!h;
  if(!h){if(String(b.token).trim().toUpperCase()!==j.kode)fail('Token salah');const ids=q('SELECT id FROM soal WHERE mapel_id=? ORDER BY random() LIMIT ?',j.mapel_id,j.jumlah).map(x=>x.id);if(!ids.length)fail('Soal untuk mata pelajaran ini belum dibuat');
   if(!b.lanjut)return{siap:true,mapel:g('SELECT nama FROM mapel WHERE id=?',j.mapel_id).nama,durasi:j.durasi,petunjuk:j.petunjuk};
   r('INSERT INTO hasil(jadwal_id,user_id,mulai,batas,urutan)VALUES(?,?,?,?,?)',j.id,u.id,n,Math.min(n+j.durasi*60000,j.selesai),JSON.stringify(ids));log(u.id,'Mulai ujian');h=g('SELECT * FROM hasil WHERE jadwal_id=? AND user_id=?',j.id,u.id)}
  if(lama&&!h.kunci){r('UPDATE hasil SET kunci=1 WHERE id=?',h.id);h.kunci=1;log(u.id,'Membuka ulang ujian, akun dikunci')}
  return{mapel:g('SELECT nama FROM mapel WHERE id=?',j.mapel_id).nama,kunci:h.kunci,id:h.id,sisa:h.batas-n,soal:JSON.parse(h.urutan).map(i=>({...g('SELECT id,jenis,teks,gambar FROM soal WHERE id=?',i),pilihan:q('SELECT label,teks FROM pilihan WHERE soal_id=? ORDER BY label',i),...g('SELECT isi,ragu FROM jawaban WHERE hasil_id=? AND soal_id=?',h.id,i)}))}}
 const h=g('SELECT * FROM hasil WHERE id=? AND user_id=?',+b.hasil,u.id);if(!h)fail('Tidak ada',404);
 if(a==='catat'){log(u.id,String(b.ket).slice(0,80));return{}}
 if(h.selesai)return{selesai:true};
 if(a==='langgar'){if(!h.kunci){r('UPDATE hasil SET kunci=1 WHERE id=?',h.id);log(u.id,'PELANGGARAN: keluar dari halaman ujian')}return{kunci:1}}
 if(a==='status')return{kunci:h.kunci};
 for(const [s,v] of Object.entries(b.jawab||{}))if(JSON.parse(h.urutan).includes(+s))r('INSERT INTO jawaban(hasil_id,soal_id,isi,ragu)VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET isi=excluded.isi,ragu=excluded.ragu',h.id,+s,String(v.isi||'').slice(0,20000),+!!v.ragu);
 if(a==='kumpul'){if(h.kunci&&Date.now()<h.batas-2000)fail('Akun terkunci');akhiri(h,'Ujian dikumpulkan');return{selesai:true}}return{}}
http.createServer((req,res)=>{const path=req.url.split('?')[0],send=(c,o)=>{res.writeHead(c,{'Content-Type':'application/json'});res.end(JSON.stringify(o))};
 if(path==='/logo.jpg'){res.writeHead(200,{'Content-Type':'image/jpeg'});return res.end(fs.readFileSync(__dirname+'/public/logo.jpg'))}
 if(!path.startsWith('/api/')){const f=path==='/app.js'?'app.js':['/','/pengawas','/murid'].includes(path)?'index.html':null;if(!f){res.writeHead(404);return res.end('Tidak ditemukan')}
  res.writeHead(200,{'Content-Type':(f==='app.js'?'text/javascript':'text/html')+';charset=utf-8'});return res.end(fs.readFileSync(__dirname+'/public/'+f))}
 let d='';req.on('data',c=>{d+=c;if(d.length>3e6)req.destroy()});req.on('end',()=>{try{
  if(req.method!=='GET'&&!String(req.headers['content-type']).startsWith('application/json'))fail('Permintaan ditolak',415);
  const rl=['siswa','pengawas'].includes(req.headers['x-role'])?req.headers['x-role']:'(?:siswa|pengawas)',t=new RegExp('sesi_'+rl+'=([a-f0-9]+)').exec(req.headers.cookie||''),u=t&&g('SELECT * FROM pengguna WHERE sesi=?',t[1]);send(200,api(req.method,path,d?JSON.parse(d):{},u,res))}
 catch(e){send(e.c||400,{error:/UNIQUE/.test(e.message)?'Username sudah dipakai':/FOREIGN/.test(e.message)?'Data masih dipakai, tidak bisa dihapus/diubah':e.message})}})
}).on('error',e=>{console.error(e.code==='EADDRINUSE'?'GAGAL: server CBT lama masih berjalan. Tutup jendelanya dulu.':e.message);process.exit(1)}).listen(process.env.PORT||3000,()=>console.log('CBT berjalan di http://localhost:'+(process.env.PORT||3000)));
