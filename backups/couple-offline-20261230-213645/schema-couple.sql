CREATE TABLE anniversaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  couple_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  repeat_yearly INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE checkins (
  couple_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (couple_id, user_id, day)
);

CREATE TABLE couple_members (
  couple_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  joined_at INTEGER NOT NULL, relation_label TEXT DEFAULT '', alias TEXT DEFAULT '', last_read_message_id INTEGER DEFAULT 0, pinned INTEGER DEFAULT 0,
  PRIMARY KEY (couple_id, user_id)
);

CREATE TABLE couples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invite_code TEXT UNIQUE NOT NULL,
  status TEXT DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
, relation_type TEXT DEFAULT 'unset', title TEXT DEFAULT '', created_by INTEGER DEFAULT 0, last_active_at INTEGER DEFAULT 0);

CREATE TABLE diaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  couple_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  content TEXT DEFAULT '',
  images TEXT DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE TABLE interactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  couple_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  exp_delta INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  couple_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  type TEXT DEFAULT 'text',
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
, recalled INTEGER DEFAULT 0, recalled_at INTEGER DEFAULT 0, reply_to INTEGER DEFAULT 0, client_msg_id TEXT DEFAULT '');

CREATE TABLE pets (
  couple_id INTEGER PRIMARY KEY,
  level INTEGER DEFAULT 1,
  exp INTEGER DEFAULT 0,
  mood TEXT DEFAULT 'happy',
  hunger INTEGER DEFAULT 60,
  streak INTEGER DEFAULT 0,
  last_checkin_date TEXT DEFAULT '',
  last_streak_date TEXT DEFAULT '',
  last_interact_at INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
, name TEXT DEFAULT '');

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  openid TEXT UNIQUE NOT NULL,
  nickname TEXT DEFAULT '',
  avatar TEXT DEFAULT '',
  created_at INTEGER NOT NULL,
  last_login INTEGER NOT NULL
);

CREATE TABLE voice_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  couple_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  duration_ms INTEGER DEFAULT 0,
  size_bytes INTEGER DEFAULT 0,
  recalled INTEGER DEFAULT 0,
  recalled_at INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
, trace_id TEXT DEFAULT '', check_status TEXT DEFAULT 'skipped', check_label TEXT DEFAULT '', hidden INTEGER DEFAULT 0, checked_at INTEGER DEFAULT 0);
