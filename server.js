const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';

const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'store-state.json');

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

app.get('/api/state', (_req, res) => {
  try {
    if (!fs.existsSync(STATE_FILE)) {
      return res.json({ state: null });
    }
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    return res.json({ state: JSON.parse(raw) });
  } catch (err) {
    console.error('Failed reading state file:', err);
    return res.json({ state: null });
  }
});

app.post('/api/state', (req, res) => {
  try {
    if (!req.body || typeof req.body.state !== 'object') {
      return res.status(400).json({ error: 'Invalid state payload' });
    }
    ensureDataDir();
    fs.writeFileSync(STATE_FILE, JSON.stringify(req.body.state, null, 2), 'utf8');
    return res.json({ ok: true, savedAt: new Date().toISOString() });
  } catch (err) {
    console.error('Failed saving state file:', err);
    return res.status(500).json({ error: 'Failed to persist state' });
  }
});

app.post('/api/state/reset', (_req, res) => {
  try {
    if (fs.existsSync(STATE_FILE)) {
      fs.unlinkSync(STATE_FILE);
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('Failed resetting state file:', err);
    return res.status(500).json({ error: 'Failed to reset state' });
  }
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`SuperMart Operations Hub listening at http://localhost:${PORT}`);
});
