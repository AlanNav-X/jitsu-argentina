PRAGMA foreign_keys = ON;
CREATE TABLE venues (id TEXT PRIMARY KEY, name TEXT NOT NULL);
INSERT INTO venues VALUES ('caballito','Sede Caballito'),('ramos-mejia','Sede Ramos Mejía');
CREATE TABLE classes (id TEXT PRIMARY KEY, venue_id TEXT NOT NULL REFERENCES venues(id), weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 7), starts TEXT NOT NULL, ends TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), CHECK(starts < ends));
INSERT INTO classes(id,venue_id,weekday,starts,ends) VALUES
('caballito-mo','caballito',1,'19:00','20:30'),
('caballito-we','caballito',3,'18:30','20:00'),
('caballito-fr','caballito',5,'19:00','20:30'),
('ramos-tu','ramos-mejia',2,'19:30','21:00'),
('ramos-th','ramos-mejia',4,'19:30','21:00');
CREATE TABLE staff (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','sensei')), active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)));
CREATE TABLE staff_venues (staff_id TEXT REFERENCES staff(id) ON DELETE CASCADE, venue_id TEXT REFERENCES venues(id), PRIMARY KEY(staff_id,venue_id));
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE class_changes (class_id TEXT REFERENCES classes(id), date TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('cancelled','scheduled','rescheduled')), starts TEXT, ends TEXT, reason TEXT, PRIMARY KEY(class_id,date));
CREATE TABLE events (id TEXT PRIMARY KEY, venue_id TEXT REFERENCES venues(id), title TEXT NOT NULL, date TEXT NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL, detail TEXT, CHECK(starts < ends));
CREATE TABLE subscriptions (id TEXT PRIMARY KEY, management_token_hash TEXT NOT NULL UNIQUE, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch()));
CREATE TABLE subscription_classes (subscription_id TEXT REFERENCES subscriptions(id) ON DELETE CASCADE, class_id TEXT REFERENCES classes(id), PRIMARY KEY(subscription_id,class_id));
CREATE TABLE subscription_venues (subscription_id TEXT REFERENCES subscriptions(id) ON DELETE CASCADE, venue_id TEXT REFERENCES venues(id), PRIMARY KEY(subscription_id,venue_id));
CREATE TABLE subscription_topics (subscription_id TEXT REFERENCES subscriptions(id) ON DELETE CASCADE, topic TEXT CHECK(topic IN ('cancellation','schedule','holiday','event','reminder')), PRIMARY KEY(subscription_id,topic));
CREATE TABLE contact_messages (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, message TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch()), notification_status TEXT NOT NULL DEFAULT 'pending');
CREATE TABLE notification_jobs (id TEXT PRIMARY KEY, subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE, dedupe_key TEXT NOT NULL, payload TEXT NOT NULL, due_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed')), UNIQUE(subscription_id,dedupe_key));
CREATE INDEX notification_due ON notification_jobs(status,due_at);
CREATE INDEX sessions_expiry ON sessions(expires_at);
