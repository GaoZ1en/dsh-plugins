// Construct the bundled dictionary only on the first Han lookup. The local
// CommonJS module cache is shared by subsequent synchronous searches.
exports.pinyin = (...args) => require('./vendor/pinyin-pro-3.29.5/index.js').pinyin(...args)
