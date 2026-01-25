const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const path = require('path');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const fs = require('fs');

// Ensure uploads directory exists
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)){
    fs.mkdirSync(uploadDir);
}

const User = require('./models/User');
const Post = require('./models/Post');

const app = express();
const server = http.createServer(app);

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use(session({
    secret: 'social-connect-secret',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000 } // 1 day
}));

// MongoDB Connection
mongoose.connect('mongodb://127.0.0.1:27017/socialConnectDB')
    .then(() => console.log('✅ MongoDB Connected'))
    .catch(err => console.log('❌ DB Error:', err));

const io = new Server(server);
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, 'uploads/'),
    filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage });

// --- AUTH ROUTES ---

app.post('/api/register', async (req, res) => {
    try {
        const { username, contact, password } = req.body;
        const existing = await User.findOne({ $or: [{ username }, { contact }] });
        if (existing) return res.status(400).json({ error: "Username or Contact already taken" });

        const hashedPassword = await bcrypt.hash(password, 10);
        const user = new User({ username, contact, password: hashedPassword });
        await user.save();
        
        req.session.userId = user._id;
        req.session.username = user.username;
        res.json({ status: 'ok', username: user.username });
    } catch (err) { res.status(500).json({ error: "Register failed" }); }
});

app.post('/api/login', async (req, res) => {
    try {
        const { contact, password } = req.body;
        const user = await User.findOne({ $or: [{ contact }, { username: contact }] });
        if (!user) return res.status(400).json({ error: "User not found" });

        const match = await bcrypt.compare(password, user.password);
        if (!match) return res.status(400).json({ error: "Invalid password" });

        req.session.userId = user._id;
        req.session.username = user.username;
        res.json({ status: 'ok', username: user.username });
    } catch (err) { res.status(500).json({ error: "Login failed" }); }
});

app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ status: 'ok' });
});

app.get('/api/me', (req, res) => {
    if (req.session.userId) res.json({ username: req.session.username });
    else res.status(401).json({ error: "Not logged in" });
});

// --- POST ROUTES ---

app.get('/api/posts', async (req, res) => {
    const posts = await Post.find().sort({ createdAt: -1 });
    res.json(posts);
});

app.post('/api/upload', upload.single('file'), async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: "Unauthorized" });
    
    const post = new Post({
        username: req.session.username,
        text: req.body.text,
        mediaUrl: req.file ? `/uploads/${req.file.filename}` : '',
        mediaType: req.body.mediaType || 'text'
    });
    await post.save();
    io.emit('new_post', post); // Real-time broadcast
    res.json(post);
});

app.post('/api/like/:id', async (req, res) => {
    const post = await Post.findById(req.params.id);
    if(post) {
        post.likes++;
        await post.save();
        io.emit('update_like', { id: post._id, likes: post.likes });
        res.json({ status: 'ok' });
    }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
