const { getStats } = require('../lib/core');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try { res.status(200).json(await getStats()); }
  catch (e) { console.error(e); res.status(500).json({ error: 'Server xatosi' }); }
};
