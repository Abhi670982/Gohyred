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

async function main() {
  const logos = [
    { url: 'https://cdn.brandfetch.io/tcs.com/w/400/h/400', file: 'tcs.png' },
    { url: 'https://cdn.brandfetch.io/hcltech.com/w/400/h/400', file: 'hcltech.png' },
    { url: 'https://upload.wikimedia.org/wikipedia/commons/3/3a/L%26T_logo.svg', file: 'ltimindtree.svg' }
  ];

  const publicDir = path.join(__dirname, 'public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir);
  }

  for (const logo of logos) {
    try {
      await downloadImage(logo.url, path.join(publicDir, logo.file));
      console.log(`Successfully downloaded ${logo.file}`);
    } catch (err) {
      console.error(`Failed to download ${logo.file}:`, err.message);
    }
  }
}

main();
