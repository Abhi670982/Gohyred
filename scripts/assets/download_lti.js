const fs = require('fs');
const https = require('https');
const path = require('path');

async function downloadImage(url, dest) {
  return new Promise((resolve, reject) => {
    https.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        'Referer': 'https://google.com/',
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
      }
    }, (res) => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        return downloadImage(res.headers.location, dest).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`Status ${res.statusCode}`));
      }
      const file = fs.createWriteStream(dest);
      res.pipe(file);
      file.on('finish', () => {
        file.close(resolve);
      });
    }).on('error', reject);
  });
}

const publicDir = path.join(__dirname, 'public');
downloadImage('https://cdn.brandfetch.io/ltimindtree.com/w/400/h/400', path.join(publicDir, 'ltimindtree.png'))
  .then(() => console.log('Successfully downloaded ltimindtree.png'))
  .catch(err => console.error('Failed to download ltimindtree.png:', err.message));
