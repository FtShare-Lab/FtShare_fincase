const {createHash} = require('node:crypto');
const blocked = new Set([
  'd077d0b18e19cd2e9d28709f29e2623b0216733205deae3544a91e35a2a66ca4',
  'f929d94297645866d194772543f9e01e1d5a42e186e0025911e743a4004fecb3',
  'f05ae882dbcd78e5275127b1a99fb5c39cb4c4623c1737f244b7fc7ec79fae55'
]);

// Compare normalized names without embedding the excluded names in public sources.
function checkPublicText(text, file) {
  const source = text.normalize('NFKC').toLowerCase().replace(/[\s\u200b-\u200d\ufeff]+/gu, '');
  const seen = new Set();
  for (const [,token] of source.matchAll(/(?=([\u3400-\u9fff]{2}|[a-z]{6,7}))/gu)) {
    if (seen.has(token)) continue;
    seen.add(token);
    for (const word of token.length===7 ? [token,token.slice(0,6)] : [token]) {
      if (blocked.has(createHash('sha256').update(word).digest('hex'))) {
        throw Error('Restricted name in '+file);
      }
    }
  }
}
module.exports = {checkPublicText};
