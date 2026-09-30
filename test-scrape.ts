import * as cheerio from 'cheerio';
fetch('https://www.sarkariresult.com/').then(r => r.text()).then(h => {
  const $ = cheerio.load(h);
  console.log('post length:', $('#post').length);
  console.log('gb length:', $('.gb-inside-container').length);
  let latestJobsDiv: any = null;
  $('.gb-inside-container').each((_, el) => {
    const headlines = $(el).find('.gb-headline').map((_, h) => $(h).text().trim().toLowerCase()).get();
    if (headlines.includes('latest job') || headlines.includes('latest jobs')) {
        latestJobsDiv = $(el);
    }
  });
  if (latestJobsDiv) {
    console.log('Latest jobs links count (gb):', latestJobsDiv.find('a').length);
  }
  
  if (!$('#post').length) return;
  const posts = $('#post');
  posts.each((i, el) => {
    const heading = $(el).find('div.heading').text().trim();
    if (heading.includes('Latest Jobs')) {
      console.log('Latest jobs links count (old #post):', $(el).find('a').length);
    }
  });
}).catch(console.error);
