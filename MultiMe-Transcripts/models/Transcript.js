// models/Transcript.js
const mongoose = require('mongoose');
const { Schema } = mongoose;

const MessageSchema = new Schema({
  id: { type: String },
  author: { type: String },
  content: { type: String },
  ts: { type: Date, default: Date.now }
}, { _id: false });

const TranscriptSchema = new Schema({
  guildId: { type: String, index: true },
  channelId: { type: String },
  ticketId: { type: String, index: true },
  messages: { type: [MessageSchema], default: [] },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Transcript', TranscriptSchema);
