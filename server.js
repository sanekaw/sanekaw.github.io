/**
 * ============================================================
 * server.js — серверная часть для детейлинг-студии «Пример 2»
 * (справочный шаблон: приёмы безопасности, комментарии поясняют каждую меру)
 *
 * ПРЕДУПРЕЖДЕНИЕ О БЕЗОПАСНОСТИ: это учебный шаблон, а не готовый
 * продакшн-код. Перед запуском в бой привлеките разработчика
 * и проведите аудит безопасности.
 *
 * ЗАПУСК:
 *   1. npm init -y && npm install express express-session better-sqlite3 dotenv
 *   2. Создайте файл .env (он НЕ публикуется и НЕ доступен из веба —
 *      см. блокировку в .htaccess / nginx.conf):
 *        PORT=3000
 *        SESSION_SECRET=<длинная случайная строка>
 *        PAYMENTS_API_KEY=<ключ платёжного провайдера>
 *        SMTP_PASSWORD=<пароль почты>
 *   3. node server.js
 *
 * Ключевая идея: фронтенд (index.html / script.js) содержит только
 * кнопки и формы — все проверки, цены и платежи живут здесь.
 * ============================================================
 */

require('dotenv').config();                    // МЕРА: секреты — из .env, их нет во фронтенде
const express = require('express');
const session = require('express-session');    // сессии: источник прав, не тело запроса
const path = require('path');
const Database = require('better-sqlite3');    // параметризованные запросы из коробки

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '.'), {
  index: 'index.html',
  // МЕРА: .env и конфиги не раздаются как статика —
  // явная блокировка на случай ошибки конфигурации хостинга
  setHeaders(res, filePath) {
    if (filePath.endsWith('.env') || filePath.endsWith('.conf') || filePath.endsWith('.md')) {
      res.status(403).end();
    }
  }
}));

// --- МЕРА: панель /admin закрыта авторизацией, без паролей и ссылок во фронтенде ---
// Во всех HTML/JS клиента нет ни ссылки на /admin, ни паролей: путь известен
// только сотрудникам. Проверка сессии — до любого содержимого.
app.use('/admin', (req, res, next) => {
  if (!req.session || !req.session.user || req.session.user.role !== 'admin') {
    return res.status(404).end(); // чужим отдаём 404 — не раскрываем существование панели
  }
  next();
});
app.get('/admin', (req, res) => res.send('<h1>Панель (только для сотрудников)</h1>'));

// --- МЕРА: роль не выбирается пользователем ---
// Роль берём ТОЛЬКО из сессии (server-side). Любое поле "role"/"isAdmin" в теле
// запроса клиента игнорируется полностью — см. authorize() ниже.
function authorize(...allowed) {
  return (req, res, next) => {
    const role = req.session && req.session.user ? req.session.user.role : 'guest';
    if (!allowed.includes(role)) return res.status(403).json({ error: 'Доступ запрещён' });
    next();
  };
}

// --- МЕРА: SQL-инъекции — только параметризованные запросы ---
// Пользовательский ввод НИКОГДА не конкатенируется в SQL: только плейсхолдеры ?.
const db = new Database('bookings.db');
db.exec(`CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  service TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  amount_rub INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
)`);
db.exec(`CREATE TABLE IF NOT EXISTS promo_uses (
  promo_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  used_at TEXT DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (promo_id, user_id)  -- один и тот же код на пользователя — один раз
)`);

// --- МЕРА: проверка владельца записи ---
// Любое изменение/отмена заявки: сначала проверяем, что запись принадлежит
// текущему пользователю (или он админ). Переданный ID сам по себе — не пропуск.
function getBookingIfOwner(bookingId, user) {
  const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(bookingId));
  if (!row) return null;
  if (user.role === 'admin' || row.user_id === user.id) return row;
  return null; // чужую заявку не отдаём и не меняем
}

app.post('/api/bookings/:id/cancel', authorize('user', 'admin'), (req, res) => {
  const booking = getBookingIfOwner(req.params.id, req.session.user);
  if (!booking) return res.status(404).json({ error: 'Заявка не найдена' });
  db.prepare(`UPDATE bookings SET status = 'cancelled' WHERE id = ?`).run(booking.id);
  res.json({ ok: true });
});

// --- МЕРА: валидация количества на сервере ---
// Тип, целое число, диапазон. Значение из запроса не доверяется.
function validateQuantity(q) {
  const n = Number(q);
  if (!Number.isInteger(n) || n < 1 || n > 5) return null; // диапазон под ваш прайс
  return n;
}

// --- МЕРА: цена и платёж — только на сервере ---
// Фронтенд присылает НОМЕНКЛАТУРУ (id услуги) и количество; сумму и создание
// платежа выполняет сервер из актуального прайса. Поле "amount"/"price" из
// тела запроса игнорируется.
const PRICE_LIST = { detailing_wash: 2500, polishing: 8000, ceramic: 15000, interior: 6000 };

app.post('/api/bookings', authorize('user', 'admin'), (req, res) => {
  const { serviceId } = req.body;
  const quantity = validateQuantity(req.body.quantity);
  if (!quantity) return res.status(400).json({ error: 'Некорректное количество' });
  if (!(serviceId in PRICE_LIST)) return res.status(400).json({ error: 'Неизвестная услуга' });

  // МЕРА: цена только из серверного прайса, итог считает сервер
  const amount = PRICE_LIST[serviceId] * quantity;

  // (здесь создаётся платёж через SDK провайдера серверным ключом из .env;
  //  клиент получает лишь ссылку на оплату, сумму он не передаёт)
  const info = db.prepare(
    'INSERT INTO bookings (user_id, service, quantity, amount_rub) VALUES (?, ?, ?, ?)'
  ).run(req.session.user.id, serviceId, quantity, amount);
  res.json({ ok: true, id: info.lastInsertRowid, amount });
});

// --- МЕРА: лимит промокодов ---
// Код существует, активен по времени, не исчерпал лимит применений,
// и данный пользователь ещё не использовал его (уникальный индекс выше).
// Всё в одной транзакции — повторное применение одного кода блокируется.
const promos = db.prepare('SELECT id, max_uses, times_used, valid_until FROM promos WHERE code = ?');
const incPromo = db.prepare('UPDATE promos SET times_used = times_used + 1 WHERE id = ? AND times_used < max_uses');
const markUse  = db.prepare('INSERT INTO promo_uses (promo_id, user_id) VALUES (?, ?)');

app.post('/api/promo/apply', authorize('user', 'admin'), (req, res) => {
  const code = String(req.body.code || '').slice(0, 32); // ограничение длины ввода
  const promo = promos.get(code);
  const now = Date.now();
  if (!promo) return res.status(400).json({ error: 'Промокод не найден' });
  if (new Date(promo.valid_until).getTime() < now) return res.status(400).json({ error: 'Срок действия истёк' });

  const already = db.prepare('SELECT 1 FROM promo_uses WHERE promo_id = ? AND user_id = ?')
    .get(promo.id, req.session.user.id);
  if (already) return res.status(409).json({ error: 'Промокод уже использован' });

  const tx = db.transaction(() => {
    const r = incPromo.run(promo.id);
    if (r.changes === 0) throw new Error('LIMIT');
    markUse.run(promo.id, req.session.user.id);
  });
  try { tx(); } catch (e) {
    return res.status(409).json({ error: 'Лимит применений исчерпан' });
  }
  res.json({ ok: true });
});

/* --- МЕРА: экранирование ввода (XSS) ---
 * Фронтенд сайта не выводит пользовательский ввод в DOM: script.js пишет
 * только статические строки и textContent, innerHTML не используется.
 * На сервере при рендеринге страниц используйте шаблонизатор с
 * автоэкранированием (например, EJS с <%= %>), а ввод валидируйте и
 * фильтруйте до записи в базу — как в validateQuantity() выше.
 */

// --- МЕРА: RLS в PostgreSQL ---
// Если переносите данные в PostgreSQL, включите row level security, чтобы
// каждый пользователь видел только свои заявки; обход RLS — только у
// сервисного аккаунта приложения.
const RLS_SQL = `
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings FORCE ROW LEVEL SECURITY;          -- даже владелец таблицы подчиняется политике
CREATE POLICY bookings_owner_select ON bookings
  FOR SELECT USING (user_id = current_setting('app.current_user_id')::int);
CREATE POLICY bookings_owner_update ON bookings
  FOR UPDATE USING (user_id = current_setting('app.current_user_id')::int);
-- Сервисный аккаунт сервера подключается с BYPASSRLS и видит всё:
-- CREATE ROLE app_service WITH LOGIN BYPASSRLS PASSWORD '...';
-- Каждое соединение сервер устанавливает так: SET app.current_user_id = '<id клиента>';
`;

app.get('/api/rls-reference', authorize('admin'), (req, res) => res.type('text/plain').send(RLS_SQL));

app.listen(process.env.PORT || 3000, () => console.log('Server on :' + (process.env.PORT || 3000)));
