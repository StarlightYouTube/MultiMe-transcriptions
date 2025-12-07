// models/User.js
const mongoose = require('mongoose');
const { Schema } = mongoose;

const UserSchema = new Schema({
  username: { type: String, unique: true },
  passwordHash: { type: String }
});
module.exports = mongoose.model('User', UserSchema);
