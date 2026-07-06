const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config();

const { authMiddleware } = require('./middleware/auth');

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const OPENROUTER_MODEL = 'openai/gpt-4o-mini';

const app = express();
const PORT = process.env.PORT || 5000;
const DB_PATH = path.join(__dirname, 'data', 'database.json');

// Migrate old customApis object format to array
function migrateCustomApis() {
  try {
    const db = readDB();
    if (db.customApis && !Array.isArray(db.customApis)) {
      db.customApis = Object.values(db.customApis);
      writeDB(db);
      console.log('Migrated customApis from object to array format.');
    }
  } catch {}
}
migrateCustomApis();

app.use(cors());
app.use(express.json());

// --- Database helpers ---
function readDB() {
  const raw = fs.readFileSync(DB_PATH, 'utf-8');
  return JSON.parse(raw);
}

function writeDB(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

// --- Wallet helpers ---
function getWallet(userId) {
  const db = readDB();
  if (!db.wallets) db.wallets = {};
  if (!db.wallets[userId]) {
    db.wallets[userId] = { tokens: 0, usedGenerations: 0 };
    writeDB(db);
  }
  return db.wallets[userId];
}

function deductTokens(userId, amount) {
  const db = readDB();
  if (!db.wallets) db.wallets = {};
  const wallet = db.wallets[userId];
  if (!wallet || wallet.tokens < amount) return false;
  wallet.tokens -= amount;
  wallet.usedGenerations = (wallet.usedGenerations || 0) + 1;
  writeDB(db);
  return true;
}

// --- Notification helpers ---
function addNotification(userId, type, apiName, message) {
  const db = readDB();
  if (!db.notifications) db.notifications = {};
  if (!db.notifications[userId]) db.notifications[userId] = [];
  db.notifications[userId].unshift({
    id: 'notif_' + Date.now(),
    type,
    apiName,
    message,
    timestamp: Date.now(),
    read: false
  });
  writeDB(db);
}

// --- Routes ---

app.get('/status', (req, res) => {
  res.json({ status: 'online' });
});

// Auth
app.post('/api/auth/register', (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }
    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Invalid input types' });
    }
    const db = readDB();
    if (db.users[username]) {
      return res.status(409).json({ error: 'User already exists' });
    }
    const id = 'u_' + Date.now();
    db.users[username] = { id, username, password };
    writeDB(db);
    res.status(201).json({ user: { id, username } });
  } catch (err) {
    res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }
    const db = readDB();
    const user = db.users[username];
    if (!user || user.password !== password) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    res.json({ user: { id: user.id, username: user.username } });
  } catch (err) {
    res.status(500).json({ error: 'Login failed' });
  }
});

// APIs
app.get('/api/apis', (req, res) => {
  try {
    const db = readDB();
    res.json({ apis: db.apis });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch APIs' });
  }
});

app.post('/api/apis', (req, res) => {
  try {
    const { name, description, category, endpoint, authType, pricing } = req.body;
    if (!name) return res.status(400).json({ error: 'Name is required' });
    const api = {
      id: 'api_' + Date.now(),
      name,
      description: description || '',
      category: category || 'General',
      endpoint: endpoint || '',
      authType: authType || 'none',
      pricing: pricing || 'free',
      rating: 0,
      createdAt: new Date().toISOString(),
    };
    const db = readDB();
    db.apis.push(api);
    writeDB(db);
    res.status(201).json({ api });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create API' });
  }
});

// Installs
app.post('/api/installs', (req, res) => {
  const { apiId, userId } = req.body;
  if (!apiId || !userId) return res.status(400).json({ error: 'apiId and userId required' });
  const db = readDB();
  const install = {
    id: 'inst_' + Date.now(),
    apiId,
    userId,
    installedAt: new Date().toISOString(),
  };
  db.marketplace.push(install);
  writeDB(db);
  res.status(201).json({ install });
});

app.get('/api/installs', (req, res) => {
  const { userId } = req.query;
  const db = readDB();
  const installs = userId
    ? db.marketplace.filter((i) => i.userId === userId)
    : db.marketplace;
  res.json({ installs });
});

app.delete('/api/installs/:id', (req, res) => {
  const db = readDB();
  const idx = db.marketplace.findIndex((i) => i.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Install not found' });
  db.marketplace.splice(idx, 1);
  writeDB(db);
  res.json({ success: true });
});

// Keys
app.post('/api/keys/generate', authMiddleware, (req, res) => {
  const db = readDB();
  const key = 'vibe_live_' + crypto.randomBytes(24).toString('hex');
  if (!db.apiKeys) db.apiKeys = {};
  db.apiKeys[key] = {
    userId: req.user.uid,
    createdAt: new Date().toISOString(),
    active: true
  };
  writeDB(db);
  res.status(200).json({ success: true, key });
});

// --- Proxy Routes ---

app.get('/api/v1/translate', async (req, res) => {
  const apiKey = req.query.key || req.headers['x-api-key'];

  if (!apiKey) {
    return res.status(401).json({ error: 'Invalid or inactive API key. Access denied.' });
  }

  const db = readDB();

  if (!db.apiKeys || !db.apiKeys[apiKey] || !db.apiKeys[apiKey].active) {
    return res.status(401).json({ error: 'Invalid or inactive API key. Access denied.' });
  }

  const { text, to } = req.query;

  if (!text || !to) {
    return res.status(400).json({ error: 'Missing required parameters: text, to' });
  }

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|${to}`;
    const response = await fetch(url);
    const data = await response.json();

    const translatedText = data.responseData?.translatedText || data.matches?.[0]?.translation;

    if (!translatedText) {
      return res.status(502).json({ error: 'Translation service returned an unexpected response.' });
    }

    res.json({ success: true, originalText: text, translatedText, language: to });
  } catch (err) {
    res.status(502).json({ error: 'Failed to reach translation service.' });
  }
});

// --- Wallet ---

app.get('/api/v1/wallet', authMiddleware, (req, res) => {
  const userId = req.user.uid || req.headers['x-user-id'];
  const wallet = getWallet(userId);
  res.json({ success: true, wallet });
});

app.post('/api/v1/wallet/add', authMiddleware, (req, res) => {
  try {
    const userId = req.user.uid || req.headers['x-user-id'];
    const { txnId } = req.body;
    if (!txnId || txnId.length < 8) {
      return res.status(400).json({ error: 'Invalid transaction ID' });
    }
    const db = readDB();
    if (!db.wallets) db.wallets = {};
    if (!db.wallets[userId]) {
      db.wallets[userId] = { tokens: 0, usedGenerations: 0 };
    }
    db.wallets[userId].tokens += 500;
    db.wallets[userId].usedGenerations = db.wallets[userId].usedGenerations || 0;
    writeDB(db);
    res.json({ success: true, tokens: db.wallets[userId].tokens, message: '500 tokens added! (500 BDT)' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to add tokens' });
  }
});

// --- Custom API Deployment ---

app.post('/api/v1/apis/deploy', authMiddleware, (req, res) => {
  try {
    const { name, fixedContext, variablePrompt, price, isPublic } = req.body;
    const userId = req.user.uid || req.headers['x-user-id'];
    const userTier = req.headers['x-user-tier'] || 'trial';

    if (!name || !fixedContext || !variablePrompt) {
      return res.status(400).json({ error: 'Missing required fields: name, fixedContext, variablePrompt' });
    }
    if (typeof name !== 'string' || typeof fixedContext !== 'string' || typeof variablePrompt !== 'string') {
      return res.status(400).json({ error: 'Invalid input types' });
    }

    if (userTier === 'premium') {
      const wallet = getWallet(userId);
      if (wallet.tokens < 5) {
        return res.status(402).json({ error: 'Insufficient tokens. Please top up your wallet.' });
      }
      if (!deductTokens(userId, 5)) {
        return res.status(402).json({ error: 'Insufficient tokens. Please top up your wallet.' });
      }
    } else {
      const wallet = getWallet(userId);
      if ((wallet.usedGenerations || 0) >= 5) {
        return res.status(402).json({ error: 'Free trial limit reached (5/5). Switch to Premium for unlimited.' });
      }
      deductTokens(userId, 0); // just increments usedGenerations
    }

    const id = 'endpoint_' + crypto.randomBytes(12).toString('hex');
    const db = readDB();

    if (!Array.isArray(db.customApis)) {
      db.customApis = [];
    }

    db.customApis.push({
      id,
      ownerId: userId,
      name,
      fixedContext,
      variablePrompt,
      price: parseFloat(price) || 0,
      isPublic: !!isPublic,
      createdAt: new Date().toISOString()
    });

    writeDB(db);

    addNotification(userId, 'deploy', name, `Your API "${name}" has been added to your wallet`);

    res.status(201).json({
      success: true,
      message: 'Custom API compiled and deployed onto host machine!',
      endpointUrl: `http://localhost:5000/api/v1/execute/${id}`
    });
  } catch (err) {
    res.status(500).json({ error: 'Deployment failed' });
  }
});

// --- Custom API Listing ---

app.get('/api/v1/my-apis', authMiddleware, (req, res) => {
  const userId = req.user.uid || req.headers['x-user-id'];
  const db = readDB();
  const records = Array.isArray(db.customApis) ? db.customApis : [];

  const userApis = records.filter(item => item.ownerId === userId);

  res.json({ apis: userApis });
});

app.delete('/api/v1/apis/:endpointId', authMiddleware, (req, res) => {
  const userId = req.user.uid || req.headers['x-user-id'];
  const { endpointId } = req.params;
  const db = readDB();
  const records = Array.isArray(db.customApis) ? db.customApis : [];
  const idx = records.findIndex(a => a.id === endpointId && a.ownerId === userId);

  if (idx === -1) {
    return res.status(404).json({ error: 'Endpoint not found or access denied.' });
  }

  records.splice(idx, 1);
  db.customApis = records;
  writeDB(db);

  res.json({ success: true, message: 'API endpoint deleted successfully.' });
});

app.patch('/api/v1/apis/:endpointId', authMiddleware, (req, res) => {
  const userId = req.user.uid || req.headers['x-user-id'];
  const { endpointId } = req.params;
  const { isPublic, price } = req.body;
  const db = readDB();
  const records = Array.isArray(db.customApis) ? db.customApis : [];
  const api = records.find(a => a.id === endpointId && a.ownerId === userId);

  if (!api) {
    return res.status(404).json({ error: 'Endpoint not found or access denied.' });
  }

  if (typeof isPublic === 'boolean') api.isPublic = isPublic;
  if (price !== undefined) api.price = parseFloat(price) || 0;

  db.customApis = records;
  writeDB(db);

  res.json({ success: true, api });
});

// --- Marketplace Feed ---

app.get('/api/v1/marketplace', (req, res) => {
  try {
    if (!fs.existsSync(DB_PATH)) {
      return res.json({ success: true, data: [] });
    }
    
    const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    const publicApis = (db.customApis || []).filter(api => api.isPublic === true || api.isPublic === 'true');
    
    res.json({ success: true, data: publicApis });
  } catch (error) {
    console.error("Marketplace fetch error:", error.message);
    res.status(500).json({ success: false, message: "Failed to load marketplace" });
  }
});

// --- Marketplace Buy ---

app.post('/api/v1/marketplace/buy', authMiddleware, (req, res) => {
  try {
    const { apiId } = req.body;
    const buyerId = req.user.uid || req.headers['x-user-id'];
    if (!apiId) return res.status(400).json({ error: 'apiId is required' });

    const db = readDB();
    const records = Array.isArray(db.customApis) ? db.customApis : [];
    const apiIdx = records.findIndex(a => a.id === apiId && (a.isPublic === true || a.isPublic === 'true'));

    if (apiIdx === -1) return res.status(404).json({ error: 'API not found in marketplace' });

    const api = records[apiIdx];
    if (api.ownerId === buyerId) return res.status(400).json({ error: 'You cannot buy your own API' });

    const tokenCost = parseInt(api.price) || 0;
    if (tokenCost <= 0) return res.status(400).json({ error: 'Invalid API price' });

    const buyerWallet = db.wallets[buyerId];
    if (!buyerWallet || buyerWallet.tokens < tokenCost) {
      return res.status(402).json({ error: `Insufficient tokens. Need ${tokenCost} tokens.` });
    }

    buyerWallet.tokens -= tokenCost;
    if (api.ownerId && db.wallets[api.ownerId]) {
      db.wallets[api.ownerId].tokens = (db.wallets[api.ownerId].tokens || 0) + tokenCost;
    }

    const sellerId = api.ownerId;
    api.ownerId = buyerId;
    api.isPublic = false;
    api.purchasedFrom = sellerId;
    api.purchasedAt = new Date().toISOString();

    db.customApis = records;
    writeDB(db);

    addNotification(buyerId, 'bought', api.name, `You bought an API named "${api.name}"`);
    if (sellerId) {
      addNotification(sellerId, 'sold', api.name, `Your API "${api.name}" has been sold`);
    }

    res.json({ success: true, message: `API "${api.name}" purchased successfully for ${tokenCost} tokens!`, api });
  } catch (err) {
    console.error('Buy error:', err.message);
    res.status(500).json({ error: 'Failed to process purchase' });
  }
});

// --- Notifications ---

app.get('/api/v1/notifications', authMiddleware, (req, res) => {
  const userId = req.user.uid || req.headers['x-user-id'];
  const db = readDB();
  const notifications = (db.notifications && db.notifications[userId]) || [];
  res.json({ success: true, notifications });
});

app.post('/api/v1/notifications/read', authMiddleware, (req, res) => {
  try {
    const userId = req.user.uid || req.headers['x-user-id'];
    const { ids } = req.body;
    const db = readDB();
    const userNotifs = (db.notifications && db.notifications[userId]) || [];
    if (ids && Array.isArray(ids)) {
      userNotifs.forEach(n => { if (ids.includes(n.id)) n.read = true; });
    } else {
      userNotifs.forEach(n => n.read = true);
    }
    writeDB(db);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark notifications as read' });
  }
});

// --- Real-time Weather ---

app.get('/api/v1/weather', async (req, res) => {
  const { city } = req.query;
  if (!city) return res.status(400).json({ error: 'City parameter required' });

  try {
    const resp = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=j1`);
    const data = await resp.json();
    const curr = data.current_condition[0];
    res.json({
      success: true,
      city: data.nearest_area[0]?.areaName?.[0]?.value || city,
      country: data.nearest_area[0]?.country?.[0]?.value || '',
      temp_c: curr.temp_C,
      temp_f: curr.temp_F,
      humidity: curr.humidity,
      condition: curr.weatherDesc?.[0]?.value || '',
      wind_speed_kph: curr.windspeedKmph,
      wind_dir: curr.winddir16Point,
      feels_like: curr.FeelsLikeC,
      observation_time: curr.observation_time,
      last_updated: new Date().toISOString()
    });
  } catch (err) {
    res.status(502).json({ success: false, error: 'Failed to fetch weather data' });
  }
});

// --- AI API Generator ---

async function callOpenRouter(prompt, maxTokens) {
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
      'HTTP-Referer': 'http://localhost:5000',
      'X-Title': 'Shamsu API Marketplace'
    },
    body: JSON.stringify({
      model: OPENROUTER_MODEL,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: maxTokens || 2048
    })
  });
  const data = await response.json();
  if (!response.ok || !data.choices || !data.choices[0]) {
    const reason = data.error?.message || data.error || JSON.stringify(data);
    throw new Error(`OpenRouter: ${response.status} ${reason}`);
  }
  return data.choices[0].message.content.trim();
}

function extractJson(text) {
  text = text.trim();
  try { return JSON.parse(text); } catch {}
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) { try { return JSON.parse(fenceMatch[1].trim()); } catch {} }
  const braceMatch = text.match(/\{[\s\S]*\}/);
  if (braceMatch) { try { return JSON.parse(braceMatch[0]); } catch {} }
  throw new Error(`Could not extract JSON from: ${text.substring(0, 100)}...`);
}

async function callLLMConversation(messages) {
  const systemPrompt = `You are a precise API design assistant. You MUST ALWAYS respond with ONLY a valid JSON object. No greetings, no explanations, no markdown fences — just raw JSON.

RESPOND WITH ONE OF THESE JSON SHAPES:

When you need more info:
{"type":"question","message":"your question here","options":["Relevant choice A","Relevant choice B","Custom answer"]}

When the API is ready:
{"type":"generated","message":"short summary","api":{"name":"API Name","fixedContext":"detailed AI instructions","variablePrompt":"what user provides","sampleInput":"a realistic example input that demonstrates the API"},"documentation":"markdown docs with parameters, usage example, fetch snippet"}

When user wants changes:
{"type":"refined","message":"summary","api":{...},"documentation":"..."}}

RULES:
- Ask ONE question at a time
- Gather: purpose, input, processing rules, output format
- Generate after 3-5 exchanges
- fixedContext = detailed executor instructions that tell the executor to generate REALISTIC data, never placeholder text
- variablePrompt = what end-user inputs
- sampleInput = a realistic example input that demonstrates the API
- documentation = parameters + fetch example + sample response
- When asking a question, ALWAYS include an "options" array with 2-3 concise, relevant choices based on the user's API idea
- ALWAYS make the LAST option "Custom answer" so the user can type their own response
- NEVER output anything before or after the JSON`;

  const fullMessages = [{ role: 'system', content: systemPrompt }, ...messages];
  const errors = [];

  if (OPENROUTER_API_KEY) {
    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
          'HTTP-Referer': 'http://localhost:5000',
          'X-Title': 'Shamsu API Marketplace'
        },
        body: JSON.stringify({
          model: OPENROUTER_MODEL,
          messages: fullMessages,
          max_tokens: 4096,
          response_format: { type: 'json_object' }
        })
      });
      const data = await response.json();
      if (response.ok && data.choices && data.choices[0]) {
        return extractJson(data.choices[0].message.content);
      }
      errors.push(`OpenRouter: ${response.status} ${data.error?.message || ''}`);
    } catch (err) {
      errors.push(`OpenRouter: ${err.message}`);
    }
  }

  if (GROQ_API_KEY) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${GROQ_API_KEY}`
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: fullMessages,
          max_tokens: 4096,
          response_format: { type: 'json_object' }
        })
      });
      if (response.ok) {
        const data = await response.json();
        return extractJson(data.choices[0].message.content);
      }
      const errData = await response.text();
      errors.push(`Groq: ${response.status} ${errData.substring(0, 100)}`);
    } catch (err) {
      errors.push(`Groq: ${err.message}`);
    }
  }

  if (GEMINI_API_KEY) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const geminiContents = fullMessages.map(m => ({
          role: m.role === 'system' ? 'user' : m.role,
          parts: [{ text: m.content }]
        }));
        const url = `https://generativelanguage.googleapis.com/v1/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`;
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: geminiContents })
        });
        if (response.ok) {
          const data = await response.json();
          const text = data.candidates[0].content.parts[0].text.trim();
          return extractJson(text);
        }
        if (response.status === 429 && attempt < 2) {
          await new Promise(r => setTimeout(r, 3000));
          continue;
        }
        errors.push(`Gemini: ${response.status}`);
        break;
      } catch (err) {
        errors.push(`Gemini: ${err.message}`);
        break;
      }
    }
  }

  throw new Error(`All LLM providers failed: ${errors.join(', ')}`);
}

async function callLLMJson(prompt) {
  const fullPrompt = `You are a precise API generator. Return ONLY valid JSON. No markdown, no code fences, no explanation.\n\n${prompt}`;
  const errors = [];

  if (OPENROUTER_API_KEY) {
    try {
      const text = await callOpenRouter(fullPrompt, 2048);
      return JSON.parse(text.replace(/```json|```/g, ''));
    } catch (err) {
      errors.push(`OpenRouter: ${err.message}`);
    }
  }

  if (GROQ_API_KEY) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${GROQ_API_KEY}`
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [{ role: 'user', content: fullPrompt }],
          max_tokens: 2048
        })
      });
      if (response.ok) {
        const data = await response.json();
        const text = data.choices[0].message.content.trim();
        return JSON.parse(text.replace(/```json|```/g, ''));
      }
      errors.push(`Groq: ${response.status}`);
    } catch (err) {
      errors.push(`Groq: ${err.message}`);
    }
  }

  if (GEMINI_API_KEY) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: fullPrompt }] }] })
      });
      if (response.ok) {
        const data = await response.json();
        const text = data.candidates[0].content.parts[0].text.trim();
        return JSON.parse(text.replace(/```json|```/g, ''));
      }
      errors.push(`Gemini: ${response.status}`);
    } catch (err) {
      errors.push(`Gemini: ${err.message}`);
    }
  }

  throw new Error(`All LLM providers failed: ${errors.join(', ')}`);
}

app.post('/api/v1/apis/converse', async (req, res) => {
  try {
    const { messages } = req.body;
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Conversation messages are required' });
    }

    const result = await callLLMConversation(messages);
    if (result.api && !result.api.sampleInput) {
      result.api.sampleInput = 'test input';
    }
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('Converse error:', err.message);
    res.status(500).json({ error: 'Failed to process conversation', details: err.message });
  }
});

app.post('/api/v1/apis/test-run', async (req, res) => {
  try {
    const { fixedContext, variablePrompt, input } = req.body;
    if (!fixedContext || !variablePrompt || !input) {
      return res.status(400).json({ error: 'fixedContext, variablePrompt, and input are required' });
    }

    const prompt = buildLLMPrompt({ fixedContext, variablePrompt }, input);
    const result = await callLLM(prompt);
    res.json({ success: true, output: result.output, model: result.model });
  } catch (err) {
    console.error('Test run error:', err.message);
    res.status(500).json({ error: 'Failed to test API', details: err.message });
  }
});

// --- Execution Router ---

function buildLLMPrompt(api, incomingText) {
  return `SYSTEM INSTRUCTIONS:\nYou are a data simulation engine. You take user input and generate a realistic, plausible output based on the developer's rules. CRITICAL: Do NOT use placeholder text like "example_data", "sample", "your_data_here" or similar. Always generate concrete, realistic values that would make sense for the given input. Do NOT write code, do NOT provide explanations, do NOT wrap your response in markdown code blocks, and do NOT be conversational.\n\nDEVELOPER RULES:\n${api.fixedContext}\n\nASSIGNMENT TASK:\n${api.variablePrompt}\n\nUSER INPUT TO PROCESS:\n"${incomingText}"\n\nFinal Processed API Result String:`;
}

async function callLLM(prompt) {
  const errors = [];

  if (OPENROUTER_API_KEY) {
    try {
      const text = await callOpenRouter(prompt, 1024);
      return { output: text, model: 'Nemotron 3 Ultra (OpenRouter)' };
    } catch (err) {
      errors.push(`OpenRouter: ${err.message}`);
    }
  }

  if (GROQ_API_KEY) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${GROQ_API_KEY}`
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 1024
        })
      });
      if (response.ok) {
        const data = await response.json();
        return { output: data.choices[0].message.content.trim(), model: 'Llama 3.3 70B (Groq)' };
      }
      errors.push(`Groq: ${response.status}`);
    } catch (err) {
      errors.push(`Groq: ${err.message}`);
    }
  }

  if (GEMINI_API_KEY) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`;
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
        });
        if (response.ok) {
          const data = await response.json();
          return { output: data.candidates[0].content.parts[0].text.trim(), model: 'Gemini 2.0 Flash' };
        }
        if (response.status === 429 && attempt < 2) {
          await new Promise(r => setTimeout(r, 3000));
          continue;
        }
        errors.push(`Gemini: ${response.status}`);
        break;
      } catch (err) {
        errors.push(`Gemini: ${err.message}`);
        break;
      }
    }
  }

  throw new Error(`All LLM providers failed: ${errors.join(', ')}`);
}

app.get('/api/v1/execute/:endpointId', async (req, res) => {
  const { endpointId } = req.params;
  const incomingText = req.query.text || req.query.input || 'No text provided';

  const db = readDB();
  const api = Array.isArray(db.customApis) ? db.customApis.find(a => a.id === endpointId) : null;

  if (!api) {
    return res.status(404).json({ success: false, message: 'This custom endpoint does not exist or has been deprecated.' });
  }

  const prompt = buildLLMPrompt(api, incomingText);
  let output;
  let errorReason = '';
  let usedModel = '';

  try {
    const result = await callLLM(prompt);
    output = result.output;
    usedModel = result.model;
  } catch (err) {
    errorReason = err.message;
    console.error('LLM execution error:', errorReason);
  }

  res.json({
    success: true,
    apiName: api.name,
    executedAt: new Date().toISOString(),
    inputProvided: incomingText || '(no input provided)',
    modelUsed: usedModel || 'none',
    output: output || `Error: ${errorReason || 'No LLM providers available'}`
  });
});

app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

const connections = new Set();
const server = app.listen(PORT, () => {
  console.log(`API Marketplace backend running on http://localhost:${PORT}`);
});

server.on('connection', (conn) => {
  connections.add(conn);
  conn.on('close', () => connections.delete(conn));
});

function shutdown() {
  console.log('\nShutting down server...');

  for (const conn of connections) {
    conn.destroy();
  }

  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 3000);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGBREAK', shutdown);

if (process.stdin.isTTY) {
  process.stdin.on('close', shutdown);
}
