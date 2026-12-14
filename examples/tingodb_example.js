/**
 * TingoDB Session Store Example
 *
 * This example demonstrates how to use connect-caminte with TingoDB.
 * TingoDB is a lightweight embedded database compatible with MongoDB API.
 *
 * @package     connect-caminte
 * @license     MIT License
 * @author      Alexey Gordeyev IK <aleksej@gordejev.lv>
 *
 * IMPORTANT: Never hardcode secrets in production!
 * Use environment variables for all sensitive configuration.
 */

'use strict';

const express = require('express');
const expressSession = require('express-session');
const cookieParser = require('cookie-parser');
const CaminteStore = require('./../lib/connect-caminte');

// Configuration from environment variables (with safe defaults for development only)
const config = {
  // SECURITY: Always use a strong, randomly generated secret in production
  // Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  secret: process.env.SESSION_SECRET || 'CHANGE_THIS_IN_PRODUCTION',
  maxAge: parseInt(process.env.SESSION_MAX_AGE, 10) || 300000, // 5 minutes
  port: parseInt(process.env.PORT, 10) || 3500,

  // TingoDB configuration
  db: {
    database: process.env.TINGODB_DATABASE || './db/sessions'
  }
};

// Warn if using default secret
if (config.secret === 'CHANGE_THIS_IN_PRODUCTION') {
  console.warn('WARNING: Using default session secret. Set SESSION_SECRET environment variable in production!');
}

const SessionStore = CaminteStore(expressSession);
const app = express();

app.use(cookieParser());
app.use(expressSession({
  cookie: {
    maxAge: config.maxAge,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax'
  },
  name: 'caminte.sid',
  secret: config.secret,
  saveUninitialized: false,
  resave: false,
  store: new SessionStore({
    driver: 'tingodb',
    collection: 'sessions',
    db: config.db,
    clear_interval: 60, // Clean up expired sessions every 60 seconds
    maxAge: config.maxAge
  })
}));

// Example route demonstrating session usage
app.get('/', (req, res) => {
  const sess = req.session;
  if (sess.views) {
    sess.views++;
    res.send(`
      <h1>Session Demo (TingoDB)</h1>
      <p>Views: ${sess.views}</p>
      <p>Expires in: ${Math.round(sess.cookie.maxAge / 1000)}s</p>
      <p>Session ID: ${req.sessionID}</p>
    `);
  } else {
    sess.views = 1;
    res.send('<h1>Welcome!</h1><p>Refresh to see session in action.</p>');
  }
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.listen(config.port, () => {
  console.log(`Server running on http://localhost:${config.port}`);
  console.log('TingoDB:', config.db.database);
});
