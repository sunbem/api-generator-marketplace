function decodeFirebaseToken(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.split('Bearer ')[1];

  try {
    const payloadBase64 = token.split('.')[1];
    const decoded = JSON.parse(Buffer.from(payloadBase64, 'base64').toString('utf-8'));
    return { uid: decoded.sub || decoded.user_id, email: decoded.email || null };
  } catch {
    return null;
  }
}

function authMiddleware(req, res, next) {
  const user = decodeFirebaseToken(req.headers.authorization);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  req.user = user;
  next();
}

module.exports = { authMiddleware, decodeFirebaseToken };
