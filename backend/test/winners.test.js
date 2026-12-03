const os = require('os');
const path = require('path');
const fs = require('fs');

process.env.ADMIN_EMAIL = 'admin@test';
process.env.ADMIN_PASSWORD_HASH = require('bcryptjs').hashSync('clave123', 4);
process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'media-test-'));
process.env.PUBLIC_API_URL = 'https://api.test';

const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const app = require('../src/app');
const { sequelize } = require('../src/db');

// Cabeceras mínimas reconocibles de cada formato (el contenido real no importa: se valida el tipo)
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(300, 2)]);
const TXT = Buffer.from('esto no es una foto ni un video, es solo texto plano');
let auth;

test.before(async () => {
  await sequelize.sync({ force: true });
  const login = await request(app).post('/api/admin/login').send({ email: 'admin@test', password: 'clave123' });
  auth = { Authorization: `Bearer ${login.body.token}` };
});
test.after(() => fs.rmSync(process.env.STORAGE_DIR, { recursive: true, force: true }));

test('subir fotos y videos exige ser administrador', async () => {
  assert.equal((await request(app).post('/api/admin/media').attach('file', JPG, 'a.jpg')).status, 401);
});

test('sube una foto y un video y los sirve públicamente (con Range para el video)', async () => {
  const foto = await request(app).post('/api/admin/media').set(auth).attach('file', JPG, 'foto.jpg');
  assert.equal(foto.status, 201);
  assert.equal(foto.body.kind, 'image');
  assert.match(foto.body.url, /^https:\/\/api\.test\/api\/media\/[a-f0-9]{32}\.jpg$/);
  const got = await request(app).get(new URL(foto.body.url).pathname);
  assert.equal(got.status, 200);
  assert.equal(got.headers['content-type'], 'image/jpeg');
  assert.equal(got.headers['cross-origin-resource-policy'], 'cross-origin');

  const vid = await request(app).post('/api/admin/media').set(auth).attach('file', MP4, 'video.mp4');
  assert.equal(vid.status, 201);
  assert.equal(vid.body.kind, 'video');
  const part = await request(app).get(new URL(vid.body.url).pathname).set('Range', 'bytes=0-99');
  assert.equal(part.status, 206);
  assert.equal(part.headers['content-type'], 'video/mp4');
});

test('rechaza archivos que no son foto ni video (aunque se llamen .jpg)', async () => {
  const bad = await request(app).post('/api/admin/media').set(auth).attach('file', TXT, 'falso.jpg');
  assert.equal(bad.status, 400);
  assert.equal((await request(app).post('/api/admin/media').set(auth)).status, 400);
});

test('el servidor no sirve archivos con nombres raros', async () => {
  assert.equal((await request(app).get('/api/media/../../etc/passwd')).status, 404);
  assert.equal((await request(app).get('/api/media/noexiste.jpg')).status, 404);
  assert.equal((await request(app).get(`/api/media/${'a'.repeat(32)}.jpg`)).status, 404);
});

test('ganadores: el admin los carga, edita y oculta; el público ve solo los publicados', async () => {
  assert.equal((await request(app).post('/api/admin/winners').send({ prize: 'x' })).status, 401);
  assert.equal((await request(app).post('/api/admin/winners').set(auth).send({ prize: '  ' })).status, 400);
  assert.equal((await request(app).post('/api/admin/winners').set(auth).send({ prize: 'Moto', imageUrl: 'javascript:alert(1)' })).status, 400);

  const a = await request(app).post('/api/admin/winners').set(auth)
    .send({ prize: 'Hilux 0km', title: 'Gran Sorteo', winnerName: 'Ana Pérez', winnerNumber: '100041', wonAt: '2026-11-01T12:00:00Z', imageUrl: 'https://api.test/api/media/x.jpg', videoUrl: 'https://youtu.be/abc' });
  assert.equal(a.status, 201);
  const b = await request(app).post('/api/admin/winners').set(auth).send({ prize: 'Moto KTM', wonAt: '2026-12-01T12:00:00Z', published: false });
  assert.equal(b.status, 201);

  let pub = await request(app).get('/api/winners');
  assert.equal(pub.status, 200);
  assert.deepEqual(pub.body.map((w) => w.prize), ['Hilux 0km']); // la KTM está oculta
  assert.equal(pub.body[0].winnerName, 'Ana Pérez');

  assert.equal((await request(app).patch(`/api/admin/winners/${b.body.id}`).set(auth).send({ published: true })).status, 200);
  pub = await request(app).get('/api/winners');
  assert.deepEqual(pub.body.map((w) => w.prize), ['Moto KTM', 'Hilux 0km']); // más reciente primero

  const upd = await request(app).patch(`/api/admin/winners/${a.body.id}`).set(auth).send({ winnerName: 'Ana P.' });
  assert.equal(upd.body.winnerName, 'Ana P.');
  assert.equal(upd.body.prize, 'Hilux 0km'); // lo que no se manda no se toca

  assert.equal((await request(app).delete(`/api/admin/winners/${a.body.id}`).set(auth)).status, 204);
  assert.equal((await request(app).delete(`/api/admin/winners/${a.body.id}`).set(auth)).status, 404);
});

test('el sorteo acepta un video del premio y lo publica', async () => {
  const r = await request(app).post('/api/admin/raffles').set(auth).send({ title: 'Moto', prize: 'KTM Duke' });
  const id = r.body.id;
  const up = await request(app).patch(`/api/admin/raffles/${id}`).set(auth).send({ videoUrl: 'https://api.test/api/media/v.mp4', status: 'active' });
  assert.equal(up.status, 200);
  const pub = await request(app).get(`/api/raffles/${id}`);
  assert.equal(pub.body.videoUrl, 'https://api.test/api/media/v.mp4');
  assert.equal((await request(app).patch(`/api/admin/raffles/${id}`).set(auth).send({ videoUrl: 'x'.repeat(501) })).status, 400);
});
