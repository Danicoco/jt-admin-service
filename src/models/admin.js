const mongoose = require('mongoose');
const { db } = require('../utils/mongoDb');

const AdminSchema = new mongoose.Schema({
  _id: {
    type: String,
    required: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  phoneNumber: String,
  role: {
    type: String,
    required: true,
  },
  firstName: { type: String, required: true },
  roleId: { type: String, required: true, ref: 'Role' },
  lastName:  { type: String, required: true },
  password:  { type: String, required: true },
  // false only once the admin has set their own password. Admins created before
  // this field existed don't have it, and must change their password too.
  mustChangePassword: { type: Boolean, default: true },
  // wrong-guess limit (see utils/attemptLimit.js)
  passwordAttempts: { type: Number, select: false },
  passwordLockedUntil: { type: Date, select: false },
  location:  String,
  isVerified:{ type: Boolean, default: true },
  isActive:  { type: Boolean, default: true },
  photoUrl:    { type: String, default: null },
}, {
  timestamps: true,
});

module.exports = db.model('Admin', AdminSchema);
