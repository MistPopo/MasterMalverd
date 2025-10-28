import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

const dbFile = path.join(__dirname, 'data.sqlite');
const db = new sqlite3.Database(dbFile);

const ALLOWED = (process.env.CORS_ORIGIN || 'http://127.0.0.1:5500,http://localhost:5500')
  .split(',')
  .map(s => s.trim());

app.use(cors({
  origin(origin, cb) {
    // Permitir herramientas locales que no envían Origin (p.ej., curl/Postman)
    if (!origin) return cb(null, true);
    return cb(null, ALLOWED.includes(origin));
  },
  methods: ['GET','POST','PATCH','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization']
}));
app.use(express.json());

// Serve frontend statically for convenience
app.use('/', express.static(path.join(__dirname, '../frontend')));

// Helpers
function run(db, sql, params=[]) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err){
      if (err) reject(err); else resolve(this);
    });
  });
}
function get(db, sql, params=[]) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, function(err,row){
      if (err) reject(err); else resolve(row);
    });
  });
}
function all(db, sql, params=[]) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, function(err,rows){
      if (err) reject(err); else resolve(rows);
    });
  });
}

function authRequired(req, res, next){
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if(!token) return res.status(401).json({error:'No token'});
  try{
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload; // {id,email,role,name}
    next();
  }catch(e){
    return res.status(401).json({error:'Invalid token'});
  }
}

function requireRole(...roles){
  return (req,res,next)=>{
    if(!req.user) return res.status(401).json({error:'No user'});
    if(!roles.includes(req.user.role)) return res.status(403).json({error:'Forbidden'});
    next();
  };
}

// Auth
app.post('/api/auth/register', async (req,res)=>{
  const {name, email, password, role} = req.body;
  if(!name || !email || !password) return res.status(400).json({error:'Missing fields'});
  const exists = await get(db, 'SELECT id FROM users WHERE email=?', [email.toLowerCase()]);
  if(exists) return res.status(409).json({error:'Email already registered'});
  const hash = bcrypt.hashSync(password, 10);
  const realRole = (role && ['worker','client'].includes(role)) ? role : 'client';
  await run(db, 'INSERT INTO users(name,email,password_hash,role) VALUES (?,?,?,?)', [name, email.toLowerCase(), hash, realRole]);
  const user = await get(db, 'SELECT id,name,email,role FROM users WHERE email=?', [email.toLowerCase()]);
  const token = jwt.sign(user, JWT_SECRET, {expiresIn:'7d'});
  res.json({token, user});
});

app.post('/api/auth/login', async (req,res)=>{
  const {email, password} = req.body;
  const user = await get(db, 'SELECT id,name,email,role,password_hash FROM users WHERE email=?', [email.toLowerCase()]);
  if(!user) return res.status(401).json({error:'Invalid credentials'});
  if(!bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({error:'Invalid credentials'});
  const payload = {id:user.id, name:user.name, email:user.email, role:user.role};
  const token = jwt.sign(payload, JWT_SECRET, {expiresIn:'7d'});
  res.json({token, user: payload});
});

app.get('/api/me', authRequired, async (req,res)=>{
  const user = await get(db, 'SELECT id,name,email,role FROM users WHERE id=?', [req.user.id]);
  res.json({user});
});

// Catalog
app.get('/api/catalog', async (req,res)=>{
  const items = await all(db, 'SELECT * FROM services ORDER BY id DESC');
  res.json(items);
});
app.post('/api/catalog', authRequired, requireRole('admin'), async (req,res)=>{
  const {title, category, description, image_url, price_from} = req.body;
  await run(db, 'INSERT INTO services(title,category,description,image_url,price_from) VALUES (?,?,?,?,?)',
    [title||'Servicio', category||'General', description||'', image_url||'', price_from||'']);
  const item = await get(db, 'SELECT * FROM services ORDER BY id DESC LIMIT 1');
  res.json(item);
});
app.delete('/api/catalog/:id', authRequired, requireRole('admin'), async (req,res)=>{
  const {id} = req.params;
  await run(db, 'DELETE FROM services WHERE id=?',[id]);
  res.json({ok:true});
});

// Reservations
app.get('/api/reservations/public', async (req,res)=>{
  const {month} = req.query; // YYYY-MM
  const qMonth = month || new Date().toISOString().slice(0,7);
  const rows = await all(db, "SELECT id,date,time,user_id FROM reservations WHERE substr(date,1,7)=?", [qMonth]);
  const byDay = {};
  for(const r of rows){
    const day = r.date.slice(8,10);
    byDay[day] = (byDay[day]||0) + 1;
  }
  res.json({month:qMonth, byDay, total: rows.length});
});

app.get('/api/reservations/mine', authRequired, async (req,res)=>{
  const list = await all(db, "SELECT r.*, s.title as service_title FROM reservations r LEFT JOIN services s ON s.id=r.service_id WHERE r.user_id=? ORDER BY r.date, r.time", [req.user.id]);
  res.json(list);
});

app.get('/api/reservations/admin', authRequired, requireRole('admin'), async (req,res)=>{
  const list = await all(db, "SELECT r.*, u.name as customer_name, u.email as customer_email, s.title as service_title FROM reservations r LEFT JOIN users u ON u.id=r.user_id LEFT JOIN services s ON s.id=r.service_id ORDER BY r.date, r.time");
  res.json(list);
});

app.get('/api/reservations/assigned', authRequired, requireRole('worker'), async (req,res)=>{
  const list = await all(db, "SELECT r.*, s.title as service_title FROM reservations r LEFT JOIN services s ON s.id=r.service_id WHERE r.worker_id=? ORDER BY r.date, r.time", [req.user.id]);
  res.json(list);
});

app.post('/api/reservations', authRequired, async (req,res)=>{
  const {service_id, date, time, duration, address, notes} = req.body;
  const conflict = await get(db, "SELECT id FROM reservations WHERE date=? AND time=? AND (worker_id IS NULL OR worker_id=?)", [date, time, req.body.worker_id||null]);
  if(conflict) return res.status(409).json({error:'Time slot already taken'});
  await run(db, "INSERT INTO reservations(user_id, service_id, worker_id, date, time, duration, address, notes, status) VALUES (?,?,?,?,?,?,?,?,?)",
    [req.user.id, service_id||null, req.body.worker_id||null, date, time, duration||60, address||'', notes||'', 'scheduled']);
  const row = await get(db, "SELECT * FROM reservations ORDER BY id DESC LIMIT 1");
  res.json(row);
});

app.delete('/api/reservations/:id', authRequired, async (req,res)=>{
  const r = await get(db, "SELECT * FROM reservations WHERE id=?", [req.params.id]);
  if(!r) return res.status(404).json({error:'Not found'});
  if(req.user.role!=='admin' && r.user_id!==req.user.id) return res.status(403).json({error:'Forbidden'});
  await run(db, "DELETE FROM reservations WHERE id=?", [req.params.id]);
  res.json({ok:true});
});

app.patch('/api/reservations/:id/status', authRequired, requireRole('worker','admin'), async (req,res)=>{
  const {status} = req.body; // scheduled, in_progress, done, canceled
  const r = await get(db, "SELECT * FROM reservations WHERE id=?", [req.params.id]);
  if(!r) return res.status(404).json({error:'Not found'});
  if(req.user.role==='worker' && r.worker_id!==req.user.id) return res.status(403).json({error:'Not assigned'});
  await run(db, "UPDATE reservations SET status=? WHERE id=?", [status||'scheduled', req.params.id]);
  const updated = await get(db, "SELECT * FROM reservations WHERE id=?", [req.params.id]);
  res.json(updated);
});

app.get('/api/users', authRequired, requireRole('admin'), async (req,res)=>{
  const users = await all(db, "SELECT id,name,email,role FROM users ORDER BY id DESC");
  res.json(users);
});

app.get('/api/health', (req,res)=> res.json({ok:true}));

const schemaSQL = `
  CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','worker','client'))
  );
  CREATE TABLE IF NOT EXISTS services(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT,
    category TEXT,
    description TEXT,
    image_url TEXT,
    price_from TEXT
  );
  CREATE TABLE IF NOT EXISTS reservations(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    worker_id INTEGER,
    service_id INTEGER,
    date TEXT,
    time TEXT,
    duration INTEGER,
    address TEXT,
    notes TEXT,
    status TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(worker_id) REFERENCES users(id),
    FOREIGN KEY(service_id) REFERENCES services(id)
  );
`;
db.exec(schemaSQL, (err)=>{ if(err) console.error('Schema error', err); else console.log('Schema ready'); });

app.listen(PORT, ()=> console.log('MasterMalverde API running on http://localhost:'+PORT));
