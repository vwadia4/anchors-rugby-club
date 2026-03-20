require('dotenv').config();
const express    = require('express');
const mongoose   = require('mongoose');
const session    = require('express-session');
const MongoStore = require('connect-mongo');
const multer     = require('multer');
const path       = require('path');
const fs         = require('fs');
const morgan     = require('morgan');
const ExcelJS    = require('exceljs');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const Player     = require('./Player');
const User       = require('./User');

const app  = express();
app.disable('etag');
app.set('view cache', false);
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/anchors_rugby';

// ── Cloudinary config ────────────────────────────────────────
cloudinary.config({
  cloud_name : process.env.CLOUDINARY_CLOUD_NAME,
  api_key    : process.env.CLOUDINARY_API_KEY,
  api_secret : process.env.CLOUDINARY_API_SECRET
});

// ── Multer with Cloudinary storage ───────────────────────────
const storage = new CloudinaryStorage({
  cloudinary,
  params: {
    folder        : 'anchors_rugby/photos',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
    transformation: [{ width: 400, height: 500, crop: 'fill', gravity: 'face' }]
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image files allowed'));
  }
});

// ── Ensure local uploads dir still exists (fallback) ─────────
const uploadsDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

// ── View engine ──────────────────────────────────────────────
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ── Middleware ───────────────────────────────────────────────
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// ── Session ──────────────────────────────────────────────────
app.use(session({
  secret: process.env.SESSION_SECRET || 'anchors_secret',
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({ mongoUrl: MONGO_URI }),
  cookie: { maxAge: 1000 * 60 * 60 * 8 } // 8 hours
}));

// ── Auth middleware ──────────────────────────────────────────
const requireAuth = (req, res, next) => {
  if (req.session && req.session.userId) return next();
  res.redirect('/login');
};

// ── Helper: delete photo from Cloudinary ────────────────────
const deletePhoto = async (photoUrl) => {
  if (!photoUrl) return;
  try {
    // Extract public_id from Cloudinary URL
    // URL format: https://res.cloudinary.com/cloudname/image/upload/v123/anchors_rugby/photos/filename.jpg
    const matches = photoUrl.match(/anchors_rugby\/photos\/([^.]+)/);
    if (matches) {
      const publicId = `anchors_rugby/photos/${matches[1]}`;
      await cloudinary.uploader.destroy(publicId);
    }
  } catch (err) {
    console.error('Failed to delete photo from Cloudinary:', err.message);
  }
};

// ════════════════════════════════════════════════════════════
//  AUTH ROUTES
// ════════════════════════════════════════════════════════════

// GET /login
app.get('/login', (req, res) => {
  if (req.session.userId) return res.redirect('/dashboard');
  res.render('login', { error: null });
});

// POST /login
app.post('/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const user = await User.findOne({ username: username.toLowerCase().trim() });
    if (!user || !(await user.comparePassword(password))) {
      return res.render('login', { error: 'Invalid username or password.' });
    }
    req.session.userId   = user._id;
    req.session.username = user.username;
    req.session.role     = user.role;
    res.redirect('/dashboard');
  } catch (err) {
    res.render('login', { error: 'Login failed. Please try again.' });
  }
});

// POST /logout
app.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

// ════════════════════════════════════════════════════════════
//  PUBLIC: PLAYER REGISTRATION
// ════════════════════════════════════════════════════════════

// GET / — registration form
app.get('/', (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  res.render('register');
});

// POST /register — submit registration
app.post('/register', upload.single('passportPhoto'), async (req, res) => {
  try {
    const data = { ...req.body };

    // Cloudinary returns the full URL in req.file.path
    if (req.file) data.passportPhoto = req.file.path;

    // Convert numeric fields
    if (data.height)      data.height      = parseFloat(data.height)      || null;
    if (data.weight)      data.weight      = parseFloat(data.weight)      || null;
    if (data.timesPlayed) data.timesPlayed = parseInt(data.timesPlayed)   || null;

    // Duplicate check with friendly message
    const existing = await Player.findOne({
      $or: [
        { passportNo: data.passportNo?.toUpperCase().trim() },
        { email:      data.email?.toLowerCase().trim() }
      ]
    });
    if (existing) {
      if (req.file) await deletePhoto(req.file.path);
      const field = existing.passportNo?.toLowerCase() === data.passportNo?.toLowerCase()
        ? 'Passport/ID Number' : 'Email address';
      return res.status(409).json({ error: `A player with the same ${field} already exists.` });
    }

    const player = await Player.create(data);
    res.status(201).json({ success: true, player });
  } catch (err) {
    if (req.file) await deletePhoto(req.file.path);
    if (err.code === 11000) {
      const field = err.keyValue?.email ? 'Email address' : 'Passport/ID Number';
      return res.status(409).json({ error: `A player with the same ${field} already exists.` });
    }
    res.status(400).json({ error: err.message });
  }
});

// ════════════════════════════════════════════════════════════
//  ADMIN: DASHBOARD  (protected)
// ════════════════════════════════════════════════════════════

// GET /dashboard
app.get('/dashboard', requireAuth, async (req, res) => {
  try {
    const { search = '', category = '', page = 1, limit = 15 } = req.query;
    const query = {};

    if (search) {
      const re = new RegExp(search, 'i');
      query.$or = [
        { surname: re }, { givenNames: re }, { nickname: re },
        { passportNo: re }, { email: re }, { contact: re }
      ];
    }
    if (category) query.category = category;

    const total   = await Player.countDocuments(query);
    const players = await Player.find(query)
      .sort('-createdAt')
      .skip((page - 1) * limit)
      .limit(Number(limit))
      .lean();

    // Stats
    const now = new Date();
    const [totalAll, senior, youth, thisMonth] = await Promise.all([
      Player.countDocuments(),
      Player.countDocuments({ category: 'Senior' }),
      Player.countDocuments({ category: { $in: ['U16', 'U18', 'U20'] } }),
      Player.countDocuments({ createdAt: { $gte: new Date(now.getFullYear(), now.getMonth(), 1) } })
    ]);

    res.render('dashboard', {
      players, total, totalAll, senior, youth, thisMonth,
      page: Number(page), pages: Math.ceil(total / limit),
      search, category, limit,
      username: req.session.username,
      role: req.session.role
    });
  } catch (err) {
    res.status(500).send('Server error: ' + err.message);
  }
});

// ── API: get single player (for edit modal) ──────────────────
app.get('/api/players/:id', requireAuth, async (req, res) => {
  try {
    const player = await Player.findById(req.params.id).lean();
    if (!player) return res.status(404).json({ error: 'Player not found' });
    res.json(player);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── API: update player ───────────────────────────────────────
app.put('/api/players/:id', requireAuth, upload.single('passportPhoto'), async (req, res) => {
  try {
    const existing = await Player.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Player not found' });

    const data = { ...req.body };
    if (data.height)      data.height      = parseFloat(data.height)    || null;
    if (data.weight)      data.weight      = parseFloat(data.weight)    || null;
    if (data.timesPlayed) data.timesPlayed = parseInt(data.timesPlayed) || null;

    // Duplicate check excluding self
    const dup = await Player.findOne({
      _id: { $ne: req.params.id },
      $or: [
        { passportNo: data.passportNo?.toUpperCase().trim() },
        { email:      data.email?.toLowerCase().trim() }
      ]
    });
    if (dup) {
      if (req.file) await deletePhoto(req.file.path);
      const field = dup.passportNo?.toLowerCase() === data.passportNo?.toLowerCase()
        ? 'Passport/ID Number' : 'Email address';
      return res.status(409).json({ error: `Another player has the same ${field}.` });
    }

    if (req.file) {
      await deletePhoto(existing.passportPhoto);
      data.passportPhoto = req.file.path;
    }

    const updated = await Player.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true });
    res.json({ success: true, player: updated });
  } catch (err) {
    if (req.file) await deletePhoto(req.file.path);
    if (err.code === 11000) {
      const field = err.keyValue?.email ? 'Email address' : 'Passport/ID Number';
      return res.status(409).json({ error: `Another player has the same ${field}.` });
    }
    res.status(400).json({ error: err.message });
  }
});

// ── API: delete player ───────────────────────────────────────
app.delete('/api/players/:id', requireAuth, async (req, res) => {
  try {
    const player = await Player.findByIdAndDelete(req.params.id);
    if (!player) return res.status(404).json({ error: 'Player not found' });
    await deletePhoto(player.passportPhoto);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── EXPORT to Excel ──────────────────────────────────────────
app.get('/export', requireAuth, async (req, res) => {
  try {
    const players = await Player.find().sort('-createdAt').lean();

    const wb = new ExcelJS.Workbook();
    wb.creator  = 'Anchors Rugby Club';
    wb.created  = new Date();
    const ws = wb.addWorksheet('Player Registrations', {
      pageSetup: { orientation: 'landscape', fitToPage: true }
    });

    // Column definitions
    ws.columns = [
      { header: 'Surname',              key: 'surname',           width: 16 },
      { header: 'Given Names',          key: 'givenNames',        width: 22 },
      { header: 'Nickname',             key: 'nickname',          width: 14 },
      { header: 'Date of Birth',        key: 'dateOfBirth',       width: 14 },
      { header: 'Category',             key: 'category',          width: 10 },
      { header: 'Height (cm)',          key: 'height',            width: 12 },
      { header: 'Weight (kg)',          key: 'weight',            width: 12 },
      { header: 'Previous Club/School', key: 'previousClub',      width: 26 },
      { header: 'Times Played',         key: 'timesPlayed',       width: 14 },
      { header: 'Passport / ID No',     key: 'passportNo',        width: 20 },
      { header: 'Country of Issuance',  key: 'countryOfIssuance', width: 20 },
      { header: 'Expiry Date',          key: 'expiryDate',        width: 14 },
      { header: 'Primary Hand',         key: 'primaryHand',       width: 14 },
      { header: 'Primary Leg',          key: 'primaryLeg',        width: 12 },
      { header: '7s Position',          key: 'position7s',        width: 20 },
      { header: '15s Position(s)',       key: 'position15s',       width: 22 },
      { header: 'Contact',              key: 'contact',           width: 16 },
      { header: 'Email',                key: 'email',             width: 28 },
      { header: 'Emergency Contact',    key: 'emergencyContact',  width: 18 },
      { header: 'Parents Contact',      key: 'parentsContact',    width: 28 },
      { header: 'Instagram',            key: 'instagram',         width: 18 },
      { header: 'Twitter / X',          key: 'twitter',           width: 18 },
      { header: 'Snapchat',             key: 'snapchat',          width: 18 },
      { header: 'Player Comment',        key: 'playerComment',     width: 40 },
      { header: 'Registered At',        key: 'createdAt',         width: 20 },
    ];

    // Style header row
    const headerRow = ws.getRow(1);
    headerRow.eachCell(cell => {
      cell.font        = { bold: true, color: { argb: 'FF0B1E3D' }, size: 11 };
      cell.fill        = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD4A017' } };
      cell.alignment   = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border      = {
        bottom: { style: 'medium', color: { argb: 'FF0B1E3D' } }
      };
    });
    headerRow.height = 32;

    // Add data rows
    players.forEach((p, i) => {
      const row = ws.addRow({
        surname: p.surname, givenNames: p.givenNames, nickname: p.nickname,
        dateOfBirth: p.dateOfBirth, category: p.category,
        height: p.height, weight: p.weight, previousClub: p.previousClub,
        timesPlayed: p.timesPlayed, passportNo: p.passportNo,
        countryOfIssuance: p.countryOfIssuance, expiryDate: p.expiryDate,
        primaryHand: p.primaryHand, primaryLeg: p.primaryLeg,
        position7s: p.position7s, position15s: p.position15s,
        contact: p.contact, email: p.email,
        emergencyContact: p.emergencyContact, parentsContact: p.parentsContact,
        instagram: p.instagram, twitter: p.twitter, snapchat: p.snapchat,
        playerComment: p.playerComment,
        createdAt: p.createdAt ? new Date(p.createdAt).toLocaleString('en-GB') : ''
      });
      // Alternate row shading
      if (i % 2 === 1) {
        row.eachCell(cell => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F5F0' } };
        });
      }
      row.eachCell(cell => {
        cell.alignment = { vertical: 'middle', wrapText: false };
      });
    });

    // Freeze header row
    ws.views = [{ state: 'frozen', ySplit: 1 }];

    // Add auto-filter
    ws.autoFilter = { from: 'A1', to: `Y${players.length + 1}` };

    const date = new Date().toISOString().split('T')[0];
    res.setHeader('Content-Disposition', `attachment; filename="Anchors_Rugby_Players_${date}.xlsx"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    res.status(500).send('Export failed: ' + err.message);
  }
});

// ════════════════════════════════════════════════════════════
//  MONGODB + SEED ADMIN USER
// ════════════════════════════════════════════════════════════
mongoose.connect(MONGO_URI)
  .then(async () => {
    console.log(`✅ MongoDB connected → ${MONGO_URI}`);

    // Seed / sync admin user from .env on every startup
    const adminUsername = process.env.ADMIN_USERNAME || 'admin';
    const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';
    let adminUser = await User.findOne({ username: adminUsername });
    if (!adminUser) {
      await User.create({ username: adminUsername, password: adminPassword, role: 'superadmin' });
      console.log(`👤 Admin user created → username: ${adminUsername}`);
    } else {
      // Always sync password from .env so changes take effect on restart
      adminUser.password = adminPassword;
      await adminUser.save();
      console.log(`👤 Admin credentials synced → username: ${adminUsername}`);
    }

    app.listen(PORT, () => {
      console.log(`\n🏉  Anchors Rugby Club`);
      console.log(`    Registration : http://localhost:${PORT}`);
      console.log(`    Admin Login  : http://localhost:${PORT}/login`);
      console.log(`    Dashboard    : http://localhost:${PORT}/dashboard\n`);
    });
  })
  .catch(err => {
    console.error('❌ MongoDB connection failed:', err.message);
    console.error('   Ensure MongoDB is running:  mongod');
    process.exit(1);
  });
