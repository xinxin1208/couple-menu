/**
 * 两个人的小菜单 · 服务端版
 * 零依赖 Node.js 服务：静态页面 + REST API + SSE 实时推送 + JSON 文件持久化
 *
 * 启动：node server.js          默认 http://0.0.0.0:3000
 * 端口：PORT=8080 node server.js
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'rooms.json');

/* ---------------- 存储 ---------------- */
let db = { rooms: {} };
try {
  if (fs.existsSync(DB_FILE)) {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) || { rooms: {} };
    if (!db.rooms) db.rooms = {};
  }
} catch (e) {
  console.error('[warn] 读取数据失败，使用空库：', e.message);
  db = { rooms: {} };
}
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const tmp = DB_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
      fs.renameSync(tmp, DB_FILE);
    } catch (e) {
      console.error('[error] 写入数据失败：', e.message);
    }
  }, 60);
}

/* ---------------- 房间 ---------------- */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode() {
  let c = '';
  do {
    c = '';
    for (let i = 0; i < 6; i++) c += ALPHABET[crypto.randomInt(ALPHABET.length)];
  } while (db.rooms[c]);
  return c;
}
function uid(p) {
  return (p || 'x') + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}

const DEFAULT_DISHES = [
  { name: '爱心煎蛋', cat: '早餐', price: 1, emoji: '🍳', desc: '两个蛋，一个煎成心形' },
  { name: '热牛奶', cat: '早餐', price: 1, emoji: '🥛', desc: '睡前一杯，暖手也暖心' },
  { name: '番茄鸡蛋面', cat: '正餐', price: 2, emoji: '🍜', desc: '加两个蛋，别放葱' },
  { name: '可乐鸡翅', cat: '正餐', price: 3, emoji: '🍗', desc: '甜口，收汁到位' },
  { name: '糖醋小排', cat: '正餐', price: 3, emoji: '🍖', desc: '酸酸甜甜' },
  { name: '蛋炒饭', cat: '正餐', price: 2, emoji: '🍚', desc: '粒粒分明' },
  { name: '奶茶（三分糖）', cat: '饮品', price: 1, emoji: '🧋', desc: '珍珠多加' },
  { name: '冰美式', cat: '饮品', price: 1, emoji: '☕', desc: '续命专用' },
  { name: '草莓蛋糕', cat: '甜点', price: 2, emoji: '🍰', desc: '纪念日特供' },
  { name: '双人份冰淇淋', cat: '甜点', price: 2, emoji: '🍦', desc: '一人一勺，不许抢' },
  { name: '抱一抱', cat: '心愿', price: 0, emoji: '🤗', desc: '免费的，但要多抱一会儿' },
  { name: '陪我散步', cat: '心愿', price: 0, emoji: '🌙', desc: '晚饭后绕操场走两圈' }
];

function createRoom(me, ta) {
  const code = newCode();
  const room = {
    code,
    createdAt: Date.now(),
    couple: { me: me || '我', ta: ta || '宝贝' },
    dishes: DEFAULT_DISHES.map((d, i) => ({ id: 'd' + (i + 1), ...d })),
    orders: [],
    version: 1
  };
  db.rooms[code] = room;
  save();
  return room;
}

/* ---------------- SSE 客户端 ---------------- */
const clients = new Map(); // code -> Set<res>
function addClient(code, res) {
  if (!clients.has(code)) clients.set(code, new Set());
  clients.get(code).add(res);
}
function removeClient(code, res) {
  const set = clients.get(code);
  if (!set) return;
  set.delete(res);
  if (!set.size) clients.delete(code);
}
function bump(room, evt) {
  room.version = (room.version || 0) + 1;
  save();
  const set = clients.get(room.code);
  if (!set) return;
  const payload = 'data: ' + JSON.stringify({ type: evt.type, version: room.version, payload: evt.payload || null }) + '\n\n';
  for (const res of set) {
    try { res.write(payload); } catch (e) { /* ignore */ }
  }
}

/* ---------------- HTTP 工具 ---------------- */
function send(res, code, obj, headers) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  }, headers || {}));
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 1024 * 1024) { reject(new Error('请求体过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new Error('JSON 解析失败')); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};

/* ---------------- 静态文件 ---------------- */
function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  rel = decodeURIComponent(rel.split('?')[0]);
  const filePath = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      // 单页应用：找不到文件时回落到 index.html
      if (!path.extname(filePath)) return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, b2) => {
        if (e2) { res.writeHead(404); return res.end('Not Found'); }
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
        res.end(b2);
      });
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(buf);
  });
}

/* ---------------- API ---------------- */
function publicRoom(room) {
  return {
    code: room.code,
    couple: room.couple,
    dishes: room.dishes,
    orders: room.orders,
    version: room.version
  };
}

async function handleApi(req, res, pathname) {
  const parts = pathname.split('/').filter(Boolean); // api, rooms, code, ...
  if (parts[0] !== 'api') return false;
  if (parts[1] !== 'rooms') return false;

  // POST /api/rooms  创建房间
  if (parts.length === 2 && req.method === 'POST') {
    const body = await readBody(req);
    const room = createRoom(body.me, body.ta);
    console.log('[room] 新建房间', room.code);
    return send(res, 200, { ok: true, data: publicRoom(room) }), true;
  }

  const code = (parts[2] || '').toUpperCase();
  if (parts.length < 3) return send(res, 400, { ok: false, error: '缺少房间号' }), true;
  const room = db.rooms[code];
  if (!room) return send(res, 404, { ok: false, error: '房间不存在，检查房间号是否输入正确' }), true;

  const sub = parts[3] || '';

  // GET /api/rooms/:code  全量状态
  if (sub === '' && req.method === 'GET') {
    return send(res, 200, { ok: true, data: publicRoom(room) }), true;
  }

  // 房间号校验（加入）
  if (sub === 'ping' && req.method === 'GET') {
    return send(res, 200, { ok: true, data: { code: room.code } }), true;
  }

  // GET /api/rooms/:code/events  实时事件流
  if (sub === 'events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write('retry: 3000\n\n');
    res.write('data: ' + JSON.stringify({ type: 'hello', version: room.version }) + '\n\n');
    addClient(code, res);
    const ka = setInterval(() => { try { res.write(': ka\n\n'); } catch (e) {} }, 25000);
    req.on('close', () => { clearInterval(ka); removeClient(code, res); });
    return true;
  }

  // PATCH /api/rooms/:code/couple
  if (sub === 'couple' && req.method === 'PATCH') {
    const body = await readBody(req);
    if (body.me !== undefined) room.couple.me = String(body.me).slice(0, 12) || '我';
    if (body.ta !== undefined) room.couple.ta = String(body.ta).slice(0, 12) || '宝贝';
    bump(room, { type: 'couple' });
    return send(res, 200, { ok: true, data: publicRoom(room) }), true;
  }

  // /api/rooms/:code/dishes
  if (sub === 'dishes') {
    const id = parts[4];
    if (req.method === 'POST' && !id) {
      const b = await readBody(req);
      const name = String(b.name || '').trim().slice(0, 30);
      if (!name) return send(res, 400, { ok: false, error: '菜名不能为空' }), true;
      const dish = {
        id: uid('d'),
        name,
        cat: String(b.cat || '其他').trim().slice(0, 12) || '其他',
        price: Math.max(0, Math.round(Number(b.price) || 0)),
        emoji: String(b.emoji || '🍽️').slice(0, 8),
        desc: String(b.desc || '').slice(0, 60)
      };
      room.dishes.push(dish);
      bump(room, { type: 'dish.add', payload: { name: dish.name } });
      return send(res, 200, { ok: true, data: dish }), true;
    }
    if (req.method === 'PUT' && id) {
      const d = room.dishes.find(x => x.id === id);
      if (!d) return send(res, 404, { ok: false, error: '菜品不存在' }), true;
      const b = await readBody(req);
      if (b.name !== undefined) d.name = String(b.name).trim().slice(0, 30) || d.name;
      if (b.cat !== undefined) d.cat = String(b.cat).trim().slice(0, 12) || d.cat;
      if (b.price !== undefined) d.price = Math.max(0, Math.round(Number(b.price) || 0));
      if (b.emoji !== undefined) d.emoji = String(b.emoji).slice(0, 8);
      if (b.desc !== undefined) d.desc = String(b.desc).slice(0, 60);
      bump(room, { type: 'dish.update' });
      return send(res, 200, { ok: true, data: d }), true;
    }
    if (req.method === 'DELETE' && id) {
      room.dishes = room.dishes.filter(x => x.id !== id);
      bump(room, { type: 'dish.delete' });
      return send(res, 200, { ok: true, data: { id } }), true;
    }
    return send(res, 405, { ok: false, error: '方法不支持' }), true;
  }

  // /api/rooms/:code/orders
  if (sub === 'orders') {
    const id = parts[4];
    const act = parts[5];
    if (req.method === 'POST' && !id) {
      const b = await readBody(req);
      const items = (Array.isArray(b.items) ? b.items : []).map(i => {
        const dish = room.dishes.find(d => d.id === i.id);
        if (!dish) return null;
        const qty = Math.max(1, Math.min(50, Math.round(Number(i.qty) || 1)));
        return { id: dish.id, name: dish.name, emoji: dish.emoji, price: dish.price, qty };
      }).filter(Boolean);
      if (!items.length) return send(res, 400, { ok: false, error: '没有可下单的菜品' }), true;
      const total = items.reduce((s, i) => s + i.price * i.qty, 0);
      const order = {
        id: uid('o'),
        ts: Date.now(),
        items,
        total,
        note: String(b.note || '').slice(0, 120),
        by: String(b.by || '').slice(0, 12),
        status: 'pending'
      };
      room.orders.unshift(order);
      if (room.orders.length > 200) room.orders = room.orders.slice(0, 200);
      bump(room, { type: 'order.new', payload: { by: order.by, count: items.reduce((s, i) => s + i.qty, 0) } });
      return send(res, 200, { ok: true, data: order }), true;
    }
    if (id && (req.method === 'POST' || req.method === 'PATCH') && act === 'status') {
      const b = await readBody(req);
      const o = room.orders.find(x => x.id === id);
      if (!o) return send(res, 404, { ok: false, error: '订单不存在' }), true;
      o.status = b.status === 'done' ? 'done' : 'pending';
      bump(room, { type: 'order.status', payload: { status: o.status, by: o.by } });
      return send(res, 200, { ok: true, data: o }), true;
    }
    if (req.method === 'DELETE' && id) {
      room.orders = room.orders.filter(x => x.id !== id);
      bump(room, { type: 'order.delete' });
      return send(res, 200, { ok: true, data: { id } }), true;
    }
    return send(res, 405, { ok: false, error: '方法不支持' }), true;
  }

  return send(res, 404, { ok: false, error: '接口不存在' }), true;
}

/* ---------------- 启动 ---------------- */
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const pathname = u.pathname;

  if (pathname.startsWith('/api/')) {
    handleApi(req, res, pathname).catch(err => {
      send(res, 400, { ok: false, error: err.message || '请求出错' });
    });
    return;
  }
  if (pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  serveStatic(req, res, pathname);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('两个人的小菜单已启动：');
  console.log('  本机访问  http://localhost:' + PORT);
  console.log('  手机访问  http://<本机局域网IP>:' + PORT + '（同一 WiFi）');
});
