const mongoose = require('mongoose');

const playerSchema = new mongoose.Schema({
  // Personal Information
  surname:           { type: String, required: true, trim: true },
  givenNames:        { type: String, required: true, trim: true },
  nickname:          { type: String, trim: true, default: '' },
  dateOfBirth:       { type: String, default: '' },
  category:          { type: String, enum: ['', 'U16', 'U18', 'U20', 'Senior', 'Veteran'], default: '' },
  height:            { type: Number, default: null },
  weight:            { type: Number, default: null },
  previousClub:      { type: String, trim: true, default: '' },
  timesPlayed:       { type: Number, default: null },

  // Identification — unique to prevent duplicates
  passportNo: {
    type: String, required: true, trim: true, unique: true,
    set: v => v ? v.toUpperCase().trim() : v
  },
  countryOfIssuance: { type: String, trim: true, default: '' },
  expiryDate:        { type: String, default: '' },

  // Playing Profile
  primaryHand:       { type: String, default: '' },
  primaryLeg:        { type: String, default: '' },
  position7s:        { type: String, default: '' },
  position15s:       { type: String, default: '' },

  // Contact — email unique to prevent duplicates
  contact:           { type: String, required: true, trim: true },
  email: {
    type: String, required: true, trim: true, unique: true,
    set: v => v ? v.toLowerCase().trim() : v
  },
  emergencyContact:  { type: String, trim: true, default: '' },
  parentsContact:    { type: String, trim: true, default: '' },

  // Social Media
  instagram:         { type: String, trim: true, default: '' },
  twitter:           { type: String, trim: true, default: '' },
  snapchat:          { type: String, trim: true, default: '' },

  // Player Comment / Self Profile
  playerComment:     { type: String, trim: true, default: '', maxlength: 600 },

  // Passport Photo
  passportPhoto:     { type: String, default: null },

}, { timestamps: true });

module.exports = mongoose.model('Player', playerSchema);
