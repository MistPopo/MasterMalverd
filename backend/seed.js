
import sqlite3 from 'sqlite3';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbFile = path.join(__dirname, 'data.sqlite');
const db = new sqlite3.Database(dbFile);

function run(db, sql, params=[]) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err){
      if (err) reject(err); else resolve(this);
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

async function seed(){
  await new Promise((r, j)=> db.exec(schemaSQL, (e)=> e?j(e):r()));

  const adminHash = bcrypt.hashSync('12345', 10);
  const workerHash = bcrypt.hashSync('12345', 10);
  const clientHash = bcrypt.hashSync('12345', 10);

  await run(db, "INSERT OR IGNORE INTO users(name,email,password_hash,role) VALUES (?,?,?,?)", ['admin','admin@mmalv.cl', adminHash, 'admin']);
  await run(db, "INSERT OR IGNORE INTO users(name,email,password_hash,role) VALUES (?,?,?,?)", ['Trabajador Uno','worker@mmalv.cl', workerHash, 'worker']);
  await run(db, "INSERT OR IGNORE INTO users(name,email,password_hash,role) VALUES (?,?,?,?)", ['Cliente Demo','cliente@mmalv.cl', clientHash, 'client']);

  const items = [
    ['Remodelación de cocina','Obra menor','Optimización de espacio y terminaciones.','https://images.unsplash.com/photo-1507089947368-19c1da9775ae', '$1.500.000+'],
    ['Cambio de tablero eléctrico','Electricidad','Normalización SEC y protecciones.','https://images.unsplash.com/photo-1581092795360-1b92f5a97f3e', '$250.000+'],
    ['Pintura exterior casa','Pintura','Lavado, sellos y pintura esmalte.','https://images.unsplash.com/photo-1499951360447-b19be8fe80f5', '$450.000+'],
    ['Impermeabilización de techumbre','Estructuras','Detección de filtraciones y reparación de techos.','https://images.unsplash.com/photo-1503387762-592deb58ef4e', '$600.000+'],
    ['Gasfitería integral','Gasfitería','Reparaciones y diagnóstico de fugas.','https://images.unsplash.com/photo-1581578017425-ec07294e8550', '$120.000+']
  ];
  for(const it of items){
    await run(db, "INSERT INTO services(title,category,description,image_url,price_from) VALUES (?,?,?,?,?)", it);
  }

  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth()+1).padStart(2,'0');
  const d = String(today.getDate()).padStart(2,'0');
  const tomorrow = String(today.getDate()+1).padStart(2,'0');

  const users = await all(db, "SELECT * FROM users", []);
  const workerU = users.find(u=>u.role==='worker');
  const clientU = users.find(u=>u.role==='client');
  const services = await all(db, "SELECT * FROM services", []);
  const s1 = services[0]?.id, s2 = services[1]?.id;

  await run(db, "INSERT INTO reservations(user_id,worker_id,service_id,date,time,duration,address,notes,status) VALUES (?,?,?,?,?,?,?,?,?)",
    [clientU.id, workerU.id, s1, `${y}-${m}-${d}`, '10:00', 60, 'Calle 123, Comuna', 'Traer escalera', 'scheduled']);
  await run(db, "INSERT INTO reservations(user_id,worker_id,service_id,date,time,duration,address,notes,status) VALUES (?,?,?,?,?,?,?,?,?)",
    [clientU.id, workerU.id, s2, `${y}-${m}-${tomorrow}`, '15:30', 90, 'Av. Central 456', 'Casa de esquina', 'scheduled']);

  console.log('Seed complete. Admin: admin@mmalv.cl / 12345');
  db.close();
}
seed().catch(e=>{ console.error(e); process.exit(1); });
