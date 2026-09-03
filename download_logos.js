const fs = require('fs');
const https = require('https');
const path = require('path');

const download = (url, dest) => {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https.get(url, (response) => {
      if (response.statusCode === 301 || response.statusCode === 302) {
        return download(response.headers.location, dest).then(resolve).catch(reject);
      }
      response.pipe(file);
      file.on('finish', () => {
        file.close(resolve);
      });
    }).on('error', (err) => {
      fs.unlink(dest, () => {});
      reject(err);
    });
  });
};

const logos = [
  { url: 'https://upload.wikimedia.org/wikipedia/commons/b/b1/Tata_Consultancy_Services_Logo.svg', file: 'tcs.svg' },
  { url: 'https://upload.wikimedia.org/wikipedia/commons/1/1a/HCL_Technologies_logo.svg', file: 'hcltech.svg' },
  { url: 'https://upload.wikimedia.org/wikipedia/commons/3/3a/L%26T_logo.svg', file: 'ltimindtree.svg' }
];

async function main() {
  const publicDir = path.join(__dirname, 'public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir);
  }
  for (const logo of logos) {
    const dest = path.join(publicDir, logo.file);
    try {
      await download(logo.url, dest);
      console.log(`Downloaded ${logo.file}`);
    } catch (e) {
      console.error(`Failed ${logo.file}`, e);
    }
  }
}

main();
