const { register } = require('../lib/core');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Faqat POST' });
  try {
    const d = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const { status, body } = await register(d);
    res.status(status).json(body);
  } catch (e) { console.error(e); res.status(500).json({ error: "Server xatosi, qayta urinib ko'ring" }); }
};
