// Iqtidor Olimpiadasi — umumiy mantiq (lokal server va Vercel uchun)
const fs = require('fs');
const path = require('path');

const LIMIT = 30;
const GRADES = [2, 3, 4, 5, 6, 7, 8, 9];
const SUBJECTS = { math: 'Matematika', english: 'Ingliz tili', mental: 'Mental arifmetika' };

/* ---------- Saqlash ---------- */
// Vercel'da: Upstash Redis (KV_REST_API_* yoki UPSTASH_REDIS_REST_* o'zgaruvchilari)
// Lokal: data/registrations.json
const R_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const R_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

// Oddiy Redis ulanishi (REDIS_URL / KV_URL — masalan Vercel'dagi "Redis" bazasi)
const TCP_URL = process.env.REDIS_URL || process.env.KV_URL;
let tcpClient;
async function tcp() {
  if (!tcpClient) {
    const { createClient } = require('redis');
    const c = createClient({
      url: TCP_URL,
      socket: { connectTimeout: 5000, reconnectStrategy: n => (n >= 2 ? false : 300) },
    });
    let logged = false;
    c.on('error', e => { if (!logged) { logged = true; console.error('Redis:', e.message); } });
    c.connectPromise = c.connect();
    tcpClient = c;
  }
  try {
    await tcpClient.connectPromise;
    return tcpClient;
  } catch (e) {
    tcpClient = null; // keyingi so'rovda qaytadan urinadi
    throw new Error('Redis bazasiga ulanib bo\'lmadi: ' + e.message);
  }
}

async function redis(...cmd) {
  if (!(R_URL && R_TOKEN)) {
    const c = await tcp();
    return c.sendCommand(cmd.map(String));
  }
  const res = await fetch(R_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${R_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await res.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

const redisStore = {
  async counts() {
    const vals = await redis('MGET', ...GRADES.map(g => `count:${g}`));
    const c = {};
    GRADES.forEach((g, i) => (c[g] = Number(vals[i] || 0)));
    return c;
  },
  async addUnique(key) { return (await redis('SADD', 'dups', key)) === 1; },
  async removeUnique(key) { await redis('SREM', 'dups', key); },
  async take(slot) { return Number(await redis('INCR', `count:${slot}`)); },
  async release(slot) { await redis('DECR', `count:${slot}`); },
  async save(r) { await redis('RPUSH', 'registrations', JSON.stringify(r)); },
};

const DATA_FILE = path.join(__dirname, '..', 'data', 'registrations.json');
const load = () => { try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { return []; } };
const fileStore = {
  pending: [],
  async counts() {
    const list = load(), c = {};
    for (const g of GRADES) c[g] = list.filter(r => r.grade === g).length;
    return c;
  },
  async addUnique(key) { return !load().some(r => r.key === key); },
  async removeUnique() {},
  async take(slot) {
    const list = load();
    return 1 + list.filter(r => (slot === 'mental' ? r.subject === 'mental' : r.grade === slot)).length;
  },
  async release() {},
  async save(r) {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const list = load(); list.push(r);
    fs.writeFileSync(DATA_FILE, JSON.stringify(list, null, 2));
  },
};

const DB = R_URL && R_TOKEN ? 'upstash' : TCP_URL ? 'redis' : 'file';
const store = DB === 'file' ? fileStore : redisStore;

// Lokal faylda poyga holatini oldini olish uchun ketma-ket bajarish
let queue = Promise.resolve();
const serial = fn => (queue = queue.then(fn, fn));

/* ---------- Telegram ---------- */
const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

async function sendTelegram(r, place) {
  const { BOT_TOKEN, CHAT_ID } = process.env;
  if (!BOT_TOKEN || !CHAT_ID) return { ok: false, description: "BOT_TOKEN yoki CHAT_ID yo'q" };
  const who = r.subject === 'mental' ? `${r.age} yosh (№ ${place})` : `${r.grade}-sinf (${place}/${LIMIT})`;
  const text =
`🏆 <b>IQTIDOR OLIMPIADASI</b>
📝 Yangi ishtirokchi

📚 <b>Yo'nalish:</b> ${SUBJECTS[r.subject]}
🎓 <b>${who}</b>
👤 <b>F.I.Sh:</b> ${esc(r.fullName)}
🏫 <b>Maktab:</b> ${esc(r.school || '—')}
📞 <b>Telefon:</b> ${esc(r.phone)}
👨‍👩‍👦 <b>Ota-ona tel.:</b> ${esc(r.parentPhone || '—')}
🕒 ${new Date(r.createdAt).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' })}`;
  try {
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: CHAT_ID, text, parse_mode: 'HTML' }),
    });
    return await res.json();
  } catch (e) {
    return { ok: false, description: e.message };
  }
}

/* ---------- API ---------- */
async function getStats() {
  return { limit: LIMIT, db: DB, counts: await store.counts() };
}

// { status, body } qaytaradi
function register(d) {
  return serial(async () => {
    d = d || {};
    if (process.env.VERCEL && store !== redisStore)
      return { status: 503, body: { error: "Ma'lumotlar bazasi ulanmagan. Tashkilotchilar tez orada tuzatadi." } };
    const subject = String(d.subject || '');
    const isMental = subject === 'mental';
    const r = {
      fullName: String(d.fullName || '').trim().replace(/\s+/g, ' ').slice(0, 100),
      subject,
      grade: isMental ? null : Number(d.grade),
      age: isMental ? Number(d.age) : null,
      school: String(d.school || '').trim().slice(0, 100),
      phone: String(d.phone || '').trim().slice(0, 30),
      parentPhone: String(d.parentPhone || '').trim().slice(0, 30),
      createdAt: new Date().toISOString(),
    };
    const bad = error => ({ status: 400, body: { error } });
    if (!SUBJECTS[subject]) return bad("Yo'nalishni tanlang");
    if (r.fullName.length < 5) return bad("Familiya, ism va sharifingizni to'liq kiriting");
    if (!isMental && !GRADES.includes(r.grade)) return bad('Sinfni tanlang (2–9)');
    if (isMental && !(r.age >= 6 && r.age <= 14)) return bad('Yoshni tanlang (6–14)');
    if (r.phone.replace(/\D/g, '').length < 9) return bad("Telefon raqamini to'g'ri kiriting");

    r.key = `${subject}|${r.phone.replace(/\D/g, '').slice(-9)}|${r.fullName.toLowerCase()}`;
    if (!(await store.addUnique(r.key)))
      return { status: 409, body: { error: "Siz bu yo'nalishga allaqachon ro'yxatdan o'tgansiz ✅" } };

    const slot = isMental ? 'mental' : r.grade;
    const place = await store.take(slot);
    if (!isMental && place > LIMIT) {
      await store.release(slot);
      await store.removeUnique(r.key);
      return { status: 409, body: { error: `${r.grade}-sinf uchun joylar tugadi 😔`, ...(await getStats()) } };
    }
    r.place = place;
    await store.save(r);

    const tg = await sendTelegram(r, place);
    if (!tg.ok) console.warn('Telegram xatosi:', tg.description);
    return { status: 200, body: { ok: true, place, telegram: !!tg.ok, ...(await getStats()) } };
  });
}

module.exports = { getStats, register };
