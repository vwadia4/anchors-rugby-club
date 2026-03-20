# Anchors Rugby Club — Player Registration System

## Project Structure
```
AnchorsRugby/
├── public/
│   ├── index.html          ← Public player registration form
│   ├── logo.png            ← Club logo (logo is embedded in pages)
│   └── uploads/            ← Player passport photos (auto-created)
├── views/
│   ├── login.ejs           ← Admin login page
│   └── dashboard.ejs       ← Admin dashboard (view/edit/delete/export)
├── app.js                  ← Main Express app (all routes)
├── Player.js               ← Mongoose player model
├── User.js                 ← Mongoose admin user model
├── package.json
├── .env                    ← Environment config
└── README.md
```

## Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Make sure MongoDB is running
```bash
# If using local MongoDB:
mongod

# Or if MongoDB is a service:
sudo systemctl start mongod
```

### 3. Configure environment (optional)
Edit `.env` to change settings:
```env
PORT=3000
MONGODB_URI=mongodb://localhost:27017/anchors_rugby
SESSION_SECRET=your_secret_here
ADMIN_USERNAME=admin
ADMIN_PASSWORD=admin123
```

### 4. Start the app
```bash
node app.js
# or for development (auto-restart):
npx nodemon app.js
```

### 5. Open in browser
| Page               | URL                              |
|--------------------|----------------------------------|
| Player Registration| http://localhost:3000            |
| Admin Login        | http://localhost:3000/login      |
| Admin Dashboard    | http://localhost:3000/dashboard  |

**Default admin credentials:**
- Username: `admin`
- Password: `admin123`

> ⚠️ Change the password in `.env` before going live!

---

## Features

### Public Registration Form (`/`)
- All 24 player fields organized into sections
- Passport photo: upload from file **or** capture with camera
- Preview data before submitting
- Duplicate detection (blocks same Passport/ID or Email)
- Validation with clear error messages

### Admin Dashboard (`/dashboard`)
- Session-based login (8-hour sessions stored in MongoDB)
- Stats cards: Total, Senior, Youth, This Month
- Searchable & filterable player table with pagination
- **View** full player details
- **Edit** all fields including photo
- **Delete** with confirmation
- **Export to Excel** — formatted `.xlsx` with headers, column widths, alternating row colors, frozen header, and auto-filter

### Security
- Passwords hashed with bcryptjs (12 rounds)
- Sessions stored in MongoDB via connect-mongo
- All admin routes protected by `requireAuth` middleware
- Duplicate prevention enforced at both API and database level (unique indexes)

---

## API Endpoints

| Method | Route               | Auth     | Description            |
|--------|---------------------|----------|------------------------|
| GET    | `/`                 | Public   | Registration form      |
| POST   | `/register`         | Public   | Submit registration    |
| GET    | `/login`            | Public   | Login page             |
| POST   | `/login`            | Public   | Process login          |
| POST   | `/logout`           | Session  | Logout                 |
| GET    | `/dashboard`        | Admin    | Dashboard + table      |
| GET    | `/api/players/:id`  | Admin    | Get single player      |
| PUT    | `/api/players/:id`  | Admin    | Update player          |
| DELETE | `/api/players/:id`  | Admin    | Delete player          |
| GET    | `/export`           | Admin    | Export all to Excel    |
