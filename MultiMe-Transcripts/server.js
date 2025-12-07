// server.js
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const path = require('path');
const { body, validationResult } = require('express-validator');

const Transcript = require('./models/Transcript');
const User = require('./models/User');

const app = express();
app.use(helmet());
app.use(express.json({limit:'1mb'}));
app.use(mongoSanitize());

// Rate limit
const limiter = rateLimit({
  windowMs: 60*1000, // 1 minute
  max: 90 // adjust as required
});
app.use(limiter);

// Serve static
app.use(express.static(path.join(__dirname,'public')));

const JWT_SECRET = process.env.JWT_SECRET || 'replace_with_strong_secret';
const PORT = process.env.PORT || 3000;

async function main(){
  if(!process.env.MONGO_URI) {
    console.error('MONGO_URI missing. See .env.example');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI, { useNewUrlParser:true, useUnifiedTopology:true });
  console.log('mongo connected');

  // create default admin if none exists (only in dev; remove in production)
  const adminName = process.env.ADMIN_USER || 'admin';
  const adminPass = process.env.ADMIN_PASS || 'adminpass';
  const existing = await User.findOne({ username: adminName });
  if(!existing){
    const hash = await bcrypt.hash(adminPass, 12);
    await User.create({ username: adminName, passwordHash: hash });
    console.log('created default admin user:', adminName);
    console.log('Change credentials and remove default seed in production!');
  }

  app.listen(PORT, ()=>console.log('listening',PORT));
}
main().catch(err=>{ console.error(err); process.exit(1); });

/* ---------- auth ---------- */
app.post('/api/auth/login', [
  body('username').isString().trim().escape(),
  body('password').isString()
], async (req,res)=>{
  const errors = validationResult(req); if(!errors.isEmpty()) return res.status(400).json({errors:errors.array()});
  const { username, password } = req.body;
  const user = await User.findOne({ username });
  if(!user) return res.status(401).json({error:'invalid credentials'});
  const ok = await bcrypt.compare(password, user.passwordHash);
  if(!ok) return res.status(401).json({error:'invalid credentials'});
  const token = jwt.sign({ id: user._id, username: user.username }, JWT_SECRET, { expiresIn: '6h' });
  res.json({ token });
});

function authMiddleware(req,res,next){
  const h = req.headers.authorization;
  if(!h || !h.startsWith('Bearer ')) return res.status(401).json({error:'no token'});
  const token = h.slice(7);
  try{
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  }catch(e){
    return res.status(401).json({error:'invalid token'});
  }
}

/* ---------- endpoints ---------- */

/**
 * POST /api/transcripts
 * body: { guildId, channelId, ticketId, messages: [{author, id, content, ts}, ...] }
 * Intention: called by your Discord bot when a ticket closes (or periodically).
 */
app.post('/api/transcripts', [
  body('guildId').optional().isString().trim().escape(),
  body('channelId').optional().isString().trim().escape(),
  body('ticketId').optional().isString().trim().escape(),
  body('messages').isArray({min:1}),
], async (req,res)=>{
  // Basic validation and sanitization
  const errors = validationResult(req); if(!errors.isEmpty()) return res.status(400).json({errors:errors.array()});
  const payload = req.body;

  // destructure safe fields
  const doc = {
    guildId: payload.guildId || null,
    channelId: payload.channelId || null,
    ticketId: payload.ticketId || null,
    messages: (payload.messages || []).map(m => ({
      id: String(m.id || ''),
      author: String(m.author || ''),
      content: String(m.content || ''),
      ts: m.ts ? new Date(m.ts) : new Date()
    })),
    createdAt: new Date()
  };

  // server-side policy: you must ensure you have permission to store these messages
  // For privacy, do not accept messages with illegal content or protected personal data without consent.
  try{
    const saved = await Transcript.create(doc);
    res.json({ok:true, id: saved._id});
  }catch(err){
    console.error('save error', err);
    res.status(500).json({error:'db error'});
  }
});

/**
 * GET /api/transcripts
 * Protected: returns list of transcripts (basic fields). Use query params to filter.
 */
app.get('/api/transcripts', authMiddleware, async (req,res)=>{
  const q = {};
  // optional filters: guildId, ticketId, since, until
  if(req.query.guildId) q.guildId = req.query.guildId;
  if(req.query.ticketId) q.ticketId = req.query.ticketId;
  if(req.query.since) q.createdAt = { $gte: new Date(req.query.since) };
  try{
    const docs = await Transcript.find(q).select('-messages').sort({createdAt:-1}).limit(300).lean();
    res.json(docs);
  }catch(err){ res.status(500).json({error:'db error'}); }
});

/**
 * GET /api/transcripts/:id
 * Protected: return full transcript messages.
 */
app.get('/api/transcripts/:id', authMiddleware, async (req,res)=>{
  try{
    const doc = await Transcript.findById(req.params.id).lean();
    if(!doc) return res.status(404).json({error:'not found'});
    res.json(doc);
  }catch(e){ res.status(500).json({error:'db error'}); }
});

/* Optionally additional admin endpoints for deleting or exporting transcripts can be added with caution. */
